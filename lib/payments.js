import {confirmPaid,updateUnpaidOrderStatus,markOrderRefundedByPaymentIntent,getOrderByPaymentIntent,markPaymentIntentFailed} from './storage.js';

export function verifyStripeEvent(webhooks,rawBody,signature,secret){
  if(!Buffer.isBuffer(rawBody))throw new Error('Corps brut du webhook manquant.');
  return webhooks.constructEvent(rawBody,signature,secret);
}

export function processStripeEvent(event){
  const session=event?.data?.object;
  if(event?.type==='checkout.session.completed'||event?.type==='checkout.session.async_payment_succeeded'){
    if(session?.payment_status!=='paid'||session?.mode!=='payment')return {orderId:null};
    const orderId=session.metadata?.orderId;
    if(typeof orderId!=='string')throw new Error('Référence de commande absente');
    confirmPaid(orderId,session.id,session.amount_total,session.currency,typeof session.payment_intent==='string'?session.payment_intent:session.payment_intent?.id||null);
    return {orderId};
  }
  if(event?.type==='payment_intent.payment_failed'){
    const orderId=session?.metadata?.orderId;
    if(typeof orderId==='string'&&typeof session?.id==='string'&&markPaymentIntentFailed(orderId,session.id))return {orderId};
    return {orderId:null};
  }
  if(event?.type==='charge.refunded'||(event?.type==='refund.updated'&&session?.status==='succeeded')){
    const paymentIntent=typeof session?.payment_intent==='string'?session.payment_intent:session?.payment_intent?.id;
    const amount=event?.type==='charge.refunded'&&Number.isSafeInteger(session?.amount_refunded)?session.amount_refunded:null;
    markOrderRefundedByPaymentIntent(paymentIntent,amount);
    const order=getOrderByPaymentIntent(paymentIntent);
    return {orderId:order?.status==='refunded'?order.id:null};
  }
  if(event?.type==='checkout.session.expired'||event?.type==='checkout.session.async_payment_failed'){
    const orderId=session?.metadata?.orderId;
    if(typeof orderId==='string'&&typeof session?.id==='string')updateUnpaidOrderStatus(orderId,session.id,event.type==='checkout.session.expired'?'expired':'failed');
  }
  return {orderId:null};
}
