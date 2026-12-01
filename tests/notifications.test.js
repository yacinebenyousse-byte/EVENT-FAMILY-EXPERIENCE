import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import {mkdtempSync,rmSync} from 'node:fs';
import {validateBooking,parisDay} from '../lib/core.js';

const temp=mkdtempSync(path.join(os.tmpdir(),'efe-notifications-'));
process.env.NODE_ENV='test';
process.env.LOCAL_STRIPE_TEST_MODE='false';
process.env.DB_PATH=path.join(temp,'notifications.sqlite');
process.env.EVENT_CAPACITY='20';
process.env.ORGANIZER_NOTIFICATIONS_ENABLED='false';
const storage=await import('../lib/storage.js');
const notifications=await import('../lib/notifications.js');
const recipients={finance:['finance@example.test'],operations:['ops@example.test'],marketing:['marketing@example.test']};
function config({frequency='off',time='09:00',enabled=true}={}){
 const events={};
 for(const [type,def] of Object.entries(notifications.EVENTS)){
  events[type]={enabled:false,recipients:Object.fromEntries(def.roles.map(role=>[role,[]]))};
 }
 return {enabled,reportFrequency:frequency,reportTime:time,fillThreshold:90,events};
}
function addOrder({email='buyer@example.test',name='Test Person',status='paid',paymentIntent='pi_test_notifications'}={}){
 const booking=validateBooking({email,firstName:'Buyer',lastName:'Example',acceptTerms:true,participants:[{firstName:name.split(' ')[0],lastName:name.split(' ').slice(1).join(' ')}]});
 const id=storage.insertOrder(booking,crypto.randomUUID());
 storage.linkSession(id,'cs_test_'+crypto.randomUUID().replaceAll('-',''));
 if(status==='paid')storage.confirmPaid(id,storage.getOrder(id).stripe_session_id,10985,'eur',paymentIntent);
 else storage.updateUnpaidOrderStatus(id,storage.getOrder(id).stripe_session_id,status);
 return id;
}
after(()=>{storage.db.close();rmSync(temp,{recursive:true,force:true});});
test('notifications attendent la confirmation de paiement et dédoublonnent les rôles',()=>{
 const cfg=config();cfg.events.reservation_confirmed.enabled=true;cfg.events.reservation_confirmed.recipients={finance:recipients.finance,operations:recipients.operations};notifications.saveNotificationSettings(cfg);
 const pending=addOrder({status:'failed',email:'unpaid@example.test'});
 assert.equal(notifications.enqueueBusinessNotification('reservation_confirmed',pending,'order:'+pending),0);
 const paid=addOrder({email:'paid@example.test',name:'Nora Test',paymentIntent:'pi_test_notifications_paid'});
 assert.deepEqual(notifications.queueStripeNotification('checkout.session.completed',paid,'pending','paid'),{transitioned:true,queued:2});
 assert.deepEqual(notifications.queueStripeNotification('checkout.session.completed',paid,'paid','paid'),{transitioned:false,queued:0});
 const history=notifications.listNotificationHistory();
 assert.equal(history.length,2);
 assert.deepEqual(history.map(x=>x.role).sort(),['finance','operations']);
 assert.equal(JSON.stringify(history).includes('paid@example.test'),false);
});
test('envoi simulé garde les champs financiers hors du message opérations',async()=>{
 const sent=[];
 const result=await notifications.processNotificationQueue({testOnly:true,transport:{sendMail:async mail=>{sent.push(mail);return {responseCode:250};}}});
 assert.equal(result.accepted,2);
 const finance=sent.find(x=>x.to==='finance@example.test'),ops=sent.find(x=>x.to==='ops@example.test');
 assert.match(finance.text,/paid@example\.test/);
 assert.match(finance.text,/109,85/);
 assert.doesNotMatch(ops.text,/paid@example\.test|109,85/);
 assert.match(ops.text,/Nora Test/);
 const repeated=await notifications.processNotificationQueue({testOnly:true,transport:{sendMail:async()=>{throw Error('must not repeat');}}});
 assert.equal(repeated.processed,0);
});
test('échec temporaire SMTP est retenté puis accepté sans doublon',async()=>{
 const cfg=config();cfg.events.payment_failed.enabled=true;cfg.events.payment_failed.recipients.finance=recipients.finance;notifications.saveNotificationSettings(cfg);
 const id=addOrder({status:'failed',email:'fail@example.test',paymentIntent:'pi_test_failed'});
 assert.equal(notifications.enqueueBusinessNotification('payment_failed',id,'order:'+id),1);
 const first=await notifications.processNotificationQueue({testOnly:true,transport:{sendMail:async()=>{const e=Error('private response');e.code='ECONNECTION';e.command='CONN';throw e;}}});
 assert.equal(first.retried,1);
 let row=notifications.listNotificationHistory().find(x=>x.event_type==='payment_failed');
 assert.equal(row.status,'retry');
 assert.equal(row.last_error_code,'ECONNECTION');
 storage.db.prepare("UPDATE notification_outbox SET next_attempt_at=datetime('now','-1 second') WHERE id=?").run(row.id);
 const second=await notifications.processNotificationQueue({testOnly:true,transport:{sendMail:async()=>({responseCode:250})}});
 assert.equal(second.accepted,1);
 assert.equal(notifications.listNotificationHistory().find(x=>x.event_type==='payment_failed').status,'accepted');
});
test('rapport quotidien utilise la période Europe Paris et marque les modules absents',()=>{
 const id=addOrder({email:'report@example.test',paymentIntent:'pi_test_report'});
 const report=notifications.buildOperationalReport('daily',parisDay());
 assert.equal(report.environment,'test');
 assert.equal(report.timezone,'Europe/Paris');
 assert.ok(report.participantCount>=1);
 assert.equal(report.capacity,20);
 assert.equal(report.unavailableModules.length,3);
 storage.markOrderRefundedByPaymentIntent('pi_test_report',5000);
 const afterRefund=notifications.buildOperationalReport('daily',parisDay());
 assert.ok(afterRefund.refundAmountCents>=5000);
 assert.equal(storage.getOrder(id).status,'refunded');
});
test('planification quotidienne est idempotente',()=>{
 const cfg=config({frequency:'daily',time:'09:00'});cfg.events.daily_report.enabled=true;cfg.events.daily_report.recipients.finance=recipients.finance;notifications.saveNotificationSettings(cfg);
 const now=new Date('2026-11-26T08:00:00.000Z');
 const first=notifications.scheduleNotificationJobs(now);
 const second=notifications.scheduleNotificationJobs(now);
 assert.equal(first.reportsQueued,1);
 assert.equal(second.reportsQueued,0);
 assert.equal(notifications.listNotificationHistory().filter(x=>x.event_type==='daily_report').length,1);
});
test('aperçus fictifs par rôle échappent les données et Mailtrap est le seul destinataire test',async()=>{
 const preview=notifications.getNotificationPreview('reservation_confirmed','finance');
 assert.match(preview.html,/name="viewport"/);
 assert.match(preview.html,/client-exemple@example.invalid/);
 assert.match(preview.html,/authentification requise/i);
 assert.doesNotMatch(preview.html,/SMTP_PASSWORD|STRIPE_SECRET_KEY/);
 const old={mode:process.env.LOCAL_STRIPE_TEST_MODE,testRecipient:process.env.SMTP_TEST_RECIPIENT,host:process.env.SMTP_HOST,user:process.env.SMTP_USER,password:process.env.SMTP_PASSWORD,from:process.env.SMTP_FROM,port:process.env.SMTP_PORT,master:process.env.ORGANIZER_NOTIFICATIONS_ENABLED,node:process.env.NODE_ENV,url:process.env.PUBLIC_URL};
 try{
  const sink='sandbox-inbox@example.test';process.env.LOCAL_STRIPE_TEST_MODE='true';process.env.NODE_ENV='development';process.env.SMTP_TEST_MODE='true';process.env.SMTP_TEST_RECIPIENT=sink;process.env.SMTP_HOST='sandbox.smtp.mailtrap.io';process.env.SMTP_USER='test-user';process.env.SMTP_PASSWORD='test-password';process.env.SMTP_FROM='test@example.test';process.env.SMTP_PORT='2525';process.env.PUBLIC_URL='http://localhost:3000';process.env.ORGANIZER_NOTIFICATIONS_ENABLED='true';
  const cfg=config();cfg.events.newsletter_confirmed.enabled=true;cfg.events.newsletter_confirmed.recipients.marketing=[sink];notifications.saveNotificationSettings(cfg);
  assert.equal(notifications.notificationDeliveryStatus().deliveryAllowed,true);
  assert.throws(()=>notifications.saveNotificationSettings({...cfg,events:{...cfg.events,newsletter_confirmed:{enabled:true,recipients:{marketing:['real-collaborator@example.com']}}}}),/Mailtrap/);
  notifications.enqueueBusinessNotification('newsletter_confirmed',null,'subscriber-hash');
  let to='';await notifications.processNotificationQueue({testOnly:true,transport:{sendMail:async mail=>{to=mail.to;return {responseCode:250};}}});
  assert.equal(to,sink);
 }finally{
  const map={LOCAL_STRIPE_TEST_MODE:old.mode,SMTP_TEST_RECIPIENT:old.testRecipient,SMTP_HOST:old.host,SMTP_USER:old.user,SMTP_PASSWORD:old.password,SMTP_FROM:old.from,SMTP_PORT:old.port,ORGANIZER_NOTIFICATIONS_ENABLED:old.master,NODE_ENV:old.node,PUBLIC_URL:old.url};
  for(const [key,value] of Object.entries(map)){if(value===undefined)delete process.env[key];else process.env[key]=value;}
 }
});
