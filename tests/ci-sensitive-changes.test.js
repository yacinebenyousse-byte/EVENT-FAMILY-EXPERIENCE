import test from 'node:test';
import assert from 'node:assert/strict';
import {findCredentialTypes,findSensitivePaths} from '../.github/scripts/check-sensitive-changes.mjs';

test('sensitive local data and export artifacts are rejected while the example env file is allowed',()=>{
  assert.deepEqual(findSensitivePaths([
    '.env',
    '.env.production',
    '.env.example',
    'data/production.sqlite',
    'backups/orders.json',
    'participant-export.json',
    'customers.json',
    'src/server.js',
  ]),[
    '.env',
    '.env.production',
    'data/production.sqlite',
    'backups/orders.json',
    'participant-export.json',
    'customers.json',
  ]);
});

test('credential scanning checks added lines and ignores known test placeholders',()=>{
  const liveKey=`sk_live_${'a'.repeat(30)}`;
  const webhookSecret=`whsec_${'b'.repeat(32)}`;
  const diff=[
    `+const leaked = '${liveKey}';`,
    `-const old = '${webhookSecret}';`,
    '+const fixture = "sk_test_unit_fixture_only";',
    '+const webhookFixture = "whsec_unit_fixture_only";',
  ].join('\n');
  assert.deepEqual(findCredentialTypes(diff),['Stripe live secret key']);
  assert.deepEqual(findCredentialTypes(`+const secret = '${webhookSecret}';`),['Stripe webhook signing secret']);
});
