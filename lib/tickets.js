import PDFDocument from 'pdfkit';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {lstat,mkdir,open,readFile} from 'node:fs/promises';
import QRCode from 'qrcode';
import {EVENT,createTicketToken,escapeHtml} from './core.js';
import {db,getOrder,getTickets,claimMail,finishMail,wasRecipientSent,markRecipientSent,getEventCapacity} from './storage.js';
import {getMailTransport} from './audience.js';
import {isLocalStripeSandboxAllowed,isTicketSecretReady} from './payment-mode.js';
import {getEventByOrder,readEventPreferences} from './event-engine.js';

const projectRoot=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const logoPath=path.join(projectRoot,'assets','logo-efe.png');
const ORDER_ID_PATTERN=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const TEST_TICKET_NOTICE="BILLET TEST — NON VALABLE POUR L'ENTRÉE";
export function ticketContext(context,orderId,ticketCount=1){
  const event=context||null;
  if(!event)return {name:EVENT.name,organizer:EVENT.organizer,slug:null,startDate:'2026-12-31',endDate:'2027-01-02',venue:'Lieu à confirmer',unitPriceCents:EVENT.priceCents,ticketCount};
  const start=event.start_date||'2026-12-31',end=event.end_date||'2027-01-02';
  const dateLabel=`${new Intl.DateTimeFormat('fr-FR',{dateStyle:'long',timeZone:'UTC'}).format(new Date(start+'T12:00:00Z'))} — ${new Intl.DateTimeFormat('fr-FR',{dateStyle:'long',timeZone:'UTC'}).format(new Date(end+'T12:00:00Z'))}`;
  const venue=event.venue_confirmed?[event.venue_name,event.venue_address].filter(Boolean).join(', '):(event.venue_region||'Lieu')+' — lieu exact à confirmer';
  return {name:event.name,organizer:event.organizer,slug:event.slug,startDate:start,endDate:end,dateLabel,venue,unitPriceCents:Number.isSafeInteger(event.price_cents)?event.price_cents:EVENT.priceCents,ticketCount};
}

export function getTestTicketPdfPath(orderId){
  if(process.env.LOCAL_STRIPE_TEST_MODE!=='true'||!ORDER_ID_PATTERN.test(orderId||''))throw new Error('Chemin du billet de test indisponible.');
  const localAppData=process.env.LOCALAPPDATA;
  if(!localAppData||!path.isAbsolute(localAppData))throw new Error('Dossier local privé indisponible.');
  return path.join(localAppData,'EVENT_FAMILY_EXPERIENCE','test-tickets','ticket-'+orderId+'.pdf');
}

