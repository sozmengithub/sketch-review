// Run: node --test tests/options-stale.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { optionsAreStale, optionsTrail } from '../api/_options.js';

const opt = (timestamp, value = '[{"label":"A"}]') => ({ timestamp, value });
const st = (timestamp, value) => ({ timestamp, value });

test('cards set, then a change request: stale (a pick made by email, logged by hand)', () => {
  assert.equal(optionsAreStale([opt('2026-11-30T15:45:00Z')], [st('2026-12-21T04:10:00Z', 'Revision Submitted'), st('2026-12-18T18:28:00Z', 'Revision Requested'), st('2026-11-30T15:56:00Z', 'Submitted')]), true);
});
test('first send: cards set a few minutes before Submitted, no change request yet: kept', () => {
  assert.equal(optionsAreStale([opt('2026-11-30T15:45:00Z')], [st('2026-11-30T15:56:00Z', 'Submitted')]), false);
});
test('new cards set after the change request are a new round: kept', () => {
  assert.equal(optionsAreStale([opt('2026-12-19T10:00:00Z'), opt('2026-11-30T15:45:00Z')], [st('2026-12-18T18:28:00Z', 'Revision Requested')]), false);
});
test('blank writes in the history do not count as setting cards', () => {
  assert.equal(optionsAreStale([opt('2026-12-20T00:00:00Z', ''), opt('2026-11-30T15:45:00Z')], [st('2026-12-18T18:28:00Z', 'Revision Requested')]), true);
});
test('missing or unreadable history never removes anything', () => {
  assert.equal(optionsAreStale(null, null), false);
  assert.equal(optionsAreStale([opt('not a date')], [st('2026-12-18T18:28:00Z', 'Revision Requested')]), false);
  assert.equal(optionsAreStale([opt('2026-11-30T15:45:00Z')], []), false);
});
test('an approval newer than the cards makes them leftovers (approved by Brian or by hand with the cards still up)', () => {
  assert.equal(optionsAreStale([opt('2026-11-30T15:45:00Z')], [st('2026-12-18T18:28:00Z', 'Approved'), st('2026-11-30T15:56:00Z', 'Submitted')]), true);
  assert.equal(optionsAreStale([opt('2026-12-19T00:00:00Z')], [st('2026-12-18T18:28:00Z', 'Approved')]), false);
});
test('the trail: cards with their own sketch, cards left behind by a newer sketch, cards not sent yet', () => {
  assert.deepEqual(optionsTrail([opt('2026-10-20T15:00:00Z')], [st('2026-10-20T15:10:00Z', 'Submitted')]),
    { setAt: '2026-10-20T15:00:00.000Z', sketchesSentAfter: 1, lastSentAt: '2026-10-20T15:10:00.000Z' });
  assert.deepEqual(optionsTrail([opt('2026-11-30T15:45:00Z')], [st('2026-12-21T04:10:00Z', 'Revision Submitted'), st('2026-12-18T18:28:00Z', 'Revision Requested'), st('2026-11-30T15:56:00Z', 'Submitted')]),
    { setAt: '2026-11-30T15:45:00.000Z', sketchesSentAfter: 2, lastSentAt: '2026-12-21T04:10:00.000Z' });
  assert.deepEqual(optionsTrail([opt('2026-12-01T00:00:00Z')], [st('2026-11-30T15:56:00Z', 'Submitted')]),
    { setAt: '2026-12-01T00:00:00.000Z', sketchesSentAfter: 0, lastSentAt: null });
  assert.equal(optionsTrail([], []), null);
  assert.equal(optionsTrail(null, null), null);
});
