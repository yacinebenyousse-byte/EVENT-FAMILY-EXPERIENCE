import dotenv from 'dotenv';
import Stripe from 'stripe';
import {DatabaseSync} from 'node:sqlite';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {isLocalStripeSandboxAllowed,isTicketSecretReady} from '../lib/payment-mode.js';
import {isValidEmail} from '../lib/core.js';
import {PAID_RESERVATION_TARGET,assessCapacityProjection,assessReservationState,identifyPaidReservation,verifyPaidStripeEvidence} from '../lib/reconciliation.js';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
dotenv.config({path:path.join(root,'.env'),quiet:true});

function parseArgs(argv){
  let mode=null,confirmation=null;
  for(let i=0;i<argv.length;i++){
    if(argv[i]==='--dry-run'){if(mode&&mode!=='dry-run')throw new Error('conflicting_modes');mode='dry-run';}
    else if(argv[i]==='--execute'){if(mode&&mode!=='execute')throw new Error('conflicting_modes');mode='execute';}
    else if(argv[i]==='--confirm-order-prefix'){confirmation=argv[++i]||null;}
    else throw new Error('unknown_argument');
  }
  mode??='dry-run';
  if(mode==='execute'&&confirmation!==PAID_RESERVATION_TARGET.orderPrefix)throw new Error('explicit_target_confirmation_required');
  if(mode==='dry-run'&&confirmation!==null)throw new Error('confirmation_not_valid_in_dry_run');
  return {mode};
}

function localConfiguration(){
  const env=process.env;
  const expectedDb=path.resolve(root,'data','billetterie-test.sqlite');
  const configuredDb=path.resolve(root,env.DB_PATH||'data/billetterie-test.sqlite');
  let localUrl=false,localUrlPort=false;
  try{const url=new URL(env.PUBLIC_URL||'');localUrl=url.protocol==='http:'&&['localhost','127.0.0.1'].includes(url.hostname);localUrlPort=!url.port||url.port===(env.PORT||'3000');}catch{}
  const safeValue=(value,minimum,placeholders=[])=>typeof value==='string'&&value.trim().length>=minimum&&!placeholders.some(valuePart=>value.toLowerCase().includes(valuePart));
  const credentialPlaceholders=['remplacer','change_me','changeme','placeholder'];
  const mailtrapOnly=env.SMTP_TEST_MODE==='true'&&env.SMTP_HOST?.trim().toLowerCase()==='sandbox.smtp.mailtrap.io'&&Boolean(env.SMTP_TEST_RECIPIENT);
  const salesDisabled=env.ENABLE_PAYMENTS==='false'&&env.VENUE_CONFIRMED==='false'&&env.LEGAL_READY==='false';
  const checks={localSandbox:env.LOCAL_STRIPE_TEST_MODE==='true',nodeDevelopment:env.NODE_ENV==='development',stripeTestKeyFormat:/^sk_test_[A-Za-z0-9_]+$/.test(env.STRIPE_SECRET_KEY||''),webhookSecretPresent:/^whsec_[A-Za-z0-9_]+$/.test(env.STRIPE_WEBHOOK_SECRET||''),localUrl,localUrlPort,dedicatedTestDatabase:configuredDb===expectedDb,tenSeatSandbox:env.LOCAL_TEST_CAPACITY==='10',trustProxyDisabled:env.TRUST_PROXY!=='true',ticketSecretReady:isTicketSecretReady(env.TICKET_SECRET),adminPasswordReady:safeValue(env.ADMIN_PASSWORD,16,credentialPlaceholders),smtpCredentialsReady:safeValue(env.SMTP_USER,1,credentialPlaceholders)&&safeValue(env.SMTP_PASSWORD,1,credentialPlaceholders),smtpFromReady:safeValue(env.SMTP_FROM,1,['votre-domaine',...credentialPlaceholders]),testRecipientValid:isValidEmail(env.SMTP_TEST_RECIPIENT),paymentsDisabled:salesDisabled,mailtrapSandboxOnly:mailtrapOnly};
  checks.allSandboxGuards=isLocalStripeSandboxAllowed(env,10,root);
  const inspectionReady=Object.entries(checks).filter(([name])=>!['ticketSecretReady','allSandboxGuards'].includes(name)).every(([,ok])=>ok);
  return {ready:Object.values(checks).every(Boolean),inspectionReady,checks};
}

