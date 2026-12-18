/* Bank import integrity (regression for the 2026-12 duplicate/mis-dated rows):
 *  - a POS line already stored is recognised by terminal+reference, whatever date/account/code text the re-import carries,
 *    and is UPDATED in place (never added again);
 *  - a statement line is recognised by account+amount+balance+time even when its code text differs;
 *  - lines without a believable date are rejected, never stamped with the import day;
 *  - new Bank ids skip ids that an expense already references. */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');
const assert = require('assert/strict');

const gsSource = fs.readFileSync(path.join(process.cwd(), 'SchoolFinanceApp_GoogleAppsScript_FINAL.gs'), 'utf8');
const store = {};
const cache = new Map();
const props = new Map();
let uuid = 0;
let held = false;

class Sheet {
  constructor(name, headers) { this.name = name; this.cells = [headers.slice()]; }
  getLastRow() { let n = this.cells.length; while (n > 0 && this.cells[n - 1].every((v) => v === '' || v === undefined)) n--; return n; }
  getLastColumn() { return Math.max(1, ...this.cells.map((r) => r.length)); }
  getMaxRows() { return 10000; }
  appendRow(row) { this.cells[this.getLastRow()] = row.slice(); return this; }
  setFrozenRows() {}
  getRange(r, c, n = 1, m = 1) {
    const sh = this;
    return {
      getValues: () => Array.from({ length: n }, (_, i) => Array.from({ length: m }, (__, j) => sh.cells[r - 1 + i]?.[c - 1 + j] ?? '')),
      getDisplayValues() { return this.getValues().map((row) => row.map(String)); },
      setValues(values) { for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) { sh.cells[r - 1 + i] ??= []; sh.cells[r - 1 + i][c - 1 + j] = values[i][j]; } return this; },
      setValue(v) { sh.cells[r - 1] ??= []; sh.cells[r - 1][c - 1] = v; return this; },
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
    DigestAlgorithm: { SHA_256: 'sha256' }, Charset: { UTF_8: 'utf8' },
    computeDigest: (_, s) => Array.from(crypto.createHash('sha256').update(String(s)).digest()),
    formatDate: (d, _tz, format) => { const local = new Date(d.getTime() + 210 * 60000); return format === 'yyyy-MM-dd' ? local.toISOString().slice(0, 10) : local.toISOString().replace('T', ' ').slice(0, 19); },
    base64Decode: (s) => Array.from(Buffer.from(s, 'base64')), base64Encode: (s) => Buffer.from(s).toString('base64'), newBlob: () => ({}),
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
store.BankAccounts.appendRow(rowOf('BankAccounts', { id: 1, name: 'حساب مدرسه ۱', bank_name: 'صادرات', account_number: '010001', school_id: 1, is_active: true }));
const senior = run("login_({username:'admin',password:'test-password-long'})").token;
const post = (b) => JSON.parse(vm.runInContext('doPost(input)', Object.assign(context, { input: { postData: { contents: JSON.stringify(b) } } })));
const count = (name) => store[name].getLastRow() - 1;
const bankRows = () => run("rows_('Bank')").map((r) => r.obj);
const detailRows = () => run("rows_('BankDetails')").map((r) => r.obj);
const upload = (rows) => post({ action: 'bank_upload', token: senior, rows });

const pos = (o = {}) => ({ date: '2026-10-14', amount: 20000000, tracking_code: '670', reference_number: '141042229662', pos_reference_code: '', terminal_number: '91370741', direction: 'pos_sale', bank_account: '010001', description: 'واریز پایانه پوز 91370741', fee_amount: 4000, transaction_time: '09:44:45', settlement_date: '2026-10-15', ...o });
const stmt = (o = {}) => ({ date: '2026-06-27', amount: 7009000, tracking_code: '', reference_number: '', pos_reference_code: '334422', direction: 'withdrawal', bank_account: '010001', description: 'انتقالازکارت + کارمزد · (INTERNET)', balance: 9131453894, transaction_time: '09:10:53', ...o });

// 1) POS line imported with a WRONG date, then re-imported correctly: updated in place, no second copy
const first = upload([pos({ date: '2026-11-25', transaction_time: '', settlement_date: '' })]);
assert.equal(first.count, 1);
assert.equal(bankRows()[0].date, '2026-11-25');
const fixed = upload([pos()]);
assert.equal(fixed.count, 0, 'same terminal+reference is not a new line');
assert.equal(fixed.updated, 1);
assert.equal(fixed.integrity.updated, 1);
assert.equal(count('Bank'), 1);
assert.equal(count('BankDetails'), 1);
assert.equal(bankRows()[0].date, '2026-10-14', 'date corrected in place');
assert.equal(bankRows()[0].tracking_code, '670');
const d0 = detailRows()[0];
assert.equal(String(d0.settlement_date).slice(0, 10), '2026-10-15');
assert.match(String(d0.transaction_time), /09:44/);
const again = upload([pos()]);
assert.equal(again.count, 0);
assert.equal(again.updated, 0, 'nothing left to correct');
assert.equal(count('Bank'), 1);

// 2) Same POS line, other account text / amount text / date: still the same line
const alias = upload([pos({ bank_account: '0010001', amount: '20,000,000', date: '2026-10-16' })]);
assert.equal(alias.count, 0);
assert.equal(count('Bank'), 1);

// 3) Statement line recognised by balance+time although the code text differs between exports
const s1 = upload([stmt()]);
assert.equal(s1.count, 1);
const s2 = upload([stmt({ pos_reference_code: '334422 0 19', date: '2026-06-27' })]);
assert.equal(s2.count, 0, 'same balance+time = same statement line');
assert.equal(s2.skipped_duplicates_existing, 1);
// A different line with the same amount but another balance/time is genuinely new
const s3 = upload([stmt({ balance: 9124444894, transaction_time: '09:12:00', pos_reference_code: '334423' })]);
assert.equal(s3.count, 1);
// Same amount deposit twice in one file with different balance+time: both kept
const two = upload([
  stmt({ direction: 'deposit', amount: 500000, balance: 3307858712, transaction_time: '13:38:46', pos_reference_code: '0', reference_number: '964665189969' }),
  stmt({ direction: 'deposit', amount: 500000, balance: 3308358712, transaction_time: '14:04:37', pos_reference_code: '0', reference_number: '577427007436' }),
]);
assert.equal(two.count, 2);
assert.equal(two.integrity.added, 2);

// 4) Lines without a believable date are rejected, never stamped with today
const before = count('Bank');
const bad = upload([
  stmt({ date: '', balance: 1, transaction_time: '10:00', pos_reference_code: '9001' }),
  stmt({ date: 'سلام', balance: 2, transaction_time: '10:01', pos_reference_code: '9002' }),
  stmt({ date: '2999-01-01', balance: 3, transaction_time: '10:02', pos_reference_code: '9003' }),
  stmt({ date: '2026-13-45', balance: 4, transaction_time: '10:03', pos_reference_code: '9004' }),
]);
assert.equal(bad.count, 0);
assert.equal(bad.skipped_invalid_date, 4);
assert.equal(bad.integrity.invalid_date, 4);
assert.equal(count('Bank'), before);
// A Jalali date is converted, not rejected
const jal = upload([stmt({ date: '1405/04/06', balance: 77, transaction_time: '10:10', pos_reference_code: '9010' })]);
assert.equal(jal.count, 1);
assert.equal(bankRows().find((r) => String(r.id) === String(jal.row_ids[0])).date, '2026-06-27');

// 5) New Bank ids never reuse an id that an expense already references
const maxId = Math.max(...bankRows().map((r) => Number(r.id)));
store.Transactions.appendRow(rowOf('Transactions', { id: 900, date: '2026-11-20', school_id: '1', kind: 'expense', amount: 1, description: 'x', created_by: 1, payment_source: 'bank', bank_transaction_id: maxId + 1 }));
store.Transactions.appendRow(rowOf('Transactions', { id: 901, date: '2026-11-20', school_id: '1', kind: 'expense', amount: 1, description: 'x', created_by: 1, payment_source: 'bank', bank_transaction_id: maxId + 2, voided: true }));
const ids = upload([stmt({ balance: 501, transaction_time: '11:00', pos_reference_code: '9101' }), stmt({ balance: 502, transaction_time: '11:01', pos_reference_code: '9102' })]);
assert.equal(ids.count, 2);
for (const id of ids.row_ids) assert.ok(id > maxId + 2, `id ${id} must skip referenced ids ${maxId + 1}, ${maxId + 2}`);

console.log('ALL BANK IMPORT INTEGRITY TESTS PASSED');
