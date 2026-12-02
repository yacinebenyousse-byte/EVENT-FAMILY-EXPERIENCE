import test from 'node:test';
import assert from 'node:assert/strict';
import { NEW_YEAR_TARGET_MS, getCountdownState } from '../new-year-countdown.js';

test('New Year target is the Paris midnight absolute instant', () => {
  assert.equal(NEW_YEAR_TARGET_MS, Date.parse('2026-12-31T23:00:00Z'));
  assert.equal(NEW_YEAR_TARGET_MS, Date.parse('2027-01-01T00:00:00+01:00'));
});

test('countdown is exact before midnight', () => {
  const now = Date.parse('2026-12-31T22:59:58Z');
  assert.deepEqual(getCountdownState(now), {
    remaining: 2000,
    days: 0,
    hours: 0,
    minutes: 0,
    seconds: 2,
    reached: false,
  });
});

test('countdown uses an absolute target across visitor time zones', () => {
  const newYorkVisitor = Date.parse('2026-12-31T14:00:00-05:00');
  const state = getCountdownState(newYorkVisitor);
  assert.equal(state.remaining, 4 * 3600000);
  assert.equal(state.hours, 4);
});

test('countdown reaches zero with no negative values', () => {
  assert.deepEqual(getCountdownState(NEW_YEAR_TARGET_MS), {
    remaining: 0,
    days: 0,
    hours: 0,
    minutes: 0,
    seconds: 0,
    reached: true,
  });
});

test('countdown stays at zero after midnight', () => {
  assert.equal(getCountdownState(NEW_YEAR_TARGET_MS + 86400000).remaining, 0);
  assert.equal(getCountdownState(NEW_YEAR_TARGET_MS + 86400000).reached, true);
});
