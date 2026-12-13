/* Bank import dedupe: a real statement line is identified by account|date|amount|(pos_reference_code else reference_number else tracking_code),
 * never by school or Bank id. Covers bank_upload (existing rows + inside the batch), idempotent fee auto-registration and expense_add. */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');
const assert = require('assert/strict');
const { execFileSync } = require('child_process');

process.env.NODE_PATH = path.join(process.cwd(), 'node_modules');
require('module').Module._initPaths();

// Part 1: client identity helper (src/utils/bankReconcile.ts)
const outDir = '/tmp/tsc_dedupe_test_' + process.pid;
fs.rmSync(outDir, { recursive: true, force: true });
execFileSync(path.join(process.cwd(), 'node_modules/.bin/tsc'),
  ['src/utils/bankReconcile.ts', '--outDir', outDir, '--module', 'commonjs', '--moduleResolution', 'node', '--target', 'ES2020', '--esModuleInterop', '--skipLibCheck'],
  { cwd: process.cwd(), stdio: 'pipe' });
try {
  const { bankLineIdentity, parseBankAmount } = require(path.join(outDir, 'utils/bankReconcile.js'));
  assert.equal(parseBankAmount('2,800'), 2800);
  assert.equal(parseBankAmount('۲٬۸۰۰'), 2800);
  const base = { bank_account: '010001', date: '2026-11-18', amount: 7200, tracking_code: '1', reference_number: '141022878620', pos_reference_code: '003447 6666 93' };
  const a = bankLineIdentity(base);
  const b = bankLineIdentity({ ...base, amount: '7,200', tracking_code: '999', pos_reference_code: '0034476666 93', school_id: 6 });
  assert.equal(a.strong, true);
  assert.equal(a.key, b.key, 'amount text, other tracking code, spacing and school must not change the identity');
  assert.notEqual(a.key, bankLineIdentity({ ...base, pos_reference_code: '003447 7777 11' }).key, 'different pos code = different line');
  assert.equal(bankLineIdentity({ bank_account: '010001', date: '2026-11-18', amount: 5, tracking_code: '', description: 'x' }).strong, false);
} finally {
  fs.rmSync(outDir, { recursive: true, force: true });
}

// Part 2: Apps Script VM
const gsSource = fs.readFileSync(path.join(process.cwd(), 'SchoolFinanceApp_GoogleAppsScript_FINAL.gs'), 'utf8');
const store = {};
const cache = new Map();
const props = new Map();
let uuid = 0;
let held = false;

class Sheet {
  constructor(name, headers) {
    this.name = name;
    this.cells = [headers.slice()];
  }
  getLastRow() {
    let n = this.cells.length;
    while (n > 0 && this.cells[n - 1].every((v) => v === '' || v === undefined)) n--;
    return n;
  }
  getLastColumn() {
    return Math.max(1, ...this.cells.map((r) => r.length));
  }
  getMaxRows() {
    return 10000;
  }
  appendRow(row) {
    this.cells[this.getLastRow()] = row.slice();
    return this;
  }
  setFrozenRows() {}
  getRange(r, c, n = 1, m = 1) {
    const sh = this;
    return {
      getValues: () => Array.from({ length: n }, (_, i) => Array.from({ length: m }, (__, j) => sh.cells[r - 1 + i]?.[c - 1 + j] ?? '')),
      getDisplayValues() { return this.getValues().map((row) => row.map(String)); },
      setValues(values) {
        for (let i = 0; i < n; i++) {
          for (let j = 0; j < m; j++) {
            sh.cells[r - 1 + i] ??= [];
            sh.cells[r - 1 + i][c - 1 + j] = values[i][j];
          }
        }
        return this;
      },
      setValue(v) {
        sh.cells[r - 1] ??= [];
        sh.cells[r - 1][c - 1] = v;
        return this;
      },
      setNumberFormat() { return this; },
      clearContent() { return this.setValues(Array.from({ length: n }, () => Array(m).fill(''))); },
    };
  }
}

