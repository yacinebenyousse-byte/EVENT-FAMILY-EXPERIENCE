import 'dotenv/config';
import express from 'express';
import helmet from 'helmet';
import {rateLimit} from 'express-rate-limit';
import Stripe from 'stripe';
import crypto from 'node:crypto';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {EVENT,validateBooking,parisDay} from './lib/core.js';
import {insertOrder,linkSession,setOrderAccess,hasOrderAccess,getTickets,getOrderBySession,getOrder,getOrderByPaymentIntent,scanTicket,scanTicketByReference,searchParticipants,getOrganizerDashboardStats,getRecentOrders,getSalesStats,getOrderExportRows,updateUnpaidOrderStatus,getEventCapacity,getCapacityStats,setEventCapacity,markOrderRefundPending,restorePaidAfterRefundFailure,cancelUnpaidOrder,recordAudit} from './lib/storage.js';
import {createTicketToken} from './lib/core.js';
import QRCode from 'qrcode';
import {verifyStripeEvent,processStripeEvent} from './lib/payments.js';
import {reservationsCsv} from './lib/export.js';
import {registerInterest,sendOptinConfirmation,confirmSubscription,unsubscribe,getAudienceStats,createCampaign,getCampaignStats,listCampaigns,sendCampaignBatch} from './lib/audience.js';
import {buildTicketEmail,deliverOrder} from './lib/tickets.js';
import {NOTIFICATION_EVENTS,NOTIFICATION_ROLES,getNotificationSettings,saveNotificationSettings,enqueueBusinessNotification,buildOperationalReport,getNotificationPreview,buildNotificationEmail,queueManualReport,notificationDeliveryStatus,scheduleNotificationJobs,processNotificationQueue,listNotificationHistory,retryNotification,queueStripeNotification,enqueueEventOrganizerNotification} from './lib/notifications.js';
import {isLocalStripeSandboxAllowed,isTicketSecretReady} from './lib/payment-mode.js';
import {db} from './lib/storage.js';
import {eventSchemaReady,listEvents,getEvent,getEventByOrder,getEventCategories,publicEvent,createEvent,updateEvent,duplicateEvent,archiveEvent,createTicketCategory,updateTicketCategory,getEventCapacityStats,validateEventBooking,insertEventOrder,createRoom,setRoomNightCapacity,assignRoom,cancelRoomAssignment,readEventPreferences,getMealCounts,getEventNotificationRecipients,setEventNotificationRecipients,organizerReservationSummary} from './lib/event-engine.js';
import {buildPublicEventCatalog} from './lib/public-event-catalog.js';

