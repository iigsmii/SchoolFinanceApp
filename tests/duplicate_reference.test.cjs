/* Same receipt/reference number must not be entered twice; duplicated tuition payments are found for cleanup. */
const fs = require('fs'), path = require('path'), assert = require('assert/strict');
const { execFileSync } = require('child_process');
const outDir = '/tmp/tsc_dup_ref_' + process.pid;
fs.rmSync(outDir, { recursive: true, force: true });
execFileSync(path.join(process.cwd(), 'node_modules/.bin/tsc'),
  ['src/utils/duplicateReference.ts', '--outDir', outDir, '--module', 'commonjs', '--moduleResolution', 'node', '--target', 'ES2020', '--esModuleInterop', '--skipLibCheck'],
  { cwd: process.cwd(), stdio: 'pipe' });
const { normalizeReference, findDuplicateReference, duplicatePaymentGroups } = require(path.join(outDir, 'utils/duplicateReference.js'));

assert.equal(normalizeReference('۸۶۶-۲۰۹ ۷۸۰۷۱۱'), '866209780711');
assert.equal(normalizeReference('  '), '');
assert.equal(normalizeReference('بانکی'), '');
assert.equal(normalizeReference(undefined), '');

const t = (o) => ({ id: 1, kind: 'شهریه', amount: 15000000, date: '2026-10-24', student_id: 5, tracking_code: '866209780711', reconciled: false, ...o });
const entry = (o) => ({ kind: 'شهریه', amount: 15000000, date: '2026-10-24', tracking_code: '۸۶۶۲۰۹۷۸۰۷۱۱', ...o });

// long code: blocked whatever the amount/date/student, Persian digits are the same code
assert.equal(findDuplicateReference([t({})], entry({}))?.id, 1);
assert.equal(findDuplicateReference([t({})], entry({ amount: 1, date: '2027-01-01' }))?.id, 1);
// no code / placeholder -> never a duplicate
assert.equal(findDuplicateReference([t({ tracking_code: '' })], entry({ tracking_code: '' })), null);
assert.equal(findDuplicateReference([t({ tracking_code: 'بانکی' })], entry({ tracking_code: 'بانکی' })), null);
// editing the same record is not a duplicate of itself
assert.equal(findDuplicateReference([t({})], entry({}), 1), null);
// rejected / awaiting-delete records do not block
assert.equal(findDuplicateReference([t({ review_status: 'rejected' })], entry({})), null);
assert.equal(findDuplicateReference([t({ review_status: 'delete_pending' })], entry({})), null);
// payment vs expense with the same number are different things
assert.equal(findDuplicateReference([t({ kind: 'هزینه' })], entry({})), null);
// short slip numbers only collide with the same amount and day
assert.equal(findDuplicateReference([t({ tracking_code: '3456' })], entry({ tracking_code: '3456' }))?.id, 1);
assert.equal(findDuplicateReference([t({ tracking_code: '3456' })], entry({ tracking_code: '3456', amount: 2 })), null);
assert.equal(findDuplicateReference([t({ tracking_code: '3456' })], entry({ tracking_code: '3456', date: '2026-10-25' })), null);

// cleanup groups
const ids = (gs) => gs.map((g) => [g.keep.id, g.remove.map((x) => x.id)]);
assert.deepEqual(ids(duplicatePaymentGroups([t({ id: 10 }), t({ id: 11 })])), [[10, [11]]]);
// reconciled copy is kept even if newer, and a reconciled copy is never removed
assert.deepEqual(ids(duplicatePaymentGroups([t({ id: 10 }), t({ id: 11, reconciled: true })])), [[11, [10]]]);
assert.deepEqual(duplicatePaymentGroups([t({ id: 10, reconciled: true }), t({ id: 11, reconciled: true })]), []);
// different student / amount are not duplicates (siblings, instalments)
assert.deepEqual(duplicatePaymentGroups([t({ id: 10 }), t({ id: 11, student_id: 6 })]), []);
assert.deepEqual(duplicatePaymentGroups([t({ id: 10 }), t({ id: 11, amount: 1 })]), []);
// three copies -> two removed; placeholders and expenses ignored
assert.deepEqual(ids(duplicatePaymentGroups([t({ id: 10 }), t({ id: 11 }), t({ id: 12 })])), [[10, [11, 12]]]);
assert.deepEqual(duplicatePaymentGroups([t({ id: 10, tracking_code: 'بانکی' }), t({ id: 11, tracking_code: 'بانکی' }), t({ id: 12, kind: 'هزینه' }), t({ id: 13, kind: 'هزینه' })]), []);
console.log('duplicate_reference: ok');
