/* 3–4 digit tracking codes auto-match only when exactly equal, same day, same amount and unique. */
const path = require('path'), assert = require('assert/strict');
const { execFileSync } = require('child_process');
const outDir = '/tmp/tsc_short_code_' + process.pid;
execFileSync(path.join(process.cwd(), 'node_modules/.bin/tsc'),
  ['src/utils/bankReconcile.ts', '--outDir', outDir, '--module', 'commonjs', '--moduleResolution', 'node', '--target', 'ES2020', '--esModuleInterop', '--skipLibCheck'],
  { cwd: process.cwd(), stdio: 'pipe' });
const { autoMatchBankRows } = require(path.join(outDir, 'utils/bankReconcile.js'));

const row = (o) => ({ id: 1, date: '2026-10-24', amount: 5000000, direction: 'deposit', reconciled: false, tracking_code: '3390', reference_number: '141024833703', ...o });
const tx = (o) => ({ id: 100, date: '2026-10-24', amount: 5000000, kind: 'شهریه', school_id: 1, reconciled: false, tracking_code: '3390', ...o });
const run = (b, t) => autoMatchBankRows(b, t, []).map((m) => [m.bankId, m.txId]);

assert.deepEqual(run([row()], [tx()]), [[1, 100]]);
assert.deepEqual(run([row({ tracking_code: '840' })], [tx({ tracking_code: '۸۴۰' })]), [[1, 100]]);
// no typo or partial match for short codes
assert.deepEqual(run([row()], [tx({ tracking_code: '3391' })]), []);
assert.deepEqual(run([row({ tracking_code: '437502' })], [tx({ tracking_code: '7502' })]), []);
// two digits are too short
assert.deepEqual(run([row({ tracking_code: '84' })], [tx({ tracking_code: '84' })]), []);
// other date or amount
assert.deepEqual(run([row({ date: '2026-10-25' })], [tx()]), []);
assert.deepEqual(run([row({ amount: 5000001 })], [tx()]), []);
// ambiguous on either side
assert.deepEqual(run([row(), row({ id: 2, reference_number: '2' })], [tx()]), []);
assert.deepEqual(run([row()], [tx(), tx({ id: 101 })]), []);
console.log('short_code_match: ok');
