import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {isAllowedTestSmtpHost,isLocalStripeSandboxAllowed,isTicketSecretReady} from '../lib/payment-mode.js';

const cwd=path.resolve('sandbox-fixture-root');
const base={
  LOCAL_STRIPE_TEST_MODE:'true',
  NODE_ENV:'development',
  PORT:'3000',
  PUBLIC_URL:'http://localhost:3000',
  LOCAL_TEST_CAPACITY:'10',
  STRIPE_SECRET_KEY:'sk_test_unit_fixture_only',
  STRIPE_WEBHOOK_SECRET:'whsec_unit_fixture_only',
  TICKET_SECRET:'unit-test-secret-material-only-000000000000',
  ADMIN_PASSWORD:'unit-test-admin-password',
  SMTP_TEST_MODE:'true',
  SMTP_TEST_RECIPIENT:'sandbox@example.com',
  SMTP_HOST:'sandbox.smtp.mailtrap.io',
  SMTP_USER:'sandbox-user',
  SMTP_PASSWORD:'sandbox-password',
  SMTP_FROM:'tickets@example.com',
};

test('ticket secret validation rejects placeholders and accepts long non-placeholder secrets',()=>{
  assert.equal(isTicketSecretReady('REMPLACER_PAR_UN_SECRET_DE_TEST_0000000000000000000000'),false);
  assert.equal(isTicketSecretReady(base.TICKET_SECRET),true);
});
test('local sandbox is enabled only with isolated test prerequisites',()=>{
  assert.equal(isLocalStripeSandboxAllowed(base,10,cwd),true);
  assert.equal(isAllowedTestSmtpHost('sandbox.smtp.mailtrap.io'),true);
  assert.equal(isAllowedTestSmtpHost('smtp.ethereal.email'),true);
  assert.equal(isAllowedTestSmtpHost('smtp.example.com'),false);
  assert.equal(isAllowedTestSmtpHost('localhost'),false);
});
test('production, public URL, live-looking key, proxy and wrong capacity are refused',()=>{
  assert.equal(isLocalStripeSandboxAllowed({...base,NODE_ENV:'production'},10,cwd),false);
  assert.equal(isLocalStripeSandboxAllowed({...base,PUBLIC_URL:'https://tickets.example.com'},10,cwd),false);
  assert.equal(isLocalStripeSandboxAllowed({...base,STRIPE_SECRET_KEY:'sk_live_unit_fixture_only'},10,cwd),false);
  assert.equal(isLocalStripeSandboxAllowed({...base,TRUST_PROXY:'true'},10,cwd),false);
  assert.equal(isLocalStripeSandboxAllowed({...base,LOCAL_TEST_CAPACITY:'9'},10,cwd),false);
  assert.equal(isLocalStripeSandboxAllowed(base,9,cwd),false);
});
test('production database paths and non-test SMTP configuration are refused',()=>{
  assert.equal(isLocalStripeSandboxAllowed({...base,DB_PATH:'data/billetterie.sqlite'},10,cwd),false);
  assert.equal(isLocalStripeSandboxAllowed({...base,SMTP_TEST_MODE:'false'},10,cwd),false);
  assert.equal(isLocalStripeSandboxAllowed({...base,SMTP_TEST_RECIPIENT:''},10,cwd),false);
  assert.equal(isLocalStripeSandboxAllowed({...base,SMTP_HOST:'smtp.production.example'},10,cwd),false);
});