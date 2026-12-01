import test from 'node:test';
import assert from 'node:assert/strict';
import {PAID_RESERVATION_TARGET,assessCapacityProjection,assessReservationState,identifyPaidReservation,verifyPaidStripeEvidence} from '../lib/reconciliation.js';

const order={id:'e762e316-1111-4111-8111-111111111111',stripe_session_id:'cs_test_exampleCNOWm2',status:'pending',email_status:'pending',qty:1,total_cents:10985,payment_intent_id:null};
const session={id:order.stripe_session_id,status:'complete',payment_status:'paid',mode:'payment',amount_total:10985,currency:'eur',livemode:false,metadata:{orderId:order.id},client_reference_id:order.id,payment_intent:'pi_test_example4kNjws'};
const paymentIntent={id:session.payment_intent,status:'succeeded',amount:10985,amount_received:10985,currency:'eur',livemode:false};
const charges=[{id:'ch_test_example',status:'succeeded',paid:true,amount:10985,currency:'eur',livemode:false,amount_refunded:0,refunded:false,disputed:false}];

test('paid reservation is identified only by both fixed local references',()=>{
  assert.equal(identifyPaidReservation([order])?.id,order.id);
  assert.equal(identifyPaidReservation([order,{...order,id:'e762e316-2222-4222-8222-222222222222'}]),null);
  assert.equal(identifyPaidReservation([{...order,stripe_session_id:'cs_test_other'}]),null);
});

test('pending reservation with no tickets or deliveries is reconcilable once',()=>{
  assert.deepEqual(assessReservationState({order,ticketCount:0,recipientDeliveryCount:0}),{action:'reconcile',reason:'pending_without_tickets'});
  assert.equal(assessReservationState({order,ticketCount:1,recipientDeliveryCount:0}).action,'stop');
  assert.equal(assessReservationState({order,ticketCount:0,recipientDeliveryCount:1}).action,'stop');
  assert.equal(assessReservationState({order:{...order,status:'cancelled'},ticketCount:0}).action,'stop');
});

test('Stripe evidence requires paid test Checkout, matching succeeded intent and clean charge/refunds',()=>{
  const evidence={order,session,paymentIntent,charges,refunds:[]};
  assert.equal(verifyPaidStripeEvidence(evidence).ok,true);
  assert.equal(verifyPaidStripeEvidence({...evidence,session:{...session,livemode:true}}).ok,false);
  assert.equal(verifyPaidStripeEvidence({...evidence,paymentIntent:{...paymentIntent,amount_received:1}}).ok,false);
  assert.equal(verifyPaidStripeEvidence({...evidence,refunds:[{id:'re_test'}]}).ok,false);
  assert.equal(verifyPaidStripeEvidence({...evidence,order:{...order,payment_intent_id:'pi_test_wrong'}}).checks.localPaymentIntentMatches,false);
});

test('capacity projection preserves the ten-place sandbox limit',()=>{
  assert.deepEqual(assessCapacityProjection({capacity:10,occupiedWithoutTarget:0,quantity:1}),{capacity:10,occupiedWithoutTarget:0,quantity:1,projected:1,withinCapacity:true});
  assert.equal(assessCapacityProjection({capacity:10,occupiedWithoutTarget:10,quantity:1}).withinCapacity,false);
  assert.equal(PAID_RESERVATION_TARGET.amountCents,10985);
});