export async function buildTicketPdf(tickets,orderId,secret=process.env.TICKET_SECRET,options={}){
  const testMode=options.testMode===true||process.env.LOCAL_STRIPE_TEST_MODE==='true';
  const context=ticketContext(options.eventContext,orderId,tickets.length);
  const silver=testMode?'#c9ced6':'#d6b986';
  const border=testMode?'#9ca3ad':'#c3a273';
  const doc=new PDFDocument({size:'A4',margin:0,compress:!testMode,info:{Title:'Billets '+context.name,Author:context.organizer,Subject:'Reservation '+orderId}});
  const buffers=[];
  doc.on('data',chunk=>buffers.push(chunk));
  const completion=new Promise((resolve,reject)=>{doc.on('end',()=>resolve(Buffer.concat(buffers)));doc.on('error',reject)});
  for(let i=0;i<tickets.length;i++){
    if(i)doc.addPage();
    const t=tickets[i],w=595.28,h=841.89;
    doc.rect(0,0,w,h).fill('#0e0b10');
    doc.rect(28,28,w-56,h-56).lineWidth(1.2).stroke(border);
    doc.rect(41,41,w-82,h-82).lineWidth(.35).stroke(testMode?'#69717c':'#6f5943');
    doc.image(logoPath,54,53,{width:66,height:66});
    doc.fillColor(silver).font('Helvetica-Bold').fontSize(13).text(context.organizer,132,73,{width:w-185,align:'left',characterSpacing:1.1});
    doc.fillColor(testMode?'#d8dce2':'#faf1e5').font('Helvetica').fontSize(10).text('BILLET NOMINATIF  /  ACCÈS ÉVÉNEMENT',132,96,{width:w-185,align:'left',characterSpacing:1.3});
    if(testMode){
      doc.roundedRect(58,133,479,38,7).fill('#762631');
      doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(11).text(TEST_TICKET_NOTICE,67,146,{width:461,align:'center'});
    }
    doc.moveTo(100,188).lineTo(w-100,188).strokeColor(testMode?'#89919c':'#8c6c4c').stroke();
    const titleSize=Math.max(18,Math.min(30,(w-100)/(context.name.length*0.55)));
    doc.fillColor(testMode?'#e1e4e9':'#faf1e5').font('Times-Roman').fontSize(titleSize).text(context.name,50,220,{width:w-100,align:'center',lineBreak:false});
    doc.fillColor(testMode?'#e3e5e9':'#e8dfd0').font('Helvetica').fontSize(12).text(context.dateLabel||'31 décembre 2026 — 2 janvier 2027',50,313,{width:w-100,align:'center'});
    doc.fontSize(10).fillColor(silver).text('Valable les trois jours',50,336,{width:w-100,align:'center'});
    doc.fillColor(testMode?'#c2c7cf':'#9f8f85').fontSize(9).text('TITULAIRE DU BILLET NOMINATIF',65,379,{width:w-130,align:'center',characterSpacing:1});
    doc.fillColor('#f5f5f5').font('Helvetica-Bold').fontSize(19).text(t.first_name+' '+t.last_name,65,401,{width:w-130,align:'center'});
    const qr=await QRCode.toBuffer(createTicketToken(t.id,secret,context.slug),{type:'png',width:320,margin:2,errorCorrectionLevel:'H'});
    doc.image(qr,(w-172)/2,445,{width:172});
    doc.font('Helvetica').fillColor(silver).fontSize(9).text("Présentez ce QR code au contrôle d'entrée.",50,628,{width:w-100,align:'center'});
    doc.fillColor(testMode?'#c7cbd2':'#9f9086').fontSize(8).text('Réservation '+orderId.slice(0,8).toUpperCase()+' · Billet '+(i+1)+'/'+tickets.length+' · Réf. '+t.id,35,666,{width:w-70,align:'center'});
    doc.fillColor(testMode?'#f1f2f4':'#d6b986').font('Helvetica-Bold').fontSize(11).text('Prix du billet : '+new Intl.NumberFormat('fr-FR',{style:'currency',currency:'EUR'}).format(context.unitPriceCents/100),50,698,{width:w-100,align:'center'});
    const venueSize=Math.max(7,Math.min(12,(w-100)/(context.venue.length*0.52)));
    doc.fillColor(testMode?'#e0e2e6':'#d6b986').font('Helvetica-Bold').fontSize(venueSize).text(context.venue,50,728,{width:w-100,align:'center',lineBreak:false});
    doc.fillColor(testMode?'#aeb4bd':'#6f5d50').font('Helvetica').fontSize(8).text('Billet personnel : un contrôle par jour, pour chaque date de validité.',50,757,{width:w-100,align:'center'});
    if(testMode)doc.fillColor('#ffccd2').font('Helvetica-Bold').fontSize(9).text('DOCUMENT DE TEST — AUCUN ACCÈS À L’ÉVÉNEMENT',50,779,{width:w-100,align:'center'});
  }
  doc.end();
  return completion;
}

