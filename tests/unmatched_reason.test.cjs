/* The "why is this not reconciled?" explanation must name the real blocker and never touch data. */
const fs = require('fs'), path = require('path'), assert = require('assert/strict');
const { execFileSync } = require('child_process');
const outDir = '/tmp/tsc_unmatched_reason_' + process.pid;
fs.rmSync(outDir, { recursive: true, force: true });
execFileSync(path.join(process.cwd(), 'node_modules/.bin/tsc'),
  ['src/utils/unmatchedReason.ts', '--outDir', outDir, '--module', 'commonjs', '--moduleResolution', 'node', '--target', 'ES2020', '--esModuleInterop', '--skipLibCheck'],
  { cwd: process.cwd(), stdio: 'pipe' });
const { buildUnmatchedExplainer } = require(path.join(outDir, 'utils/unmatchedReason.js'));

const bank = (o) => ({ id: 1, date: '2026-10-24', school_id: 6, amount: 50000000, direction: 'deposit', description: 'انتقالبهکارت · (INTERNET)', reconciled: false, ...o });
const pos = (o) => bank({ direction: 'pos_sale', terminal_number: '21435313', description: 'خرید POS', ...o });
const tx = (o) => ({ id: 100, date: '2026-10-24', kind: 'شهریه', amount: 50000000, school_id: 6, payment_source: 'کارت به کارت', reconciled: false, ...o });
const posTx = (o) => tx({ payment_source: 'کارت خوان', ...o });
const why = (banks, txs, t, names) => buildUnmatchedExplainer(banks, txs, [], names).forTransaction(t || txs[0])?.code;
const whyBank = (banks, txs, b) => buildUnmatchedExplainer(banks, txs, []).forBankRow(b || banks[0])?.code;

// payment side
assert.equal(why([bank({ amount: 1 })], [tx()]), 'no_bank_amount');
assert.equal(why([bank({ amount: 1, date: '2026-10-01' })], [tx({ date: '2026-12-01' })]), 'after_statement');
assert.equal(why([bank({ amount: 1, date: '2026-10-20' })], [tx({ date: '2026-10-01' })]), 'before_statement');
assert.equal(why([bank({ date: '2026-10-10' })], [tx()]), 'date_too_far');
assert.equal(why([bank({ id: 1, reconciled: true, matched_transaction_id: 7 })], [tx()]), 'all_taken');
assert.equal(why([bank({ school_id: 11 })], [tx()]), 'other_school');
assert.equal(why([bank({ reference_number: '186052006266' })], [tx({ tracking_code: '999888777666' })]), 'code_mismatch');
assert.equal(why([bank({ id: 1 }), bank({ id: 2 })], [tx()]), 'ambiguous');
assert.equal(why([bank({ id: 1 })], [tx({ id: 100 }), tx({ id: 101 })], tx({ id: 100 })), 'ambiguous');
assert.equal(why([bank({ id: 1 })], [tx()]), 'needs_review');

// card-reader payments are compared with card-reader rows only, and ordinary payments never with them
assert.equal(why([bank()], [posTx()]), 'no_bank_amount');
assert.equal(why([pos()], [tx()]), 'no_bank_amount');
assert.equal(why([pos({ school_id: 11 })], [posTx()], undefined, (id) => (id === 11 ? 'مرکزی' : 'نور')), 'other_school');
const named = buildUnmatchedExplainer([pos({ school_id: 11, reference_number: '866209780711' })], [posTx({ tracking_code: '866209780711' })], [], (id) => (id === 11 ? 'مرکزی' : 'نور'));
assert.match(named.forTransaction(posTx({ tracking_code: '866209780711' })).text, /کد پیگیری با یک ردیف کارت‌خوان یکی است/);
assert.match(named.forTransaction(posTx({ tracking_code: '866209780711' })).text, /مرکزی/);

// bank side
assert.equal(whyBank([bank()], [tx({ amount: 1 })]), 'no_payment_amount');
assert.equal(whyBank([bank()], [tx({ date: '2026-10-01' })]), 'payment_too_far');
assert.equal(whyBank([bank()], [tx({ reconciled: true })]), 'payment_all_taken');
assert.equal(whyBank([bank({ id: 1 }), bank({ id: 2 })], [tx()]), 'ambiguous');
assert.equal(whyBank([bank()], [tx({ school_id: 3 })]), 'other_school');

// nothing to explain for reconciled / ineligible rows, and the inputs are never modified
const b0 = bank({ reconciled: true });
const t0 = tx({ reconciled: true });
const t1 = tx({ id: 5, kind: 'شهریه_بدهی' });
const ex = buildUnmatchedExplainer([b0], [t0, t1], []);
assert.equal(ex.forBankRow(b0), null);
assert.equal(ex.forTransaction(t0), null);
assert.equal(ex.forTransaction(t1), null);
const snapshot = JSON.stringify([b0, t0, t1]);
ex.forBankRow(bank()); ex.forTransaction(tx());
assert.equal(JSON.stringify([b0, t0, t1]), snapshot);
console.log('unmatched_reason: ok');
