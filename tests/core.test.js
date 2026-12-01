import test from 'node:test';
import assert from 'node:assert/strict';
import {validateBooking,EVENT,createTicketToken,parseTicketToken,parisDay} from '../lib/core.js';
const ready={email:' Client@Example.FR ',firstName:'Camille',lastName:'Martin',participants:[{firstName:'Élodie',lastName:'D’Almeida'}],acceptTerms:true};
test('tarif côté serveur et identité normalisée',()=>{
  const a=validateBooking(ready);assert.equal(a.email,'client@example.fr');assert.equal(a.totalCents,10985);assert.deepEqual(a.participants,[{firstName:'Élodie',lastName:'D’Almeida',email:'client@example.fr'}]);assert.equal(a.marketingOptIn,false);
});
test('adresse individuelle et consentement commercial distinct',()=>{
  const data=validateBooking({...ready,participants:[{firstName:'Elise',lastName:'Martin',email:' Invitee@Example.com '}],marketingOptIn:true});
  assert.equal(data.participants[0].email,'invitee@example.com');
  assert.equal(data.marketingOptIn,true);
  assert.throws(()=>validateBooking({...ready,participants:[{firstName:'Elise',lastName:'Martin',email:'oops@'}]}));
});
test('tarifs officiels de 1 à 4 billets en centimes exacts',()=>{
  for(const [qty,cents] of [[1,10985],[2,21970],[3,32955],[4,43940]]){
    const booking=validateBooking({...ready,participants:Array.from({length:qty},()=>({firstName:'Alice',lastName:'Martin'}))});
    assert.equal(booking.totalCents,cents);
  }
});

test('4 billets au maximum, prix non modifiable par le navigateur',()=>{
  const a=validateBooking({...ready,participants:Array.from({length:4},()=>({firstName:'Alice',lastName:'Martin'})),totalCents:0});
  assert.equal(a.totalCents,43940);
  assert.throws(()=>validateBooking({...ready,participants:Array.from({length:5},()=>({firstName:'Alice',lastName:'Martin'}))}));
});
test('consentement et identité obligatoires',()=>{
  assert.throws(()=>validateBooking({...ready,acceptTerms:false}));
  assert.throws(()=>validateBooking({...ready,participants:[{firstName:'',lastName:'Martin'}]}));
  assert.throws(()=>validateBooking({...ready,email:'not-email'}));
});
test('signature QR non forgeable',()=>{
  const secret='test-123456789012345678901234567890';
  const id='a79117bf-5619-4928-a2b2-00a949752e35';
  const token=createTicketToken(id,secret);assert.equal(parseTicketToken(token,secret),id);
  assert.equal(parseTicketToken(token+'x',secret),null);
  assert.equal(parseTicketToken(token,secret+'x'),null);
});
test('trois journées et heure Paris',()=>{
  assert.deepEqual(EVENT.days,['2026-12-31','2027-01-01','2027-01-02']);
  assert.equal(parisDay(new Date('2026-12-31T22:50:00Z')),'2026-12-31');
  assert.equal(parisDay(new Date('2026-12-31T23:30:00Z')),'2027-01-01');
});