async function getOrCreateTestPdf(orderId,generatedPdf){
  const destination=getTestTicketPdfPath(orderId);
  await mkdir(path.dirname(destination),{recursive:true,mode:0o700});
  const readExisting=async()=>{
    const stat=await lstat(destination);
    if(!stat.isFile()||stat.isSymbolicLink()||stat.size<1000)throw new Error('Archive du billet test invalide.');
    const existing=await readFile(destination);
    if(existing.subarray(0,5).toString()!=='%PDF-')throw new Error('Archive du billet test invalide.');
    return existing;
  };
  try{return {pdf:await readExisting(),path:destination};}
  catch(error){if(error.code!=='ENOENT')throw error;}
  let handle;
  try{
    handle=await open(destination,'wx',0o600);
    await handle.writeFile(generatedPdf);
    await handle.sync();
    return {pdf:generatedPdf,path:destination};
  }catch(error){
    if(error.code!=='EEXIST')throw error;
    return {pdf:await readExisting(),path:destination};
  }finally{await handle?.close();}
}
export function buildTicketEmail(orderId,tickets,{testMode=process.env.LOCAL_STRIPE_TEST_MODE==='true',eventContext=null,optionsSummary=''}={}){
  const context=ticketContext(eventContext,orderId,tickets.length),amount=new Intl.NumberFormat('fr-FR',{style:'currency',currency:'EUR'}).format(context.unitPriceCents/100),eventName=context.name,dateLabel=context.dateLabel||'31 décembre 2026 — 2 janvier 2027';
  const attachmentFilename=testMode?'billets-red-carpet-experience-test.pdf':'billets-red-carpet-experience.pdf';
  const names=tickets.map(ticket=>'<li>'+escapeHtml(ticket.first_name)+' '+escapeHtml(ticket.last_name)+'</li>').join('');
  const notice=testMode?'<tr><td class="mail-pad" style="padding:0 36px 20px"><div class="mail-warning" style="background:#762631;color:#fff;padding:13px 16px;text-align:center;font:bold 12px Arial,sans-serif;letter-spacing:.04em">'+escapeHtml(TEST_TICKET_NOTICE)+'</div></td></tr>':'';
  const subject=(testMode?'[TEST — NON VALABLE POUR L’ENTRÉE] ':'')+'Vos billets nominatifs — '+eventName;
  const text=(testMode?TEST_TICKET_NOTICE+'. ':'')+'Votre réservation confirmée : '+tickets.length+' billet(s) nominatif(s) avec QR code en pièce jointe. Tarif unitaire : '+amount+'. Du '+dateLabel+'. '+context.venue+'. Référence : '+orderId.slice(0,8).toUpperCase()+'. '+optionsSummary;
  const html='<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style type="text/css">@media only screen and (max-width:600px){.mail-card{width:100%!important}.mail-pad{padding-left:20px!important;padding-right:20px!important}.mail-title{font-size:29px!important}.mail-outer{padding:10px!important}}</style></head><body style="margin:0;background:#090a0d;color:#f3f2ef;font-family:Arial,Helvetica,sans-serif"><table role="presentation" class="mail-outer" width="100%" cellspacing="0" cellpadding="0" style="width:100%;background:linear-gradient(135deg,#090a0d,#292c32 52%,#111216);padding:28px 12px"><tr><td align="center"><table role="presentation" class="mail-card" width="600" cellspacing="0" cellpadding="0" style="width:100%;max-width:600px;background:#111216;border:1px solid #727984;border-radius:12px;overflow:hidden"><tr><td class="mail-pad" style="padding:32px 36px 18px;border-bottom:1px solid #383d45"><p style="margin:0;color:#d7dbe1;font-size:12px;font-weight:bold;letter-spacing:.2em">EVENT FAMILY EXPERIENCE</p><p style="margin:10px 0 0;color:#9ea4ae;font-size:10px;letter-spacing:.16em">CONFIRMATION DE RÉSERVATION</p></td></tr>'+notice+'<tr><td class="mail-pad" style="padding:18px 36px 8px"><h1 class="mail-title" style="margin:0;color:#f2f3f5;font-family:Georgia,serif;font-size:37px;font-weight:500;line-height:1.08">'+escapeHtml(eventName)+'</h1><p style="margin:15px 0;color:#d1d4da;font-size:15px;line-height:1.65">Votre paiement est confirmé. Retrouvez en pièce jointe votre PDF contenant '+tickets.length+' billet(s) nominatif(s) et QR code(s).</p><p style="margin:10px 0;color:#b9bec7;font-size:14px">Tarif unitaire : <strong style="color:#eef0f3">'+escapeHtml(amount)+'</strong></p><p style="margin:10px 0;color:#b9bec7;font-size:14px">Dates : '+escapeHtml(dateLabel)+'</p><p style="margin:10px 0;color:#e0e2e6;font-size:14px">'+escapeHtml(context.venue)+'</p><ul style="padding-left:22px;color:#f4f4f4;font-size:14px;line-height:1.8">'+names+'</ul><p style="margin:18px 0;color:#9399a3;font-size:12px">Référence : '+escapeHtml(orderId.slice(0,8).toUpperCase())+'</p>'+ (optionsSummary?'<p style="margin:14px 0;color:#c9ced6;font-size:13px">'+escapeHtml(optionsSummary)+'</p>':'')+'<div style="border:1px solid #515761;background:#191b20;border-radius:7px;padding:14px;color:#d9dde3;font-size:13px">Pièce jointe : <strong>'+escapeHtml(attachmentFilename)+'</strong> · PDF</div><p style="margin:18px 0 0;color:#a8adb6;font-size:12px;line-height:1.6">Présentez le billet sur votre téléphone à l’entrée. Chaque QR code est individuel.</p></td></tr><tr><td class="mail-pad" style="padding:22px 36px;border-top:1px solid #383d45;color:#7f858e;font-size:11px;line-height:1.6">EVENT FAMILY EXPERIENCE · '+escapeHtml(eventName)+'</td></tr></table></td></tr></table></body></html>';
  return {subject,text,html,attachmentFilename,attachmentContentType:'application/pdf'};
}export function groupTicketRecipients(order,tickets,localTest=process.env.LOCAL_STRIPE_TEST_MODE==='true',testRecipient=process.env.SMTP_TEST_RECIPIENT){
  if(localTest)return new Map([[testRecipient,tickets]]);
  const groups=new Map([[order.email,tickets]]);
  for(const ticket of tickets){
    const email=ticket.email||order.email;
    if(email===order.email)continue;
    if(!groups.has(email))groups.set(email,[]);
    groups.get(email).push(ticket);
  }
  return groups;
}

