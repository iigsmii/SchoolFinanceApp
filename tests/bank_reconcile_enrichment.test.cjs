/* Regression tests for fast Date normalization, bank enrichment/pagination, and compact sync payload. */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');
const assert = require('assert/strict');

const gsSource = fs.readFileSync(path.join(process.cwd(), 'SchoolFinanceApp_GoogleAppsScript_FINAL.gs'), 'utf8');
const store = {};
const cache = new Map();
const props = new Map();
let tzCalls = 0;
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
  SpreadsheetApp: {
    openById: () => ({
      getSheetByName: (n) => store[n],
      insertSheet: (n) => (store[n] = new Sheet(n, [])),
      getSpreadsheetTimeZone: () => { tzCalls++; return 'Asia/Tehran'; },
    }),
    flush() {},
  },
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
store.Managers.appendRow([2, 'Manager 1', 'mgr1', run("sha256_('manager-password')"), '1', 'manager', true, '']);
store.Schools.appendRow([1, 'مهدالرضا', 'S1', true, '']);
store.Students.appendRow([10, 'آراد قرخلو', 'اول', '09120000000', '0012345678', '1', '67', '3', '0012345678', true, '']);

const senior = run("login_({username:'admin',password:'test-password-long'})").token;
const mgr1 = run("login_({username:'mgr1',password:'manager-password'})").token;
const post = (b) => JSON.parse(vm.runInContext('doPost(input)', Object.assign(context, { input: { postData: { contents: JSON.stringify(b) } } })));

// 1) Timezone lookup happens only once per sheet read even with 60 Date cells
for (let i = 1; i <= 30; i++) {
  store.ActivityLogs.appendRow(rowOf('ActivityLogs', {
    id: i,
    date: new Date('2026-10-15T21:00:00Z'), // 2026-10-16 00:30:00 Asia/Tehran
    user_id: 1,
    user_name: 'Senior',
    role: 'senior',
    action: 'login',
    description: 'log ' + i,
  }));
}
tzCalls = 0;
const activityParsed = run("rows_('ActivityLogs')");
assert.equal(activityParsed.length, 32);
const sampleLog = activityParsed.find((x) => x.obj.description === 'log 1');
assert.ok(sampleLog);
assert.equal(sampleLog.obj.date, '2026-10-16 00:30:00');
assert.equal(tzCalls, 1, 'rows_ must resolve spreadsheet timezone at most once per sheet read');

// 2) Matched bank rows without BankAnnotations inherit student/purpose & school_id
store.Tuition.appendRow(rowOf('Tuition', {
  id: 301, date: new Date('2026-10-15T21:00:00Z'), student_id: 10, school_id: '1', kind: 'payment',
  amount: 40000000, description: 'شهریه مهر', tracking_code: 'TRK-1', created_by: 2,
  created_at: new Date('2026-10-15T21:00:00Z'), reconciled: true, approved: true, review_status: 'approved',
}));
store.Transactions.appendRow(rowOf('Transactions', {
  id: 51, date: '2026-10-16', school_id: '1', kind: 'payment', amount: 40000000,
  description: 'شهریه مهر', tracking_code: 'TRK-1', created_by: 2, reconciled: true, approved: true, source_id: 301,
}));

store.Expenses.appendRow(rowOf('Expenses', {
  id: 401, date: '2026-10-16', school_id: '1', category: 'قبض برق', amount: 13000000,
  description: 'قبض مهرماه', tracking_code: 'EXP-1', created_by: 2, created_at: '2026-10-16 10:00:00',
  reconciled: true, approved: true, review_status: 'approved',
}));
store.Transactions.appendRow(rowOf('Transactions', {
  id: 52, date: '2026-10-16', school_id: '1', kind: 'expense', amount: 13000000,
  description: 'قبض مهرماه', tracking_code: 'EXP-1', created_by: 2, reconciled: true, approved: true, source_id: 401,
}));