function readDatabase(){
  const dbPath=path.resolve(root,'data','billetterie-test.sqlite');
  const db=new DatabaseSync(dbPath,{readOnly:true});
  const rows=db.prepare('SELECT id,stripe_session_id,status,email_status,qty,total_cents,paid_at,payment_intent_id FROM orders WHERE id LIKE ?').all(`${PAID_RESERVATION_TARGET.orderPrefix}%`)
    .filter(row=>typeof row.stripe_session_id==='string'&&row.stripe_session_id.endsWith(PAID_RESERVATION_TARGET.sessionSuffix));
  if(rows.length!==1)return {db,order:null,matchCount:rows.length};
  const order=rows[0];
  const ticketCount=db.prepare('SELECT count(*) AS count FROM tickets WHERE order_id=?').get(order.id).count;
  const recipientDeliveryCount=db.prepare('SELECT count(*) AS count FROM recipient_deliveries WHERE order_id=?').get(order.id).count;
  const capacity=db.prepare('SELECT capacity FROM event_capacity WHERE id=1').get()?.capacity??null;
  const occupiedWithoutTarget=db.prepare("SELECT COALESCE(SUM(qty),0) AS occupied FROM orders WHERE id<>? AND (status IN ('paid','paid_review','refund_pending') OR (status='pending' AND hold_expires_at>unixepoch()))").get(order.id).occupied;
  const tables=db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(row=>row.name);
  let webhookRows=[];
  if(tables.includes('stripe_webhook_events')){
    const columns=db.prepare('PRAGMA table_info(stripe_webhook_events)').all().map(row=>row.name);
    if(columns.includes('checkout_session_id'))webhookRows=db.prepare("SELECT event_type,status FROM stripe_webhook_events WHERE checkout_session_id=? AND event_type='checkout.session.completed' ORDER BY received_at DESC").all(order.stripe_session_id);
  }
  return {db,order,matchCount:rows.length,ticketCount,recipientDeliveryCount,capacity,occupiedWithoutTarget,webhookJournalPresent:tables.includes('stripe_webhook_events'),webhookRows};
}

function paymentIntentId(session){return typeof session?.payment_intent==='string'?session.payment_intent:session?.payment_intent?.id||null;}

function verifyStripeObjects(order,{session,paymentIntent,chargePage,refundPage,provider}){
  const evidence=verifyPaidStripeEvidence({order,session,paymentIntent,charges:chargePage.data,refunds:refundPage.data,chargeListComplete:!chargePage.has_more,refundListComplete:!refundPage.has_more});
  return {session,paymentIntent,evidence,chargeCount:chargePage.data.length,refundCount:refundPage.data.length,chargeListComplete:!chargePage.has_more,refundListComplete:!refundPage.has_more,provider};
}

async function retrieveStripeEvidence(stripe,order){
  const session=await stripe.checkout.sessions.retrieve(order.stripe_session_id);
  const intentId=paymentIntentId(session);
  if(!intentId)throw new Error('stripe_payment_intent_missing');
  const paymentIntent=await stripe.paymentIntents.retrieve(intentId);
  const [chargePage,refundPage]=await Promise.all([
    stripe.charges.list({payment_intent:intentId,limit:100}),
    stripe.refunds.list({payment_intent:intentId,limit:100}),
  ]);
  return verifyStripeObjects(order,{session,paymentIntent,chargePage,refundPage,provider:'stripe-sdk'});
}

function printCheck(name,ok,detail=''){console.log(`${ok?'PASS':'FAIL'} | ${name}${detail?` | ${detail}`:''}`);}

