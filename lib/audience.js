import crypto from 'node:crypto';
import {db} from './storage.js';
import {isValidEmail,escapeHtml} from './core.js';
import {isTicketSecretReady} from './payment-mode.js';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);

// Cette table est DISTINCTE de celle des commandes : une vente ne vaut jamais abonnement.
db.exec(`CREATE TABLE IF NOT EXISTS newsletter_contacts (
 id TEXT PRIMARY KEY,
 email TEXT NOT NULL UNIQUE,
 status TEXT NOT NULL CHECK(status IN ('pending','confirmed','unsubscribed')),
 requested_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 confirmed_at TEXT,
 unsubscribed_at TEXT,
 source TEXT NOT NULL DEFAULT 'achat',
 last_confirmation_sent_at TEXT,
 confirmation_claimed_at TEXT
);
CREATE INDEX IF NOT EXISTS newsletter_status_idx ON newsletter_contacts(status);
CREATE TABLE IF NOT EXISTS campaigns (
 id TEXT PRIMARY KEY,subject TEXT NOT NULL,body TEXT NOT NULL,link TEXT,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS campaign_deliveries (
 campaign_id TEXT NOT NULL REFERENCES campaigns(id),
 contact_id TEXT NOT NULL REFERENCES newsletter_contacts(id),
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','sending','sent','failed','skipped')),
 sent_at TEXT,error TEXT,
 PRIMARY KEY(campaign_id,contact_id)
);`);
if(!db.prepare('PRAGMA table_info(newsletter_contacts)').all().some(x=>x.name==='confirmation_claimed_at'))
  db.exec('ALTER TABLE newsletter_contacts ADD COLUMN confirmation_claimed_at TEXT');

function mac(id,purpose,secret){return crypto.createHmac('sha256',secret).update(`EFE-MAIL:${purpose}:${id}`).digest('base64url');}
export function audienceToken(id,purpose,secret){return `${id}.${mac(id,purpose,secret)}`;}
function idFromToken(token,purpose,secret){
  if(typeof token!=='string'||token.length>230)return null;
  const m=token.match(/^([0-9a-f-]{36})\.([A-Za-z0-9_-]{43})$/);
  if(!m||!isTicketSecretReady(secret))return null;
  const expected=mac(m[1],purpose,secret), a=Buffer.from(expected), b=Buffer.from(m[2]);
  return a.length===b.length&&crypto.timingSafeEqual(a,b)?m[1]:null;
}

export function getMailTransport(){
  return require('nodemailer').createTransport({host:process.env.SMTP_HOST,port:Number(process.env.SMTP_PORT||587),
    secure:Number(process.env.SMTP_PORT)===465,
    auth:{user:process.env.SMTP_USER,pass:process.env.SMTP_PASSWORD}});
}
function base(){return process.env.PUBLIC_URL.replace(/\/$/,'');}

