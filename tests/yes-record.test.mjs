// Run: node --test tests/yes-record.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseYesRecord, lastApprovedAt, yesRecordLine } from '../api/_yes-record.js';

const REC = JSON.stringify({ by: 'Erica', how: 'in_person', at: '2026-12-23T16:47:00Z' });
const HIST = [
  { value: 'Submitted', timestamp: '2026-12-20T15:00:00Z' },
  { value: 'Approved', timestamp: '2026-12-23T16:46:30Z' },
];

test('the line names who, when and how', () => {
  assert.equal(yesRecordLine(REC, HIST), 'Erica recorded your yes for you on Wed, Dec 23 at 10:47 AM, after you said yes in person. There is nothing more for you to do on this page.');
  const email = JSON.stringify({ by: 'Scott', how: 'email', at: '2026-12-23T16:47:00Z' });
  assert.match(yesRecordLine(email, HIST), /^Scott recorded your yes for you on Wed, Dec 23 at 10:47 AM, from your email\./);
});

test('no line when there is no record, the record is junk, or she approved herself later', () => {
  assert.equal(yesRecordLine('', HIST), '');
  assert.equal(yesRecordLine('{bad', HIST), '');
  assert.equal(yesRecordLine(REC, []), '');
  assert.equal(yesRecordLine(REC, null), '');
  const later = [...HIST, { value: 'Revision Requested', timestamp: '2026-12-28T15:00:00Z' }, { value: 'Approved', timestamp: '2027-01-06T18:00:00Z' }];
  assert.equal(yesRecordLine(REC, later), '');
});

test('helpers', () => {
  assert.equal(parseYesRecord(REC).how, 'in_person');
  assert.equal(parseYesRecord(JSON.stringify({ by: 'Erica', how: 'fax', at: '2026-12-23T16:47:00Z' })).how, '');
  assert.equal(lastApprovedAt(HIST), Date.parse('2026-12-23T16:46:30Z'));
  assert.ok(Number.isNaN(lastApprovedAt([{ value: 'Submitted', timestamp: '2026-12-20T15:00:00Z' }])));
});