const context = vm.createContext({
  console, Date, JSON, Math,
  SpreadsheetApp: { openById: () => ({ getSheetByName: (n) => store[n], insertSheet: (n) => (store[n] = new Sheet(n, [])) }), flush() {} },
  LockService: { getScriptLock: () => ({ waitLock() { if (held) throw Error('Nested write lock'); held = true; }, releaseLock() { held = false; } }) },
  CacheService: { getScriptCache: () => ({ get: (k) => cache.get(k) || null, put: (k, v) => cache.set(k, v), remove: (k) => cache.delete(k) }) },
  PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props.get(k) || null, setProperty: (k, v) => props.set(k, v), deleteProperty: (k) => props.delete(k) }) },
  Utilities: {
    getUuid: () => `00000000-0000-4000-8000-${String(++uuid).padStart(12, '0')}`,
    DigestAlgorithm: { SHA_256: 'sha256' },
    Charset: { UTF_8: 'utf8' },
    computeDigest: (_, s) => Array.from(crypto.createHash('sha256').update(String(s)).digest()),
    formatDate: (d, _tz, format) => {
      const local = new Date(d.getTime() + 210 * 60000);
      return format === 'yyyy-MM-dd' ? local.toISOString().slice(0, 10) : local.toISOString().replace('T', ' ').slice(0, 19);
    },
    base64Decode: (s) => Array.from(Buffer.from(s, 'base64')),
    base64Encode: (s) => Buffer.from(s).toString('base64'),
    newBlob: () => ({}),
  },
  Session: { getScriptTimeZone: () => 'Asia/Tehran' },
  ContentService: { MimeType: { JSON: 'json' }, createTextOutput: (s) => ({ setMimeType: () => s }) },
  DriveApp: { getFileById: () => ({ getSize: () => 1 }), getFoldersByName: () => ({ hasNext: () => true, next: () => ({ createFile: () => ({ getUrl: () => 'https://example.invalid', getId: () => 'f1' }) }) }) },
});

vm.runInContext(gsSource, context);
const run = (code) => vm.runInContext(code, context);
const H = run('HEADERS');
for (const [name, h] of Object.entries(H)) store[name] = new Sheet(name, h);
const rowOf = (name, obj) => H[name].map((h) => (obj[h] === undefined ? '' : obj[h]));

store.Managers.appendRow([1, 'Senior', 'admin', run("sha256_('test-password-long')"), '', 'senior', true, '']);
store.Schools.appendRow([1, 'School 1', 'S1', true, '']);
store.Schools.appendRow([2, 'School 2', 'S2', true, '']);
store.ExpenseCategories.appendRow(['10', 'کارمزد بانک', true, '']);
store.BankAccounts.appendRow(rowOf('BankAccounts', { id: 1, name: 'حساب مدرسه ۱', bank_name: 'صادرات', account_number: '010001', school_id: 1, is_active: true }));

const senior = run("login_({username:'admin',password:'test-password-long'})").token;

const post = (b) => JSON.parse(vm.runInContext('doPost(input)', Object.assign(context, { input: { postData: { contents: JSON.stringify(b) } } })));
const count = (name) => store[name].getLastRow() - 1;
const bankRowsOf = () => run("rows_('Bank')").map((r) => r.obj);
const seedBank = (id, o, d) => {
  store.Bank.appendRow(rowOf('Bank', { id, date: '2026-11-20', school_id: '', amount: 7200, description: 'کارمزد حواله پایا', tracking_code: '', bank_account: '010001', created_at: '2026-11-20', matched_transaction_id: '', matched: false, approved: true, ...o }));
  store.BankDetails.appendRow(rowOf('BankDetails', { bank_id: id, direction: 'withdrawal', fee_amount: o.amount || 7200, ...d }));
};
const seedLiveExpense = (id, bankId, o = {}) => {
  store.Expenses.appendRow(rowOf('Expenses', { id, date: '2026-11-20', school_id: '1', category: 'کارمزد بانک', amount: 7200, description: 'کارمزد', tracking_code: 'FEE', created_by: 1, reconciled: true, approved: true, payment_source: 'bank', category_id: '10', bank_transaction_id: bankId, ...o }));
  store.Transactions.appendRow(rowOf('Transactions', { id, date: '2026-11-20', school_id: '1', kind: 'expense', amount: 7200, description: 'کارمزد', tracking_code: 'FEE', created_by: 1, reconciled: true, approved: true, source_id: id, payment_source: 'bank', bank_transaction_id: bankId, ...o }));
};