// Renvoie false quand un contact est déjà confirmé, désinscrit ou en attente : pas de spam.
export function registerInterest(email){
  if(!isValidEmail(email))throw new Error('Email invalide.');
  email=email.trim().toLowerCase();
  const current=db.prepare('SELECT * FROM newsletter_contacts WHERE email=?').get(email);
  if(current){
    if(current.status==='unsubscribed'){
      // Nouveau consentement explicite depuis la case acheteur : un nouveau double opt-in est requis.
      db.prepare("UPDATE newsletter_contacts SET status='pending',requested_at=CURRENT_TIMESTAMP,confirmed_at=NULL,unsubscribed_at=NULL,last_confirmation_sent_at=NULL,confirmation_claimed_at=NULL,source='achat' WHERE id=?").run(current.id);
    } else if(current.status==='pending' && (current.last_confirmation_sent_at===null || current.last_confirmation_sent_at < new Date(Date.now()-24*60*60*1000).toISOString().replace('T',' ').slice(0,19))){
      return {id:current.id,email};
    } else return null;
    return {id:current.id,email};
  }
  const id=crypto.randomUUID();
  db.prepare("INSERT INTO newsletter_contacts(id,email,status,source) VALUES(?,?,'pending','achat')").run(id,email);
  return {id,email};
}
export async function sendOptinConfirmation(contact,transport){
  if(!isTicketSecretReady(process.env.TICKET_SECRET))return false;
  const claim=db.prepare("UPDATE newsletter_contacts SET confirmation_claimed_at=CURRENT_TIMESTAMP WHERE id=? AND status='pending' AND (last_confirmation_sent_at IS NULL OR last_confirmation_sent_at<datetime('now','-24 hours')) AND (confirmation_claimed_at IS NULL OR confirmation_claimed_at<datetime('now','-15 minutes'))").run(contact.id);
  if(!claim.changes)return false;
  const token=audienceToken(contact.id,'confirm',process.env.TICKET_SECRET);
  const url=base()+'/confirmer-abonnement.html?token='+encodeURIComponent(token);
  try{
    const mailer=transport||getMailTransport();
    await mailer.sendMail({from:process.env.SMTP_FROM,to:contact.email,
      subject:'Confirmez votre inscription — Event Family Experience',
      text:'Vous avez demandé à recevoir les annonces des prochaines soirées EVENT FAMILY EXPERIENCE. Confirmez votre adresse ici : '+url+'\nSi vous n’avez rien demandé, ignorez ce message.',
      html:'<div style="font-family:Arial,sans-serif;background:#111;color:#fff;padding:30px"><h2 style="color:#d1b67f">EVENT FAMILY EXPERIENCE</h2><p>Vous avez demandé à recevoir les annonces de nos prochaines soirées.</p><p><a style="color:#d1b67f" href="'+escapeHtml(url)+'">Confirmer mon abonnement</a></p><p>Si vous n’avez rien demandé, ignorez ce message.</p></div>'});
    db.prepare("UPDATE newsletter_contacts SET last_confirmation_sent_at=CURRENT_TIMESTAMP,confirmation_claimed_at=NULL WHERE id=? AND status='pending'").run(contact.id);
    return true;
  }catch(e){db.prepare('UPDATE newsletter_contacts SET confirmation_claimed_at=NULL WHERE id=?').run(contact.id);throw e;}
}
export function confirmSubscription(token,secret){
  const id=idFromToken(token,'confirm',secret);
  if(!id)return false;
  const r=db.prepare("UPDATE newsletter_contacts SET status='confirmed',confirmed_at=CURRENT_TIMESTAMP WHERE id=? AND status='pending'").run(id);
  return r.changes===1||Boolean(db.prepare("SELECT 1 FROM newsletter_contacts WHERE id=? AND status='confirmed'").get(id));
}
export function unsubscribe(token,secret){
  const id=idFromToken(token,'unsubscribe',secret);
  if(!id)return false;
  const r=db.prepare("UPDATE newsletter_contacts SET status='unsubscribed',unsubscribed_at=CURRENT_TIMESTAMP WHERE id=?").run(id);
  return r.changes===1;
}
export function getAudienceStats(){
  const counts=db.prepare("SELECT status,COUNT(*) AS amount FROM newsletter_contacts GROUP BY status").all();
  return Object.assign({pending:0,confirmed:0,unsubscribed:0},...counts.map(x=>({[x.status]:x.amount})));
}
export function createCampaign({subject,body,link}){
  if(typeof subject!=='string'||subject.trim().length<4||subject.trim().length>120)throw new Error('Sujet : 4 à 120 caractères.');
  if(typeof body!=='string'||body.trim().length<20||body.trim().length>4000)throw new Error('Message : 20 à 4 000 caractères.');
  if(link && (typeof link!=='string'||link.length>500||!/^https:\/\/[^\s]+$/i.test(link)))throw new Error('Lien HTTPS invalide.');
  const id=crypto.randomUUID();
  db.exec('BEGIN IMMEDIATE');
  try{
    db.prepare('INSERT INTO campaigns(id,subject,body,link) VALUES(?,?,?,?)').run(id,subject.trim(),body.trim(),link||null);
    db.prepare("INSERT INTO campaign_deliveries(campaign_id,contact_id) SELECT ?,id FROM newsletter_contacts WHERE status='confirmed'").run(id);
    db.exec('COMMIT');
  }catch(e){db.exec('ROLLBACK');throw e;}
  return {id,...getCampaignStats(id)};
}
export function getCampaignStats(id){
  const campaign=db.prepare('SELECT id,subject,created_at FROM campaigns WHERE id=?').get(id);
  if(!campaign)return null;
  const counts=db.prepare('SELECT status,COUNT(*) AS amount FROM campaign_deliveries WHERE campaign_id=? GROUP BY status').all(id);
  return {campaign,counts:Object.assign({pending:0,sent:0,failed:0,skipped:0,sending:0},...counts.map(x=>({[x.status]:x.amount})))};
}
export function listCampaigns(){return db.prepare('SELECT id,subject,created_at FROM campaigns ORDER BY created_at DESC LIMIT 12').all().map(c=>getCampaignStats(c.id));}
export async function sendCampaignBatch(id,{max=15}={}){
  const campaign=db.prepare('SELECT * FROM campaigns WHERE id=?').get(id);
  if(!campaign)throw new Error('Campagne introuvable.');
  // Les envois interrompus suite à un redémarrage sont réessayables après 15 minutes.
  db.prepare("UPDATE campaign_deliveries SET status='failed',error='Envoi interrompu' WHERE campaign_id=? AND status='sending' AND sent_at < datetime('now','-15 minutes')").run(id);
  const rows=db.prepare(`SELECT d.contact_id,c.email,c.status FROM campaign_deliveries d JOIN newsletter_contacts c ON d.contact_id=c.id
     WHERE d.campaign_id=? AND d.status IN ('pending','failed') ORDER BY CASE WHEN d.status='pending' THEN 0 ELSE 1 END, d.rowid LIMIT ?`).all(id,max);
  for(const row of rows){
    if(row.status!=='confirmed'){
      db.prepare("UPDATE campaign_deliveries SET status='skipped',error='Désinscription' WHERE campaign_id=? AND contact_id=?").run(id,row.contact_id);
      continue;
    }
    const claimed=db.prepare("UPDATE campaign_deliveries SET status='sending',sent_at=CURRENT_TIMESTAMP WHERE campaign_id=? AND contact_id=? AND status IN ('pending','failed')").run(id,row.contact_id);
    if(!claimed.changes)continue;
    try{
      const unsubscribeUrl=`${base()}/desabonnement.html?token=${encodeURIComponent(audienceToken(row.contact_id,'unsubscribe',process.env.TICKET_SECRET))}`;
      const rawBody=escapeHtml(campaign.body).replace(/\n/g,'<br>');
      const url=campaign.link?`<p><a style="color:#d1b67f" href="${escapeHtml(campaign.link)}">Découvrir la soirée ↗</a></p>`:'';
      await getMailTransport().sendMail({from:process.env.SMTP_FROM,to:row.email,subject:campaign.subject,
        text:`${campaign.body}${campaign.link?'\n\n'+campaign.link:''}\n\nNe plus recevoir les annonces : ${unsubscribeUrl}`,
        html:`<div style="background:#100e12;color:#f6efe7;font:15px/1.7 Arial,sans-serif;padding:28px"><h2 style="color:#d1b67f">EVENT FAMILY EXPERIENCE</h2><h1>${escapeHtml(campaign.subject)}</h1><p>${rawBody}</p>${url}<hr style="border:0;border-top:1px solid #564939"><p style="font-size:12px"><a style="color:#d1b67f" href="${escapeHtml(unsubscribeUrl)}">Se désabonner des annonces</a></p></div>`,
        headers:{'List-Unsubscribe':`<${unsubscribeUrl}>`}});
      db.prepare("UPDATE campaign_deliveries SET status='sent',sent_at=CURRENT_TIMESTAMP,error=NULL WHERE campaign_id=? AND contact_id=?").run(id,row.contact_id);
    }catch(e){
      db.prepare("UPDATE campaign_deliveries SET status='failed',error=? WHERE campaign_id=? AND contact_id=?").run(String(e?.message||e).slice(0,200),id,row.contact_id);
    }
  }
  return getCampaignStats(id);
}
