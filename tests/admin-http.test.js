import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createServer} from 'node:net';
import os from 'node:os';
import path from 'node:path';
import {mkdtempSync,rmSync} from 'node:fs';

const root=path.resolve(import.meta.dirname,'..');
const user='test-organizer';
const password='isolated-admin-password-only-for-tests';
let tempDir,child,baseUrl;

async function freePort(){
  const probe=createServer();
  await new Promise((resolve,reject)=>probe.once('error',reject).listen(0,'127.0.0.1',resolve));
  const port=probe.address().port;
  await new Promise(resolve=>probe.close(resolve));
  return port;
}
function authorization(){return 'Basic '+Buffer.from(user+':'+password).toString('base64');}
async function waitForServer(){
  const deadline=Date.now()+10000;
  while(Date.now()<deadline){
    if(child.exitCode!==null)throw new Error('isolated admin server exited before ready');
    try{const response=await fetch(baseUrl+'/api/health');if(response.ok)return;}catch{}
    await new Promise(resolve=>setTimeout(resolve,100));
  }
  throw new Error('isolated admin server did not become ready');
}
before(async()=>{
  tempDir=mkdtempSync(path.join(os.tmpdir(),'efe-admin-http-'));
  const port=await freePort();
  baseUrl='http://127.0.0.1:'+port;
  process.env.NODE_ENV='test';process.env.LOCAL_STRIPE_TEST_MODE='false';process.env.DB_PATH=path.join(tempDir,'admin-isolated.sqlite');process.env.EVENT_CAPACITY='7';process.env.TICKET_SECRET='isolated-http-test-ticket-secret-only-000000000';
  const isolatedStorage=await import('../lib/storage.js');
  const isolatedEngine=await import('../lib/event-engine.js');
  isolatedEngine.migrateEventSchema(isolatedStorage.db,{seedReference:true,capacity:7});
  isolatedStorage.db.close();
  const env={
    ...process.env,
    NODE_ENV:'test',
    LOCAL_STRIPE_TEST_MODE:'false',
    PORT:String(port),
    ORGANIZER_NOTIFICATIONS_ENABLED:'false',
    PUBLIC_URL:baseUrl,
    DB_PATH:path.join(tempDir,'admin-isolated.sqlite'),
    EVENT_CAPACITY:'7',
    ENABLE_PAYMENTS:'false',
    EFE_MULTI_EVENT_ENABLED:'true',
    VENUE_CONFIRMED:'false',
    LEGAL_READY:'false',
    ADMIN_USER:user,
    ADMIN_PASSWORD:password,
    TICKET_SECRET:'isolated-http-test-ticket-secret-only-000000000',
    STRIPE_SECRET_KEY:'',
    STRIPE_WEBHOOK_SECRET:'',
    SMTP_HOST:'',
    SMTP_USER:'',
    SMTP_PASSWORD:'',
    SMTP_FROM:'',
    SMTP_TEST_RECIPIENT:'',
  };
  child=spawn(process.execPath,[path.join(root,'server.js')],{cwd:root,env,stdio:'ignore'});
  await waitForServer();
});
after(async()=>{
  if(child&&child.exitCode===null){
    child.kill();
    await Promise.race([new Promise(resolve=>child.once('exit',resolve)),new Promise(resolve=>setTimeout(resolve,1500))]);
  }
  if(tempDir)rmSync(tempDir,{recursive:true,force:true});
});

test('admin dashboard, search, export and entry routes reject unauthenticated callers',async()=>{
  for(const route of ['/api/admin/dashboard','/api/admin/tickets/search?q=ad','/api/admin/orders.csv','/api/admin/notifications','/api/admin/notifications/history','/api/admin/reports/preview?period=daily']){
    const response=await fetch(baseUrl+route);
    assert.equal(response.status,401,route);
  }
  const scan=await fetch(baseUrl+'/api/admin/check-in',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token:'invalid',day:'2026-12-31'})});
  assert.equal(scan.status,401);
  assert.equal((await fetch(baseUrl+'/api/admin/events')).status,401);
  assert.equal((await fetch(baseUrl+'/api/admin/events/efe-red-carpet-2026/dashboard')).status,401);
  assert.equal((await fetch(baseUrl+'/api/admin/events/efe-red-carpet-2026/reservations.csv')).status,401);
});