// 1) Upload, then re-import the SAME list, with a duplicate inside the first batch
const fee = (over) => ({ date: '2026-11-18', amount: 7200, tracking_code: '', reference_number: '141022878620', pos_reference_code: '003447 6666 93', direction: 'withdrawal', bank_account: '010001', description: 'کارمزد حواله پایا', fee_amount: 7200, transaction_time: '10:15', ...over });
const list = [
  fee({}),
  fee({ reference_number: '141022878621', pos_reference_code: '003447 7777 11' }), // same date+amount, other pos code: a DIFFERENT real fee
  fee({ amount: '7,200', tracking_code: 'zz-1' }), // same real line as row 1 inside the batch (text amount, extra tracking code)
];
const first = post({ action: 'bank_upload', token: senior, rows: list });
assert.equal(first.success, true);
assert.equal(first.count, 2);
assert.equal(first.skipped_duplicates, 1);
assert.equal(first.skipped_duplicates_in_batch, 1);
assert.deepEqual(first.row_ids, [1, 2, 1]);
assert.equal(first.fees_registered, 2, 'two genuinely different fees must both be registered');
assert.equal(count('Bank'), 2);
assert.equal(count('Expenses'), 2);

const again = post({ action: 'bank_upload', token: senior, rows: list });
assert.equal(again.success, true);
assert.equal(again.count, 0);
assert.equal(again.skipped_duplicates, 3);
assert.equal(again.skipped_duplicates_existing, 3);
assert.deepEqual(again.row_ids, [1, 2, 1]);
assert.equal(again.fees_registered, 0);
assert.equal(count('Bank'), 2, 're-import must not create new Bank ids');
assert.equal(count('BankDetails'), 2);
assert.equal(count('Expenses'), 2, 're-import must not create new fee expenses');

// 2) Stored rows whose amount is TEXT with thousands separators / Persian digits are still recognised
seedBank(100, { amount: '2,800', date: '2026-11-21', school_id: '6' }, { reference_number: '777000111' });
seedBank(101, { amount: '۴,۵۰۰', date: '2026-11-21', school_id: '11' }, { reference_number: '888000222' });
const textAmt = post({ action: 'bank_upload', token: senior, rows: [
  fee({ date: '2026-11-21', amount: 2800, reference_number: '777000111', pos_reference_code: '', fee_amount: 2800 }),
  fee({ date: '2026-11-21', amount: 4500, reference_number: '888000222', pos_reference_code: '', fee_amount: 4500 }),
] });
assert.equal(textAmt.count, 0);
assert.equal(textAmt.skipped_duplicates, 2);
assert.deepEqual(textAmt.row_ids, [100, 101]);

// 3) Code-less lines: identical lines inside one file are kept, the same file again adds nothing
const bare = { date: '2026-11-22', amount: 9000, direction: 'withdrawal', bank_account: '010001', description: 'کارمزد خدمات بانکی', transaction_time: '09:00' };
const w1 = post({ action: 'bank_upload', token: senior, rows: [bare, { ...bare }] });
assert.equal(w1.count, 2);
assert.equal(w1.skipped_duplicates, 0);
const w2 = post({ action: 'bank_upload', token: senior, rows: [bare, { ...bare }] });
assert.equal(w2.count, 0);
assert.equal(w2.skipped_duplicates, 2);

