import test from 'node:test';
import assert from 'node:assert/strict';
import {reservationsCsv} from '../lib/export.js';
test('reservation CSV quotes cells and neutralizes spreadsheet formulas',()=>{
  const csv=reservationsCsv([{id:'abc',email:'=HYPERLINK("https://bad.example")',status:'paid',email_status:'sent',participant_ticket_id:'t-1',first_name:'Ada',last_name:'Martin',participant_email:'ada@example.com',qty:1,total_cents:10985,payment_intent_id:'pi_test_csv',buyer_first_name:'Camille',buyer_last_name:'Martin',ticket_status:'valide',ticket_checkin_days:'2026-12-31',marketing_opt_in:0}]);
  assert.ok(csv.startsWith('\uFEFF'));
  assert.ok(csv.includes('"\'=HYPERLINK(""https://bad.example"")"'));
  assert.ok(csv.includes('"109.85"'));
  assert.ok(csv.includes('pi_test_csv'));
  assert.ok(csv.includes('Camille'));
  assert.ok(csv.includes('valide'));
  assert.ok(csv.includes('2026-12-31'));
});
