import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import {mkdtempSync,rmSync} from 'node:fs';
const dir=mkdtempSync(path.join(os.tmpdir(),'efe-audience-'));
process.env.DB_PATH=path.join(dir,'test.sqlite');
process.env.EVENT_CAPACITY='100';
const secret='testing-secret-123456789012345678901234567890';
process.env.PUBLIC_URL='https://example.test';
process.env.TICKET_SECRET=secret;
process.env.SMTP_FROM='test@example.test';
const storage=await import('../lib/storage.js');
const audience=await import('../lib/audience.js');
test('pas de marketing avant confirmation, ni sans consentement',async()=>{
  const email='client.acheteur@example.com';
  const order=storage.insertOrder({email,participants:[{firstName:'Aline',lastName:'Martin',email}],qty:1,totalCents:10985,marketingOptIn:false});
  assert.equal(storage.getOrder(order).marketing_opt_in,0);
  assert.equal(audience.getAudienceStats().confirmed,0);
  const pending=audience.registerInterest(email);
  assert.equal(audience.getAudienceStats().pending,1);
  assert.equal(audience.getAudienceStats().confirmed,0);
  assert.equal(audience.registerInterest(email)?.id,pending.id); // non envoyée, peut être relancée
  const noRecipients=audience.createCampaign({subject:'Soirée de décembre',body:'Voici les informations vérifiées de notre prochaine soirée.'});
  assert.equal(noRecipients.counts.pending,0);
  assert.equal(audience.confirmSubscription('faux.lien',secret),false);
  assert.equal(audience.confirmSubscription(audience.audienceToken(pending.id,'confirm',secret),secret),true);
  assert.equal(audience.getAudienceStats().confirmed,1);
  const campaign=audience.createCampaign({subject:'Nouvelle soirée',body:'Voici les nouvelles informations de la prochaine soirée.'});
  assert.equal(campaign.counts.pending,1);
  assert.equal(audience.unsubscribe(audience.audienceToken(pending.id,'unsubscribe',secret),secret),true);
  const stopped=await audience.sendCampaignBatch(campaign.id);
  assert.equal(stopped.counts.skipped,1); // SMTP is not contacted for an unsubscribed contact
  assert.equal(audience.getAudienceStats().confirmed,0);
  assert.equal(audience.getAudienceStats().unsubscribed,1);
});
test('QR visible uniquement avec la clé temporaire du bon acheteur',()=>{
  const booking={email:'autre@example.com',participants:[],qty:1,totalCents:10985,marketingOptIn:true};
  const orderId=storage.insertOrder(booking);
  storage.setOrderAccess(orderId,'cookie-acheteur-temoin');
  const order=storage.getOrder(orderId);
  assert.equal(storage.hasOrderAccess(order,'cookie-acheteur-temoin'),true);
  assert.equal(storage.hasOrderAccess(order,'cookie-incorrect'),false);
  assert.equal(storage.getOrder(orderId).marketing_opt_in,1);
});
test('confirmation double opt-in is claimed once without real email',async()=>{
  const contact=audience.registerInterest('double-optin@example.com');
  let sent=0;
  const fakeTransport={sendMail:async()=>{sent++;return {accepted:[contact.email]};}};
  const results=await Promise.all([audience.sendOptinConfirmation(contact,fakeTransport),audience.sendOptinConfirmation(contact,fakeTransport)]);
  assert.equal(results.filter(Boolean).length,1);
  assert.equal(sent,1);
});
test('nettoyage base audience',()=>{storage.db.close();rmSync(dir,{recursive:true,force:true})});
