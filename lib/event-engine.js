import crypto from 'node:crypto';
import {EVENT,isValidEmail} from './core.js';
export const REFERENCE_EVENT_ID='efe-red-carpet-2026';
export const REFERENCE_EVENT_SLUG='the-red-carpet-experience';
export const REFERENCE_CATEGORY_ID='cat-red-carpet-standard';
const ROOM_TYPES=new Set(['single','double','triple','quad','collective','no_preference']);
const RESTRICTIONS=new Set(['halal','kosher','vegetarian','vegan','no_pork','gluten_free','lactose_free','allergy','other']);
const SERVICES=new Set(['breakfast','lunch','dinner']);
const isDate=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&!Number.isNaN(Date.parse(x+'T00:00:00Z'));
const uuid=()=>crypto.randomUUID(),hash=x=>crypto.createHash('sha256').update(String(x)).digest('hex');
const table=(db,n)=>Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(n));
const parsed=(x,fallback)=>{try{return JSON.parse(x||'')}catch{return fallback}};
const safeEventAsset=v=>typeof v==='string'&&/^\/assets\/(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_.-]{1,120}$/.test(v)&&!v.split('/').some(part=>part==='.'||part==='..')?v:null;
function applyEventSchema(db,{seedReference=false,capacity}={}){
 if(!table(db,'orders')||!table(db,'tickets'))throw Error('Legacy ticket schema is required.');
 db.exec('PRAGMA foreign_keys=ON;'+
 'CREATE TABLE IF NOT EXISTS events(id TEXT PRIMARY KEY,slug TEXT NOT NULL UNIQUE,name TEXT NOT NULL,organizer TEXT NOT NULL,description TEXT NOT NULL DEFAULT \'\',poster_path TEXT,logo_path TEXT,theme_json TEXT NOT NULL DEFAULT \'{}\',start_date TEXT NOT NULL,end_date TEXT NOT NULL,venue_region TEXT NOT NULL DEFAULT \'\',venue_name TEXT NOT NULL DEFAULT \'\',venue_address TEXT NOT NULL DEFAULT \'\',venue_confirmed INTEGER NOT NULL DEFAULT 0 CHECK(venue_confirmed IN (0,1)),capacity INTEGER CHECK(capacity IS NULL OR capacity>0),currency TEXT NOT NULL DEFAULT \'eur\',status TEXT NOT NULL DEFAULT \'draft\' CHECK(status IN (\'draft\',\'published\',\'archived\')),modules_json TEXT NOT NULL DEFAULT \'{}\',program_json TEXT NOT NULL DEFAULT \'[]\',created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,archived_at TEXT);'+
 'CREATE TABLE IF NOT EXISTS event_ticket_categories(id TEXT PRIMARY KEY,event_id TEXT NOT NULL REFERENCES events(id),name TEXT NOT NULL,description TEXT NOT NULL DEFAULT \'\',price_cents INTEGER NOT NULL CHECK(price_cents>=0),currency TEXT NOT NULL DEFAULT \'eur\',quantity_limit INTEGER CHECK(quantity_limit IS NULL OR quantity_limit>0),active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),sort_order INTEGER NOT NULL DEFAULT 0,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,UNIQUE(event_id,name));'+
 'CREATE TABLE IF NOT EXISTS event_reservations(order_id TEXT PRIMARY KEY REFERENCES orders(id),event_id TEXT NOT NULL REFERENCES events(id),category_id TEXT NOT NULL REFERENCES event_ticket_categories(id),details_hash TEXT,summary_json TEXT NOT NULL DEFAULT \'{}\',legacy_import INTEGER NOT NULL DEFAULT 0 CHECK(legacy_import IN (0,1)),created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);'+
 'CREATE INDEX IF NOT EXISTS event_reservations_event_idx ON event_reservations(event_id,created_at);'+
 'CREATE TABLE IF NOT EXISTS event_participant_preferences(order_id TEXT NOT NULL REFERENCES orders(id),participant_index INTEGER NOT NULL CHECK(participant_index>=0),stay_json TEXT NOT NULL DEFAULT \'{}\',sensitive_blob TEXT NOT NULL,consent_at TEXT NOT NULL,updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,PRIMARY KEY(order_id,participant_index));'+
 'CREATE TABLE IF NOT EXISTS event_rooms(id TEXT PRIMARY KEY,event_id TEXT NOT NULL REFERENCES events(id),name TEXT NOT NULL,room_type TEXT NOT NULL CHECK(room_type IN (\'single\',\'double\',\'triple\',\'quad\',\'collective\')),capacity INTEGER NOT NULL CHECK(capacity>0),active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,UNIQUE(event_id,name));'+
 'CREATE TABLE IF NOT EXISTS event_room_nights(room_id TEXT NOT NULL REFERENCES event_rooms(id),night TEXT NOT NULL,capacity INTEGER NOT NULL CHECK(capacity>0),PRIMARY KEY(room_id,night));'+
 'CREATE TABLE IF NOT EXISTS event_room_assignments(id TEXT PRIMARY KEY,event_id TEXT NOT NULL REFERENCES events(id),order_id TEXT NOT NULL REFERENCES orders(id),participant_index INTEGER NOT NULL CHECK(participant_index>=0),room_id TEXT NOT NULL REFERENCES event_rooms(id),night TEXT NOT NULL,status TEXT NOT NULL DEFAULT \'confirmed\' CHECK(status IN (\'proposed\',\'confirmed\',\'cancelled\')),assigned_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,UNIQUE(order_id,participant_index,night));'+
 'CREATE INDEX IF NOT EXISTS event_room_assignments_room_night_idx ON event_room_assignments(room_id,night,status);'+
 'CREATE TABLE IF NOT EXISTS event_notification_recipients(event_id TEXT NOT NULL REFERENCES events(id),role TEXT NOT NULL CHECK(role IN (\'finance\',\'operations\',\'accommodation\',\'catering\')),email TEXT NOT NULL,active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,PRIMARY KEY(event_id,role,email));'+
 'CREATE TABLE IF NOT EXISTS event_audit(id INTEGER PRIMARY KEY AUTOINCREMENT,event_id TEXT NOT NULL REFERENCES events(id),actor TEXT NOT NULL DEFAULT \'admin\',action TEXT NOT NULL,reference TEXT,details_json TEXT NOT NULL DEFAULT \'{}\',created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);');
 let mapped=0;
 if(seedReference){
  let cap=capacity;if(cap===undefined&&table(db,'event_capacity'))cap=db.prepare('SELECT capacity FROM event_capacity WHERE id=1').get()?.capacity??null;
  if(cap!==null&&(!Number.isSafeInteger(cap)||cap<1))throw Error('Event capacity is invalid.');
  const theme={background:'#080a0e',surface:'#15181e',accent:'#c9ced6',gradient:'linear-gradient(140deg,#080a0e,#252a31 55%,#0c0e12)'};
  const modules={tickets:true,accommodation:true,catering:true,notifications:true};
  db.prepare('INSERT OR IGNORE INTO events(id,slug,name,organizer,description,theme_json,start_date,end_date,venue_region,venue_name,venue_address,venue_confirmed,capacity,currency,status,modules_json,program_json) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
   .run(REFERENCE_EVENT_ID,REFERENCE_EVENT_SLUG,EVENT.name,EVENT.organizer,'Experience evenementielle sur plusieurs jours.',JSON.stringify(theme),EVENT.firstDay,EVENT.lastDay,'Yvelines','','',0,cap,EVENT.currency,'published',JSON.stringify(modules),'[]');
  db.prepare('INSERT OR IGNORE INTO event_ticket_categories(id,event_id,name,description,price_cents,currency,quantity_limit,active,sort_order) VALUES(?,?,?,?,?,?,?,?,?)')
   .run(REFERENCE_CATEGORY_ID,REFERENCE_EVENT_ID,'Billet 3 jours','Acces nominatif aux trois dates de l evenement.',EVENT.priceCents,EVENT.currency,null,1,0);
  const before=db.prepare('SELECT COUNT(*) n FROM event_reservations WHERE legacy_import=1').get().n;
  db.prepare("INSERT OR IGNORE INTO event_reservations(order_id,event_id,category_id,summary_json,legacy_import) SELECT o.id,?,?,'{}',1 FROM orders o").run(REFERENCE_EVENT_ID,REFERENCE_CATEGORY_ID);
  mapped=db.prepare('SELECT COUNT(*) n FROM event_reservations WHERE legacy_import=1').get().n-before;
 }
 return {legacyOrdersMapped:mapped};
}
export function migrateEventSchema(db,options={}){db.exec('PRAGMA foreign_keys=ON; BEGIN IMMEDIATE;');try{const result=applyEventSchema(db,options);db.exec('COMMIT;');return result;}catch(error){try{db.exec('ROLLBACK;')}catch{}throw error;}}
export function eventSchemaReady(db){return ['events','event_ticket_categories','event_reservations','event_participant_preferences','event_rooms','event_room_nights','event_room_assignments','event_notification_recipients','event_audit'].every(x=>table(db,x))}
function slug(v){if(typeof v!=='string'||!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(v)||v.length>80)throw Error('Slug must use lowercase letters, digits and hyphens.');return v}
function eventRow(r){return r?{...r,venue_confirmed:!!r.venue_confirmed,modules:parsed(r.modules_json,{}),theme:parsed(r.theme_json,{}),program:parsed(r.program_json,[])}:null}
export function getEvent(db,key){return eventSchemaReady(db)?eventRow(db.prepare('SELECT * FROM events WHERE id=? OR slug=?').get(key,key)):null}
export function listEvents(db,includeArchived=false){return eventSchemaReady(db)?db.prepare('SELECT * FROM events '+(includeArchived?'':"WHERE status<>'archived' ")+'ORDER BY start_date,id').all().map(eventRow):[]}
export function getEventCategories(db,eventId,activeOnly=false){return eventSchemaReady(db)?db.prepare('SELECT * FROM event_ticket_categories WHERE event_id=? '+(activeOnly?'AND active=1 ':'')+'ORDER BY sort_order,name').all(eventId):[]}
export function getEventByOrder(db,orderId){if(!eventSchemaReady(db))return null;const row=db.prepare('SELECT e.*,c.id category_id,c.name category_name,c.price_cents,r.summary_json FROM event_reservations r JOIN events e ON e.id=r.event_id JOIN event_ticket_categories c ON c.id=r.category_id WHERE r.order_id=?').get(orderId);if(!row)return null;const snapshot=parsed(row.summary_json,{}).categorySnapshot;if(snapshot&&Number.isSafeInteger(snapshot.priceCents)){row.category_name=snapshot.name||row.category_name;row.price_cents=snapshot.priceCents;}return eventRow(row)}
function cleanEvent(x){
 if(!x||typeof x!=='object'||Array.isArray(x))throw Error('Event configuration is invalid.');
 const name=typeof x.name==='string'?x.name.trim():'',organizer=typeof x.organizer==='string'?x.organizer.trim():'';
 if(!name||name.length>120||!organizer||organizer.length>120)throw Error('Event name and organizer are required.');
 const s=slug(x.slug),start=x.startDate,end=x.endDate; if(!isDate(start)||!isDate(end)||start>end)throw Error('Event dates are invalid.');
 const region=typeof x.venueRegion==='string'?x.venueRegion.trim().slice(0,120):'',venueName=typeof x.venueName==='string'?x.venueName.trim().slice(0,160):'',address=typeof x.venueAddress==='string'?x.venueAddress.trim().slice(0,300):'',confirmed=x.venueConfirmed===true;
 if(confirmed&&(!venueName||!address))throw Error('A confirmed venue requires a name and address.');
 const cap=x.capacity===null||x.capacity===''||x.capacity===undefined?null:Number(x.capacity);
 if(cap!==null&&(!Number.isSafeInteger(cap)||cap<1||cap>1000000))throw Error('Capacity must be a positive whole number.');
 const theme=x.theme&&typeof x.theme==='object'&&!Array.isArray(x.theme)?x.theme:{},color=v=>typeof v==='string'&&/^#[0-9a-f]{6}$/i.test(v)?v:null;
 const safeTheme={background:color(theme.background)||'#080a0e',surface:color(theme.surface)||'#15181e',accent:color(theme.accent)||'#c9ced6',gradient:typeof theme.gradient==='string'&&/^linear-gradient\([\w\s#(),.%+-]{1,180}\)$/.test(theme.gradient)?theme.gradient:'linear-gradient(140deg,#080a0e,#252a31 55%,#0c0e12)'};
 const modules={tickets:true,accommodation:x.modules?.accommodation===true,catering:x.modules?.catering===true,notifications:x.modules?.notifications===true};
 const asset=safeEventAsset;
 const program=Array.isArray(x.program)?x.program.slice(0,100).map(p=>{if(!p||typeof p!=='object')throw Error('Program entry is invalid.');return {title:String(p.title||'').trim().slice(0,140),description:String(p.description||'').trim().slice(0,800),date:isDate(p.date)?p.date:null,startsAt:typeof p.startsAt==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(p.startsAt)?p.startsAt:'',endsAt:typeof p.endsAt==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(p.endsAt)?p.endsAt:''}}):[];
 return {name,organizer,slug:s,startDate:start,endDate:end,venueRegion:region,venueName,address,venueConfirmed:confirmed,capacity:cap,description:typeof x.description==='string'?x.description.trim().slice(0,4000):'',posterPath:asset(x.posterPath),logoPath:asset(x.logoPath),theme:safeTheme,modules,program,status:['draft','published'].includes(x.status)?x.status:'draft'};
}
function audit(db,eventId,action,reference=null,details={}){db.prepare('INSERT INTO event_audit(event_id,action,reference,details_json) VALUES(?,?,?,?)').run(eventId,action,reference,JSON.stringify(details))}
export function createEvent(db,x){
 if(!eventSchemaReady(db))throw Error('Event schema is not enabled.');
 const v=cleanEvent(x),id='evt_'+uuid();
 db.prepare('INSERT INTO events(id,slug,name,organizer,description,poster_path,logo_path,theme_json,start_date,end_date,venue_region,venue_name,venue_address,venue_confirmed,capacity,currency,status,modules_json,program_json) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
 .run(id,v.slug,v.name,v.organizer,v.description,v.posterPath,v.logoPath,JSON.stringify(v.theme),v.startDate,v.endDate,v.venueRegion,v.venueName,v.address,v.venueConfirmed?1:0,v.capacity,'eur',v.status,JSON.stringify(v.modules),JSON.stringify(v.program));
 audit(db,id,'event_created',null,{slug:v.slug,status:v.status});return getEvent(db,id);
}
export function updateEvent(db,id,x){
 const old=getEvent(db,id);if(!old||old.status==='archived')throw Error('Event is unavailable.');
 const v=cleanEvent(x);
 const history=db.prepare('SELECT COUNT(*) n FROM event_reservations WHERE event_id=?').get(id).n;
 if(history&&old.slug!==v.slug)throw Error('Event slug cannot change after reservations exist because issued QR codes are bound to it.');
 if(history&&(old.start_date!==v.startDate||old.end_date!==v.endDate))throw Error('Event dates cannot change after reservations exist; create a new event version.');
 const usage=getEventCapacityStats(db,id);if(v.capacity!==null&&v.capacity<usage.sold+usage.reserved)throw Error('Capacity cannot be lower than sold and reserved tickets.');
 const validNights=new Set(allowedNights({...old,start_date:v.startDate,end_date:v.endDate}));
 const nights=[...validNights];
 const outOfRange=db.prepare('SELECT 1 FROM event_room_nights n JOIN event_rooms r ON r.id=n.room_id WHERE r.event_id=? AND n.night NOT IN ('+nights.map(()=>'?').join(',')+') LIMIT 1').get(id,...nights);
 if(outOfRange)throw Error('Event dates cannot exclude configured room inventory.');
 db.prepare('UPDATE events SET slug=?,name=?,organizer=?,description=?,poster_path=?,logo_path=?,theme_json=?,start_date=?,end_date=?,venue_region=?,venue_name=?,venue_address=?,venue_confirmed=?,capacity=?,status=?,modules_json=?,program_json=?,updated_at=CURRENT_TIMESTAMP WHERE id=?')
 .run(v.slug,v.name,v.organizer,v.description,v.posterPath,v.logoPath,JSON.stringify(v.theme),v.startDate,v.endDate,v.venueRegion,v.venueName,v.address,v.venueConfirmed?1:0,v.capacity,v.status,JSON.stringify(v.modules),JSON.stringify(v.program),id);
 audit(db,id,'event_updated',null,{slug:v.slug,status:v.status});return getEvent(db,id);
}
export function duplicateEvent(db,id,newSlug){
 const e=getEvent(db,id);if(!e)throw Error('Event is unavailable.');
 const copy=createEvent(db,{name:e.name+' (copy)',slug:newSlug,organizer:e.organizer,description:e.description,startDate:e.start_date,endDate:e.end_date,venueRegion:e.venue_region,venueName:e.venue_name,venueAddress:e.venue_address,venueConfirmed:false,capacity:null,theme:e.theme,modules:e.modules,posterPath:e.poster_path,logoPath:e.logo_path,status:'draft',program:e.program});
 for(const c of getEventCategories(db,id))db.prepare('INSERT INTO event_ticket_categories(id,event_id,name,description,price_cents,currency,quantity_limit,active,sort_order) VALUES(?,?,?,?,?,?,?,?,?)').run('cat_'+uuid(),copy.id,c.name,c.description,c.price_cents,c.currency,c.quantity_limit,c.active,c.sort_order);
 for(const r of db.prepare('SELECT name,room_type,capacity,active FROM event_rooms WHERE event_id=?').all(id))db.prepare('INSERT INTO event_rooms(id,event_id,name,room_type,capacity,active) VALUES(?,?,?,?,?,?)').run('room_'+uuid(),copy.id,r.name,r.room_type,r.capacity,r.active);
 audit(db,copy.id,'event_duplicated',id);return getEvent(db,copy.id);
}
export function archiveEvent(db,id){
 const r=db.prepare("UPDATE events SET status='archived',archived_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP WHERE id=? AND status<>'archived'").run(id);
 if(r.changes)audit(db,id,'event_archived');return r.changes===1;
}
export function publicEvent(db,slugValue){
 const e=getEvent(db,slugValue);if(!e||e.status!=='published')return null;
 const cats=getEventCategories(db,e.id,true);
 const rooms=e.modules.accommodation===true?db.prepare('SELECT id,name,room_type,capacity FROM event_rooms WHERE event_id=? AND active=1 ORDER BY name').all(e.id).map(r=>({id:r.id,name:r.name,roomType:r.room_type,capacity:r.capacity})):[];
 return {id:e.id,slug:e.slug,name:e.name,organizer:e.organizer,description:e.description,posterPath:safeEventAsset(e.poster_path),logoPath:safeEventAsset(e.logo_path),theme:e.theme,startDate:e.start_date,endDate:e.end_date,venueRegion:e.venue_region,venueConfirmed:e.venue_confirmed,venueLabel:e.venue_confirmed?[e.venue_name,e.venue_address].filter(Boolean).join(', '):e.venue_region?e.venue_region+' - lieu exact a confirmer':'Lieu a confirmer',capacity:e.capacity,modules:e.modules,program:e.program,rooms,categories:cats.map(c=>({id:c.id,name:c.name,description:c.description,priceCents:c.price_cents,currency:c.currency,quantityLimit:c.quantity_limit})),capacityStats:getEventCapacityStats(db,e.id)};
}
export function createTicketCategory(db,eventId,x){
 if(!getEvent(db,eventId))throw Error('Event is unavailable.');
 const name=typeof x?.name==='string'?x.name.trim():'',price=Number(x?.priceCents),limit=x?.quantityLimit===null||x?.quantityLimit===''||x?.quantityLimit===undefined?null:Number(x.quantityLimit);
 if(!name||name.length>100||!Number.isSafeInteger(price)||price<0||price>10000000||limit!==null&&(!Number.isSafeInteger(limit)||limit<1))throw Error('Ticket category values are invalid.');
 const id='cat_'+uuid();db.prepare('INSERT INTO event_ticket_categories(id,event_id,name,description,price_cents,currency,quantity_limit,active,sort_order) VALUES(?,?,?,?,?,?,?,?,?)').run(id,eventId,name,String(x.description||'').trim().slice(0,800),price,'eur',limit,x.active===false?0:1,Number.isInteger(x.sortOrder)?x.sortOrder:0);
 audit(db,eventId,'ticket_category_created',id,{priceCents:price});return db.prepare('SELECT * FROM event_ticket_categories WHERE id=?').get(id);
}
export function updateTicketCategory(db,eventId,categoryId,x){
 const old=db.prepare('SELECT * FROM event_ticket_categories WHERE id=? AND event_id=?').get(categoryId,eventId);if(!old)throw Error('Ticket category is unavailable.');
 const name=typeof x?.name==='string'?x.name.trim():'',price=Number(x?.priceCents),limit=x?.quantityLimit===null||x?.quantityLimit===''||x?.quantityLimit===undefined?null:Number(x.quantityLimit);
 if(!name||name.length>100||!Number.isSafeInteger(price)||price<0||price>10000000||limit!==null&&(!Number.isSafeInteger(limit)||limit<1))throw Error('Ticket category values are invalid.');
 if(x.active===false){const used=db.prepare("SELECT COALESCE(SUM(o.qty),0) n FROM orders o JOIN event_reservations r ON r.order_id=o.id WHERE r.category_id=? AND (o.status IN ('paid','paid_review','refund_pending') OR (o.status='pending' AND o.hold_expires_at>unixepoch()))").get(categoryId).n;if(used>0)throw Error('A category with active or issued reservations cannot be deactivated.');}
 if(limit!==null){const used=db.prepare("SELECT COALESCE(SUM(o.qty),0) n FROM orders o JOIN event_reservations r ON r.order_id=o.id WHERE r.category_id=? AND (o.status IN ('paid','paid_review','refund_pending') OR (o.status='pending' AND o.hold_expires_at>unixepoch()))").get(categoryId).n;if(limit<used)throw Error('Category limit cannot be lower than sold or reserved tickets.');}
 db.prepare('UPDATE event_ticket_categories SET name=?,description=?,price_cents=?,quantity_limit=?,active=?,sort_order=? WHERE id=? AND event_id=?').run(name,String(x.description||'').trim().slice(0,800),price,limit,x.active===false?0:1,Number.isInteger(x.sortOrder)?x.sortOrder:old.sort_order,categoryId,eventId);
 audit(db,eventId,'ticket_category_updated',categoryId,{priceCents:price,active:x.active!==false});return db.prepare('SELECT * FROM event_ticket_categories WHERE id=?').get(categoryId);
}
export function getEventCapacityStats(db,id){
 const e=db.prepare('SELECT capacity FROM events WHERE id=?').get(id);if(!e)return null;
 const sold=db.prepare("SELECT COALESCE(SUM(o.qty),0) n FROM orders o JOIN event_reservations r ON r.order_id=o.id WHERE r.event_id=? AND o.status IN ('paid','paid_review','refund_pending')").get(id).n;
 const held=db.prepare("SELECT COALESCE(SUM(o.qty),0) n FROM orders o JOIN event_reservations r ON r.order_id=o.id WHERE r.event_id=? AND o.status='pending' AND o.hold_expires_at>unixepoch()").get(id).n;
 return {capacity:e.capacity,sold,reserved:held,available:e.capacity===null?null:Math.max(0,e.capacity-sold-held)};
}
function allowedNights(e){const arr=[];for(let t=Date.parse(e.start_date+'T00:00:00Z');t<Date.parse(e.end_date+'T00:00:00Z');t+=86400000)arr.push(new Date(t).toISOString().slice(0,10));return arr}
function eventDates(e){const arr=[];for(let t=Date.parse(e.start_date+'T00:00:00Z');t<=Date.parse(e.end_date+'T00:00:00Z');t+=86400000)arr.push(new Date(t).toISOString().slice(0,10));return arr}
function sensitiveCipher(data,secret){
 if(typeof secret!=='string'||secret.length<32)throw Error('Sensitive-data encryption key is unavailable.');
 const key=Buffer.from(crypto.hkdfSync('sha256',Buffer.from(secret),Buffer.from('EFE-event-preferences-v1'),Buffer.from('sensitive-fields'),32)),iv=crypto.randomBytes(12),cipher=crypto.createCipheriv('aes-256-gcm',key,iv),body=Buffer.concat([cipher.update(JSON.stringify(data),'utf8'),cipher.final()]);
 return Buffer.concat([iv,cipher.getAuthTag(),body]).toString('base64url');
}
function sensitivePlain(blob,secret){
 const buf=Buffer.from(blob,'base64url');if(buf.length<29)throw Error('Sensitive preferences are invalid.'); const key=Buffer.from(crypto.hkdfSync('sha256',Buffer.from(secret||''),Buffer.from('EFE-event-preferences-v1'),Buffer.from('sensitive-fields'),32)),dec=crypto.createDecipheriv('aes-256-gcm',key,buf.subarray(0,12));dec.setAuthTag(buf.subarray(12,28));
 return JSON.parse(Buffer.concat([dec.update(buf.subarray(28)),dec.final()]).toString('utf8'));
}
function normalizeOne(x,e,secret,index,roomIds=new Set()){
 const stay=x?.stayOnSite===true,nights=Array.isArray(x?.nights)?Array.from(new Set(x.nights)):[],allowed=allowedNights(e),dates=eventDates(e);
 if(!stay&&nights.length||stay&&(!nights.length||nights.some(n=>!allowed.includes(n)))||nights.length>14)throw Error('Stay nights are invalid.');
 const room=ROOM_TYPES.has(x?.roomType)?x.roomType:'no_preference',occupants=Number.isInteger(x?.requestedOccupants)?x.requestedOccupants:1;
 const preferredRoomId=typeof x?.preferredRoomId==='string'&&roomIds.has(x.preferredRoomId)?x.preferredRoomId:null;
 if(x?.preferredRoomId&&!preferredRoomId)throw Error('Preferred room is not available for this event.');
 if(!stay&&preferredRoomId)throw Error('Preferred room requires an accommodation request.');
 if(occupants<1||occupants>16)throw Error('Requested room size is invalid.');
 const arrival=typeof x?.arrivalTime==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(x.arrivalTime)?x.arrivalTime:null;
 const meals=Array.isArray(x?.meals)?x.meals:[],seen=new Set();
 if(meals.length>20)throw Error('Meal selection is invalid.');
 const cleanMeals=meals.map(m=>{if(!dates.includes(m?.date)||!SERVICES.has(m?.service))throw Error('Meal selection date or service is invalid.');const k=m.date+':'+m.service;if(seen.has(k))throw Error('Duplicate meal selection.');seen.add(k);return {date:m.date,service:m.service,attending:m.attending===true}});
 const codes=Array.isArray(x?.dietaryRestrictions)?Array.from(new Set(x.dietaryRestrictions)):[];
 if(codes.some(c=>!RESTRICTIONS.has(c)))throw Error('Dietary restrictions are invalid.');
 const allergies=typeof x?.allergies==='string'?x.allergies.trim().slice(0,1000):'',other=typeof x?.otherDietary==='string'?x.otherDietary.trim().slice(0,500):'';
 if((codes.length||allergies||other)&&x?.sensitiveDataConsent!==true)throw Error('Explicit consent is required for dietary details.');
 const share=Array.isArray(x?.shareWith)?x.shareWith.slice(0,3).map(v=>String(v).trim().slice(0,80)).filter(Boolean):[];
 const extraAccommodationRequest=typeof x?.extraAccommodationRequest==='string'?x.extraAccommodationRequest.trim().slice(0,500):'';
 const plain={meals:cleanMeals,dietaryRestrictions:codes,allergies,otherDietary:other,shareWith:share,extraAccommodationRequest};
 const stayData={stayOnSite:stay,nights:nights.sort(),arrivalTime:arrival,roomType:room,preferredRoomId,requestedOccupants:occupants,sleepAlone:x?.sleepAlone===true};
 return {index,stay:stayData,sensitive:sensitiveCipher(plain,secret),sensitiveHash:hash(JSON.stringify(plain))};
}
export function validateEventBooking({baseBooking,event,category,preferences,secret,roomIds=[]}){
 if(!event||event.status!=='published'||!category||category.active!==1)throw Error('Event or ticket category is unavailable.');
 if(!baseBooking||!Array.isArray(baseBooking.participants)||baseBooking.qty!==baseBooking.participants.length||baseBooking.qty<1||baseBooking.qty>4)throw Error('Booking participants are invalid.');
 const prefs=Array.isArray(preferences)?preferences:[];
 if(prefs.length!==baseBooking.qty)throw Error('Provide one preference record per participant.');
 if(event.modules.accommodation!==true&&prefs.some(x=>x?.stayOnSite||x?.nights?.length))throw Error('Accommodation is disabled for this event.');
 if(event.modules.catering!==true&&prefs.some(x=>x?.meals?.length||x?.dietaryRestrictions?.length||x?.allergies||x?.otherDietary))throw Error('Catering is disabled for this event.');
 const allowedRooms=new Set(roomIds);
 return {...baseBooking,totalCents:baseBooking.qty*category.price_cents,normalizedPreferences:prefs.map((x,i)=>normalizeOne(x,event,secret,i,allowedRooms))};
}
function checkoutKeyValid(key){if(typeof key!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(key))throw Error('Reservation key is invalid.')}
export function insertEventOrder(db,{eventId,categoryId,booking,checkoutKey}){
 if(!eventSchemaReady(db))throw Error('Event schema is not enabled.');
 checkoutKeyValid(checkoutKey);const e=getEvent(db,eventId),c=db.prepare('SELECT * FROM event_ticket_categories WHERE id=? AND event_id=? AND active=1').get(categoryId,eventId);
 if(!e||e.status!=='published'||!c||booking.totalCents!==booking.qty*c.price_cents||booking.normalizedPreferences?.length!==booking.qty)throw Error('Booking does not match published event pricing.');
 const detailsHash=hash(JSON.stringify({eventId,categoryId,participants:booking.participants,preferences:booking.normalizedPreferences.map(p=>({index:p.index,stay:p.stay,sensitiveHash:p.sensitiveHash}))})),id=uuid();
 db.exec('BEGIN IMMEDIATE');
 try{
  const old=db.prepare('SELECT o.id,o.email,o.buyer_first_name,o.buyer_last_name,o.participants_json,o.qty,o.total_cents,r.event_id,r.category_id,r.details_hash FROM orders o JOIN event_reservations r ON r.order_id=o.id WHERE o.checkout_key=?').get(checkoutKey);
  if(old){if(old.email!==booking.email||old.buyer_first_name!==(booking.firstName||'')||old.buyer_last_name!==(booking.lastName||'')||old.participants_json!==JSON.stringify(booking.participants)||old.qty!==booking.qty||old.total_cents!==booking.totalCents||old.event_id!==eventId||old.category_id!==categoryId||old.details_hash!==detailsHash)throw Error('Checkout key is already bound to different booking details.');db.exec('COMMIT');return old.id;}
  const cap=getEventCapacityStats(db,eventId);if(cap.capacity===null||cap.available<booking.qty)throw Error('Event capacity is not configured or available.');
  if(c.quantity_limit!==null){const used=db.prepare("SELECT COALESCE(SUM(o.qty),0) n FROM orders o JOIN event_reservations r ON r.order_id=o.id WHERE r.category_id=? AND (o.status IN ('paid','paid_review','refund_pending') OR (o.status='pending' AND o.hold_expires_at>unixepoch()))").get(categoryId).n;if(used+booking.qty>c.quantity_limit)throw Error('Ticket category capacity is exhausted.');}
  db.prepare("INSERT INTO orders(id,email,buyer_first_name,buyer_last_name,participants_json,qty,total_cents,marketing_opt_in,marketing_opt_in_at,checkout_key,hold_expires_at) VALUES(?,?,?,?,?,?,?,?,CASE WHEN ?=1 THEN CURRENT_TIMESTAMP ELSE NULL END,?,unixepoch()+1800)")
   .run(id,booking.email,booking.firstName||'',booking.lastName||'',JSON.stringify(booking.participants),booking.qty,booking.totalCents,booking.marketingOptIn?1:0,booking.marketingOptIn?1:0,checkoutKey);
  db.prepare('INSERT INTO event_reservations(order_id,event_id,category_id,details_hash,summary_json,legacy_import) VALUES(?,?,?,?,?,0)').run(id,eventId,categoryId,detailsHash,JSON.stringify({nights:booking.normalizedPreferences.map(p=>p.stay.nights.length),categorySnapshot:{name:c.name,priceCents:c.price_cents}}));
  for(const p of booking.normalizedPreferences)db.prepare('INSERT INTO event_participant_preferences(order_id,participant_index,stay_json,sensitive_blob,consent_at) VALUES(?,?,?,?,CURRENT_TIMESTAMP)').run(id,p.index,JSON.stringify(p.stay),p.sensitive);
  db.exec('COMMIT');return id;
 }catch(err){db.exec('ROLLBACK');throw err;}
}
export function readEventPreferences(db,orderId,secret){return db.prepare('SELECT participant_index,stay_json,sensitive_blob,consent_at FROM event_participant_preferences WHERE order_id=? ORDER BY participant_index').all(orderId).map(r=>({participantIndex:r.participant_index,stay:parsed(r.stay_json,{}),sensitive:sensitivePlain(r.sensitive_blob,secret),consentAt:r.consent_at}))}
export function createRoom(db,eventId,x){
 if(!getEvent(db,eventId))throw Error('Event is unavailable.');
 const name=typeof x?.name==='string'?x.name.trim():'',type=x?.roomType,cap=Number(x?.capacity);
 if(!name||name.length>100||!['single','double','triple','quad','collective'].includes(type)||!Number.isSafeInteger(cap)||cap<1||cap>100)throw Error('Room configuration is invalid.');
 const id='room_'+uuid();db.prepare('INSERT INTO event_rooms(id,event_id,name,room_type,capacity,active) VALUES(?,?,?,?,?,1)').run(id,eventId,name,type,cap);audit(db,eventId,'room_created',id,{capacity:cap});return db.prepare('SELECT * FROM event_rooms WHERE id=?').get(id);
}
export function setRoomNightCapacity(db,eventId,roomId,night,capacity){
 const event=getEvent(db,eventId);if(!event||!allowedNights(event).includes(night)||!db.prepare('SELECT id FROM event_rooms WHERE id=? AND event_id=? AND active=1').get(roomId,eventId)||!isDate(night)||!Number.isSafeInteger(capacity)||capacity<1||capacity>100)throw Error('Room-night inventory is invalid.');
 const used=db.prepare("SELECT COUNT(*) n FROM event_room_assignments WHERE room_id=? AND night=? AND status='confirmed'").get(roomId,night).n;if(capacity<used)throw Error('Capacity is below existing assignments.');
 db.prepare('INSERT INTO event_room_nights(room_id,night,capacity) VALUES(?,?,?) ON CONFLICT(room_id,night) DO UPDATE SET capacity=excluded.capacity').run(roomId,night,capacity);audit(db,eventId,'room_night_capacity_set',roomId,{night,capacity});return true;
}
export function assignRoom(db,{eventId,orderId,participantIndex,roomId,night,status='confirmed'}){
 if(!['confirmed','proposed'].includes(status)||!Number.isInteger(participantIndex)||participantIndex<0||!isDate(night))throw Error('Room assignment is invalid.');
 db.exec('BEGIN IMMEDIATE');
 try{
  const event=getEvent(db,eventId);if(!event||!allowedNights(event).includes(night))throw Error('Room night is outside the event.');const order=db.prepare("SELECT o.qty,o.status FROM orders o JOIN event_reservations r ON r.order_id=o.id WHERE o.id=? AND r.event_id=?").get(orderId,eventId);  if(!order||order.status!=='paid'||participantIndex>=order.qty)throw Error('Only paid participants can be assigned.');
  const inv=db.prepare('SELECT n.capacity,r.capacity room_capacity FROM event_room_nights n JOIN event_rooms r ON r.id=n.room_id WHERE n.room_id=? AND n.night=? AND r.event_id=? AND r.active=1').get(roomId,night,eventId);
  if(!inv)throw Error('No room inventory is configured for this night.');
  const existing=db.prepare('SELECT * FROM event_room_assignments WHERE order_id=? AND participant_index=? AND night=?').get(orderId,participantIndex,night);
  if(existing&&existing.room_id===roomId&&existing.status===status){db.exec('COMMIT');return existing;}
  const assigned=db.prepare("SELECT COUNT(*) n FROM event_room_assignments WHERE room_id=? AND night=? AND status='confirmed' AND id<>?").get(roomId,night,existing?.id||'').n;
  if(status==='confirmed'&&assigned>=Math.min(inv.capacity,inv.room_capacity))throw Error('Room capacity is full for this night.');
  if(existing){db.prepare('UPDATE event_room_assignments SET room_id=?,status=?,assigned_at=CURRENT_TIMESTAMP WHERE id=?').run(roomId,status,existing.id);audit(db,eventId,existing.status==='cancelled'?'room_assignment_reactivated':'room_assignment_changed',orderId,{night,previousRoomId:existing.room_id,newRoomId:roomId,status});db.exec('COMMIT');return db.prepare('SELECT * FROM event_room_assignments WHERE id=?').get(existing.id);}
  const id='assign_'+uuid();db.prepare('INSERT INTO event_room_assignments(id,event_id,order_id,participant_index,room_id,night,status) VALUES(?,?,?,?,?,?,?)').run(id,eventId,orderId,participantIndex,roomId,night,status);audit(db,eventId,'room_assignment_'+status,orderId,{night});db.exec('COMMIT');return db.prepare('SELECT * FROM event_room_assignments WHERE id=?').get(id);
 }catch(e){db.exec('ROLLBACK');throw e;}
}
export function cancelRoomAssignment(db,{eventId,assignmentId}){
 db.exec('BEGIN IMMEDIATE');try{const row=db.prepare('SELECT * FROM event_room_assignments WHERE id=? AND event_id=?').get(assignmentId,eventId);if(!row){db.exec('COMMIT');return false;}if(row.status!=='cancelled'){db.prepare("UPDATE event_room_assignments SET status='cancelled',assigned_at=CURRENT_TIMESTAMP WHERE id=?").run(assignmentId);audit(db,eventId,'room_assignment_cancelled',row.order_id,{night:row.night,roomId:row.room_id});}db.exec('COMMIT');return true;}catch(error){db.exec('ROLLBACK');throw error;}
}
export function getMealCounts(db,eventId,secret){
 const rows=db.prepare("SELECT p.sensitive_blob FROM event_participant_preferences p JOIN event_reservations r ON r.order_id=p.order_id JOIN orders o ON o.id=p.order_id WHERE r.event_id=? AND o.status='paid'").all(eventId),counts={};let special=0;
 for(const row of rows){const value=sensitivePlain(row.sensitive_blob,secret);for(const m of value.meals||[])if(m.attending){const k=m.date+':'+m.service;counts[k]=(counts[k]||0)+1}if(value.dietaryRestrictions?.length||value.allergies||value.otherDietary)special++}
 return {counts,participantsWithSpecialRestrictions:special};
}
export function getEventNotificationRecipients(db,eventId){if(!getEvent(db,eventId))return [];return db.prepare('SELECT role,email,active FROM event_notification_recipients WHERE event_id=? ORDER BY role,email').all(eventId).map(x=>({...x,active:Boolean(x.active)}));}
export function setEventNotificationRecipients(db,eventId,config){
 if(!getEvent(db,eventId)||!config||typeof config!=='object'||Array.isArray(config))throw Error('Event recipient configuration is invalid.');
 const roles=['finance','operations','accommodation','catering'],sink=(process.env.SMTP_TEST_RECIPIENT||'').trim().toLowerCase(),normalized={};
 for(const role of roles){const list=config[role]===undefined?[]:config[role];if(!Array.isArray(list)||list.length>5)throw Error('Use at most five recipients per role.');normalized[role]=Array.from(new Set(list.map(x=>typeof x==='string'?x.trim().toLowerCase():'')));if(normalized[role].some(x=>!isValidEmail(x)))throw Error('Recipient address is invalid.');if(process.env.LOCAL_STRIPE_TEST_MODE==='true'&&normalized[role].some(x=>!sink||x!==sink))throw Error('Local test recipients must all use the configured Mailtrap inbox.');}
 db.exec('BEGIN IMMEDIATE');try{for(const role of roles){db.prepare('DELETE FROM event_notification_recipients WHERE event_id=? AND role=?').run(eventId,role);for(const email of normalized[role])db.prepare('INSERT INTO event_notification_recipients(event_id,role,email) VALUES(?,?,?)').run(eventId,role,email);}audit(db,eventId,'event_notification_recipients_updated',null,{roles:roles.map(r=>({role:r,count:normalized[r].length}))});db.exec('COMMIT');}catch(error){db.exec('ROLLBACK');throw error;}return getEventNotificationRecipients(db,eventId);
}
export function organizerReservationSummary(db,orderId,secret){
 const o=db.prepare('SELECT o.id,o.email,o.qty,o.total_cents,o.status,o.participants_json,e.name event_name,e.slug,e.start_date,e.end_date,e.venue_region,e.venue_name,e.venue_address,e.venue_confirmed,c.name category_name FROM orders o JOIN event_reservations r ON r.order_id=o.id JOIN events e ON e.id=r.event_id JOIN event_ticket_categories c ON c.id=r.category_id WHERE o.id=?').get(orderId);
 if(!o||o.status!=='paid')return null;
 const prefs=readEventPreferences(db,orderId,secret),people=JSON.parse(o.participants_json),stay=prefs.filter(x=>x.stay.stayOnSite),decoded=prefs.map(x=>x.sensitive),meals={};
 for(const d of decoded)for(const m of d.meals||[])if(m.attending){const k=m.date+':'+m.service;meals[k]=(meals[k]||0)+1}
 return {orderId:o.id,eventId:(getEventByOrder(db,orderId)||{}).id,bookingReference:o.id.slice(0,8).toUpperCase(),email:o.email,participants:people.map(x=>({firstName:x.firstName,lastName:x.lastName})),qty:o.qty,amountCents:o.total_cents,eventName:o.event_name,eventSlug:o.slug,startDate:o.start_date,endDate:o.end_date,venue:o.venue_confirmed?[o.venue_name,o.venue_address].filter(Boolean).join(', '):(o.venue_region||'Lieu')+' - lieu exact a confirmer',category:o.category_name,accommodation:{participantCount:stay.length,requestedNights:stay.reduce((sum,x)=>sum+x.stay.nights.length,0),preferences:stay.map(x=>({nights:x.stay.nights,roomType:x.stay.roomType,requestedOccupants:x.stay.requestedOccupants,sleepAlone:x.stay.sleepAlone,shareRequested:Boolean(x.sensitive.shareWith?.length)}))},meals:{counts:meals,participantsWithSpecialRestrictions:decoded.filter(x=>x.dietaryRestrictions?.length||x.allergies||x.otherDietary).length}};
}
