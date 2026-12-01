export const PAID_RESERVATION_TARGET=Object.freeze({
  orderPrefix:'e762e316',
  sessionSuffix:'CNOWm2',
  paymentIntentSuffix:'4kNjws',
  amountCents:10985,
  currency:'eur',
  capacity:10,
});

export function identifyPaidReservation(rows,target=PAID_RESERVATION_TARGET){
  const matches=rows.filter(row=>typeof row.id==='string'&&row.id.startsWith(target.orderPrefix)
    &&typeof row.stripe_session_id==='string'&&row.stripe_session_id.endsWith(target.sessionSuffix));
  return matches.length===1?matches[0]:null;
}

export function assessReservationState({order,ticketCount,recipientDeliveryCount=0},target=PAID_RESERVATION_TARGET){
  if(!order)return {action:'stop',reason:'reservation_missing'};
  if(!order.id?.startsWith(target.orderPrefix)||!order.stripe_session_id?.endsWith(target.sessionSuffix))
    return {action:'stop',reason:'target_mismatch'};
  if(order.qty!==1||order.total_cents!==target.amountCents)
    return {action:'stop',reason:'local_amount_or_quantity_mismatch'};
  if(order.status==='pending'){
    if(ticketCount!==0||recipientDeliveryCount!==0||order.email_status!=='pending')
      return {action:'stop',reason:'pending_order_has_delivery_state'};
    return {action:'reconcile',reason:'pending_without_tickets'};
  }
  if(order.status==='paid'){
    if(ticketCount!==order.qty)return {action:'stop',reason:'paid_ticket_count_mismatch'};
    if(order.email_status==='sent')return {action:'noop',reason:'already_reconciled_and_sent'};
    if(order.email_status==='sending')return {action:'noop',reason:'delivery_already_in_progress'};
    if(['pending','failed'].includes(order.email_status))return {action:'deliver_only',reason:'paid_tickets_need_mailtrap_delivery'};
  }
  return {action:'stop',reason:'reservation_status_not_reconcilable'};
}

function paymentIntentId(session){
  return typeof session?.payment_intent==='string'?session.payment_intent:session?.payment_intent?.id||null;
}

export function verifyPaidStripeEvidence({order,session,paymentIntent,charges,refunds,chargeListComplete=true,refundListComplete=true},target=PAID_RESERVATION_TARGET){
  const linkedIntentId=paymentIntentId(session);
  const successfulCharges=Array.isArray(charges)?charges.filter(charge=>charge.status==='succeeded'&&charge.paid===true
    &&charge.amount===target.amountCents&&charge.currency===target.currency&&charge.livemode===false):[];
  const checks={
    localOrderMatchesTarget:typeof order?.id==='string'&&order.id.startsWith(target.orderPrefix),
    checkoutSessionMatchesOrder:session?.id===order?.stripe_session_id&&session?.id?.endsWith(target.sessionSuffix),
    checkoutComplete:session?.status==='complete',
    checkoutPaid:session?.payment_status==='paid',
    checkoutPaymentMode:session?.mode==='payment',
    checkoutAmount:session?.amount_total===target.amountCents,
    checkoutCurrency:session?.currency===target.currency,
    checkoutTestMode:session?.livemode===false,
    metadataOrderMatches:session?.metadata?.orderId===order?.id,
    clientReferenceMatches:session?.client_reference_id===order?.id,
    paymentIntentLinked:typeof linkedIntentId==='string'&&linkedIntentId===paymentIntent?.id
      &&linkedIntentId.endsWith(target.paymentIntentSuffix),
    localPaymentIntentMatches:!order?.payment_intent_id||order.payment_intent_id===linkedIntentId,
    paymentIntentSucceeded:paymentIntent?.status==='succeeded',
    paymentIntentAmount:paymentIntent?.amount===target.amountCents&&paymentIntent?.amount_received===target.amountCents,
    paymentIntentCurrency:paymentIntent?.currency===target.currency,
    paymentIntentTestMode:paymentIntent?.livemode===false,
    successfulChargePresent:successfulCharges.length===1,
    chargesHaveNoRefundOrDispute:Array.isArray(charges)&&charges.length>0&&charges.every(charge=>
      charge.amount_refunded===0&&charge.refunded===false&&charge.disputed===false),
    refundsAbsent:Array.isArray(refunds)&&refunds.length===0,
    refundListComplete:refundListComplete===true,
    chargeListComplete:chargeListComplete===true,
  };
  return {ok:Object.values(checks).every(Boolean),checks};
}

export function assessCapacityProjection({capacity,occupiedWithoutTarget,quantity}){
  const projected=occupiedWithoutTarget+quantity;
  return {capacity,occupiedWithoutTarget,quantity,projected,withinCapacity:Number.isSafeInteger(capacity)
    &&Number.isSafeInteger(occupiedWithoutTarget)&&Number.isSafeInteger(quantity)&&projected<=capacity};
}
