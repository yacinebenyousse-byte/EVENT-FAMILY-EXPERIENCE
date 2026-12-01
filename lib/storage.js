import {DatabaseSync} from 'node:sqlite';
import {mkdirSync} from 'node:fs';
import {dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import crypto from 'node:crypto';
import {EVENT,createTicketToken,parseTicketToken,parseTicketTokenDetails} from './core.js';
const localTestRequested=process.env.LOCAL_STRIPE_TEST_MODE==='true';
const projectRoot=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const productionDbPath=resolve(projectRoot,'data','billetterie.sqlite');
const localTestDbPath=resolve(projectRoot,'data','billetterie-test.sqlite');
const requestedDbPath=process.env.DB_PATH?resolve(projectRoot,process.env.DB_PATH):null;
const dbPath=localTestRequested?localTestDbPath:(requestedDbPath||productionDbPath);
mkdirSync(dirname(dbPath),{recursive:true});
export const db=new DatabaseSync(dbPath);
db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;
CREATE TABLE IF NOT EXISTS orders(
 id TEXT PRIMARY KEY,email TEXT NOT NULL,buyer_first_name TEXT NOT NULL DEFAULT '',buyer_last_name TEXT NOT NULL DEFAULT '',participants_json TEXT NOT NULL,qty INTEGER NOT NULL,total_cents INTEGER NOT NULL,
 stripe_session_id TEXT UNIQUE,status TEXT NOT NULL DEFAULT 'pending',email_status TEXT NOT NULL DEFAULT 'pending',
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,paid_at TEXT,last_email_error TEXT,hold_expires_at INTEGER,payment_intent_id TEXT,refund_origin_status TEXT);
CREATE TABLE IF NOT EXISTS tickets(
 id TEXT PRIMARY KEY,order_id TEXT NOT NULL REFERENCES orders(id),first_name TEXT NOT NULL,last_name TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS checkins(
 ticket_id TEXT NOT NULL REFERENCES tickets(id),event_day TEXT NOT NULL,scanned_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(ticket_id,event_day));
CREATE INDEX IF NOT EXISTS tickets_order_id ON tickets(order_id);
CREATE TABLE IF NOT EXISTS recipient_deliveries(order_id TEXT NOT NULL REFERENCES orders(id),email TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'pending',sent_at TEXT,PRIMARY KEY(order_id,email));`);

// Migrations non destructives des bases de la première version.
for(const [table,col,definition] of [['orders','marketing_opt_in','INTEGER NOT NULL DEFAULT 0'],['orders','access_hash','TEXT'],['orders','checkout_key','TEXT'],['orders','marketing_opt_in_at','TEXT'],['orders','buyer_first_name',"TEXT NOT NULL DEFAULT ''"],['orders','buyer_last_name',"TEXT NOT NULL DEFAULT ''"],['orders','hold_expires_at','INTEGER'],['orders','payment_intent_id','TEXT'],['orders','refund_origin_status','TEXT'],['orders','refunded_at','TEXT'],['orders','refunded_total_cents','INTEGER NOT NULL DEFAULT 0'],['tickets','email','TEXT']]){
  if(!db.prepare(`PRAGMA table_info(${table})`).all().some(x=>x.name===col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${definition}`);
}
db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS orders_checkout_key_idx ON orders(checkout_key);
CREATE TABLE IF NOT EXISTS event_capacity(id INTEGER PRIMARY KEY CHECK(id=1),capacity INTEGER,updated_at TEXT);
CREATE TABLE IF NOT EXISTS admin_audit(id INTEGER PRIMARY KEY AUTOINCREMENT,action TEXT NOT NULL,reference TEXT,details_json TEXT,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS stripe_webhook_events(
 event_id TEXT PRIMARY KEY,event_type TEXT NOT NULL,checkout_session_id TEXT,
 status TEXT NOT NULL CHECK(status IN ('received','processed','ignored','failed')),
 error_code TEXT,received_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,finished_at TEXT
);
CREATE INDEX IF NOT EXISTS stripe_webhook_events_received_idx ON stripe_webhook_events(received_at);`);
db.exec(`CREATE TABLE IF NOT EXISTS ticket_scan_audit(id INTEGER PRIMARY KEY AUTOINCREMENT,ticket_id TEXT,event_day TEXT NOT NULL,result_code TEXT NOT NULL,source TEXT NOT NULL CHECK(source IN ('qr','reference')),scanned_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP); CREATE INDEX IF NOT EXISTS ticket_scan_audit_ticket_idx ON ticket_scan_audit(ticket_id,scanned_at);`);
if(!db.prepare('PRAGMA table_info(stripe_webhook_events)').all().some(x=>x.name==='checkout_session_id'))db.exec('ALTER TABLE stripe_webhook_events ADD COLUMN checkout_session_id TEXT');
db.exec('CREATE INDEX IF NOT EXISTS stripe_webhook_events_session_idx ON stripe_webhook_events(checkout_session_id)');
const initialCapacity=localTestRequested?10:(/^[1-9][0-9]{0,6}$/.test(process.env.EVENT_CAPACITY||'')&&Number(process.env.EVENT_CAPACITY)<=1000000?Number(process.env.EVENT_CAPACITY):null);
db.prepare('INSERT OR IGNORE INTO event_capacity(id,capacity) VALUES(1,?)').run(initialCapacity);
if(localTestRequested&&process.env.EFE_PAID_RECONCILIATION_COMMAND!=='true')db.prepare('UPDATE event_capacity SET capacity=10,updated_at=CURRENT_TIMESTAMP WHERE id=1').run();
if(process.env.EFE_PAID_RECONCILIATION_COMMAND!=='true')db.prepare("UPDATE orders SET hold_expires_at=unixepoch()+1800 WHERE status='pending' AND hold_expires_at IS NULL").run();

function multiEventMode(){return process.env.EFE_MULTI_EVENT_ENABLED==='true'&&Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='event_reservations'").get());}
function legacyCapacityScope(){return multiEventMode()?" AND NOT EXISTS (SELECT 1 FROM event_reservations er WHERE er.order_id=orders.id)":'';}
export function getEventCapacity(){return db.prepare('SELECT capacity FROM event_capacity WHERE id=1').get()?.capacity??null;}
export function getCapacityStats(){
  const scope=legacyCapacityScope();
  const paid=db.prepare("SELECT COALESCE(SUM(qty),0) AS count FROM orders WHERE status='paid'"+scope).get().count;
  const review=db.prepare("SELECT COALESCE(SUM(qty),0) AS count FROM orders WHERE status IN ('paid_review','refund_pending')"+scope).get().count;
  const held=db.prepare("SELECT COALESCE(SUM(qty),0) AS count FROM orders WHERE status='pending' AND hold_expires_at>unixepoch()"+scope).get().count;
  const capacity=getEventCapacity();
  return {capacity,soldTickets:paid,reviewTickets:review,reservedTickets:held,availableTickets:capacity===null?null:Math.max(0,capacity-paid-review-held)};
}
export function setEventCapacity(capacity){
  if(localTestRequested&&capacity!==10)throw new Error('Le sandbox local est limité à 10 places.');
  if(!Number.isSafeInteger(capacity)||capacity<1||capacity>1000000)throw new Error('La capacité doit être un entier positif inférieur ou égal à 1 000 000.');
  db.exec('BEGIN IMMEDIATE');
  try{const stats=getCapacityStats();if(capacity<stats.soldTickets+stats.reviewTickets+stats.reservedTickets)throw new Error('La capacité ne peut pas être inférieure aux billets vendus et réservés.');
    db.prepare('UPDATE event_capacity SET capacity=?,updated_at=CURRENT_TIMESTAMP WHERE id=1').run(capacity);
    recordAudit('capacity_updated',null,{capacity});db.exec('COMMIT');return getCapacityStats();
  }catch(e){db.exec('ROLLBACK');throw e;}
}
export function recordAudit(action,reference=null,details={}){
  db.prepare('INSERT INTO admin_audit(action,reference,details_json) VALUES(?,?,?)').run(String(action).slice(0,80),reference?String(reference).slice(0,120):null,JSON.stringify(details).slice(0,1000));
}
export function beginWebhookEvent(eventId,eventType,checkoutSessionId=null){
  if(typeof eventId!=='string'||!/^evt_[A-Za-z0-9_]{8,128}$/.test(eventId))throw new Error('Identifiant webhook invalide.');
  if(typeof eventType!=='string'||! /^[a-z][a-z0-9_.]{2,119}$/.test(eventType))throw new Error('Type webhook invalide.');
  if(checkoutSessionId!==null&&(typeof checkoutSessionId!=='string'||!/^cs_(test|live)_[A-Za-z0-9_]{8,128}$/.test(checkoutSessionId)))throw new Error('Session Checkout invalide.');
  return db.prepare("INSERT INTO stripe_webhook_events(event_id,event_type,checkout_session_id,status) VALUES(?,?,?,'received') ON CONFLICT(event_id) DO NOTHING").run(eventId,eventType,checkoutSessionId).changes===1;
}
export function finishWebhookEvent(eventId,status,errorCode=null){
  if(!['processed','ignored','failed'].includes(status))throw new Error('Statut webhook invalide.');
  const code=typeof errorCode==='string'&&/^[A-Za-z0-9_.-]{1,80}$/.test(errorCode)?errorCode:null;
  return db.prepare('UPDATE stripe_webhook_events SET status=?,error_code=?,finished_at=CURRENT_TIMESTAMP WHERE event_id=?').run(status,code,eventId).changes===1;
}
export function insertOrder(booking,checkoutKey=null,capacity=getEventCapacity()){
  if(checkoutKey!==null&&!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(checkoutKey))throw new Error('Clé de réservation invalide.');
  if(!Number.isSafeInteger(capacity)||capacity<1)throw new Error('La capacité de la billetterie doit être configurée par l’organisateur.');
  const id=crypto.randomUUID(),participantsJson=JSON.stringify(booking.participants);
  db.exec('BEGIN IMMEDIATE');
  try{
    if(checkoutKey){
      const existing=db.prepare('SELECT * FROM orders WHERE checkout_key=?').get(checkoutKey);
      if(existing){
        if(existing.email!==booking.email||existing.buyer_first_name!==(booking.firstName||'')||existing.buyer_last_name!==(booking.lastName||'')||existing.participants_json!==participantsJson||existing.qty!==booking.qty||existing.total_cents!==booking.totalCents||existing.marketing_opt_in!==(booking.marketingOptIn?1:0))throw new Error('Cette clé de réservation est déjà associée à d’autres informations.');
        db.exec('COMMIT');return existing.id;
      }
    }
    const occupied=db.prepare("SELECT COALESCE(SUM(qty),0) AS count FROM orders WHERE (status IN ('paid','paid_review','refund_pending') OR (status='pending' AND hold_expires_at>unixepoch()))"+legacyCapacityScope()).get().count;
    if(occupied+booking.qty>capacity)throw new Error('Il ne reste pas assez de billets disponibles pour cette réservation.');
    db.prepare("INSERT INTO orders(id,email,buyer_first_name,buyer_last_name,participants_json,qty,total_cents,marketing_opt_in,marketing_opt_in_at,checkout_key,hold_expires_at) VALUES (?,?,?,?,?,?,?,?,CASE WHEN ?=1 THEN CURRENT_TIMESTAMP ELSE NULL END,?,unixepoch()+1800)")
      .run(id,booking.email,booking.firstName||'',booking.lastName||'',participantsJson,booking.qty,booking.totalCents,booking.marketingOptIn?1:0,booking.marketingOptIn?1:0,checkoutKey);
    db.exec('COMMIT');return id;
  }catch(e){db.exec('ROLLBACK');throw e;}
}
export function setOrderAccess(orderId,token){
  const hash=crypto.createHash('sha256').update(token).digest('hex');
  db.prepare("UPDATE orders SET access_hash=? WHERE id=? AND status='pending'").run(hash,orderId);
}
export function hasOrderAccess(order,token){
  if(!order?.access_hash||typeof token!=='string'||token.length>150)return false;
  const given=crypto.createHash('sha256').update(token).digest('hex');
  return crypto.timingSafeEqual(Buffer.from(given),Buffer.from(order.access_hash));
}
export function linkSession(orderId,sessionId){
  return db.prepare('UPDATE orders SET stripe_session_id=? WHERE id=? AND stripe_session_id IS NULL AND status=?').run(sessionId,orderId,'pending').changes===1;
}
export function updateUnpaidOrderStatus(orderId,sessionId,status){
  if(!['expired','failed'].includes(status))throw new Error('Statut de commande invalide.');
  return db.prepare("UPDATE orders SET status=? WHERE id=? AND stripe_session_id=? AND status='pending'").run(status,orderId,sessionId).changes===1;
}
export function getOrderBySession(sessionId){return db.prepare('SELECT * FROM orders WHERE stripe_session_id=?').get(sessionId);}
export function getOrderByPaymentIntent(paymentIntentId){return db.prepare('SELECT * FROM orders WHERE payment_intent_id=?').get(paymentIntentId);}
export function markPaymentIntentFailed(orderId,paymentIntentId){if(typeof orderId!=='string'||typeof paymentIntentId!=='string'||!/^pi_[A-Za-z0-9_]{8,128}$/.test(paymentIntentId))return false;return db.prepare("UPDATE orders SET status='failed',payment_intent_id=? WHERE id=? AND stripe_session_id IS NOT NULL AND status='pending'").run(paymentIntentId,orderId).changes===1;}
export function getOrder(id){return db.prepare('SELECT * FROM orders WHERE id=?').get(id);}
export function confirmPaid(orderId,sessionId,amount,currency,paymentIntentId=null,audit=null){
  const manualAudit=audit?.action==='manual_paid_reconciliation'?audit:null;
  db.exec('BEGIN IMMEDIATE');
  try{
    const order=getOrder(orderId);
    if(!order||order.stripe_session_id!==sessionId||order.total_cents!==amount||currency!==EVENT.currency)throw new Error('?chec de la v?rification du paiement.');
    if(order.status==='paid'){db.exec('COMMIT');return order;}
    if(['refunded','refund_pending','cancelled'].includes(order.status))throw new Error('Commande annul?e ou rembours?e.');
    const linked=multiEventMode()?db.prepare('SELECT event_id FROM event_reservations WHERE order_id=?').get(orderId):null;
    const capacity=linked?(db.prepare('SELECT capacity FROM events WHERE id=?').get(linked.event_id)?.capacity??null):getEventCapacity();
    const occupied=linked?db.prepare("SELECT COALESCE(SUM(o.qty),0) AS count FROM orders o JOIN event_reservations r ON r.order_id=o.id WHERE r.event_id=? AND o.id<>? AND (o.status IN ('paid','paid_review','refund_pending') OR (o.status='pending' AND o.hold_expires_at>unixepoch()))").get(linked.event_id,orderId).count:db.prepare("SELECT COALESCE(SUM(qty),0) AS count FROM orders WHERE id<>? AND (status IN ('paid','paid_review','refund_pending') OR (status='pending' AND hold_expires_at>unixepoch()))"+legacyCapacityScope()).get(orderId).count;
    if(linked&&capacity===null||capacity!==null&&occupied+order.qty>capacity){
      db.prepare("UPDATE orders SET status='paid_review',paid_at=CURRENT_TIMESTAMP,payment_intent_id=? WHERE id=?").run(paymentIntentId,orderId);
      recordAudit('payment_capacity_review',orderId,{amount,currency});
      if(manualAudit)recordAudit(manualAudit.action,orderId,{...manualAudit.details,amount,currency,outcome:'capacity_review'});
      db.exec('COMMIT');return getOrder(orderId);
    }
    db.prepare("UPDATE orders SET status='paid',paid_at=CURRENT_TIMESTAMP,payment_intent_id=? WHERE id=?").run(paymentIntentId,orderId);
    const insert=db.prepare('INSERT INTO tickets(id,order_id,first_name,last_name,email) VALUES(?,?,?,?,?)');
    for(const p of JSON.parse(order.participants_json))insert.run(crypto.randomUUID(),orderId,p.firstName,p.lastName,p.email||order.email);
    if(manualAudit)recordAudit(manualAudit.action,orderId,{...manualAudit.details,amount,currency,ticketsCreated:order.qty});
    db.exec('COMMIT');return getOrder(orderId);
  }catch(e){db.exec('ROLLBACK');throw e;}
}
export function markOrderRefundPending(orderId){
  const changed=db.prepare("UPDATE orders SET refund_origin_status=status,status='refund_pending' WHERE id=? AND status IN ('paid','paid_review')").run(orderId).changes;
  if(changed)recordAudit('refund_requested',orderId);return changed===1;
}
export function restorePaidAfterRefundFailure(orderId){return db.prepare("UPDATE orders SET status=COALESCE(refund_origin_status,'paid'),refund_origin_status=NULL WHERE id=? AND status='refund_pending'").run(orderId).changes===1;}
export function markOrderRefundedByPaymentIntent(paymentIntentId,amountCents=null){
  if(typeof paymentIntentId!=='string'||!paymentIntentId)return 0;
  const amount=Number.isSafeInteger(amountCents)&&amountCents>=0?amountCents:null;
  const result=db.prepare("UPDATE orders SET status='refunded',refunded_at=CURRENT_TIMESTAMP,refunded_total_cents=COALESCE(?,refunded_total_cents,total_cents),refund_origin_status=NULL WHERE payment_intent_id=? AND status IN ('paid','paid_review','refund_pending')").run(amount,paymentIntentId);
  if(result.changes)recordAudit('refund_confirmed',paymentIntentId,{orders:result.changes,amountKnown:amount!==null});return result.changes;
}
export function cancelUnpaidOrder(orderId){
  return db.prepare("UPDATE orders SET status='cancelled' WHERE id=? AND status IN ('pending','expired','failed')").run(orderId).changes===1;
}
export function getTickets(orderId){return db.prepare('SELECT * FROM tickets WHERE order_id=? ORDER BY rowid').all(orderId);}
export function getRecipientDeliveries(orderId){return db.prepare('SELECT * FROM recipient_deliveries WHERE order_id=?').all(orderId);}
export function wasRecipientSent(orderId,email){return Boolean(db.prepare("SELECT 1 FROM recipient_deliveries WHERE order_id=? AND email=? AND status='sent'").get(orderId,email));}
export function markRecipientSent(orderId,email){db.prepare("INSERT INTO recipient_deliveries(order_id,email,status,sent_at) VALUES(?,?,'sent',CURRENT_TIMESTAMP) ON CONFLICT(order_id,email) DO UPDATE SET status='sent',sent_at=CURRENT_TIMESTAMP").run(orderId,email);}
export function claimMail(orderId){
  return db.prepare("UPDATE orders SET email_status='sending' WHERE id=? AND status='paid' AND email_status IN ('pending','failed')").run(orderId).changes===1;
}
export function finishMail(orderId,ok,error=''){
  db.prepare('UPDATE orders SET email_status=?,last_email_error=? WHERE id=?').run(ok?'sent':'failed',ok?null:String(error).slice(0,500),orderId);
}
export function getRecentOrders(search=''){
  const term=typeof search==='string'?search.trim().slice(0,100):'',like='%'+term+'%';
  const eventScope=multiEventMode()?" AND NOT EXISTS (SELECT 1 FROM event_reservations er WHERE er.order_id=orders.id)":'';
  return db.prepare("SELECT id,email,buyer_first_name,buyer_last_name,participants_json,qty,total_cents,stripe_session_id,status,email_status,marketing_opt_in,marketing_opt_in_at,created_at,paid_at,payment_intent_id FROM orders WHERE (?='' OR id LIKE ? OR email LIKE ? OR stripe_session_id LIKE ? OR payment_intent_id LIKE ? OR buyer_first_name LIKE ? OR buyer_last_name LIKE ? OR participants_json LIKE ?)"+eventScope+" ORDER BY created_at DESC LIMIT 100").all(term,like,like,like,like,like,like,like).map(order=>{
    let participants=[];try{participants=JSON.parse(order.participants_json);}catch{}
    const issued=db.prepare("SELECT t.id,t.first_name,t.last_name,t.email,(SELECT GROUP_CONCAT(event_day, ', ') FROM checkins WHERE ticket_id=t.id) AS checkin_days FROM tickets t WHERE t.order_id=? ORDER BY t.rowid").all(order.id);
    const ticketStatus=order.status==='paid'?'Billet valide':order.status==='refund_pending'?'Remboursement en cours':order.status==='refunded'||order.status==='cancelled'?'Révoqué':order.status==='paid_review'?'Paiement à examiner':'Non émis';
    const enriched=participants.map((p,index)=>({...p,ticketId:issued[index]?.id||null,ticketStatus:issued[index]?ticketStatus:(order.status==='paid_review'?'Non émis — paiement à examiner':'Non émis'),checkinDays:issued[index]?.checkin_days||''}));
    const {participants_json,...publicOrder}=order;return {...publicOrder,participants:enriched};
  });
}
export function getOrganizerDashboardStats(environment=process.env.LOCAL_STRIPE_TEST_MODE==='true'?'test':process.env.NODE_ENV==='production'?'production':'development'){
  const scope=legacyCapacityScope();
  const totals=db.prepare("SELECT COUNT(*) AS totalReservations,COALESCE(SUM(CASE WHEN status NOT IN ('cancelled','expired','failed','refunded') THEN qty ELSE 0 END),0) AS registeredParticipants,COALESCE(SUM(CASE WHEN status IN ('paid','paid_review','refund_pending') THEN total_cents ELSE 0 END),0) AS confirmedRevenueCents,COALESCE(SUM(CASE WHEN status='pending' AND hold_expires_at>unixepoch() THEN 1 ELSE 0 END),0) AS pendingReservations,COALESCE(SUM(CASE WHEN status='failed' THEN 1 ELSE 0 END),0) AS failedPayments FROM orders WHERE 1=1"+scope).get();
  const eventFilter=multiEventMode()?" AND NOT EXISTS (SELECT 1 FROM event_reservations er WHERE er.order_id=o.id)":'';
  const ticketsGenerated=db.prepare('SELECT COUNT(*) AS count FROM tickets t JOIN orders o ON o.id=t.order_id WHERE 1=1'+eventFilter).get().count;
  const participantsExpected=db.prepare("SELECT COUNT(*) AS count FROM tickets t JOIN orders o ON o.id=t.order_id WHERE o.status='paid'"+eventFilter).get().count;
  const ticketsUsed=db.prepare('SELECT COUNT(DISTINCT c.ticket_id) AS count FROM checkins c JOIN tickets t ON t.id=c.ticket_id JOIN orders o ON o.id=t.order_id WHERE 1=1'+(multiEventMode()?" AND NOT EXISTS (SELECT 1 FROM event_reservations er WHERE er.order_id=o.id)":'')).get().count;
  const capacity=getCapacityStats();
  return {
    environment,
    totalReservations:totals.totalReservations,
    registeredParticipants:totals.registeredParticipants,
    ticketsGenerated,
    ticketsUsed,
    participantsExpected,
    fillRatePercent:capacity.capacity===null?null:Math.min(100,Math.round(((capacity.capacity-capacity.availableTickets)/capacity.capacity)*100)),
    remainingPlaces:capacity.availableTickets,
    capacity:capacity.capacity,
    confirmedRevenueCents:totals.confirmedRevenueCents,
    pendingReservations:totals.pendingReservations,
    failedPayments:totals.failedPayments,
    reservationsInReview:capacity.reviewTickets,
  };
}export function getSalesStats(){
  const scope=legacyCapacityScope(),paid=db.prepare("SELECT COUNT(*) AS orders,COALESCE(SUM(qty),0) AS tickets,COALESCE(SUM(total_cents),0) AS amount FROM orders WHERE status IN ('paid','paid_review','refund_pending')"+scope).get();
  const pending=db.prepare("SELECT COUNT(*) AS orders FROM orders WHERE status='pending' AND hold_expires_at>unixepoch()"+scope).get();
  const used=db.prepare('SELECT COUNT(DISTINCT c.ticket_id) AS count FROM checkins c JOIN tickets t ON t.id=c.ticket_id JOIN orders o ON o.id=t.order_id WHERE 1=1'+(multiEventMode()?" AND NOT EXISTS (SELECT 1 FROM event_reservations er WHERE er.order_id=o.id)":'')).get().count;
  return {paidOrders:paid.orders,paidTickets:paid.tickets,amountPaidCents:paid.amount,pendingOrders:pending.orders,ticketsUsed:used,...getCapacityStats()};
}
export function getOrderExportRows(){
  const eventScope=multiEventMode()?" WHERE NOT EXISTS (SELECT 1 FROM event_reservations er WHERE er.order_id=orders.id)":'';
  const orders=db.prepare('SELECT id,email,buyer_first_name,buyer_last_name,participants_json,qty,total_cents,stripe_session_id,status,email_status,marketing_opt_in,marketing_opt_in_at,created_at,paid_at,payment_intent_id FROM orders'+eventScope+' ORDER BY created_at DESC').all();
  const tickets=db.prepare("SELECT id AS ticket_id,order_id,first_name,last_name,email AS participant_email,(SELECT GROUP_CONCAT(event_day, ', ') FROM checkins WHERE ticket_id=tickets.id) AS ticket_checkin_days FROM tickets ORDER BY rowid").all();
  const byOrder=new Map();for(const ticket of tickets){if(!byOrder.has(ticket.order_id))byOrder.set(ticket.order_id,[]);byOrder.get(ticket.order_id).push(ticket);}
  return orders.flatMap(order=>{
    let people=byOrder.get(order.id)||[];
    if(!people.length){try{people=JSON.parse(order.participants_json).map(person=>({ticket_id:'',first_name:person.firstName,last_name:person.lastName,participant_email:person.email||order.email,ticket_checkin_days:''}));}catch{people=[];}}
    if(!people.length)people=[{ticket_id:'',first_name:'',last_name:'',participant_email:'',ticket_checkin_days:''}];
    const ticketStatus=order.status==='paid'?'Billet valide':order.status==='refund_pending'?'Remboursement en cours':order.status==='refunded'||order.status==='cancelled'?'Révoqué':order.status==='paid_review'?'Paiement à examiner':'Non émis';
    return people.map(person=>({...order,participant_ticket_id:person.ticket_id,first_name:person.first_name,last_name:person.last_name,participant_email:person.participant_email,ticket_status:person.ticket_id?ticketStatus:(order.status==='paid_review'?'Non émis — paiement à examiner':'Non émis'),ticket_checkin_days:person.ticket_checkin_days||''}));
  });
}
function recordTicketScanAttempt(ticketId,day,resultCode,source){
 const safeDay=typeof day==='string'&&/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(day)?day:'invalid';
 db.prepare('INSERT INTO ticket_scan_audit(ticket_id,event_day,result_code,source) VALUES(?,?,?,?)').run(ticketId||null,safeDay,resultCode,source==='reference'?'reference':'qr');
}
function scanResult(code,message,day,extra={}){return {ok:code==='valid',code,message,day,...extra};}
function eventForOrder(orderId){
 if(!db.prepare('SELECT 1 FROM sqlite_master WHERE type=? AND name=?').get('table','event_reservations'))return null;
 return db.prepare('SELECT e.id,e.slug,e.start_date,e.end_date FROM event_reservations r JOIN events e ON e.id=r.event_id WHERE r.order_id=?').get(orderId)||null;
}
export function scanTicket(token,day,secret,source='qr'){
 const parsed=parseTicketTokenDetails(token,secret),ticketId=parsed?.ticketId;
 if(!ticketId){recordTicketScanAttempt(null,day,'invalid_signature',source);return scanResult('invalid_signature','QR code invalide ou signature incorrecte.',day);}
 const ticket=db.prepare('SELECT t.id,t.first_name,t.last_name,o.status,o.id AS order_id FROM tickets t JOIN orders o ON t.order_id=o.id WHERE t.id=?').get(ticketId);
 if(!ticket){recordTicketScanAttempt(null,day,'unknown_ticket',source);return scanResult('unknown_ticket','Billet inconnu.',day);}
 const event=eventForOrder(ticket.order_id),start=event?.start_date||EVENT.firstDay,end=event?.end_date||EVENT.lastDay;
 if(parsed.version===2&&(!event||event.slug!==parsed.eventSlug)||parsed.version===1&&event&&event.slug!=='the-red-carpet-experience'){recordTicketScanAttempt(ticket.id,day,'invalid_signature',source);return scanResult('invalid_signature','QR code invalide pour cet evenement.',day);}
 if(typeof day!=='string'||!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(day)||day<start||day>end){recordTicketScanAttempt(ticket.id,day,'invalid_day',source);return scanResult('invalid_day','Date hors de la periode de validite.',day);}
 if(ticket.status!=='paid'){recordTicketScanAttempt(ticket.id,day,'payment_not_confirmed',source);return scanResult('payment_not_confirmed','Billet non valable ou paiement non confirme.',day);}
 const result=db.prepare('INSERT OR IGNORE INTO checkins(ticket_id,event_day) VALUES(?,?)').run(ticketId,day),first=db.prepare('SELECT scanned_at FROM checkins WHERE ticket_id=? AND event_day=?').get(ticketId,day),count=db.prepare('SELECT COUNT(*) AS count FROM checkins WHERE ticket_id=?').get(ticketId).count;
 const code=result.changes===1?'valid':'already_used';recordTicketScanAttempt(ticket.id,day,code,source);
 return scanResult(code,result.changes===1?'Entree validee.':'Billet deja scanne ce jour.',day,{participant:ticket.first_name+' '+ticket.last_name,daysUsed:count,firstScannedAt:first?.scanned_at||null,orderRef:ticket.order_id.slice(0,8).toUpperCase(),ticketRef:ticket.id});
}
export function scanTicketByReference(reference,day,secret){
 if(typeof reference!=='string'||! /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(reference)){recordTicketScanAttempt(null,day,'invalid_reference','reference');return scanResult('invalid_reference','Reference de billet invalide.',day);}
 const ticket=db.prepare('SELECT id,order_id FROM tickets WHERE id=?').get(reference);if(!ticket){recordTicketScanAttempt(null,day,'unknown_ticket','reference');return scanResult('unknown_ticket','Billet inconnu.',day);}
 const event=eventForOrder(ticket.order_id);return scanTicket(createTicketToken(ticket.id,secret,event?.slug||null),day,secret,'reference');
}
export function searchParticipants(query,day=EVENT.firstDay){
  const term=typeof query==='string'?query.trim().slice(0,100):'';
  if(term.length<2)return [];
  const safeTerm=term.replace(/[%_\\]/g,'');
  if(safeTerm.length<2)return [];
  const pattern='%'+safeTerm+'%';
  return db.prepare("SELECT t.id AS ticketRef,t.first_name AS firstName,t.last_name AS lastName,o.id AS orderId,o.status AS orderStatus,(SELECT scanned_at FROM checkins WHERE ticket_id=t.id AND event_day=? LIMIT 1) AS firstScannedAt,(SELECT COUNT(*) FROM checkins WHERE ticket_id=t.id) AS daysUsed FROM tickets t JOIN orders o ON o.id=t.order_id WHERE t.id=? OR t.id LIKE ? OR (t.first_name||' '||t.last_name) LIKE ? OR t.first_name LIKE ? OR t.last_name LIKE ? ORDER BY t.rowid DESC LIMIT 25")
    .all(day,term,pattern,pattern,pattern,pattern)
    .map(row=>({...row,orderRef:row.orderId.slice(0,8).toUpperCase()}));
}

