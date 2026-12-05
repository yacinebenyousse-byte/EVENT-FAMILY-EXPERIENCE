import test from 'node:test';
import assert from 'node:assert/strict';
import {buildPublicEventCatalog, getParisCalendarDay} from '../lib/public-event-catalog.js';

const sample = {
  id: 'secret-id', slug: 'the-red-carpet-experience', name: 'THE RED CARPET EXPERIENCE',
  organizer: 'EVENT FAMILY EXPERIENCE', status: 'published', start_date: '2026-12-31',
  end_date: '2027-01-02', venue_region: 'Yvelines', venue_confirmed: 0,
  venue_address: 'PRIVATE ADDRESS - NOT CONFIRMED', description: 'Un événement unique.',
  poster_path: '/assets/red-carpet-scene.svg', capacity: 30, participants_json: 'secret',
  email: 'guest@example.invalid', stripe_session_id: 'cs_test_secret',
};

test('Paris calendar day is correct across the New Year UTC boundary', () => {
  assert.equal(getParisCalendarDay('2026-12-31T22:59:59Z'), '2026-12-31');
  assert.equal(getParisCalendarDay('2026-12-31T23:00:00Z'), '2027-01-01');
});

test('public event catalog includes published cards only and no private data', () => {
  const events = [sample, {...sample, slug: 'draft-event', status: 'draft'}, {...sample, slug: 'archived-event', status: 'archived'}];
  const cards = buildPublicEventCatalog(events, {now: '2026-12-01T10:00:00Z'});
  assert.equal(cards.length, 1);
  assert.equal(cards[0].stage, 'upcoming');
  assert.equal(cards[0].href, '/evenements/the-red-carpet-experience');
  assert.match(cards[0].venueLabel, /lieu exact à confirmer/);
  assert.equal(cards[0].posterPath, '/assets/red-carpet-scene.svg');
  assert.equal(JSON.stringify(cards).includes('secret'), false);
  assert.equal(JSON.stringify(cards).includes('PRIVATE ADDRESS'), false);
  assert.equal(JSON.stringify(cards).includes('30'), false);
});

test('stages are time-aware and noninvented', () => {
  assert.equal(buildPublicEventCatalog([sample], {now: '2026-12-31T23:30:00Z'})[0].stage, 'ongoing');
  assert.equal(buildPublicEventCatalog([sample], {now: '2027-01-02T23:30:00Z'})[0].stage, 'past');
});

test('published event cards are sorted chronologically and unsafe assets ignored', () => {
  const cards = buildPublicEventCatalog([
    {...sample, slug: 'next-event', start_date: '2027-05-01', end_date: '2027-05-02', poster_path: '/assets/../../.env'},
    sample,
  ], {now: '2026-12-01T10:00:00Z'});
  assert.deepEqual(cards.map(event => event.slug), ['the-red-carpet-experience','next-event']);
  assert.equal(cards[1].posterPath, null);
});

test('rejects invalid input and ignores malformed or unpublished records', () => {
  assert.throws(() => buildPublicEventCatalog(null), TypeError);
  assert.deepEqual(buildPublicEventCatalog([{...sample, slug: '../secret'}, {...sample, end_date: '2025-01-01'}]), []);
});
