/* Card-to-card receipt numbers mistyped by 1-2 digits must still match, but only when the pairing is unambiguous. */
const fs = require('fs'), path = require('path'), assert = require('assert/strict');
const { execFileSync } = require('child_process');
const outDir = '/tmp/tsc_c2c_typo_' + process.pid;
fs.rmSync(outDir, { recursive: true, force: true });
execFileSync(path.join(process.cwd(), 'node_modules/.bin/tsc'),
  ['src/utils/bankReconcile.ts', '--outDir', outDir, '--module', 'commonjs', '--moduleResolution', 'node', '--target', 'ES2020', '--esModuleInterop', '--skipLibCheck'],
  { cwd: process.cwd(), stdio: 'pipe' });
const { autoMatchBankRows, buildTerminalRegistry, codeEditDistance } = require(path.join(outDir, 'utils/bankReconcile.js'));
const ctx = { registry: buildTerminalRegistry([], []), cards: [], account: null };
const bank = (o) => ({ id: 1, date: '2026-10-24', amount: 50000000, direction: 'deposit', description: 'انتقالبهکارت · (INTERNET)', reconciled: false, matched: false, ...o });
const tx = (o) => ({ id: 100, date: '2026-10-24', kind: 'شهریه', amount: 50000000, school_id: 6, payment_source: 'کارت به کارت', reconciled: false, ...o });
// Two unrelated same-amount deposits on the same day keep the generic 1-to-1 amount/date fallback (Tier 3b) from firing,
// so these tests exercise only the code-typo tier.
const noise = () => [bank({ id: 90, reference_number: '111111111190' }), bank({ id: 91, reference_number: '222222222291' })];
const run = (b, t) => autoMatchBankRows([...b, ...noise()], t, [], ctx)
  .map((m) => [m.bankId, m.txId]).filter(([bid]) => bid < 90);

assert.equal(codeEditDistance('186052006266', '186052006274'), 2);
assert.equal(codeEditDistance('786', '123'), 3);

// 1) two-digit typo, Persian digits, same day -> match
assert.deepEqual(run([bank({ id: 1, reference_number: '186052006266' })], [tx({ id: 100, tracking_code: '۱۸۶۰۵۲۰۰۶۲۷۴' })]), [[1, 100]]);
// 2) one dropped digit
assert.deepEqual(run([bank({ id: 1, reference_number: '785569291572' })], [tx({ id: 100, tracking_code: '78556921572' })]), [[1, 100]]);
// 3) different amount -> no match
assert.deepEqual(run([bank({ id: 1, reference_number: '186052006266' })], [tx({ id: 100, amount: 40000000, tracking_code: '186052006274' })]), []);
// 4) date too far -> no match
assert.deepEqual(run([bank({ id: 1, reference_number: '186052006266' })], [tx({ id: 100, date: '2026-11-10', tracking_code: '186052006274' })]), []);
// 5) three digits different -> no match
assert.deepEqual(run([bank({ id: 1, reference_number: '186052006266' })], [tx({ id: 100, tracking_code: '186052006999' })]), []);
// 6) two payments with the same code, one bank row -> ambiguous, left for manual review
assert.deepEqual(run([bank({ id: 1, reference_number: '399638957680' })], [tx({ id: 100, tracking_code: '399638957683' }), tx({ id: 101, tracking_code: '399638957683' })]), []);
// 7) one payment close to two bank rows -> ambiguous
assert.deepEqual(run([bank({ id: 1, reference_number: '186052006266' }), bank({ id: 2, reference_number: '186052006270' })], [tx({ id: 100, tracking_code: '186052006274' })]), []);
// 8) short codes (<10 digits) are never fuzzy-matched
assert.deepEqual(run([bank({ id: 1, reference_number: '155086' })], [tx({ id: 100, tracking_code: '155087' })]), []);
// 9) exact code still wins over the fuzzy tier
assert.deepEqual(run([bank({ id: 1, reference_number: '186052006274' })], [tx({ id: 100, tracking_code: '186052006274' })]), [[1, 100]]);
console.log('card_to_card_typo: ok');
