import crypto from 'node:crypto';
export const EVENT = Object.freeze({
  name: 'THE RED CARPET EXPERIENCE',
  organizer: 'EVENT FAMILY EXPERIENCE',
  firstDay: '2026-12-31', lastDay: '2027-01-02',
  days: Object.freeze(['2026-12-31', '2027-01-01', '2027-01-02']),
  priceCents: 10985, currency: 'eur', maxTickets: 4,
});
export function isValidEmail(value){return typeof value==='string' && value.length<=254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);}
export function validateBooking(body){
  if(!body || typeof body!=='object' || Array.isArray(body)) throw new Error('Données de réservation manquantes.');
  if(body.acceptTerms!==true) throw new Error('Veuillez accepter les conditions de vente.');
  const email=typeof body.email==='string'?body.email.trim().toLowerCase():'';
  if(!isValidEmail(email)) throw new Error('Adresse e-mail invalide.');
  const buyerFirstName=typeof body.firstName==='string'?body.firstName.trim().replace(/\s+/g,' '):'';
  const buyerLastName=typeof body.lastName==='string'?body.lastName.trim().replace(/\s+/g,' '):'';
  const validBuyerName=(s)=>s.length>=2&&s.length<=80&&/^[\p{L}\p{M}\p{Zs}'’\-.]+$/u.test(s);
  if(!validBuyerName(buyerFirstName)||!validBuyerName(buyerLastName)) throw new Error('Prénom et nom du réservataire obligatoires.');
  if(!Array.isArray(body.participants) || body.participants.length<1 || body.participants.length>EVENT.maxTickets) throw new Error('Choisissez entre 1 et 4 participants.');
  const marketingOptIn=body.marketingOptIn===true;
  const participants=body.participants.map((p)=>{
    const firstName=typeof p?.firstName==='string'?p.firstName.trim().replace(/\s+/g,' '):'';
    const lastName=typeof p?.lastName==='string'?p.lastName.trim().replace(/\s+/g,' '):'';
    const validName=(s)=>s.length>=2&&s.length<=80&&/^[\p{L}\p{M}\p{Zs}'’\-.]+$/u.test(s);
    if(!validName(firstName)||!validName(lastName))throw new Error('Prénom ou nom de participant invalide.');
    const participantEmail=typeof p?.email==='string'&&p.email.trim()?p.email.trim().toLowerCase():email;
    if(!isValidEmail(participantEmail))throw new Error('Adresse e-mail de participant invalide.');
    return {firstName,lastName,email:participantEmail};
  });
  return {email,firstName:buyerFirstName,lastName:buyerLastName,participants,qty:participants.length,totalCents:participants.length*EVENT.priceCents,marketingOptIn};
}
export function hmacTicket(ticketId, secret){
  return crypto.createHmac('sha256',secret).update(`EFE-RED-CARPET-2026:${ticketId}`,'utf8').digest('base64url').slice(0,32);
}
export function createTicketToken(ticketId,secret,eventSlug=null){
 if(eventSlug!==null){if(typeof eventSlug!=='string'||!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(eventSlug))throw new Error('Invalid event identifier.');const signature=crypto.createHmac('sha256',secret).update('EFE-EVENT-TICKET:'+eventSlug+':'+ticketId,'utf8').digest('base64url').slice(0,32);return 'EFE:v2:'+eventSlug+':'+ticketId+':'+signature;}
 return 'EFE:v1:'+ticketId+':'+hmacTicket(ticketId,secret);
}
export function parseTicketTokenDetails(input,secret){
 if(typeof input!=='string'||input.length>300)return null;const p=input.trim().split(':');let ticketId,eventSlug=null,signature,expected,version;
 if(p.length===4&&p[0]==='EFE'&&p[1]==='v1'){ticketId=p[2];signature=p[3];expected=hmacTicket(ticketId,secret);version=1;}
 else if(p.length===5&&p[0]==='EFE'&&p[1]==='v2'&&/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(p[2])){eventSlug=p[2];ticketId=p[3];signature=p[4];expected=crypto.createHmac('sha256',secret).update('EFE-EVENT-TICKET:'+eventSlug+':'+ticketId,'utf8').digest('base64url').slice(0,32);version=2;}
 else return null;
 if(!/^[0-9a-f-]{36}$/i.test(ticketId)||typeof signature!=='string'||signature.length!==expected.length)return null;
 if(!crypto.timingSafeEqual(Buffer.from(signature),Buffer.from(expected)))return null;
 return {ticketId,eventSlug,version};
}
export function parseTicketToken(input,secret){return parseTicketTokenDetails(input,secret)?.ticketId||null;}
export function parisDay(date=new Date()){
  return new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Paris',year:'numeric',month:'2-digit',day:'2-digit'}).format(date);
}
export function escapeHtml(input){return String(input).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;','\'':'&#39;'}[c]));}
