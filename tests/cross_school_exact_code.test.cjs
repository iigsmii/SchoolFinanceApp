/* Card-reader rows: exact amount + date + long reference match even when the terminal is filed under another school (reader carried to another complex). */
const fs = require('fs'), path = require('path'), assert = require('assert/strict');
const { execFileSync } = require('child_process');
const outDir = '/tmp/tsc_cross_school_' + process.pid;
fs.rmSync(outDir, { recursive: true, force: true });
execFileSync(path.join(process.cwd(), 'node_modules/.bin/tsc'),
  ['src/utils/bankReconcile.ts', '--outDir', outDir, '--module', 'commonjs', '--moduleResolution', 'node', '--target', 'ES2020', '--esModuleInterop', '--skipLibCheck'],
  { cwd: process.cwd(), stdio: 'pipe' });
const { autoMatchBankRows, buildTerminalRegistry } = require(path.join(outDir, 'utils/bankReconcile.js'));
// terminal 21435313 is registered to school 11, but the payment was swiped in school 6
const registry = buildTerminalRegistry([{ terminal: '21435313', schoolId: 11, schoolName: 'مرکزی' }], []);
const ctx = { registry, cards: [], account: null };
const pos = (o) => ({ id: 1, date: '2026-10-24', school_id: 11, amount: 15000000, direction: 'pos_sale', terminal_number: '21435313', reference_number: '866209780711', description: 'خرید POS', reconciled: false, ...o });
const tx = (o) => ({ id: 100, date: '2026-10-24', kind: 'شهریه', amount: 15000000, school_id: 6, payment_source: 'کارت خوان', tracking_code: '۸۶۶۲۰۹۷۸۰۷۱۱', reconciled: false, ...o });
const run = (b, t) => autoMatchBankRows(b, t, [], ctx).map((m) => [m.bankId, m.txId, m.schoolId]);

// 1) other school's terminal, exact reference -> matched, and the payment's school is kept
assert.deepEqual(run([pos()], [tx()]), [[1, 100, 6]]);
// 2) a few days apart is still the same payment
assert.deepEqual(run([pos({ date: '2026-10-26' })], [tx()]), [[1, 100, 6]]);
// 3) same terminal and school as the payment still works
assert.deepEqual(run([pos({ school_id: 6 })], [tx()]), [[1, 100, 6]]);
// 4) wrong amount, far date or different reference never match
assert.deepEqual(run([pos({ amount: 15000001 })], [tx()]), []);
assert.deepEqual(run([pos({ date: '2026-11-20' })], [tx()]), []);
assert.deepEqual(run([pos({ reference_number: '866209780799' })], [tx()]), []);
// 5) short slip numbers are not proof across schools
assert.deepEqual(run([pos({ reference_number: '3456' })], [tx({ tracking_code: '3456' })]), []);
// 6) two payments with the same reference, or two rows with it: left for manual review
assert.deepEqual(run([pos()], [tx({ id: 100 }), tx({ id: 101 })]), []);
assert.deepEqual(run([pos({ id: 1 }), pos({ id: 2 })], [tx()]), []);
// 6b) ordinary transfers match too: school (account allow-list) is not a condition, the payment's school wins
const acc = { id: 1, school_id: 1, school_ids: [1, 2] };
const transfer = { id: 7, date: '2026-10-24', school_id: 0, amount: 15000000, direction: 'deposit', reference_number: '866209780711', description: 'انتقال', reconciled: false };
assert.deepEqual(autoMatchBankRows([transfer], [tx({ school_id: 3, payment_source: 'کارت به کارت' })], [], { registry, cards: [], account: acc }).map((m) => [m.bankId, m.txId, m.schoolId]), [[7, 100, 3]]);
// 7) an already reconciled payment is never taken again
assert.deepEqual(run([pos()], [tx({ reconciled: true })]), []);
console.log('cross_school_exact_code: ok');