// 4) Same fee imported earlier under two schools (6 and 11): one expense only, even though each Bank row has its own id
seedBank(200, { school_id: '1', date: '2026-11-25', amount: 30000 }, { reference_number: '555000111222', pos_reference_code: '' });
seedBank(201, { school_id: '2', date: '2026-11-25', amount: 30000 }, { reference_number: '555000111222', pos_reference_code: '' });
const expBefore = count('Expenses');
const rec = post({ action: 'bank_reconcile', token: senior });
assert.equal(rec.success, true);
assert.equal(rec.fees_skipped_duplicate, 1);
const newForTwins = run("rows_('Expenses')").filter((r) => ['200', '201'].includes(String(r.obj.bank_transaction_id)));
assert.equal(newForTwins.length, 1, 'exactly one fee expense for the twin Bank rows');
assert.ok(count('Expenses') >= expBefore + 1);
const rec2 = post({ action: 'bank_reconcile', token: senior });
assert.equal(rec2.fees_registered, 0);
assert.equal(run("rows_('Expenses')").filter((r) => ['200', '201'].includes(String(r.obj.bank_transaction_id))).length, 1, 'reconcile is idempotent');

// 5) A voided copy does not block, but a live copy of the same real line does
seedBank(210, { school_id: '1', date: '2026-11-26', amount: 12000 }, { reference_number: '555000111333', pos_reference_code: '' });
seedBank(211, { school_id: '2', date: '2026-11-26', amount: 12000, matched: true, matched_transaction_id: 211 }, { reference_number: '555000111333', pos_reference_code: '' });
seedLiveExpense(211, 211, { date: '2026-11-26', amount: 12000 });
seedLiveExpense(210, 210, { date: '2026-11-26', amount: 12000, reconciled: false });
run("voidRecord_('Expenses',findRow_('Expenses',210).row)");
run("voidRecord_('Transactions',findRow_('Transactions',210).row)");
const rec3 = post({ action: 'bank_reconcile', token: senior });
assert.equal(rec3.fees_registered, 0, 'live twin (211) must stop a new expense for voided-copy bank row 210');
assert.ok(rec3.fees_skipped_duplicate >= 1);

// 6) Same date+amount but different pos_reference_code are two fees: both registered at reconcile time
seedBank(220, { school_id: '1', date: '2026-11-27', amount: 15000 }, { pos_reference_code: '111222 333', reference_number: '' });
seedBank(221, { school_id: '1', date: '2026-11-27', amount: 15000 }, { pos_reference_code: '111222 444', reference_number: '' });
const rec4 = post({ action: 'bank_reconcile', token: senior });
assert.equal(rec4.fees_registered, 2);
assert.equal(rec4.fees_skipped_duplicate, rec3.fees_skipped_duplicate, 'the two new fees must not be counted as duplicates (only the earlier twins 201/210 are)');

// 7) expense_add (client-side registration) for the twin of an already-registered line is refused
seedBank(230, { school_id: '1', date: '2026-11-28', amount: 8000, matched: true, matched_transaction_id: 230 }, { reference_number: '555000111444', pos_reference_code: '' });
seedBank(231, { school_id: '1', date: '2026-11-28', amount: 8000 }, { reference_number: '555000111444', pos_reference_code: '' });
seedLiveExpense(230, 230, { date: '2026-11-28', amount: 8000 });
const expBeforeAdd = count('Expenses');
const addTwin = post({ action: 'expense_add', token: senior, school_id: '1', category_id: '10', amount: 8000, date: '2026-11-28', tracking_code: 'FEE-X', payment_source: 'bank', description: 'کارمزد', bank_transaction_id: 231 });
assert.equal(addTwin.success, false);
assert.match(String(addTwin.message), /تکراری/);
assert.equal(count('Expenses'), expBeforeAdd);

console.log('bank_import_dedupe tests passed');