test('authorized dashboard is scoped to its isolated test database and excludes participant PII',async()=>{
  const response=await fetch(baseUrl+'/api/admin/dashboard',{headers:{Authorization:authorization()}});
  assert.equal(response.status,200);
  const stats=await response.json();
  assert.equal(stats.environment,'test');
  assert.equal(stats.capacity,7);
  assert.equal(stats.remainingPlaces,7);
  assert.equal(stats.totalReservations,0);
  assert.equal(Object.keys(stats).some(key=>/email|participantName|ticketRef/i.test(key)),false);
  const search=await fetch(baseUrl+'/api/admin/tickets/search?q=Alex&day=2026-12-31',{headers:{Authorization:authorization()}});
  assert.equal(search.status,200);
  assert.deepEqual((await search.json()).tickets,[]);
});

test('notifications and reports remain authenticated, test-labeled, and non-sending',async()=>{
  const denied=await fetch(baseUrl+'/api/admin/notifications/preview',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({eventType:'reservation_confirmed',role:'finance'})});
  assert.equal(denied.status,401);
  const settingsResponse=await fetch(baseUrl+'/api/admin/notifications',{headers:{Authorization:authorization()}});
  assert.equal(settingsResponse.status,200);
  const settings=await settingsResponse.json();
  assert.equal(settings.delivery.environment,'test');
  assert.equal(settings.delivery.deliveryAllowed,false);
  assert.equal(settings.settings.enabled,false);
  const preview=await fetch(baseUrl+'/api/admin/notifications/preview',{method:'POST',headers:{Authorization:authorization(),'Content-Type':'application/json'},body:JSON.stringify({eventType:'reservation_confirmed',role:'finance'})});
  assert.equal(preview.status,200);
  assert.match((await preview.json()).html,/client-exemple@example.invalid/);
  const report=await fetch(baseUrl+'/api/admin/reports/preview?period=daily',{headers:{Authorization:authorization()}});
  assert.equal(report.status,200);
  const snapshot=await report.json();
  assert.equal(snapshot.environment,'test');
  assert.equal(snapshot.participantCount,0);
  assert.equal(snapshot.unavailableModules.length,3);
  const queued=await fetch(baseUrl+'/api/admin/reports/run',{method:'POST',headers:{Authorization:authorization(),'Content-Type':'application/json'},body:JSON.stringify({period:'daily'})});
  assert.equal(queued.status,200);
  assert.equal((await queued.json()).queued,0);
});

test('email preview is authenticated, responsive, fictitious, and does not send',async()=>{
  const response=await fetch(baseUrl+'/api/admin/email-preview',{headers:{Authorization:authorization()}});
  assert.equal(response.status,200);
  const preview=await response.json();
  assert.equal(preview.attachmentContentType,'application/pdf');
  assert.equal(preview.attachmentFilename,'billets-red-carpet-experience-test.pdf');
  assert.match(preview.html,/<meta name="viewport"/);
  assert.match(preview.html,/Camille Exemple/);
  assert.equal((await (await fetch(baseUrl+'/email-preview.css')).text()).includes('@media'),true);
});

test('event public view and authenticated organizer dashboard are isolated and payment stays disabled',async()=>{
  const publicResponse=await fetch(baseUrl+'/api/events/the-red-carpet-experience');assert.equal(publicResponse.status,200);
  const publicEvent=await publicResponse.json();assert.equal(publicEvent.name,'THE RED CARPET EXPERIENCE');assert.equal(publicEvent.venueConfirmed,false);assert.equal(publicEvent.paymentsEnabled,false);
  const listed=await fetch(baseUrl+'/api/admin/events',{headers:{Authorization:authorization()}});assert.equal(listed.status,200);const {events}=await listed.json();assert.equal(events.length,1);
  const dashboard=await fetch(baseUrl+'/api/admin/events/efe-red-carpet-2026/dashboard',{headers:{Authorization:authorization()}});assert.equal(dashboard.status,200);const stats=await dashboard.json();assert.equal(stats.environment,'test');assert.equal(stats.capacity,7);assert.equal(stats.placesRemaining,7);assert.equal(stats.participants,0);
  const csv=await fetch(baseUrl+'/api/admin/events/efe-red-carpet-2026/reservations.csv',{headers:{Authorization:authorization()}});assert.equal(csv.status,200);assert.match(csv.headers.get('content-type'),/text\/csv/);assert.match(await csv.text(),/"reservation_reference";"buyer_email"/);
  const checkout=await fetch(baseUrl+'/api/events/the-red-carpet-experience/checkout',{method:'POST',headers:{'Content-Type':'application/json','Idempotency-Key':'a79117bf-5619-4928-a2b2-00a949752e35'},body:JSON.stringify({})});assert.equal(checkout.status,503);
  assert.equal((await (await fetch(baseUrl+'/api/admin/events/efe-red-carpet-2026/dashboard',{headers:{Authorization:authorization()}})).json()).reservations,0);
});

