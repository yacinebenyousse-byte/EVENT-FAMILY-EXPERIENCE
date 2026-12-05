import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import {createServer} from 'node:net';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {selectPublicEventCards} from '../efe-site.js';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const base={slug:'the-red-carpet-experience',href:'javascript:alert(1)',name:'Red Carpet',stage:'upcoming',startDate:'2026-12-31',endDate:'2027-01-02',summary:'Une expérience.',venueLabel:'Yvelines · lieu exact à confirmer',posterPath:'/assets/logo-efe.png',email:'secret@example.invalid',capacity:30};

test('EFE frontend uses only validated public card fields and reconstructs href',()=>{
  const [card]=selectPublicEventCards([base]);
  assert.equal(card.href,'/evenements/the-red-carpet-experience');
  assert.equal(card.slug,base.slug);
  assert.deepEqual(Object.keys(card).sort(),['endDate','href','name','posterPath','slug','stage','startDate','summary','venueLabel'].sort());
  assert.equal(JSON.stringify(card).includes('secret@example.invalid'),false);
  assert.equal(JSON.stringify(card).includes('"capacity"'),false);
});

test('EFE frontend filters invalid slugs and unsafe assets',()=>{
  const cases=[{...base,slug:'../../admin'}, {...base,slug:'other-event',posterPath:'/assets/../.env'}, {...base,slug:'other-event-2',posterPath:'https://example.net/image.jpg'}];
  const cards=selectPublicEventCards(cases);
  assert.equal(cards.length,2);
  assert.equal(cards[0].posterPath,null);
  assert.equal(cards[1].posterPath,null);
});

test('EFE frontend separates future and past events without fake stock',()=>{
  const events=[base,{...base,slug:'past-event',stage:'past'}];
  assert.deepEqual(selectPublicEventCards(events,'future').map(item=>item.slug),['the-red-carpet-experience']);
  assert.deepEqual(selectPublicEventCards(events,'past').map(item=>item.slug),['past-event']);
  assert.deepEqual(selectPublicEventCards(null),[]);
});