export async function deliverOrder(orderId){
  const order=getOrder(orderId);
  if(!order||order.status!=='paid'||!isTicketSecretReady(process.env.TICKET_SECRET))return false;
  const localTest=process.env.LOCAL_STRIPE_TEST_MODE==='true';
  if(localTest&&!isLocalStripeSandboxAllowed(process.env,getEventCapacity(),projectRoot))return false;
  if(!claimMail(orderId))return false;
  try{
    const tickets=getTickets(orderId);
    if(tickets.length!==order.qty)throw new Error('Nombre de billets incohérent.');
    const eventContext=getEventByOrder(db,orderId);
    const preferences=eventContext?readEventPreferences(db,orderId,process.env.TICKET_SECRET):[];
    const requestedStay=preferences.filter(x=>x.stay.stayOnSite).reduce((n,x)=>n+x.stay.nights.length,0);
    const requestedMeals=preferences.reduce((n,x)=>n+(x.sensitive.meals||[]).filter(m=>m.attending).length,0);
    const optionsSummary=eventContext?`Préférences reçues : ${requestedStay} nuit(s) demandée(s) et ${requestedMeals} repas sélectionné(s). Hébergement et restauration à confirmer par l’organisateur.`:'';
    const groups=groupTicketRecipients(order,tickets,localTest,process.env.SMTP_TEST_RECIPIENT);
    const transporter=getMailTransport();
    for(const [recipient,ownTickets] of groups){
      if(wasRecipientSent(orderId,recipient))continue;
      let pdf=await buildTicketPdf(ownTickets,orderId,process.env.TICKET_SECRET,{eventContext,testMode:localTest});
      if(localTest)pdf=(await getOrCreateTestPdf(orderId,pdf)).pdf;
      const email=buildTicketEmail(orderId,ownTickets,{testMode:localTest,eventContext,optionsSummary});
      const {attachmentFilename,attachmentContentType,...message}=email;
      await transporter.sendMail({
        from:process.env.SMTP_FROM,to:recipient,...message,
        attachments:[{filename:attachmentFilename,content:pdf,contentType:attachmentContentType}]
      });      markRecipientSent(orderId,recipient);
    }
    finishMail(orderId,true);
    return true;
  }catch(error){
    finishMail(orderId,false,error?.message);
    console.error('Échec envoi billets',orderId,error?.code||error?.name||'delivery_error');
    return false;
  }
}



