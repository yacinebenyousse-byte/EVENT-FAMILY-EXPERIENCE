import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import {mkdtempSync,rmSync} from 'node:fs';
import {createTicketToken,validateBooking} from '../lib/core.js';
const dir=mkdtempSync(path.join(os.tmpdir(),'efe-tests-'));
process.env.DB_PATH=path.join(dir,'billetterie.sqlite');
process.env.EVENT_CAPACITY='100';
const storage=await import('../lib/storage.js');
const {getOrganizerDashboardStats,scanTicketByReference,searchParticipants}=storage;
const testBooking=validateBooking({email:'test@example.com',firstName:'Camille',lastName:'Martin',acceptTerms:true,participants:[{firstName:'Lou',lastName:'Martin'},{firstName:'Jean',lastName:'Dupont'}]});
const secret='key-123456789012345678901234567890';
test('paiement signé, génération nominative et prévention des doublons',()=>{
 const id=storage.insertOrder(testBooking);
 storage.linkSession(id,'cs_test_dummy_123456789');
 assert.throws(()=>storage.confirmPaid(id,'cs_test_dummy_123456789',10000,'eur'));
 storage.confirmPaid(id,'cs_test_dummy_123456789',21970,'eur');
 storage.confirmPaid(id,'cs_test_dummy_123456789',21970,'eur');
 const tickets=storage.getTickets(id);
 assert.equal(tickets.length,2);
 assert.equal(tickets[0].first_name,'Lou');
 const token=createTicketToken(tickets[0].id,secret);
 assert.equal(storage.scanTicket(token,'2026-12-31',secret).ok,true);
 assert.equal(storage.scanTicket(token,'2026-12-31',secret).ok,false);
 assert.equal(storage.scanTicket(token,'2027-01-01',secret).ok,true);
 assert.equal(storage.scanTicket(token,'2027-01-02',secret).ok,true);
 assert.equal(storage.scanTicket(token,'2027-01-03',secret).ok,false);
 assert.equal(storage.scanTicket(token.slice(0,-2)+'aa','2026-12-31',secret).ok,false);
 const unknown=createTicketToken('a79117bf-5619-4928-a2b2-00a949752e36',secret);
 assert.equal(storage.scanTicket(unknown,'2026-12-31',secret).ok,false);
 assert.equal(storage.claimMail(id),true);
 assert.equal(storage.claimMail(id),false);
 assert.equal(storage.claimMail(id,true),false); // an admin resend cannot steal an active send
 storage.finishMail(id,true);
 assert.equal(storage.claimMail(id),false);
});
test('capacity holds are atomic, expire, and late paid webhook does not overbook or issue a ticket',()=>{
 storage.setEventCapacity(3);
 const one=validateBooking({email:'one@example.com',firstName:'Alice',lastName:'Martin',acceptTerms:true,participants:[{firstName:'Alice',lastName:'Martin'}]});
 const expired=storage.insertOrder(one,'11111111-1111-4111-8111-111111111111');
 storage.linkSession(expired,'cs_test_expired_123456789');
 assert.throws(()=>storage.insertOrder({...one,email:'two@example.com'},'22222222-2222-4222-8222-222222222222'),/capacité|billets disponibles/i);
 storage.updateUnpaidOrderStatus(expired,'cs_test_expired_123456789','expired');
 const replacement=storage.insertOrder({...one,email:'two@example.com'},'22222222-2222-4222-8222-222222222222');
 storage.linkSession(replacement,'cs_test_replacement_123456789');
 storage.confirmPaid(replacement,'cs_test_replacement_123456789',10985,'eur','pi_test_replacement');
 storage.confirmPaid(expired,'cs_test_expired_123456789',10985,'eur','pi_test_late');
 assert.equal(storage.getOrder(expired).status,'paid_review');
 assert.equal(storage.getTickets(expired).length,0);
 assert.equal(storage.getCapacityStats().soldTickets,3);
 assert.throws(()=>storage.setEventCapacity(2),/capacité/);
});

