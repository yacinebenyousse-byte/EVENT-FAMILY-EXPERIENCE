import test from 'node:test';
import assert from 'node:assert/strict';
import {DEMO_EVENTS,demoCatalog,demoEventDetail} from '../lib/efe-demo-events.js';

test('EFE preview showcases five editorial concepts throughout 2027',()=>{
  assert.equal(DEMO_EVENTS.length,5);
  assert.deepEqual(DEMO_EVENTS.map(e=>e.slug),[
    'the-red-carpet-experience',
    'midnight-masquerade','eclat-d-ete','les-jardins-secrets','silver-gala',
  ]);
  assert.deepEqual(DEMO_EVENTS.map(e=>e.startDate),[
    '2026-12-31','2027-03-20','2027-06-26','2027-09-18','2027-11-27',
  ]);
  assert.ok(DEMO_EVENTS.every(e=>Array.isArray(e.highlights)&&e.highlights.length===3));
});

test('demo catalog gives only public card fields and never real ticketing',()=>{
  const cards=demoCatalog(new Date('2026-12-05T13:00:00Z'));
  assert.equal(cards.length,5);
  assert.deepEqual(cards.map(e=>e.stage),Array(5).fill('upcoming'));
  assert.ok(cards.every(e=>e.venueLabel==='Lieu à confirmer'));
  assert.ok(cards.every(e=>e.href==='/evenements/'+e.slug));
  const data=JSON.stringify(cards);
  assert.doesNotMatch(data,/customer|participant|email|address|capacity|checkout|price|password|stripe/i);
  assert.deepEqual(Object.keys(cards[0]).sort(),[
    'slug','href','name','summary','startDate','endDate','stage','venueLabel','posterPath',
  ].sort());
});

test('stage changes by Paris local day without fake scarcity',()=>{
  assert.equal(demoCatalog('2026-12-31T23:10:00Z')[0].stage,'ongoing');
  assert.equal(demoCatalog('2027-01-03T01:00:00Z')[0].stage,'past');
  const endYear=demoCatalog('2027-12-20T12:00:00Z');
  assert.ok(endYear.every(e=>e.stage==='past'));
  assert.throws(()=>demoCatalog('bad-input-date'),TypeError);
});

test('demo event detail never returns a sale, location, or nonexistent event',()=>{
  const details=demoEventDetail('midnight-masquerade');
  assert.equal(details.demo,true);
  assert.equal(details.paymentsEnabled,false);
  assert.equal(details.venueLabel,'Lieu à confirmer');
  assert.deepEqual(details.highlights,DEMO_EVENTS[1].highlights);
  assert.equal(demoEventDetail('not-an-event'),null);
  assert.doesNotMatch(JSON.stringify(details),/sk_live|stripe|password|capacity|address|checkout|price/i);
});
