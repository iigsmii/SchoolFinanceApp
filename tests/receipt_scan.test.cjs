/* Receipt photo scan: cleaning the AI output and deciding what may be put into the form. */
const fs = require('fs'), path = require('path'), assert = require('assert/strict');
const { execFileSync } = require('child_process');
const outDir = '/tmp/tsc_receipt_scan_' + process.pid;
fs.rmSync(outDir, { recursive: true, force: true });
execFileSync(path.join(process.cwd(), 'node_modules/.bin/tsc'),
  ['src/utils/receiptScan.ts', '--outDir', outDir, '--module', 'commonjs', '--moduleResolution', 'node', '--target', 'ES2020', '--esModuleInterop', '--skipLibCheck'],
  { cwd: process.cwd(), stdio: 'pipe' });
const { normalizeReceiptScan, planReceiptFill } = require(path.join(outDir, 'receiptScan.js'));

const raw = (o) => ({ is_receipt: true, status: 'success', payment_kind: 'pos', amount_printed: '۱۵,۰۰۰,۰۰۰', currency_printed: 'rial',
  jalali_date: '۱۴۰۵/۰۸/۰۳', time: '۱۰:۲۵:۰۹', tracking_code: '۸۶۶۲۰۹۷۸۰۷۱۱', secondary_code: '123456', terminal_number: '21435313', confidence: 'high', ...o });

// cleaning
let s = normalizeReceiptScan(raw({}));
assert.equal(s.amountRial, 15000000);
assert.equal(s.jalaliDate, '1405/08/03');
assert.equal(s.time, '10:25:09');
assert.equal(s.trackingCode, '866209780711');
assert.equal(s.method, 'کارت خوان');
assert.equal(s.terminal, '21435313');
// toman is converted here, not by the model
assert.equal(normalizeReceiptScan(raw({ amount_printed: '1500000', currency_printed: 'toman' })).amountRial, 15000000);
// invalid / impossible values become empty
assert.equal(normalizeReceiptScan(raw({ jalali_date: '1405/13/40' })).jalaliDate, '');
assert.equal(normalizeReceiptScan(raw({ jalali_date: '1405/06/31' })).jalaliDate, '1405/06/31');
assert.equal(normalizeReceiptScan(raw({ jalali_date: '1405/07/31' })).jalaliDate, '');
assert.equal(normalizeReceiptScan(raw({ amount_printed: 'abc' })).amountRial, 0);
assert.equal(normalizeReceiptScan(raw({ tracking_code: '12' })).trackingCode, '');
assert.equal(normalizeReceiptScan(raw({ time: '99:99' })).time, '');
assert.equal(normalizeReceiptScan(raw({ payment_kind: 'transfer' })).method, 'کارت به کارت');
assert.equal(normalizeReceiptScan(raw({ payment_kind: 'other' })).method, '');
assert.equal(normalizeReceiptScan(raw({ is_receipt: false })).isReceipt, false);
assert.equal(normalizeReceiptScan(raw({ status: 'failed' })).failed, true);

const today = '1405/09/28';
const empty = { amount: '', date: today, tracking: '', method: 'کارت به کارت', terminal: '' };

// everything empty -> everything filled; today's default date is replaced
let plan = planReceiptFill(empty, s, today, { canSetMethod: true });
assert.deepEqual(plan.fill, { amount: '15,000,000', date: '1405/08/03', tracking: '866209780711', method: 'کارت خوان', terminal: '21435313' });
assert.deepEqual(plan.warnings, []);

// typed values are never overwritten: differences become warnings
plan = planReceiptFill({ ...empty, amount: '14,000,000', date: '1405/08/05', tracking: '999999' }, s, today);
assert.deepEqual(plan.fill, { terminal: '21435313' });
assert.equal(plan.warnings.length, 3);
// same values typed -> nothing to do, no warnings (separators / Persian digits ignored)
plan = planReceiptFill({ amount: '۱۵,۰۰۰,۰۰۰', date: '1405/08/03', tracking: '۸۶۶۲۰۹۷۸۰۷۱۱', method: 'کارت خوان', terminal: '21435313' }, s, today, { canSetMethod: true });
assert.deepEqual(plan.fill, {});
assert.deepEqual(plan.warnings, []);
// the other printed code counts as the same payment
plan = planReceiptFill({ ...empty, tracking: '123456' }, s, today);
assert.equal(plan.warnings.length, 0);
// method: not set unless allowed, never over a cheque
assert.equal(planReceiptFill(empty, s, today).fill.method, undefined);
assert.equal(planReceiptFill({ ...empty, method: 'چک' }, s, today, { canSetMethod: true }).fill.method, undefined);
// forms without a terminal field are left alone
assert.equal(planReceiptFill({ amount: '', date: '', tracking: '' }, s, today).fill.terminal, undefined);
// empty date field gets the receipt date
assert.equal(planReceiptFill({ amount: '', date: '', tracking: '' }, s, today).fill.date, '1405/08/03');
// not a receipt / failed receipt
plan = planReceiptFill(empty, normalizeReceiptScan(raw({ is_receipt: false })), today);
assert.deepEqual(plan.fill, {});
assert.equal(plan.warnings.length, 1);
plan = planReceiptFill(empty, normalizeReceiptScan(raw({ status: 'failed' })), today);
assert.ok(plan.warnings.some((w) => w.includes('ناموفق')));
console.log('receipt_scan: ok');
