import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createServer} from 'node:net';
import os from 'node:os';
import path from 'node:path';
import {mkdtempSync,rmSync} from 'node:fs';

const root=path.resolve(import.meta.dirname,'..');
let tempDir,db,engine,child,baseUrl;

async function freePort(){
  const probe=createServer();
  await new Promise((resolve,reject)=>probe.once('error',reject).listen(0,'127.0.0.1',resolve));
  const port=probe.address().port;
  await new Promise(resolve=>probe.close(resolve));
  return port;
}

async function startServer(multiEventEnabled){
  const port=await freePort();
  baseUrl='http://127.0.0.1:'+port;
  const env={
    ...process.env,
    NODE_ENV:'test',
    LOCAL_STRIPE_TEST_MODE:'false',
    PORT:String(port),
    ORGANIZER_NOTIFICATIONS_ENABLED:'false',
    PUBLIC_URL:baseUrl,
    DB_PATH:path.join(tempDir,'catalog-isolated.sqlite'),
    EVENT_CAPACITY:'10',
    ENABLE_PAYMENTS:'false',
    EFE_MULTI_EVENT_ENABLED:String(multiEventEnabled),
    VENUE_CONFIRMED:'false',
    LEGAL_READY:'false',
    ADMIN_USER:'',
    ADMIN_PASSWORD:'',
    TICKET_SECRET:'catalog-http-test-secret-only-unused-for-payments',
    STRIPE_SECRET_KEY:'',
    STRIPE_WEBHOOK_SECRET:'',
    SMTP_HOST:'',
    SMTP_USER:'',
    SMTP_PASSWORD:'',
    SMTP_FROM:'',
    SMTP_TEST_RECIPIENT:'',
  };
  child=spawn(process.execPath,[path.join(root,'server.js')],{cwd:root,env,stdio:'ignore'});
  const deadline=Date.now()+10000;
  while(Date.now()<deadline){
    if(child.exitCode!==null)throw new Error('isolated catalog server exited before ready');
    try{if((await fetch(baseUrl+'/api/health')).ok)return;}catch{}
    await new Promise(resolve=>setTimeout(resolve,100));
  }
  throw new Error('isolated catalog server did not become ready');
}

async function stopServer(){
  if(!child||child.exitCode!==null)return;
  const exited=new Promise(resolve=>child.once('exit',resolve));
  child.kill();
  await Promise.race([exited,new Promise(resolve=>setTimeout(resolve,1500))]);
  child=null;
}

function createEvent({slug,status='published',startDate='2999-01-01',endDate='2999-01-02',venueRegion='Yvelines'}={}){
  return engine.createEvent(db,{
    name:'Public '+slug,slug,organizer:'Private organizer field',description:'Public summary',
    startDate,endDate,venueRegion,venueName:'Private venue name',venueAddress:'Private street address',
    venueConfirmed:false,capacity:30,theme:{},modules:{},status,program:[],
  });
}

before(async()=>{
  tempDir=mkdtempSync(path.join(os.tmpdir(),'efe-public-catalog-http-'));
  process.env.NODE_ENV='test';
  process.env.LOCAL_STRIPE_TEST_MODE='false';
  process.env.DB_PATH=path.join(tempDir,'catalog-isolated.sqlite');
  process.env.EVENT_CAPACITY='10';
  process.env.EFE_MULTI_EVENT_ENABLED='false';
  process.env.ORGANIZER_NOTIFICATIONS_ENABLED='false';
  const storage=await import('../lib/storage.js');
  engine=await import('../lib/event-engine.js');
  db=storage.db;
});

after(async()=>{
  await stopServer();
  if(db)db.close();
  if(tempDir)rmSync(tempDir,{recursive:true,force:true});
});

test('public catalog is gated and returns only safe published cards from isolated events',async()=>{
  await startServer(false);
  const noSchema=await fetch(baseUrl+'/api/events');
  assert.equal(noSchema.status,503);
  assert.equal(noSchema.headers.get('cache-control'),'no-store');
  assert.deepEqual(await noSchema.json(),{error:'The public event catalog is unavailable.'});
  await stopServer();

  engine.migrateEventSchema(db);
  await startServer(false);
  const disabled=await fetch(baseUrl+'/api/events');
  assert.equal(disabled.status,503);
  assert.equal(disabled.headers.get('cache-control'),'no-store');
  await stopServer();

  await startServer(true);
  const empty=await fetch(baseUrl+'/api/events');
  assert.equal(empty.status,200);
  assert.equal(empty.headers.get('cache-control'),'no-store');
  assert.deepEqual(await empty.json(),[]);

  createEvent({slug:'upcoming-event'});
  createEvent({slug:'past-event',startDate:'2001-01-01',endDate:'2001-01-02',venueRegion:''});
  createEvent({slug:'hidden-draft',status:'draft'});
  const archived=createEvent({slug:'hidden-archive'});
  assert.equal(engine.archiveEvent(db,archived.id),true);

  const response=await fetch(baseUrl+'/api/events');
  assert.equal(response.status,200);
  assert.equal(response.headers.get('cache-control'),'no-store');
  const cards=await response.json();
  assert.deepEqual(cards.map(card=>card.slug),['past-event','upcoming-event']);
  assert.equal(cards[0].stage,'past');
  assert.equal(cards[0].venueLabel,'Lieu à confirmer');
  assert.equal(cards[1].stage,'upcoming');
  assert.equal(cards[1].venueLabel,'Yvelines · lieu exact à confirmer');
  assert.deepEqual(Object.keys(cards[0]).sort(),[
    'endDate','href','name','posterPath','slug','stage','startDate','summary','venueLabel',
  ]);
  assert.equal(JSON.stringify(cards).includes('Private organizer field'),false);
  assert.equal(JSON.stringify(cards).includes('Private venue name'),false);
  assert.equal(JSON.stringify(cards).includes('Private street address'),false);
  assert.doesNotMatch(JSON.stringify(cards),/capacity|available|price|email|order|participant/i);
});