async function reconcile(order){
  process.env.EFE_PAID_RECONCILIATION_COMMAND='true';
  const storage=await import('../lib/storage.js');
  const current=storage.getOrder(order.id);
  const currentTickets=storage.getTickets(order.id).length;
  const currentDeliveries=storage.getRecipientDeliveries(order.id).length;
  const state=assessReservationState({order:current,ticketCount:currentTickets,recipientDeliveryCount:currentDeliveries});
  if(state.action==='stop')throw new Error('reservation_changed_or_unsafe');
  if(state.action==='reconcile'){
    storage.confirmPaid(order.id,order.stripe_session_id,PAID_RESERVATION_TARGET.amountCents,PAID_RESERVATION_TARGET.currency,order.verifiedPaymentIntentId,{action:'manual_paid_reconciliation',details:{source:'stripe-sdk-read-only',mode:'test'}});
  }
  const confirmed=storage.getOrder(order.id);
  const tickets=storage.getTickets(order.id);
  if(confirmed.status==='paid_review')return {status:'paid_review',ticketCount:tickets.length,emailStatus:confirmed.email_status};
  if(confirmed.status!=='paid'||tickets.length!==confirmed.qty)throw new Error('ticket_creation_invariant_failed');
  if(confirmed.email_status==='sent'||confirmed.email_status==='sending')return {status:confirmed.status,ticketCount:tickets.length,emailStatus:confirmed.email_status};
  const {deliverOrder}=await import('../lib/tickets.js');
  await deliverOrder(order.id);
  const after=storage.getOrder(order.id);
  return {status:after.status,ticketCount:storage.getTickets(order.id).length,emailStatus:after.email_status};
}

