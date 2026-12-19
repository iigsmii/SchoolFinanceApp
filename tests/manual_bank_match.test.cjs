/* Manual bank match: which bank rows are offered for a payment on a given day. */
const fs = require('fs'), path = require('path'), assert = require('assert/strict');
const { execFileSync } = require('child_process');
const outDir = '/tmp/tsc_manual_match_' + process.pid;
fs.rmSync(outDir, { recursive: true, force: true });
execFileSync(path.join(process.cwd(), 'node_modules/.bin/tsc'),
  ['src/utils/manualBankMatch.ts', '--outDir', outDir, '--module', 'commonjs', '--moduleResolution', 'node', '--target', 'ES2020', '--esModuleInterop', '--skipLibCheck'],
  { cwd: process.cwd(), stdio: 'pipe' });
const { manualMatchCandidates, shiftIsoDay, isoDayOf } = require(path.join(outDir, 'utils/manualBankMatch.js'));

// day arithmetic
assert.equal(shiftIsoDay('2026-10-24', 1), '2026-10-25');
assert.equal(shiftIsoDay('2026-10-31', 1), '2026-11-01');
assert.equal(shiftIsoDay('2026-12-31', 1), '2027-01-01');
assert.equal(shiftIsoDay('2027-03-01', -1), '2027-02-28');
assert.equal(shiftIsoDay('2028-03-01', -1), '2028-02-29');
assert.equal(shiftIsoDay('2026-10-24T08:00:00Z', 0), '2026-10-24');
assert.equal(shiftIsoDay('garbage', 1), '');
assert.equal(isoDayOf(undefined), '');

const row = (o) => ({ id: 1, date: '2026-10-24', amount: 15000000, direction: 'deposit', reconciled: false, description: 'x', ...o });
const tx = { kind: 'شهریه', amount: 15000000, tracking_code: '866209780711' };
const ids = (rows, t = tx, day = '2026-10-24') => manualMatchCandidates(rows, t, day).map((c) => c.row.id);

// same-day filter
assert.deepEqual(ids([row({ id: 1 }), row({ id: 2, date: '2026-10-25' }), row({ id: 3, date: '2026-10-24T05:00:00' })]), [1, 3]);
// reconciled, zero/negative amounts and Shaparak aggregates are not offered
assert.deepEqual(ids([row({ id: 1, reconciled: true }), row({ id: 2, amount: 0 }), row({ id: 3, amount: -5 }),
  row({ id: 4, description: 'واریز تجمیعی شاپرک' }), row({ id: 5 })]), [5]);
// direction: a payment never lists withdrawals; an expense never lists deposits
assert.deepEqual(ids([row({ id: 1, direction: 'withdrawal' }), row({ id: 2 })]), [2]);
assert.deepEqual(ids([row({ id: 1, direction: 'withdrawal' }), row({ id: 2 })], { kind: 'هزینه', amount: 15000000, tracking_code: '' }), [1]);
// order: same amount, then code match, then time, then id
const mixed = [
  row({ id: 10, amount: 1, transaction_time: '07:00:00' }),
  row({ id: 11, transaction_time: '12:00:00' }),
  row({ id: 12, transaction_time: '09:00:00', reference_number: '866209780711' }),
  row({ id: 13, transaction_time: '08:00:00' }),
  row({ id: 14, transaction_time: '08:00:00' }),
];
assert.deepEqual(ids(mixed), [12, 13, 14, 11, 10]);
const flags = manualMatchCandidates(mixed, tx, '2026-10-24');
assert.equal(flags.find((c) => c.row.id === 10).sameAmount, false);
assert.equal(flags.find((c) => c.row.id === 12).codeMatches, true);
assert.equal(flags.find((c) => c.row.id === 11).codeMatches, false);
// no tracking code on the payment -> never flagged as a code match
assert.ok(manualMatchCandidates(mixed, { ...tx, tracking_code: '' }, '2026-10-24').every((c) => !c.codeMatches));
console.log('manual_bank_match: ok');