test('manual paid reconciliation records one atomic audit and never duplicates tickets',()=>{
 storage.setEventCapacity(100);
 const booking=validateBooking({email:'audit-test@example.com',firstName:'Alice',lastName:'Martin',acceptTerms:true,participants:[{firstName:'Alice',lastName:'Martin'}]});
 const id=storage.insertOrder(booking,'33333333-3333-4333-8333-333333333333');
 storage.linkSession(id,'cs_test_audit_123456789');
 const audit={action:'manual_paid_reconciliation',details:{source:'stripe-sdk-read-only',mode:'test'}};
 storage.confirmPaid(id,'cs_test_audit_123456789',10985,'eur','pi_test_audit',audit);
 storage.confirmPaid(id,'cs_test_audit_123456789',10985,'eur','pi_test_audit',audit);
 assert.equal(storage.getOrder(id).status,'paid');
 assert.equal(storage.getTickets(id).length,1);
 const rows=storage.db.prepare("SELECT action,reference,details_json FROM admin_audit WHERE action='manual_paid_reconciliation' AND reference=?").all(id);
 assert.equal(rows.length,1);
 assert.deepEqual(JSON.parse(rows[0].details_json),{source:'stripe-sdk-read-only',mode:'test',amount:10985,currency:'eur',ticketsCreated:1});
});
test('simultaneous entry scans are atomic, timestamped, searchable, and manual reference still uses signed validation',async()=>{
 storage.setEventCapacity(100);
 const booking=validateBooking({email:'scan-test@example.com',firstName:'Nora',lastName:'TestMartin',acceptTerms:true,participants:[{firstName:'Nora',lastName:'TestMartin'}]});
 const id=storage.insertOrder(booking,'44444444-4444-4444-8444-444444444444');
 storage.linkSession(id,'cs_test_parallel_123456789');
 storage.confirmPaid(id,'cs_test_parallel_123456789',10985,'eur','pi_test_parallel');
 const ticket=storage.getTickets(id)[0];
 const token=createTicketToken(ticket.id,secret);
 const results=await Promise.all([
   Promise.resolve().then(()=>storage.scanTicket(token,'2026-12-31',secret)),
   Promise.resolve().then(()=>storage.scanTicket(token,'2026-12-31',secret)),
 ]);
 assert.equal(results.filter(result=>result.code==='valid').length,1);
 assert.equal(results.filter(result=>result.code==='already_used').length,1);
 assert.ok(results.every(result=>result.firstScannedAt));
 assert.equal(results[0].firstScannedAt,results[1].firstScannedAt);
 const auditRows=storage.db.prepare('SELECT result_code FROM ticket_scan_audit WHERE ticket_id=? AND event_day=?').all(ticket.id,'2026-12-31');
 assert.deepEqual(auditRows.map(row=>row.result_code).sort(),['already_used','valid']);
 const found=searchParticipants('Nora','2026-12-31');
 assert.equal(found.length,1);
 assert.equal(found[0].ticketRef,ticket.id);
 assert.equal(found[0].firstScannedAt,results[0].firstScannedAt);
 assert.equal(Object.hasOwn(found[0],'email'),false);
 const byReference=scanTicketByReference(ticket.id,'2027-01-01',secret);
 assert.equal(byReference.code,'valid');
 assert.equal(storage.scanTicketByReference('a79117bf-5619-4928-a2b2-00a949752e36','2027-01-01',secret).code,'unknown_ticket');
 const dashboard=getOrganizerDashboardStats('test');
 assert.equal(dashboard.environment,'test');
 assert.equal(dashboard.capacity,100);
 assert.ok(dashboard.ticketsGenerated>=5);
});test('nettoyage test',()=>{
 storage.db.close();rmSync(dir,{recursive:true,force:true});
});