const root=path.dirname(fileURLToPath(import.meta.url));
const app=express();
app.disable('x-powered-by');
app.set('trust proxy', process.env.TRUST_PROXY === 'true' ? 1 : false); // N'activer qu'avec un proxy de confiance.
app.use(helmet({contentSecurityPolicy:{directives:{
  defaultSrc:["'self'"],scriptSrc:["'self'"],styleSrc:["'self'","https://fonts.googleapis.com"],
  fontSrc:["'self'","https://fonts.gstatic.com"],imgSrc:["'self'","data:"],connectSrc:["'self'"],
  objectSrc:["'none'"],baseUri:["'self'"],frameAncestors:["'none'"],formAction:["'self'"]
}}}));
const localTestRequested=process.env.LOCAL_STRIPE_TEST_MODE==='true';
const containsReal=(value,placeholder)=>Boolean(value && !value.includes(placeholder));
const configured=()=>{
  if(localTestRequested)return isLocalStripeSandboxAllowed(process.env,getEventCapacity(),root);
  return Boolean(
    process.env.ENABLE_PAYMENTS==='true'&&process.env.VENUE_CONFIRMED==='true'&&process.env.LEGAL_READY==='true'&&getEventCapacity()!==null&&getEventCapacity()>0&&
    containsReal(process.env.STRIPE_SECRET_KEY,'REMPLACER')&&/^sk_test_/.test(process.env.STRIPE_SECRET_KEY||'')&&
    containsReal(process.env.STRIPE_WEBHOOK_SECRET,'REMPLACER')&&/^whsec_/.test(process.env.STRIPE_WEBHOOK_SECRET||'')&&
    containsReal(process.env.SMTP_HOST,'example.com')&&containsReal(process.env.SMTP_USER,'REMPLACER')&&
    containsReal(process.env.SMTP_PASSWORD,'REMPLACER')&&containsReal(process.env.SMTP_FROM,'votre-domaine')&&
    isTicketSecretReady(process.env.TICKET_SECRET)&&
    (process.env.ADMIN_PASSWORD||'').length>=16&&!process.env.ADMIN_PASSWORD.includes('REMPLACER')&&
    /^https?:\/\//.test(process.env.PUBLIC_URL||'')&&(process.env.NODE_ENV!=='production'||(process.env.PUBLIC_URL||'').startsWith('https://'))
  );
};
const configuredForEvent=(event)=>{
  if(!event)return configured();
  const capacity=event.capacity;
  if(localTestRequested)return isLocalStripeSandboxAllowed(process.env,capacity,root);
  return Boolean(process.env.ENABLE_PAYMENTS==='true'&&event.venue_confirmed===true&&process.env.LEGAL_READY==='true'&&Number.isSafeInteger(capacity)&&capacity>0&&containsReal(process.env.STRIPE_SECRET_KEY,'REMPLACER')&&/^sk_test_/.test(process.env.STRIPE_SECRET_KEY||'')&&containsReal(process.env.STRIPE_WEBHOOK_SECRET,'REMPLACER')&&/^whsec_/.test(process.env.STRIPE_WEBHOOK_SECRET||'')&&containsReal(process.env.SMTP_HOST,'example.com')&&containsReal(process.env.SMTP_USER,'REMPLACER')&&containsReal(process.env.SMTP_PASSWORD,'REMPLACER')&&containsReal(process.env.SMTP_FROM,'votre-domaine')&&isTicketSecretReady(process.env.TICKET_SECRET)&&(process.env.ADMIN_PASSWORD||'').length>=16&&!process.env.ADMIN_PASSWORD.includes('REMPLACER')&&/^https:\/\//.test(process.env.PUBLIC_URL||'')&&(process.env.NODE_ENV!=='production'||(process.env.PUBLIC_URL||'').startsWith('https://')));
};
const localLoopback=(req)=>{
  const ip=req.socket?.remoteAddress||'';
  const loopbackIp=ip==='127.0.0.1'||ip==='::1'||ip==='::ffff:127.0.0.1';
  return loopbackIp&&['localhost','127.0.0.1'].includes(req.hostname);
};
const stripe=process.env.STRIPE_SECRET_KEY&&/^sk_test_/.test(process.env.STRIPE_SECRET_KEY)
  ?new Stripe(process.env.STRIPE_SECRET_KEY):null;
const baseUrl=()=>process.env.PUBLIC_URL.replace(/\/$/,'');
const limit=rateLimit({windowMs:15*60*1000,limit:20,standardHeaders:'draft-7',legacyHeaders:false,
 message:{error:'Trop de tentatives. Réessayez plus tard.'}});
const adminLimit=rateLimit({windowMs:15*60*1000,limit:60,standardHeaders:'draft-7',legacyHeaders:false});
app.use('/api',(req,res,next)=>{
  if(localTestRequested&&!localLoopback(req))return res.status(404).json({error:'Mode de test accessible uniquement en local.'});
  next();
});

function setTicketAccessCookie(res, token){
  const attributes=[
    `efe_ticket_access=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=86400',
  ];
  if(baseUrl().startsWith('https://'))attributes.push('Secure');
  res.set('Set-Cookie',attributes.join('; '));
}

// Webhook AVANT express.json: la signature Stripe exige les octets bruts du corps.
app.post('/api/stripe-webhook',express.raw({type:'application/json',limit:'1mb'}),(req,res)=>{
  if(!stripe||!process.env.STRIPE_WEBHOOK_SECRET)return res.status(503).json({error:'Webhook non configuré.'});
  let event;
  try{event=verifyStripeEvent(stripe.webhooks,req.body,req.headers['stripe-signature'],process.env.STRIPE_WEBHOOK_SECRET);}
  catch(e){console.warn('Signature webhook invalide',safeWebhookErrorCode(e));return res.status(400).send('Signature invalide');}
  try{
    const checkoutSessionId=event.type?.startsWith('checkout.session.')?event.data?.object?.id:null;
    beginWebhookEvent(event.id,event.type,checkoutSessionId);
    const object=event.data?.object||{},metadataOrderId=object.metadata?.orderId||null;
    const paymentIntent=typeof object.payment_intent==='string'?object.payment_intent:object.payment_intent?.id||null;
    const orderBefore=metadataOrderId?getOrder(metadataOrderId):paymentIntent?getOrderByPaymentIntent(paymentIntent):null;
    const statusBefore=orderBefore?.status||null;
    const result=processStripeEvent(event);
    const notificationOrderId=result.orderId||metadataOrderId;
    const orderAfter=notificationOrderId?getOrder(notificationOrderId):null;
    const notification=queueStripeNotification(event.type,notificationOrderId,statusBefore,orderAfter?.status||null);
    if(notification.transitioned&&orderAfter?.status==='paid'){try{enqueueEventOrganizerNotification(notificationOrderId);}catch(error){console.error('Event notification queue failed',safeWebhookErrorCode(error));}}
    finishWebhookEvent(event.id,result.orderId||notification.transitioned?'processed':'ignored');
    res.json({received:true});
    if(!result.orderId||event.type==='charge.refunded'||event.type==='refund.updated')return;
    setImmediate(()=>{
      void deliverOrder(result.orderId).catch(e=>console.error('Envoi billets échoué',e));
      const order=getOrder(result.orderId);
      if(!localTestRequested&&order?.status==='paid'&&order.marketing_opt_in){
        try{const contact=registerInterest(order.email);if(contact)void sendOptinConfirmation(contact).catch(e=>console.error('Confirmation abonnement non envoyée',e.message));}
        catch(e){console.error('Préparation abonnement impossible',e.message);}
      }
    });
  }catch(e){
    try{if(event?.id)finishWebhookEvent(event.id,'failed',safeWebhookErrorCode(e));}catch{}
    console.error('Erreur traitement webhook',safeWebhookErrorCode(e),event?.type||'unknown');
    res.status(500).json({error:'Échec de confirmation, Stripe réessaiera.'});}
});

function safeWebhookErrorCode(error){
  const value=error?.code||error?.type||error?.name||'processing_error';
  return typeof value==='string'&&/^[A-Za-z0-9_.-]{1,80}$/.test(value)?value:'processing_error';
}

app.use(express.json({limit:'16kb'}));
const publicFiles=['efe-home.html','efe-events.html','efe-site.css','efe-site.js','red-carpet.html','index.html','merci.html','confirmer-abonnement.html','desabonnement.html','abonnement.js','mentions-legales.html','confidentialite.html','conditions.html','admin.html','styles.css','app.js','merci.js','admin.js','email-preview.css','event.html','event.js','event.css','admin-events.js','admin-events.css'];
// The EFE brand is the primary homepage; the original Red Carpet page remains
// preserved as index.html for existing previews and is also served on its event URL.
app.get('/',(_,res)=>res.sendFile(path.join(root,'efe-home.html')));
app.get('/maison-efe',(_,res)=>res.redirect(302,'/'));
app.get('/evenements',(_,res)=>res.sendFile(path.join(root,'efe-events.html')));
app.get('/evenements/the-red-carpet-experience',(_,res)=>res.sendFile(path.join(root,'red-carpet.html')));
app.get('/evenements/:slug',(_,res)=>res.sendFile(path.join(root,'event.html')));
for(const f of publicFiles){app.get('/'+f,(_,res)=>res.sendFile(path.join(root,f)));}
app.use('/assets',express.static(path.join(root,'assets'),{dotfiles:'deny',index:false}));
app.get('/api/config',(_,res)=>res.set('Cache-Control','no-store').json({paymentsEnabled:configured()&&!(process.env.EFE_MULTI_EVENT_ENABLED==='true'&&eventSchemaReady(db)),event:EVENT.name,unitAmount:EVENT.priceCents,currency:EVENT.currency,capacity:getCapacityStats().capacity,available:getCapacityStats().availableTickets,firstDay:EVENT.firstDay,lastDay:EVENT.lastDay}));
app.get('/api/health',(_,res)=>res.json({status:'ok',paymentsEnabled:configured()}));
app.get('/api/events',(req,res)=>{
  res.set('Cache-Control','no-store');
  if(process.env.EFE_MULTI_EVENT_ENABLED!=='true'||!eventSchemaReady(db))return res.status(503).json({error:'The public event catalog is unavailable.'});
  return res.json(buildPublicEventCatalog(listEvents(db)));
});
app.get('/api/events/:slug',(req,res)=>{if(process.env.EFE_MULTI_EVENT_ENABLED!=='true'||!eventSchemaReady(db))return res.status(404).json({error:'Event pages are not enabled.'});const event=publicEvent(db,req.params.slug);return event?res.set('Cache-Control','no-store').json({...event,paymentsEnabled:configuredForEvent(getEvent(db,event.id))}):res.status(404).json({error:'Event not found.'});});

function requireEventSchema(req,res,next){if(process.env.EFE_MULTI_EVENT_ENABLED!=='true'||!eventSchemaReady(db))return res.status(503).json({error:'The multi-event module is not enabled or migrated.'});next();}
app.post('/api/events/:slug/checkout',limit,requireEventSchema,async(req,res)=>{
 if(process.env.NODE_ENV==='production'&&!req.secure)return res.status(403).json({error:'HTTPS is required.'});
 const event=getEvent(db,req.params.slug);if(!event||event.status!=='published'||event.modules.tickets!==true)return res.status(404).json({error:'Event is unavailable.'});
 if(!configuredForEvent(event)||!stripe)return res.status(503).json({error:'Payments are disabled for this event.'});
 const origin=req.get('Origin');if(origin&&origin!==new URL(baseUrl()).origin)return res.status(403).json({error:'Invalid request origin.'});
 let baseBooking;try{baseBooking=validateBooking(req.body);}catch(e){return res.status(400).json({error:e.message});}
 const category=db.prepare('SELECT * FROM event_ticket_categories WHERE id=? AND event_id=? AND active=1').get(req.body?.categoryId,event.id);
 if(!category)return res.status(400).json({error:'Select an available ticket category.'});
 const roomIds=db.prepare('SELECT id FROM event_rooms WHERE event_id=? AND active=1').all(event.id).map(r=>r.id);
 let booking;try{booking=validateEventBooking({baseBooking,event,category,preferences:req.body?.participantPreferences,secret:process.env.TICKET_SECRET,roomIds});}catch(e){return res.status(400).json({error:e.message});}
 const checkoutKey=req.get('Idempotency-Key')||'';let orderId;
 try{orderId=insertEventOrder(db,{eventId:event.id,categoryId:category.id,booking,checkoutKey});}catch(e){return res.status(409).json({error:e.message,resetRequest:true});}
 const order=getOrder(orderId);if(order.status!=='pending')return res.status(409).json({error:'This booking is no longer pending.',resetRequest:order.status!=='paid'});
 const accessToken=crypto.createHmac('sha256',process.env.TICKET_SECRET).update('EFE-CHECKOUT-ACCESS:'+orderId+':'+checkoutKey).digest('base64url');
 if(order.stripe_session_id){
  try{const existing=await stripe.checkout.sessions.retrieve(order.stripe_session_id);if(existing.status==='open'&&existing.url){setOrderAccess(orderId,accessToken);setTicketAccessCookie(res,accessToken);return res.json({url:existing.url});}if(existing.status==='expired')updateUnpaidOrderStatus(orderId,existing.id,'expired');return res.status(409).json({error:'This checkout session has ended. Start a new booking.',resetRequest:existing.status==='expired'});}
  catch(e){console.error('Event Checkout session lookup failed',safeWebhookErrorCode(e));return res.status(503).json({error:'Checkout is temporarily unavailable.'});}
 }
 try{
  const session=await stripe.checkout.sessions.create({mode:'payment',locale:'fr',payment_method_types:['card'],customer_email:booking.email,client_reference_id:orderId,metadata:{orderId,eventId:event.id},line_items:[{quantity:booking.qty,price_data:{currency:event.currency,unit_amount:category.price_cents,product_data:{name:event.name+' - '+category.name,description:event.start_date+' au '+event.end_date}}}],success_url:baseUrl()+'/merci.html?session_id={CHECKOUT_SESSION_ID}&event='+encodeURIComponent(event.slug),payment_intent_data:{metadata:{orderId,eventId:event.id}},cancel_url:baseUrl()+'/evenements/'+encodeURIComponent(event.slug)+'#reservation',expires_at:Math.floor(Date.now()/1000)+1800},{idempotencyKey:orderId});
  const linked=linkSession(orderId,session.id),latest=getOrder(orderId);if(!linked&&latest?.stripe_session_id!==session.id)throw new Error('Checkout session could not be linked.');
  setOrderAccess(orderId,accessToken);setTicketAccessCookie(res,accessToken);return res.json({url:session.url});
 }catch(e){cancelUnpaidOrder(orderId);console.error('Event Checkout creation failed',safeWebhookErrorCode(e));return res.status(503).json({error:'Checkout is temporarily unavailable.',resetRequest:true});}
});
app.post('/api/checkout',limit,async(req,res)=>{
  if(process.env.EFE_MULTI_EVENT_ENABLED==='true'&&eventSchemaReady(db))return res.status(410).json({error:'Use the event-specific booking page.'});
  if(process.env.NODE_ENV==='production'&&!req.secure)return res.status(403).json({error:'HTTPS est obligatoire pour ouvrir le paiement.'});
  if(!configured()||!stripe)return res.status(503).json({error:'La billetterie est en mode démonstration. Le paiement n’est pas encore activé.'});
  const origin=req.get('Origin');
  if(origin&&origin!==new URL(baseUrl()).origin)return res.status(403).json({error:'Origine de la demande invalide.'});
  const checkoutKey=req.get('Idempotency-Key')||'';
  if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(checkoutKey))return res.status(400).json({error:'Clé de réservation invalide.'});
  let booking;
  try{booking=validateBooking(req.body);}catch(e){return res.status(400).json({error:e.message});}
  let orderId;
  try{orderId=insertOrder(booking,checkoutKey,getEventCapacity());}catch(e){return res.status(409).json({error:e.message,resetRequest:true});}
  const order=getOrder(orderId);
  if(order.status!=='pending')return res.status(409).json({error:order.status==='paid'?'Cette réservation est déjà payée.':'Cette tentative de paiement est terminée. Recommencez une réservation.',resetRequest:order.status!=='paid'});
  const accessToken=crypto.createHmac('sha256',process.env.TICKET_SECRET).update('EFE-CHECKOUT-ACCESS:'+orderId+':'+checkoutKey).digest('base64url');
  if(order.stripe_session_id){
    let existing;
    try{existing=await stripe.checkout.sessions.retrieve(order.stripe_session_id);}
    catch(e){console.error('Récupération de session Checkout impossible',e);return res.status(503).json({error:'La session de paiement est temporairement inaccessible. Réessayez.'});}
    if(existing.status==='open'&&existing.url){setOrderAccess(orderId,accessToken);setTicketAccessCookie(res,accessToken);return res.json({url:existing.url});}
    if(existing.status==='expired')updateUnpaidOrderStatus(orderId,existing.id,'expired');
    const canReset=existing.status==='expired';
    return res.status(409).json({error:existing.payment_status==='paid'?'Ce paiement est déjà terminé. La page de confirmation est en cours de mise à jour.':existing.status==='expired'?'Cette session de paiement a expiré. Recommencez la réservation.':'Cette session de paiement est terminée ou en cours de confirmation.',resetRequest:canReset});
  }
  try{
    const session=await stripe.checkout.sessions.create({
      mode:'payment',locale:'fr',payment_method_types:['card'],customer_email:booking.email,
      client_reference_id:orderId,metadata:{orderId},
      line_items:[{quantity:booking.qty,price_data:{currency:EVENT.currency,unit_amount:EVENT.priceCents,
        product_data:{name:'THE RED CARPET EXPERIENCE — Pass 3 jours',description:'31/12/2026 au 02/01/2027 — billet nominatif par participant'}}}],
      success_url:baseUrl()+'/merci.html?session_id={CHECKOUT_SESSION_ID}',
      payment_intent_data:{metadata:{orderId}},
      cancel_url:baseUrl()+'/#billetterie',
      expires_at:Math.floor(Date.now()/1000)+1800,
    },{idempotencyKey:orderId});
    linkSession(orderId,session.id);
    setOrderAccess(orderId,accessToken);
    setTicketAccessCookie(res,accessToken);
    return res.json({url:session.url});
  }catch(e){cancelUnpaidOrder(orderId);console.error('Création paiement impossible',e);return res.status(503).json({error:'Le paiement est temporairement indisponible. Vous pouvez réessayer avec une nouvelle réservation.',resetRequest:true});}
});

app.get('/api/checkout-status',limit,(req,res)=>{
  const sessionId=req.query.session_id;
  if(typeof sessionId!=='string'||!/^cs_(test_)?[A-Za-z0-9_]{8,}$/.test(sessionId))return res.status(400).json({error:'Référence invalide.'});
  const order=getOrderBySession(sessionId);
  if(!order)return res.status(404).json({error:'Paiement en cours de confirmation ou référence introuvable.'});
  res.set('Cache-Control','no-store').json({paid:order.status==='paid',emailSent:order.email_status==='sent',qty:order.qty,
    // Ne jamais renvoyer les identités, e-mails ni tokens QR via cette route publique.
    reference:order.id.slice(0,8).toUpperCase()});
});
// Les QR ne sont accessibles qu'après confirmation Stripe et depuis le navigateur ayant lancé
// le paiement. L'identifiant de session dans l'URL n'est PAS suffisant pour obtenir les QR.
app.get('/api/checkout-tickets',limit,async(req,res)=>{
  const sessionId=req.query.session_id;
  if(typeof sessionId!=='string'||!/^cs_(test_)?[A-Za-z0-9_]{8,}$/.test(sessionId))return res.status(400).json({error:'Référence invalide.'});
  const order=getOrderBySession(sessionId);
  const rawCookie=(req.get('Cookie')||'').split(';').map(x=>x.trim()).find(x=>x.startsWith('efe_ticket_access='));
  let token='';
  try{token=rawCookie?decodeURIComponent(rawCookie.slice('efe_ticket_access='.length)):'';}catch{token='';}
  if(!order||!hasOrderAccess(order,token))return res.status(403).json({error:'Affichage réservé au navigateur utilisé pour le paiement. Vos billets restent disponibles par e-mail.'});
  if(order.status!=='paid')return res.status(409).json({error:'Paiement en attente de confirmation.'});
  try{
    const eventContext=eventSchemaReady(db)?getEventByOrder(db,order.id):null;
    const tickets=await Promise.all(getTickets(order.id).map(async t=>({
      firstName:t.first_name,lastName:t.last_name,
      qr:await QRCode.toDataURL(createTicketToken(t.id,process.env.TICKET_SECRET,eventContext?.slug||null),{width:240,margin:2,errorCorrectionLevel:'M'})
    })));
    const displayEvent=eventContext?.name||'THE RED CARPET EXPERIENCE',validity=eventContext?eventContext.start_date+' — '+eventContext.end_date:'31/12/2026 — 02/01/2027';
    return res.set('Cache-Control','no-store, private').json({tickets,event:displayEvent,validity});
  }catch(e){console.error('Affichage des QR impossible',e);return res.status(503).json({error:'QR momentanément indisponibles. Consultez votre e-mail.'});}
});

// Double confirmation et désabonnement : le lien mène à une page, l'action est POST.
app.post('/api/newsletter/confirm',limit,(req,res)=>{
  if(!isTicketSecretReady(process.env.TICKET_SECRET))return res.status(503).json({error:'Service indisponible.'});
  const token=req.body?.token;
  const ok=confirmSubscription(token,process.env.TICKET_SECRET);
  if(ok&&typeof token==='string')enqueueBusinessNotification('newsletter_confirmed',null,crypto.createHash('sha256').update(token).digest('hex'));
  return res.status(ok?200:400).json({ok,message:ok?'Abonnement confirmé.':'Lien non valide ou expiré.'});
});
app.post('/api/newsletter/unsubscribe',limit,(req,res)=>{
  if(!isTicketSecretReady(process.env.TICKET_SECRET))return res.status(503).json({error:'Service indisponible.'});
  const ok=unsubscribe(req.body?.token,process.env.TICKET_SECRET);
  return res.status(ok?200:400).json({ok,message:ok?'Vous ne recevrez plus d’annonces.':'Lien de désabonnement invalide.'});
});

function marketingReady(){
  const localTest=process.env.NEWSLETTER_TEST_MODE==='true' && /^sk_test_/.test(process.env.STRIPE_SECRET_KEY||'') &&
    ['localhost','127.0.0.1'].includes(new URL(baseUrl()).hostname);
  return process.env.NEWSLETTER_ENABLED==='true'&&process.env.LEGAL_READY==='true'&&configured()&&
    (baseUrl().startsWith('https://')||localTest);
}
function safeEqual(a,b){const aa=Buffer.from(a||''),bb=Buffer.from(b||'');return aa.length===bb.length&&crypto.timingSafeEqual(aa,bb);}
function requireAdmin(req,res,next){
  if(process.env.NODE_ENV==='production'&&!req.secure)return res.status(403).json({error:'HTTPS est obligatoire pour accéder à l’administration.'});
  if(!process.env.ADMIN_PASSWORD||(process.env.ADMIN_PASSWORD.length<16)||process.env.ADMIN_PASSWORD.includes('REMPLACER')||!isTicketSecretReady(process.env.TICKET_SECRET))
    return res.status(503).json({error:'Administration non configurée.'});
  const header=req.get('Authorization')||'';
  const decoded=header.startsWith('Basic ')?Buffer.from(header.slice(6),'base64').toString('utf8'):'';
  const index=decoded.indexOf(':');
  const user=index>=0?decoded.slice(0,index):'';
  const password=index>=0?decoded.slice(index+1):'';
  if(!safeEqual(user,process.env.ADMIN_USER||'admin')||!safeEqual(password,process.env.ADMIN_PASSWORD)){
    res.set('WWW-Authenticate','Basic realm="EVENT FAMILY EXPERIENCE"');
    return res.status(401).json({error:'Accès réservé à l’équipe organisatrice.'});
  }
  next();
}
app.use('/api/admin',(req,res,next)=>{
  res.set('Cache-Control','no-store, private').set('Pragma','no-cache');
  const origin=req.get('Origin');
  if(req.method!=='GET'&&origin&&origin!==new URL(baseUrl()).origin)return res.status(403).json({error:'Origine de la demande administrateur invalide.'});
  next();
});
function csvCell(value){let text=String(value??'');if(/^[=+\-@\t\r]/.test(text))text="'"+text;return '"'+text.replace(/"/g,'""')+'"';}
app.get('/api/admin/email-preview',adminLimit,requireAdmin,(_,res)=>{
  const preview=buildTicketEmail('a79117bf-5619-4928-a2b2-00a949752e35',[{first_name:'Camille',last_name:'Exemple'}],{testMode:localTestRequested||process.env.NODE_ENV==='test'});
  const {attachmentFilename,attachmentContentType,...message}=preview;
  return res.set('Cache-Control','no-store, private').json({...message,attachmentFilename,attachmentContentType});
});app.get('/api/admin/notifications',adminLimit,requireAdmin,(_,res)=>res.set('Cache-Control','no-store, private').json({settings:getNotificationSettings(),delivery:notificationDeliveryStatus(),events:NOTIFICATION_EVENTS,roles:NOTIFICATION_ROLES,history:listNotificationHistory()}));
app.put('/api/admin/notifications/settings',adminLimit,requireAdmin,(req,res)=>{try{return res.json({settings:saveNotificationSettings(req.body||{}),delivery:notificationDeliveryStatus()});}catch(error){return res.status(400).json({error:error.message});}});
app.post('/api/admin/notifications/preview',adminLimit,requireAdmin,(req,res)=>{try{const preview=getNotificationPreview(req.body?.eventType,req.body?.role);return res.set('Cache-Control','no-store, private').json(preview);}catch(error){return res.status(400).json({error:error.message});}});
app.get('/api/admin/reports/preview',adminLimit,requireAdmin,(req,res)=>{try{return res.set('Cache-Control','no-store, private').json(buildOperationalReport(req.query.period,req.query.date));}catch(error){return res.status(400).json({error:error.message});}});
app.post('/api/admin/reports/run',adminLimit,requireAdmin,(req,res)=>{try{const result=queueManualReport(req.body?.period,req.body?.date);recordAudit('organizer_report_manual',null,{period:req.body?.period,queued:result.queued});return res.json(result);}catch(error){return res.status(400).json({error:error.message});}});
app.get('/api/admin/notifications/history',adminLimit,requireAdmin,(_,res)=>res.set('Cache-Control','no-store, private').json({history:listNotificationHistory()}));
app.post('/api/admin/notifications/:id/retry',adminLimit,requireAdmin,(req,res)=>{const ok=retryNotification(req.params.id,{confirmUncertain:req.body?.confirmUncertain===true});return ok?res.json({ok:true}):res.status(409).json({error:'Relance refusée : vérifiez le statut de livraison et confirmez les envois incertains.'});});
app.get('/api/admin/events',adminLimit,requireAdmin,requireEventSchema,(req,res)=>{const rows=listEvents(db,req.query.archived==='1');return res.set('Cache-Control','no-store, private').json({events:rows.map(event=>({event,categories:getEventCategories(db,event.id),capacity:getEventCapacityStats(db,event.id)}))});});
app.post('/api/admin/events',adminLimit,requireAdmin,requireEventSchema,(req,res)=>{try{return res.status(201).json({event:createEvent(db,req.body||{})});}catch(e){return res.status(400).json({error:e.message});}});
app.put('/api/admin/events/:id',adminLimit,requireAdmin,requireEventSchema,(req,res)=>{try{return res.json({event:updateEvent(db,req.params.id,req.body||{})});}catch(e){return res.status(400).json({error:e.message});}});
app.post('/api/admin/events/:id/duplicate',adminLimit,requireAdmin,requireEventSchema,(req,res)=>{try{return res.status(201).json({event:duplicateEvent(db,req.params.id,req.body?.slug)});}catch(e){return res.status(400).json({error:e.message});}});
app.post('/api/admin/events/:id/archive',adminLimit,requireAdmin,requireEventSchema,(req,res)=>{try{return archiveEvent(db,req.params.id)?res.json({ok:true}):res.status(404).json({error:'Event not found.'});}catch(e){return res.status(400).json({error:e.message});}});
app.get('/api/admin/events/:id',adminLimit,requireAdmin,requireEventSchema,(req,res)=>{const event=getEvent(db,req.params.id);return event?res.set('Cache-Control','no-store, private').json({event,categories:getEventCategories(db,event.id),capacity:getEventCapacityStats(db,event.id)}):res.status(404).json({error:'Event not found.'});});
app.post('/api/admin/events/:id/categories',adminLimit,requireAdmin,requireEventSchema,(req,res)=>{try{return res.status(201).json({category:createTicketCategory(db,req.params.id,req.body||{})});}catch(e){return res.status(400).json({error:e.message});}});
app.put('/api/admin/events/:id/categories/:categoryId',adminLimit,requireAdmin,requireEventSchema,(req,res)=>{try{return res.json({category:updateTicketCategory(db,req.params.id,req.params.categoryId,req.body||{})});}catch(e){return res.status(400).json({error:e.message});}});
app.get('/api/admin/events/:id/dashboard',adminLimit,requireAdmin,requireEventSchema,(req,res)=>{
 const event=getEvent(db,req.params.id);if(!event)return res.status(404).json({error:'Event not found.'});
 const environment=localTestRequested||process.env.NODE_ENV==='test'?'test':process.env.NODE_ENV==='production'?'production':'development';
 const count=(sql,...args)=>db.prepare(sql).get(...args).n;
 const reservations=count('SELECT COUNT(*) n FROM event_reservations WHERE event_id=?',event.id);
 const participants=count("SELECT COALESCE(SUM(o.qty),0) n FROM orders o JOIN event_reservations r ON r.order_id=o.id WHERE r.event_id=? AND o.status='paid'",event.id);
 const tickets=count('SELECT COUNT(*) n FROM tickets t JOIN event_reservations r ON r.order_id=t.order_id WHERE r.event_id=?',event.id);
 const used=count('SELECT COUNT(DISTINCT c.ticket_id) n FROM checkins c JOIN tickets t ON t.id=c.ticket_id JOIN event_reservations r ON r.order_id=t.order_id WHERE r.event_id=?',event.id);
 const pending=count("SELECT COUNT(*) n FROM orders o JOIN event_reservations r ON r.order_id=o.id WHERE r.event_id=? AND o.status='pending'",event.id);
 const failed=count("SELECT COUNT(*) n FROM orders o JOIN event_reservations r ON r.order_id=o.id WHERE r.event_id=? AND o.status='failed'",event.id);
 const revenue=count("SELECT COALESCE(SUM(o.total_cents),0) n FROM orders o JOIN event_reservations r ON r.order_id=o.id WHERE r.event_id=? AND o.status='paid'",event.id);
 const capacity=getEventCapacityStats(db,event.id),fillRate=capacity.capacity===null?null:Math.round(participants/capacity.capacity*10000)/100;
 return res.set('Cache-Control','no-store, private').json({environment,eventId:event.id,reservations,participants,tickets,used,expectedParticipants:participants,fillRatePercent:fillRate,capacity:capacity.capacity,placesRemaining:capacity.available,confirmedRevenueCents:revenue,pendingReservations:pending,failedPayments:failed,updatedAt:new Date().toISOString()});
});
app.get('/api/admin/events/:id/reservations',adminLimit,requireAdmin,requireEventSchema,(req,res)=>{
 const event=getEvent(db,req.params.id);if(!event)return res.status(404).json({error:'Event not found.'});
 const rows=db.prepare('SELECT o.id,o.email,o.buyer_first_name,o.buyer_last_name,o.participants_json,o.qty,o.total_cents,o.status,o.created_at,o.paid_at,COUNT(t.id) ticket_count FROM orders o JOIN event_reservations r ON r.order_id=o.id LEFT JOIN tickets t ON t.order_id=o.id WHERE r.event_id=? GROUP BY o.id ORDER BY o.created_at DESC LIMIT 200').all(event.id).map(o=>({id:o.id,reference:o.id.slice(0,8).toUpperCase(),email:o.email,buyerFirstName:o.buyer_first_name,buyerLastName:o.buyer_last_name,participants:JSON.parse(o.participants_json||'[]'),qty:o.qty,totalCents:o.total_cents,status:o.status,createdAt:o.created_at,paidAt:o.paid_at,ticketCount:o.ticket_count}));
 return res.set('Cache-Control','no-store, private').json({reservations:rows});
});
app.get('/api/admin/events/:id/reservations.csv',adminLimit,requireAdmin,requireEventSchema,(req,res)=>{
 const event=getEvent(db,req.params.id);if(!event)return res.status(404).json({error:'Event not found.'});
 const orders=db.prepare('SELECT o.id,o.email,o.participants_json,o.total_cents,o.status FROM orders o JOIN event_reservations r ON r.order_id=o.id WHERE r.event_id=? ORDER BY o.created_at DESC').all(event.id);
 const rows=[['reservation_reference','buyer_email','participant_first_name','participant_last_name','payment_status','total_cents','ticket_reference']];
 for(const order of orders){let people=[];try{people=JSON.parse(order.participants_json||'[]')}catch{}const issued=getTickets(order.id);const count=Math.max(people.length,issued.length);for(let i=0;i<count;i++){const person=people[i]||{},ticket=issued[i]||{};rows.push([order.id.slice(0,8).toUpperCase(),order.email,person.firstName||ticket.first_name||'',person.lastName||ticket.last_name||'',order.status,order.total_cents,ticket.id||'']);}}
 const csv='\uFEFF'+rows.map(row=>row.map(csvCell).join(';')).join('\r\n');return res.set('Cache-Control','no-store, private').type('text/csv; charset=utf-8').set('Content-Disposition',`attachment; filename="efe-${event.slug}-participants.csv"`).send(csv);
});
app.get('/api/admin/events/:id/rooms',adminLimit,requireAdmin,requireEventSchema,(req,res)=>{const event=getEvent(db,req.params.id);if(!event)return res.status(404).json({error:'Event not found.'});const rooms=db.prepare('SELECT * FROM event_rooms WHERE event_id=? ORDER BY name').all(event.id).map(room=>({...room,nights:db.prepare('SELECT night,capacity FROM event_room_nights WHERE room_id=? ORDER BY night').all(room.id)}));return res.set('Cache-Control','no-store, private').json({rooms});});
app.get('/api/admin/events/:id/assignments',adminLimit,requireAdmin,requireEventSchema,(req,res)=>{if(!getEvent(db,req.params.id))return res.status(404).json({error:'Event not found.'});const assignments=db.prepare('SELECT a.*,t.first_name,t.last_name,r.name room_name FROM event_room_assignments a JOIN tickets t ON t.order_id=a.order_id AND t.rowid=(SELECT rowid FROM tickets WHERE order_id=a.order_id ORDER BY rowid LIMIT 1 OFFSET a.participant_index) JOIN event_rooms r ON r.id=a.room_id WHERE a.event_id=? ORDER BY a.night,r.name,t.last_name').all(req.params.id);return res.set('Cache-Control','no-store, private').json({assignments});});
app.post('/api/admin/events/:id/rooms',adminLimit,requireAdmin,requireEventSchema,(req,res)=>{try{return res.status(201).json({room:createRoom(db,req.params.id,req.body||{})});}catch(e){return res.status(400).json({error:e.message});}});
app.put('/api/admin/events/:id/rooms/:roomId/nights',adminLimit,requireAdmin,requireEventSchema,(req,res)=>{try{return res.json({ok:setRoomNightCapacity(db,req.params.id,req.params.roomId,req.body?.night,Number(req.body?.capacity))});}catch(e){return res.status(400).json({error:e.message});}});
app.post('/api/admin/events/:id/rooms/assign',adminLimit,requireAdmin,requireEventSchema,(req,res)=>{try{return res.status(201).json({assignment:assignRoom(db,{eventId:req.params.id,orderId:req.body?.orderId,participantIndex:Number(req.body?.participantIndex),roomId:req.body?.roomId,night:req.body?.night,status:req.body?.status||'confirmed'})});}catch(e){return res.status(409).json({error:e.message});}});
app.post('/api/admin/events/:id/assignments/:assignmentId/cancel',adminLimit,requireAdmin,requireEventSchema,(req,res)=>{try{return cancelRoomAssignment(db,{eventId:req.params.id,assignmentId:req.params.assignmentId})?res.json({ok:true}):res.status(404).json({error:'Assignment not found.'});}catch(e){return res.status(409).json({error:e.message});}});
app.get('/api/admin/events/:id/meals',adminLimit,requireAdmin,requireEventSchema,(req,res)=>{if(!getEvent(db,req.params.id))return res.status(404).json({error:'Event not found.'});try{return res.set('Cache-Control','no-store, private').json(getMealCounts(db,req.params.id,process.env.TICKET_SECRET));}catch(e){return res.status(503).json({error:'Encrypted preferences are unavailable.'});}});
app.get('/api/admin/events/:id/reservations/:orderId/preferences',adminLimit,requireAdmin,requireEventSchema,(req,res)=>{const link=db.prepare('SELECT 1 FROM event_reservations WHERE event_id=? AND order_id=?').get(req.params.id,req.params.orderId),order=getOrder(req.params.orderId);if(!link||!order||order.status!=='paid')return res.status(404).json({error:'Paid reservation not found.'});try{const participants=JSON.parse(order.participants_json);return res.set('Cache-Control','no-store, private').json({preferences:readEventPreferences(db,order.id,process.env.TICKET_SECRET).map(p=>({...p,participant:participants[p.participantIndex]?{firstName:participants[p.participantIndex].firstName,lastName:participants[p.participantIndex].lastName}:null}))});}catch(e){return res.status(503).json({error:'Encrypted preferences are unavailable.'});}});
app.get('/api/admin/events/:id/notifications',adminLimit,requireAdmin,requireEventSchema,(req,res)=>{if(!getEvent(db,req.params.id))return res.status(404).json({error:'Event not found.'});return res.set('Cache-Control','no-store, private').json({recipients:getEventNotificationRecipients(db,req.params.id)});});
app.put('/api/admin/events/:id/notifications',adminLimit,requireAdmin,requireEventSchema,(req,res)=>{try{return res.json({recipients:setEventNotificationRecipients(db,req.params.id,req.body||{})});}catch(e){return res.status(400).json({error:e.message});}});
app.post('/api/admin/events/:id/notifications/preview',adminLimit,requireAdmin,requireEventSchema,(req,res)=>{const event=getEvent(db,req.params.id),role=req.body?.role;if(!event)return res.status(404).json({error:'Event not found.'});try{const summary=req.body?.orderId?organizerReservationSummary(db,req.body.orderId,process.env.TICKET_SECRET):null;if(req.body?.orderId&&!summary)return res.status(404).json({error:'Paid reservation not found.'});const previewPrice=getEventCategories(db,event.id,true)[0]?.price_cents||0;const payload={summary:summary||{orderId:'preview-order',eventId:event.id,bookingReference:'PREVIEW01',email:'participant@example.test',participants:[{firstName:'Camille',lastName:'Exemple'}],qty:1,amountCents:previewPrice,eventName:event.name,eventSlug:event.slug,startDate:event.start_date,endDate:event.end_date,venue:event.venue_confirmed?event.venue_name:(event.venue_region||'Lieu')+' - lieu exact a confirmer',accommodation:{participantCount:0,requestedNights:0,preferences:[]},meals:{counts:{},participantsWithSpecialRestrictions:0}}};return res.set('Cache-Control','no-store, private').json(buildNotificationEmail({eventType:'event_reservation_confirmed',role,payload}));}catch(e){return res.status(400).json({error:'Preview request is invalid.'});}});
app.get('/api/admin/dashboard',adminLimit,requireAdmin,(_,res)=>{
  const environment=localTestRequested||process.env.NODE_ENV==='test'?'test':process.env.NODE_ENV==='production'?'production':'development';
  return res.set('Cache-Control','no-store, private').json(getOrganizerDashboardStats(environment));
});
app.get('/api/admin/tickets/search',adminLimit,requireAdmin,(req,res)=>{
  const query=typeof req.query.q==='string'?req.query.q:'';
  if(query.trim().length<2)return res.status(400).json({error:'Saisissez au moins deux caractères.'});
  const day=typeof req.query.day==='string'&&EVENT.days.includes(req.query.day)?req.query.day:EVENT.firstDay;
  return res.set('Cache-Control','no-store, private').json({tickets:searchParticipants(query,day)});
});
app.get('/api/admin/orders',adminLimit,requireAdmin,(req,res)=>res.json({orders:getRecentOrders(typeof req.query.q==='string'?req.query.q:''),stats:getSalesStats()}));
app.get('/api/admin/capacity',adminLimit,requireAdmin,(_,res)=>res.json(getCapacityStats()));
app.post('/api/admin/capacity',adminLimit,requireAdmin,(req,res)=>{
  try{return res.json(setEventCapacity(Number(req.body?.capacity)));}
  catch(e){return res.status(400).json({error:e.message});}
});
app.post('/api/admin/orders/:id/refund',adminLimit,requireAdmin,async(req,res)=>{
  const order=getOrder(req.params.id);
  if(!order||!['paid','paid_review','refund_pending'].includes(order.status))return res.status(409).json({error:'Seule une commande payée et non déjà remboursée peut être remboursée.'});
  if(!stripe||!/^sk_test_/.test(process.env.STRIPE_SECRET_KEY||''))return res.status(503).json({error:'Le remboursement test Stripe n’est pas configuré.'});
  if(!order.payment_intent_id)return res.status(409).json({error:'Référence PaymentIntent absente : remboursement manuel nécessaire dans Stripe.'});
  if(order.status!=='refund_pending'&&!markOrderRefundPending(order.id))return res.status(409).json({error:'Le remboursement est déjà en cours.'});
  try{
    await stripe.refunds.create({payment_intent:order.payment_intent_id,reason:'requested_by_customer'},{idempotencyKey:'efe-refund-'+order.id});
    recordAudit('refund_submitted',order.id);
    return res.json({ok:true,status:'refund_pending',message:'Remboursement test demandé. Les billets sont invalidés immédiatement ; le webhook signé confirmera le remboursement.'});
  }catch(e){
    // En cas de délai réseau, l'état reste bloqué et révocable jusqu'à vérification Stripe.
    if(Number.isInteger(e?.statusCode)&&e.statusCode>=400&&e.statusCode<500&&e.statusCode!==429)restorePaidAfterRefundFailure(order.id);
    console.error('Demande de remboursement Stripe impossible',e);return res.status(503).json({error:'Échec ou délai de réponse du remboursement. Vérifiez Stripe avant de relancer.'});
  }
});
app.get('/api/admin/orders.csv',adminLimit,requireAdmin,(_,res)=>{
  const rows=getOrderExportRows();
  recordAudit('orders_exported',null,{rows:rows.length});
  const csv=reservationsCsv(rows);
  res.set('Content-Type','text/csv; charset=utf-8').set('Content-Disposition','attachment; filename="reservations-event-family-experience.csv"').send(csv);
});
app.post('/api/admin/resend/:id',adminLimit,requireAdmin,async(req,res)=>{
  const order=getOrder(req.params.id);
  if(!order||order.status!=='paid')return res.status(404).json({error:'Commande payée introuvable.'});
  if(order.email_status==='sent')return res.status(409).json({error:'Billets déjà envoyés. Contactez le support pour une nouvelle émission.'});
  if(order.email_status==='sending')return res.status(409).json({error:'L’envoi des billets est déjà en cours.'});
  const success=await deliverOrder(order.id);
  res.status(success?200:503).json({ok:success,message:success?'Envoi effectué.':'Envoi impossible. Vérifiez les paramètres SMTP.'});
});
app.get('/api/admin/audience',adminLimit,requireAdmin,(_,res)=>res.set('Cache-Control','no-store').json({subscribers:getAudienceStats(),campaigns:listCampaigns(),mailingReady:marketingReady()}));
app.post('/api/admin/campaigns',adminLimit,requireAdmin,(req,res)=>{
  if(!marketingReady())return res.status(503).json({error:'Campagnes désactivées : activer NEWSLETTER_ENABLED, HTTPS et la configuration légale/SMTP.'});
  try{const campaign=createCampaign(req.body||{});recordAudit('campaign_created',campaign.id);return res.json(campaign);}
  catch(e){return res.status(400).json({error:e.message});}
});
app.post('/api/admin/campaigns/:id/send',adminLimit,requireAdmin,async(req,res)=>{
  if(!marketingReady())return res.status(503).json({error:'Envoi des campagnes désactivé.'});
  try{
    const status=getCampaignStats(req.params.id);
    if(!status)return res.status(404).json({error:'Campagne introuvable.'});
    // Les « failed » ne repartent pas automatiquement sans action : l'administrateur maîtrise les relances.
    const result=await sendCampaignBatch(req.params.id,{max:15});
    recordAudit('campaign_batch_sent',req.params.id,result.counts);
    return res.set('Cache-Control','no-store').json(result);
  }catch(e){return res.status(500).json({error:'Échec de l’envoi. Réessayez uniquement après contrôle.'});}
});
function checkInHttpStatus(result){
  if(result.ok)return 200;
  if(result.code==='unknown_ticket')return 404;
  if(result.code==='already_used')return 409;
  return 400;
}
function requestedCheckinDay(req,res){
 const today=parisDay(),desired=typeof req.body?.day==='string'?req.body.day:today;
 if(!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(desired))return {error:res.status(400).json({ok:false,code:'invalid_day',message:'Date invalide.'})};
 if(process.env.CHECKIN_TEST_MODE!=='true'&&desired!==today)return {error:res.status(400).json({ok:false,code:'invalid_day',message:'Le controle est limite a la journee en cours.'})};
 return {day:desired};
}
function finishCheckin(result,res){
  if(result.ok)recordAudit('ticket_checkin',result.orderRef,{day:result.day});
  return res.status(checkInHttpStatus(result)).json(result);
}
app.post('/api/admin/check-in',adminLimit,requireAdmin,(req,res)=>{
  const requested=requestedCheckinDay(req,res);
  if(requested.error)return requested.error;
  return finishCheckin(scanTicket(req.body?.token,requested.day,process.env.TICKET_SECRET),res);
});
app.post('/api/admin/check-in/reference',adminLimit,requireAdmin,(req,res)=>{
  const requested=requestedCheckinDay(req,res);
  if(requested.error)return requested.error;
  return finishCheckin(scanTicketByReference(req.body?.ticketRef,requested.day,process.env.TICKET_SECRET),res);
});
app.use((_,res)=>res.status(404).send('Page introuvable'));
const notificationWorker=setInterval(async()=>{try{scheduleNotificationJobs();await processNotificationQueue();}catch(error){console.error('Notification worker error',safeWebhookErrorCode(error));}},30000);notificationWorker.unref();
app.listen(Number(process.env.PORT||3000),process.env.NODE_ENV==='production'?undefined:'127.0.0.1',()=>{
  console.log(`EVENT FAMILY EXPERIENCE : http://localhost:${process.env.PORT||3000}`);
  console.log(configured()?'Billetterie configurée pour des paiements Stripe.':'Mode démonstration — aucun paiement possible.');
});



