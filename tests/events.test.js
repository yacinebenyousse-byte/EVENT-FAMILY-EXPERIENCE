import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import {mkdtempSync,rmSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {validateBooking} from '../lib/core.js';
import {createTicketToken,parseTicketTokenDetails} from '../lib/core.js';

const dir=mkdtempSync(path.join(os.tmpdir(),'efe-event-engine-'));
process.env.NODE_ENV='test';
process.env.LOCAL_STRIPE_TEST_MODE='false';
process.env.DB_PATH=path.join(dir,'events.sqlite');
process.env.EVENT_CAPACITY='10';
process.env.EFE_MULTI_EVENT_ENABLED='true';
process.env.ORGANIZER_NOTIFICATIONS_ENABLED='false';
process.env.TICKET_SECRET='test-only-encryption-secret-never-used-outside-this-suite-000000';
const storage=await import('../lib/storage.js');
const engine=await import('../lib/event-engine.js');
const notifications=await import('../lib/notifications.js');
const ticketsModule=await import('../lib/tickets.js');
const db=storage.db;
engine.migrateEventSchema(db,{seedReference:true,capacity:10});
const secret=process.env.TICKET_SECRET;
const reference=engine.getEvent(db,engine.REFERENCE_EVENT_ID);
function createPublished({slug='family-night',capacity=2,price=15000}={}){
 const event=engine.createEvent(db,{name:'Family Night',slug,organizer:'EVENT FAMILY EXPERIENCE',description:'Test event',startDate:'2027-06-10',endDate:'2027-06-12',venueRegion:'Yvelines',venueName:'',venueAddress:'',venueConfirmed:false,capacity,theme:{},modules:{accommodation:true,catering:true,notifications:true},status:'published',program:[]});
 const category=engine.createTicketCategory(db,event.id,{name:'Standard',priceCents:price,quantityLimit:null,active:true});
 return {event,category};
}
function prefs({allergies='',meal=true}={}){
 return [{stayOnSite:true,nights:['2027-06-10','2027-06-11'],arrivalTime:'18:30',roomType:'double',requestedOccupants:2,sleepAlone:false,shareWith:['Alex Test'],meals:meal?[{date:'2027-06-10',service:'dinner',attending:true}]:[],dietaryRestrictions:allergies?['allergy']:[],allergies,sensitiveDataConsent:Boolean(allergies)}];
}
function makeBooking({event,category,key,firstName='Nora',prefs:preferences=prefs()}){
 const base=validateBooking({email:'buyer@example.test',firstName:'Buyer',lastName:'Example',acceptTerms:true,participants:[{firstName,lastName:'Test'}]});
 const roomIds=db.prepare('SELECT id FROM event_rooms WHERE event_id=? AND active=1').all(event.id).map(r=>r.id);
 const booking=engine.validateEventBooking({baseBooking:base,event,category,preferences,secret,roomIds});
 const orderId=engine.insertEventOrder(db,{eventId:event.id,categoryId:category.id,booking,checkoutKey:key});
 return {booking,orderId};
}
function key(){return crypto.randomUUID();}
after(()=>{db.close();rmSync(dir,{recursive:true,force:true});});

test('reference event seed preserves its known venue, dates, capacity and 10,985-cent ticket',()=>{
 assert.equal(reference.slug,'the-red-carpet-experience');
 assert.equal(reference.name,'THE RED CARPET EXPERIENCE');
 assert.equal(reference.start_date,'2026-12-31');
 assert.equal(reference.end_date,'2027-01-02');
 assert.equal(reference.venue_region,'Yvelines');
 assert.equal(reference.venue_confirmed,false);
 assert.equal(reference.capacity,10);
 assert.equal(engine.getEventCategories(db,reference.id)[0].price_cents,10985);
 assert.equal(engine.getEventCapacityStats(db,reference.id).available,10);
});

test('event schema migration is atomic when seed validation fails',()=>{
 const isolated=new DatabaseSync(':memory:');isolated.exec('CREATE TABLE orders(id TEXT PRIMARY KEY);CREATE TABLE tickets(id TEXT PRIMARY KEY,order_id TEXT REFERENCES orders(id));');
 assert.throws(()=>engine.migrateEventSchema(isolated,{seedReference:true,capacity:0}),/capacity is invalid/i);
 assert.equal(isolated.prepare("SELECT COUNT(*) n FROM sqlite_master WHERE type='table' AND name='events'").get().n,0);
 assert.equal(isolated.prepare("SELECT COUNT(*) n FROM sqlite_master WHERE type='table' AND name='orders'").get().n,1);
 isolated.close();
});

test('events and server-priced categories have isolated inventory',()=>{
 const a=createPublished({slug:'family-a',capacity:2,price:15000});
 const b=createPublished({slug:'family-b',capacity:1,price:20000});
 const created=makeBooking({event:a.event,category:a.category,key:key()});
 assert.equal(created.booking.totalCents,15000);
 assert.equal(engine.getEventCapacityStats(db,a.event.id).reserved,1);
 assert.equal(engine.getEventCapacityStats(db,b.event.id).available,1);
 assert.equal(engine.getEventCapacityStats(db,reference.id).available,10);
 assert.throws(()=>engine.insertEventOrder(db,{eventId:a.event.id,categoryId:a.category.id,booking:{...created.booking,totalCents:1},checkoutKey:key()}),/server price|published event pricing/i);
});

test('participant accommodation and dietary preferences require consent and stay encrypted',()=>{
 const {event,category}=createPublished({slug:'privacy-event'});
 const input=prefs({allergies:'peanuts'});
 assert.throws(()=>engine.validateEventBooking({baseBooking:validateBooking({email:'buyer@example.test',firstName:'Buyer',lastName:'Example',acceptTerms:true,participants:[{firstName:'Nora',lastName:'Test'}]}),event,category,preferences:[{...input[0],sensitiveDataConsent:false}],secret}),/consent/i);
 const {orderId}=makeBooking({event,category,key:key(),prefs:input});
 const raw=db.prepare('SELECT sensitive_blob FROM event_participant_preferences WHERE order_id=?').get(orderId).sensitive_blob;
 assert.equal(raw.includes('peanuts'),false);
 assert.equal(raw.includes('allergy'),false);
 const restored=engine.readEventPreferences(db,orderId,secret)[0];
 assert.deepEqual(restored.stay.nights,['2027-06-10','2027-06-11']);
 assert.equal(restored.sensitive.allergies,'peanuts');
 assert.deepEqual(restored.sensitive.shareWith,['Alex Test']);
 const room=engine.createRoom(db,event.id,{name:'Requested Double',roomType:'double',capacity:2});
 const withRoom=prefs();withRoom[0].preferredRoomId=room.id;
 const selected=makeBooking({event,category,key:key(),prefs:withRoom});
 assert.equal(engine.readEventPreferences(db,selected.orderId,secret)[0].stay.preferredRoomId,room.id);
 const invalidRoom=prefs();invalidRoom[0].preferredRoomId='room-from-another-event';
 assert.throws(()=>engine.validateEventBooking({baseBooking:validateBooking({email:'buyer@example.test',firstName:'Buyer',lastName:'Example',acceptTerms:true,participants:[{firstName:'Nora',lastName:'Test'}]}),event,category,preferences:invalidRoom,secret,roomIds:[room.id]}),/Preferred room/);
});

test('checkout idempotency compares normalized preferences rather than randomized ciphertext',()=>{
 const {event,category}=createPublished({slug:'idempotent-event'});
 const checkoutKey=key(),p=prefs({allergies:'peanuts'});
 const first=makeBooking({event,category,key:checkoutKey,prefs:p});
 const repeated=makeBooking({event,category,key:checkoutKey,prefs:p});
 assert.equal(first.orderId,repeated.orderId);
 assert.throws(()=>makeBooking({event,category,key:checkoutKey,prefs:prefs({allergies:'tree nuts'})}),/Checkout key/);
});

test('room assignments reserve beds atomically per event and night',async()=>{
 const {event,category}=createPublished({slug:'room-event',capacity:3});
 const one=makeBooking({event,category,key:key(),firstName:'One'});
 const two=makeBooking({event,category,key:key(),firstName:'Two'});
 for(const [id,n] of [[one.orderId,'11111111-1111-4111-8111-111111111111'],[two.orderId,'22222222-2222-4222-8222-222222222222']]){
  const session='cs_test_'+n.replaceAll('-','');
  storage.linkSession(id,session);
  storage.confirmPaid(id,session,category.price_cents,'eur','pi_test_'+n.replaceAll('-',''));
 }
 const room=engine.createRoom(db,event.id,{name:'Double A',roomType:'double',capacity:2});
 engine.setRoomNightCapacity(db,event.id,room.id,'2027-06-10',1);
 const results=await Promise.allSettled([
  Promise.resolve().then(()=>engine.assignRoom(db,{eventId:event.id,orderId:one.orderId,participantIndex:0,roomId:room.id,night:'2027-06-10'})),
  Promise.resolve().then(()=>engine.assignRoom(db,{eventId:event.id,orderId:two.orderId,participantIndex:0,roomId:room.id,night:'2027-06-10'}))
 ]);
 assert.equal(results.filter(x=>x.status==='fulfilled').length,1);
 assert.equal(db.prepare("SELECT COUNT(*) n FROM event_room_assignments WHERE room_id=? AND night=? AND status='confirmed'").get(room.id,'2027-06-10').n,1);
 const assigned=results.find(x=>x.status==='fulfilled').value;
 assert.equal(engine.assignRoom(db,{eventId:event.id,orderId:assigned.order_id,participantIndex:assigned.participant_index,roomId:room.id,night:'2027-06-10'}).id,assigned.id);
 const alternate=engine.createRoom(db,event.id,{name:'Double B',roomType:'double',capacity:2});engine.setRoomNightCapacity(db,event.id,alternate.id,'2027-06-10',1);
 assert.equal(engine.assignRoom(db,{eventId:event.id,orderId:assigned.order_id,participantIndex:assigned.participant_index,roomId:alternate.id,night:'2027-06-10'}).room_id,alternate.id);
 assert.equal(engine.cancelRoomAssignment(db,{eventId:event.id,assignmentId:assigned.id}),true);
 assert.equal(db.prepare("SELECT status FROM event_room_assignments WHERE id=?").get(assigned.id).status,'cancelled');
 assert.equal(engine.assignRoom(db,{eventId:event.id,orderId:assigned.order_id,participantIndex:assigned.participant_index,roomId:room.id,night:'2027-06-10'}).id,assigned.id);
});

test('duplicate and archive preserve source event and never copy reservations',()=>{
 const {event,category}=createPublished({slug:'source-event'});
 makeBooking({event,category,key:key()});
 const copy=engine.duplicateEvent(db,event.id,'source-event-copy');
 assert.equal(copy.status,'draft');
 assert.equal(copy.capacity,null);
 assert.equal(engine.getEventCategories(db,copy.id).length,1);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM event_reservations WHERE event_id=?').get(copy.id).n,0);
 assert.equal(engine.archiveEvent(db,copy.id),true);
 assert.equal(engine.getEvent(db,copy.id).status,'archived');
 assert.equal(engine.getEvent(db,event.id).status,'published');
});

test('capacity decreases, dates and QR-bound slugs cannot invalidate active reservations',()=>{
 const {event,category}=createPublished({slug:'stable-event',capacity:2});
 const {orderId}=makeBooking({event,category,key:key()});makeBooking({event,category,key:key(),firstName:'Tess'});
 const current={name:event.name,slug:event.slug,organizer:event.organizer,description:event.description,startDate:event.start_date,endDate:event.end_date,venueRegion:event.venue_region,venueName:event.venue_name,venueAddress:event.venue_address,venueConfirmed:event.venue_confirmed,capacity:event.capacity,theme:event.theme,modules:event.modules,status:event.status,program:event.program};
 assert.throws(()=>engine.updateEvent(db,event.id,{...current,capacity:1}),/lower than sold and reserved/i);
 assert.throws(()=>engine.updateEvent(db,event.id,{...current,slug:'changed-slug'}),/slug cannot change/i);
 assert.throws(()=>engine.updateEvent(db,event.id,{...current,endDate:'2027-06-11'}),/dates cannot change/i);
 assert.equal(engine.getEvent(db,event.id).slug,'stable-event');
 assert.equal(db.prepare('SELECT COUNT(*) n FROM event_reservations WHERE order_id=?').get(orderId).n,1);
});

test('ticket category price is snapshotted and QR codes are event-bound and one-use',async()=>{
 const {event,category}=createPublished({slug:'scan-event',capacity:2,price:10985});
 const {orderId}=makeBooking({event,category,key:key(),prefs:prefs({allergies:'peanuts'})});
 const session='cs_test_'+crypto.randomUUID().replaceAll('-',''),pi='pi_test_'+crypto.randomUUID().replaceAll('-','');
 assert.equal(storage.linkSession(orderId,session),true);
 storage.confirmPaid(orderId,session,10985,'eur',pi);
 const ticket=storage.getTickets(orderId)[0],signed=createTicketToken(ticket.id,secret,event.slug);
 assert.deepEqual(parseTicketTokenDetails(signed,secret),{ticketId:ticket.id,eventSlug:event.slug,version:2});
 assert.equal(storage.scanTicket(signed,'2027-06-10',secret).code,'valid');
 assert.equal(storage.scanTicket(signed,'2027-06-10',secret).code,'already_used');
 assert.equal(storage.scanTicket(signed.slice(0,-2)+'xx','2027-06-10',secret).code,'invalid_signature');
 assert.equal(storage.scanTicket(createTicketToken(crypto.randomUUID(),secret,event.slug),'2027-06-10',secret).code,'unknown_ticket');
 assert.equal(storage.scanTicket(createTicketToken(ticket.id,secret,'other-event'),'2027-06-10',secret).code,'invalid_signature');
 engine.updateTicketCategory(db,event.id,category.id,{name:category.name,priceCents:15985,quantityLimit:null,active:true,description:category.description});
 assert.equal(engine.getEventByOrder(db,orderId).price_cents,10985);
 const pdf=await ticketsModule.buildTicketPdf([ticket],orderId,secret,{eventContext:engine.getEventByOrder(db,orderId),testMode:true});
 const pdfText=pdf.toString('latin1');
 assert.equal(pdf.subarray(0,5).toString(),'%PDF-');
 assert.ok(pdfText.includes('%%EOF'));
 assert.equal(ticketsModule.ticketContext(engine.getEventByOrder(db,orderId),orderId).name,'Family Night');
 assert.equal(ticketsModule.ticketContext(engine.getEventByOrder(db,orderId),orderId).unitPriceCents,10985);
 const email=ticketsModule.buildTicketEmail(orderId,[ticket],{testMode:true,eventContext:engine.getEventByOrder(db,orderId)});
 assert.match(email.text,/109,85/);
 assert.match(email.text,/BILLET TEST/);
 assert.match(email.html,/Family Night/);
});

test('event organizer notifications are role-scoped and exclude allergy details from outbox email',()=>{
 const {event,category}=createPublished({slug:'notification-event',capacity:2,price:10985});
 const {orderId}=makeBooking({event,category,key:key(),prefs:prefs({allergies:'walnuts'})});
 const session='cs_test_'+crypto.randomUUID().replaceAll('-',''),pi='pi_test_'+crypto.randomUUID().replaceAll('-','');
 storage.linkSession(orderId,session);storage.confirmPaid(orderId,session,10985,'eur',pi);
 process.env.ORGANIZER_NOTIFICATIONS_ENABLED='true';
 notifications.saveNotificationSettings({enabled:true,reportFrequency:'off',reportTime:'09:00',fillThreshold:90,events:{}});
 engine.setEventNotificationRecipients(db,event.id,{finance:['finance@example.test'],operations:['ops@example.test'],accommodation:['stay@example.test'],catering:['food@example.test']});
 assert.equal(notifications.enqueueEventOrganizerNotification(orderId),4);
 const jobs=db.prepare("SELECT role,recipient,payload_json FROM notification_outbox WHERE event_type='event_reservation_confirmed' AND order_id=? ORDER BY role").all(orderId);
 assert.equal(jobs.length,4);
 assert.ok(jobs.every(x=>!x.payload_json.includes('walnuts')));
 const catering=notifications.buildNotificationEmail({eventType:'event_reservation_confirmed',role:'catering',payload:JSON.parse(jobs.find(x=>x.role==='catering').payload_json)});
 assert.doesNotMatch(catering.html,/109,85/);
 assert.doesNotMatch(catering.html,/walnuts|allergies alimentaires:|peanuts/);
 const finance=notifications.buildNotificationEmail({eventType:'event_reservation_confirmed',role:'finance',payload:JSON.parse(jobs.find(x=>x.role==='finance').payload_json)});
 assert.match(finance.html,/109,85/);
 assert.doesNotMatch(finance.html,/Nora Test/);
 process.env.ORGANIZER_NOTIFICATIONS_ENABLED='false';
});