test('EFE pages preserve the existing booking route while adding the brand house',async()=>{
  const server=await readFile(path.join(root,'server.js'),'utf8');
  assert.match(server,/app\.get\('\/maison-efe'/);
  assert.match(server,/app\.get\('\/evenements'/);
  assert.match(server,/app\.get\('\/evenements\/:slug'/);
  assert.match(server,/app\.get\('\/evenements\/the-red-carpet-experience'/);
  assert.ok(server.includes("app.get('/',(_,res)=>res.sendFile(path.join(root,'efe-home.html')))"));
  assert.match(server,/app\.get\('\/'/);
  const home=await readFile(path.join(root,'efe-home.html'),'utf8');
  const catalog=await readFile(path.join(root,'efe-events.html'),'utf8');
  assert.match(home,/data-efe-page="home"/);
  assert.match(catalog,/data-efe-page="catalog"/);
  // efe-site.js exports ES module functions. Classic scripts silently leave
  // the event list stuck at "Chargement..." with Unexpected token 'export'.
  for(const page of [home,catalog]){
    assert.match(page,/<script\s+type="module"\s+src="\/efe-site\.js"><\/script>/);
    assert.doesNotMatch(page,/<script\s+src="\/efe-site\.js"\s+defer><\/script>/);
  }
  assert.doesNotMatch(home,/Stripe Checkout|billet confirmé/i);
});

async function freePort(){
  const probe=createServer();
  await new Promise((resolve,reject)=>probe.once('error',reject).listen(0,'127.0.0.1',resolve));
  const port=probe.address().port;
  await new Promise(resolve=>probe.close(resolve));
  return port;
}

test('standalone EFE demo never serves admin, backend, or real events',async()=>{
  const port=await freePort();
  const baseUrl=`http://127.0.0.1:${port}`;
  const child=spawn(process.execPath,['efe-demo-server.mjs'],{cwd:root,env:{...process.env,PORT:String(port)},stdio:'ignore'});
  try{
    let ready=false;
    for(let i=0;i<80;i++){
      if(child.exitCode!==null)throw new Error('Preview exited');
      try{if((await fetch(baseUrl+'/maison-efe')).ok){ready=true;break;}}catch{}
      await new Promise(resolve=>setTimeout(resolve,70));
    }
    assert.equal(ready,true);
    const home=await fetch(baseUrl+'/maison-efe');
    assert.equal(home.status,200);
    assert.match(await home.text(),/EVENT FAMILY EXPERIENCE/);
    const index=await fetch(baseUrl+'/evenements');
    assert.equal(index.status,200);
    const catalog=await fetch(baseUrl+'/api/events');
    assert.equal(catalog.status,200);
    assert.equal(catalog.headers.get('x-efe-demo'),'true');
    const sample=await catalog.json();
    assert.equal(sample.length,5);
    assert.equal(sample[0].slug,'the-red-carpet-experience');
    assert.match(sample[0].summary,/Trois jours/);
    assert.deepEqual(sample.map(event=>event.slug),[
      'the-red-carpet-experience','midnight-masquerade','eclat-d-ete',
      'les-jardins-secrets','silver-gala',
    ]);
    assert.ok(sample.every(event=>event.venueLabel==='Lieu à confirmer'));
    const fictional=await fetch(baseUrl+'/evenements/les-jardins-secrets');
    assert.equal(fictional.status,200);
    const fictionalHtml=await fictional.text();
    assert.match(fictionalHtml,/MAQUETTE FICTIVE 2027/);
    assert.doesNotMatch(fictionalHtml,/id="bookingForm"/);
    const detail=await fetch(baseUrl+'/api/demo/events/les-jardins-secrets');
    assert.equal(detail.status,200);
    assert.equal(detail.headers.get('x-efe-demo'),'true');
    const data=await detail.json();
    assert.equal(data.demo,true);
    assert.equal(data.paymentsEnabled,false);
    assert.equal(data.venueLabel,'Lieu à confirmer');
    assert.equal((await fetch(baseUrl+'/api/demo/events/inconnu')).status,404);
    assert.equal((await fetch(baseUrl+'/evenements/inconnu')).status,404);
    assert.equal(sample[0].venueLabel,'Lieu à confirmer');
    assert.doesNotMatch(JSON.stringify(sample),/guest@example|stripe|capacity|private/i);
    const carpet=await fetch(baseUrl+'/evenements/the-red-carpet-experience');
    assert.equal(carpet.status,200);
    const carpetHtml=await carpet.text();
    assert.match(carpetHtml,/id="bookingForm"/);
    assert.match(carpetHtml,/id="newYearCountdown"/);
    assert.ok(carpetHtml.includes('src="/app.js"'));
    assert.ok(carpetHtml.includes('src="/new-year-countdown.js"'));
    const cssResponse=await fetch(baseUrl+'/efe-site.css');
    assert.equal(cssResponse.status,200);
    assert.match(cssResponse.headers.get('content-security-policy')||'',/img-src 'self' https:\/\/images\.unsplash\.com/);
    const cssText=await cssResponse.text();
    for(const photoId of [
      'photo-1755893470092-3296e69da264',
      'photo-1778088167513-1daa051c8b30',
      'photo-1606104255713-cd96d1f41c28',
      'photo-1788290486921-99c08d465e13',
      'photo-1780593116478-c46838f86523',
    ])assert.ok(cssText.includes(photoId),'Missing real Unsplash photograph '+photoId);
    assert.ok(cssText.includes('event-poster-the-red-carpet-experience'));
    assert.equal((await fetch(baseUrl+'/home-v3.css')).status,200);
    assert.equal((await fetch(baseUrl+'/app.js')).status,200);
    assert.equal((await fetch(baseUrl+'/assets/red-carpet-scene.svg')).status,200);
    const cfg=await fetch(baseUrl+'/api/config');
    assert.equal((await cfg.json()).paymentsEnabled,false);
    assert.equal((await fetch(baseUrl+'/api/checkout')).status,503);
    assert.equal((await fetch(baseUrl+'/admin.html')).status,404);
    assert.equal((await fetch(baseUrl+'/server.js')).status,404);
    assert.equal((await fetch(baseUrl+'/booking.db')).status,404);
  }finally{
    if(child.exitCode===null){
      const ended=new Promise(resolve=>child.once('exit',resolve));
      child.kill('SIGTERM');
      await Promise.race([ended,new Promise(resolve=>setTimeout(resolve,1000))]);
    }
  }
});