// Matched bank rows (#1 has blank school_id + no annotation; #2 expense; #3 annotation without school_id + direction:'unknown' while detail has 'deposit')
store.Bank.appendRow(rowOf('Bank', {
  id: 1, date: '2026-10-16', school_id: '', amount: 40000000, description: 'انتقال کارت',
  tracking_code: 'TRK-1', bank_account: '6037', matched_transaction_id: 51, matched: true, approved: true,
}));
store.Bank.appendRow(rowOf('Bank', {
  id: 2, date: '2026-10-16', school_id: '1', amount: 13000000, description: 'حواله پایا',
  tracking_code: 'EXP-1', bank_account: '6037', matched_transaction_id: 52, matched: true, approved: true,
}));
store.Bank.appendRow(rowOf('Bank', {
  id: 3, date: '2026-10-16', school_id: '1', amount: 300000, description: 'واریزی',
  tracking_code: 'ANN-3', bank_account: '6037', matched_transaction_id: '', matched: false, approved: false,
}));
store.BankDetails.appendRow(rowOf('BankDetails', { bank_id: 3, direction: 'deposit' }));
store.BankAnnotations.appendRow(rowOf('BankAnnotations', {
  id: 'ann-3', school_id: '', date: '2026-10-16', amount: 300000, tracking_code: 'ANN-3',
  bank_account: '6037', student_id: 10, student_name: 'آراد قرخلو', purpose: 'شهریه تکمیلی',
  manager_id: 2, updated_at: '2026-10-16 11:00:00', direction: 'unknown', balance: '', card_number: '',
}));

// Non-senior manager sees row #1 via matched tx school_id and gets enriched student/purpose!
const mgrBank = post({ action: 'bank', token: mgr1 });
assert.equal(mgrBank.success, true);
assert.equal(mgrBank.data.length, 3);
const b1 = mgrBank.data.find((x) => Number(x.id) === 1);
const b2 = mgrBank.data.find((x) => Number(x.id) === 2);
const b3 = mgrBank.data.find((x) => Number(x.id) === 3);

assert.equal(String(b1.school_id), '1', 'matched bank row should backfill school_id from tx');
assert.equal(Number(b1.assigned_student_id), 10);
assert.equal(b1.assigned_student_name, 'آراد قرخلو');
assert.equal(b1.assigned_purpose, 'شهریه دانش‌آموز: آراد قرخلو');
assert.equal(b2.assigned_purpose, 'قبض برق — قبض مهرماه');
assert.equal(b3.assigned_purpose, 'شهریه تکمیلی', 'alt annotation key without school_id should resolve');
assert.equal(b3.direction, 'deposit', 'unknown annotation direction must not overwrite BankDetails direction');

// 3) Pagination on bank action
const page1 = post({ action: 'bank', token: senior, offset: 0, limit: 2 });
assert.equal(page1.success, true);
assert.equal(page1.total, 3);
assert.equal(page1.has_more, true);
assert.equal(page1.data.length, 2);

const page2 = post({ action: 'bank', token: senior, offset: 2, limit: 2 });
assert.equal(page2.success, true);
assert.equal(page2.total, 3);
assert.equal(page2.has_more, false);
assert.equal(page2.data.length, 1);

// 4) Compact sync omits duplicate bankTransactions key when requested, keeps by default
const compactSync = post({ action: 'sync', token: senior, omit_dup_bank: true });
assert.equal(compactSync.success, true);
assert.equal(Array.isArray(compactSync.bank), true);
assert.equal('bankTransactions' in compactSync, false, 'omit_dup_bank should omit duplicate bankTransactions array');

const defaultSync = post({ action: 'sync', token: senior });
assert.equal(defaultSync.success, true);
assert.equal(Array.isArray(defaultSync.bankTransactions), true);

console.log('bank_reconcile_enrichment.test.cjs: ALL ASSERTIONS PASSED');