async function main(){
  let args;
  try{args=parseArgs(process.argv.slice(2));}catch(error){console.error(`STOP | argument_check | ${error.message}`);process.exitCode=2;return;}
  console.log(`Mode: ${args.mode==='dry-run'?'SIMULATION (lecture seule)':'EXÉCUTION explicitement confirmée'}`);
  const config=localConfiguration();
  for(const [name,ok] of Object.entries(config.checks))printCheck(name,ok);
  printCheck('sales_disabled',config.checks.paymentsDisabled);
  if(!config.inspectionReady||(args.mode==='execute'&&!config.ready)){console.error('STOP | configuration_sandbox_incomplete | aucune mutation effectuée');process.exitCode=2;return;}

  let snapshot;
  try{snapshot=readDatabase();}catch(error){console.error(`STOP | sqlite_read_failed | ${error.code||error.name||'database_error'}`);process.exitCode=2;return;}
  try{
    printCheck('unique_target_reservation',snapshot.matchCount===1,`matching_rows=${snapshot.matchCount}`);
    if(!snapshot.order){process.exitCode=2;return;}
    const order=snapshot.order;
    printCheck('reservation_reference',order.id.startsWith(PAID_RESERVATION_TARGET.orderPrefix)&&order.stripe_session_id.endsWith(PAID_RESERVATION_TARGET.sessionSuffix),`order_prefix=${order.id.slice(0,8)} session_suffix=${order.stripe_session_id.slice(-6)}`);
    const state=assessReservationState({order,ticketCount:snapshot.ticketCount,recipientDeliveryCount:snapshot.recipientDeliveryCount});
    printCheck('reservation_pending',order.status==='pending',`status=${order.status}`);
    printCheck('local_amount_and_quantity',order.total_cents===PAID_RESERVATION_TARGET.amountCents&&order.qty===1,`amount=${order.total_cents} ${PAID_RESERVATION_TARGET.currency.toUpperCase()}_cents quantity=${order.qty}`);
    printCheck('no_existing_ticket',snapshot.ticketCount===0,`tickets=${snapshot.ticketCount}`);
    printCheck('no_existing_delivery',snapshot.recipientDeliveryCount===0&&order.email_status==='pending',`deliveries=${snapshot.recipientDeliveryCount} email_status=${order.email_status}`);
    printCheck('safe_reservation_state',state.action==='reconcile',`action=${state.action} reason=${state.reason}`);
    const capacity=assessCapacityProjection({capacity:snapshot.capacity,occupiedWithoutTarget:snapshot.occupiedWithoutTarget,quantity:order.qty});
    printCheck('ten_seat_capacity_preserved',snapshot.capacity===PAID_RESERVATION_TARGET.capacity,`capacity=${snapshot.capacity}`);
    printCheck('capacity_projection',capacity.withinCapacity,`occupied=${snapshot.occupiedWithoutTarget} projected=${capacity.projected}/${capacity.capacity}`);
    printCheck('webhook_journal_present',snapshot.webhookJournalPresent,snapshot.webhookJournalPresent?'local journal available':'no historical local webhook journal in this database');
    if(snapshot.webhookRows?.length)printCheck('completed_webhook_linked_to_session',true,'event recorded locally');
    else console.log('INFO | completed_webhook_linked_to_session | no historical event; manual reconciliation uses direct Stripe API evidence and does not synthesize a webhook.');

    const stripe=new Stripe(process.env.STRIPE_SECRET_KEY,{maxNetworkRetries:1,timeout:12000});
    let stripeResult;
    try{stripeResult=await retrieveStripeEvidence(stripe,order);}catch(error){
      console.error('FAIL | stripe_sdk_readonly | '+(error?.statusCode===401?'HTTP 401 authentication rejected':(error?.code||error?.type||error?.name||'stripe_error')));printCheck('eligible_for_reconciliation',false,'Stripe SDK read-only access is required');process.exitCode=2;return;
    }
    for(const [name,ok] of Object.entries(stripeResult.evidence.checks))printCheck('stripe_'+name,ok);
    if(stripeResult.provider==='stripe-cli-test-default'){
      console.log('WARN | stripe_sdk_readonly | authentication rejected'+(stripeResult.sdkAuthStatus?' HTTP '+stripeResult.sdkAuthStatus:'')+'; read-only test evidence verified through Stripe CLI.');
      printCheck('stripe_cli_readonly_fallback',true,'test-mode evidence retrieved');
    }else printCheck('stripe_sdk_readonly',true,'test-mode Checkout session retrieved');
    console.log(`Stripe summary: provider=${stripeResult.provider}; Checkout=${stripeResult.session.status}/${stripeResult.session.payment_status}; PaymentIntent=${stripeResult.paymentIntent.status}; amount=${stripeResult.session.amount_total} ${String(stripeResult.session.currency).toUpperCase()} cents; livemode=${stripeResult.session.livemode}; charge_candidates=${stripeResult.chargeCount}; refunds=${stripeResult.refundCount}`);
    const allChecks=Object.values(config.checks).every(Boolean)&&state.action==='reconcile'&&capacity.withinCapacity&&snapshot.capacity===10&&Object.values(stripeResult.evidence.checks).every(Boolean);
    printCheck('eligible_for_reconciliation',allChecks);
    if(!allChecks){console.error('STOP | checks_not_all_satisfied | aucune mutation effectuée');process.exitCode=2;return;}
    if(args.mode==='dry-run'){
      console.log('DRY-RUN: SQLite inchangée; aucun billet/PDF/QR créé; aucun e-mail envoyé; aucun paiement créé.');
      console.log('Aucune réconciliation réelle lancée. La commande attend une validation humaine explicite.');
      return;
    }
    snapshot.db.close();
    const freshStripe=await retrieveStripeEvidence(stripe,order);
    if(!Object.values(freshStripe.evidence.checks).every(Boolean))throw new Error('stripe_evidence_changed_before_execution');
    order.verifiedPaymentIntentId=freshStripe.paymentIntent.id;
    const result=await reconcile(order);
    console.log(`EXECUTION | status=${result.status} tickets=${result.ticketCount} email_status=${result.emailStatus}`);
    if(result.status==='paid_review'||result.status!=='paid'||result.ticketCount!==order.qty||result.emailStatus!=='sent')process.exitCode=3;
  }finally{try{snapshot.db.close();}catch{}}
}

main().catch(error=>{console.error(`STOP | unexpected_error | ${error.code||error.type||error.name||'command_error'}`);process.exitCode=2;});
