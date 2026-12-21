const fs = require('fs');
const vm = require('vm');
const path = require('path');
const assert = require('assert/strict');
const crypto = require('crypto');

// Compile src/utils/debt.ts + jalali.ts in-memory with esbuild so tests exercise real code
const esbuild = require('esbuild');
const debtBundle = esbuild.buildSync({
  entryPoints: [path.join(__dirname, '..', 'src', 'utils', 'debt.ts')],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  write: false,
});
const debtExports = {};
const debtModule = { exports: debtExports };
vm.runInNewContext(debtBundle.outputFiles[0].text, {
  module: debtModule,
  exports: debtExports,
  require,
  console,
  Date,
  Math,
  Number,
  String,
  Array,
  Object,
  Set,
  Map,
});
const { calculateStudentOverdue, formatSmsTemplate } = debtModule.exports;

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log('PASS ' + name);
}

const baseStudent = {
  id: 101,
  name: 'علی رضایی',
  grade: 'چهارم',
  phone: '09131111111',
  father_phone: '09131111111',
  mother_phone: '09132222222',
  national_id: '1234567890',
  school_id: 1,
  school_name: 'دبستان غیر دولتی حضرت قائم',
  parsian_code: '67-101',
};

test('calculateStudentOverdue ages the unpaid balance from the last approved payment date', () => {
  const txs = [
    { id: 1, student_id: 101, school_id: 1, kind: 'شهریه_بدهی', amount: 10000000, debit: 10000000, date: '2026-01-01', description: 'شهریه سالانه', review_status: 'approved' },
    { id: 2, student_id: 101, school_id: 1, kind: 'شهریه', amount: 2000000, credit: 2000000, date: '2026-01-15', description: 'قسط اول', review_status: 'approved' },
    { id: 3, student_id: 101, school_id: 1, kind: 'شهریه', amount: 3000000, credit: 3000000, date: '2026-02-01', description: 'قسط دوم', review_status: 'approved' },
    // Pending payment must NOT reset overdue counter
    { id: 4, student_id: 101, school_id: 1, kind: 'شهریه', amount: 1000000, credit: 1000000, date: '2026-02-10', description: 'در انتظار تایید', review_status: 'pending' },
  ];

  const info = calculateStudentOverdue(baseStudent, txs, undefined, '2026-02-11');
  assert.equal(info.balance, 5000000);
  assert.equal(info.overdueAmount, 5000000);
  assert.equal(info.usedLastPayment, true);
  assert.equal(info.lastPaymentDate, '2026-02-01');
  assert.equal(info.overdueDays, 10);
});

test('future installments are not overdue even when an earlier small payment exists', () => {
  const txs = [
    { id: 1, student_id: 101, school_id: 1, kind: 'شهریه_بدهی', amount: 1000, debit: 1000, date: '2027-01-15', review_status: 'approved' },
    { id: 2, student_id: 101, school_id: 1, kind: 'شهریه', amount: 100, credit: 100, date: '2026-10-01', review_status: 'approved' },
  ];
  const info = calculateStudentOverdue(baseStudent, txs, undefined, '2026-12-14');
  assert.equal(info.balance, 900);
  assert.equal(info.overdueAmount, 0);
  assert.equal(info.overdueDays, 0);
  assert.equal(info.isOverdue30Days, false);
  assert.equal(info.formattedMessage, '');
});

test('calculateStudentOverdue falls back to oldest unpaid debt date when student has zero approved payments', () => {
  const txs = [
    { id: 10, student_id: 101, school_id: 1, kind: 'شهریه_بدهی', amount: 8000000, debit: 8000000, date: '2026-01-01', description: 'بدهی شهریه', review_status: 'approved' },
  ];
  const info = calculateStudentOverdue(baseStudent, txs, undefined, '2026-01-21');
  assert.equal(info.balance, 8000000);
  assert.equal(info.overdueAmount, 8000000);
  assert.equal(info.usedLastPayment, false);
  assert.equal(info.lastPaymentDate, undefined);
  assert.equal(info.overdueDays, 20);
});

test('calculateStudentOverdue returns 0 days when student balance is settled', () => {
  const txs = [
    { id: 1, student_id: 101, school_id: 1, kind: 'شهریه_بدهی', amount: 5000000, debit: 5000000, date: '2026-01-01', description: 'بدهی', review_status: 'approved' },
    { id: 2, student_id: 101, school_id: 1, kind: 'شهریه', amount: 5000000, credit: 5000000, date: '2026-02-01', description: 'تسویه', review_status: 'approved' },
  ];
  const info = calculateStudentOverdue(baseStudent, txs, undefined, '2026-03-01');
  assert.equal(info.balance, 0);
  assert.equal(info.overdueAmount, 0);
  assert.equal(info.overdueDays, 0);
  assert.equal(info.formattedMessage, '');
});

test('formatSmsTemplate renders overdue days cleanly', () => {
  const msg = formatSmsTemplate('سلام {نام_دانش‌آموز} بدهی {مبلغ} تاخیر {تعداد_روز} روز در {نام_مدرسه}', baseStudent, 5000000, 12);
  assert.ok(msg.includes('علی رضایی'));
  assert.ok(msg.includes('۱۲') || msg.includes('12'));
  assert.ok(msg.includes('دبستان غیر دولتی حضرت قائم'));
});

// ─── Google Apps Script SmsLogs multi-manager visibility & batching ───
const source = fs.readFileSync(path.join(__dirname, '..', 'SchoolFinanceApp_GoogleAppsScript_FINAL.gs'), 'utf8');
const store = {}, cache = new Map(), props = new Map();
let uuid = 0, held = false;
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
      getValues: () => Array.from({ length: n }, (_, i) => Array.from({ length: m }, (_, j) => sh.cells[r - 1 + i]?.[c - 1 + j] ?? '')),
      getDisplayValues() { return this.getValues().map((row) => row.map(String)); },
      setValues(values) { for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) { sh.cells[r - 1 + i] ??= []; sh.cells[r - 1 + i][c - 1 + j] = values[i][j]; } return this; },
      setValue(v) { sh.cells[r - 1] ??= []; sh.cells[r - 1][c - 1] = v; return this; },
      setNumberFormat() { return this; },
      clearContent() { return this.setValues(Array.from({ length: n }, () => Array(m).fill(''))); },
    };
  }
}
const ctx = vm.createContext({
  console, Date, JSON, Math,
  SpreadsheetApp: { openById: () => ({ getSheetByName: (n) => store[n], insertSheet: (n) => (store[n] = new Sheet(n, [])) }), flush() {} },
  LockService: { getScriptLock: () => ({ waitLock() { if (held) throw Error('Nested lock'); held = true; }, releaseLock() { held = false; } }) },
  CacheService: { getScriptCache: () => ({ get: (k) => cache.get(k) || null, put: (k, v) => cache.set(k, v), remove: (k) => cache.delete(k) }) },
  PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props.get(k) || null, setProperty: (k, v) => props.set(k, v), deleteProperty: (k) => props.delete(k) }) },
  Utilities: {
    getUuid: () => `00000000-0000-4000-8000-${String(++uuid).padStart(12, '0')}`,
    DigestAlgorithm: { SHA_256: 'sha256' }, Charset: { UTF_8: 'utf8' },
    computeDigest: (_, s) => Array.from(crypto.createHash('sha256').update(String(s)).digest()),
    formatDate: (d) => d.toISOString().slice(0, 10),
    base64Decode: (s) => Array.from(Buffer.from(s, 'base64')),
    base64Encode: (s) => Buffer.from(s).toString('base64'),
    newBlob: () => ({}),
  },
  Session: { getScriptTimeZone: () => 'Asia/Tehran' },
  ContentService: { MimeType: { JSON: 'json' }, createTextOutput: (s) => ({ setMimeType: () => s }) },
  DriveApp: { getFileById: () => ({ getSize: () => 1 }), getFoldersByName: () => ({ hasNext: () => true, next: () => ({ createFile: () => ({ getUrl: () => 'https://example.invalid', getId: () => '1' }) }) }) },
});
vm.runInContext(source, ctx);
const run = (code) => vm.runInContext(code, ctx);
const headers = run('HEADERS');
for (const [name, h] of Object.entries(headers)) store[name] = new Sheet(name, h);
store.Managers.appendRow([1, 'مدیر ارشد', 'senior', run("sha256_('senior-pass-123')"), '', 'senior', true, '']);
store.Managers.appendRow([2, 'مدیر شعبه یک', 'mgr1', run("sha256_('mgr1-pass-123')"), '1', 'manager', true, '']);
store.Managers.appendRow([3, 'مدیر شعبه دو', 'mgr2', run("sha256_('mgr2-pass-123')"), '2', 'manager', true, '']);
store.Schools.appendRow([1, 'دبستان ۱', 'S1', true, '']);
store.Schools.appendRow([2, 'دبستان ۲', 'S2', true, '']);

const seniorTok = run("login_({username:'senior',password:'senior-pass-123'})").token;
const mgr1Tok = run("login_({username:'mgr1',password:'mgr1-pass-123'})").token;
const mgr2Tok = run("login_({username:'mgr2',password:'mgr2-pass-123'})").token;

const post = (body) => {
  ctx.input = { postData: { contents: JSON.stringify(body) } };
  return JSON.parse(run('doPost(input)'));
};

test('GAS sms_log_add and outbox_batch sync logs across managers for senior manager', () => {
  const b1 = post({
    action: 'outbox_batch',
    token: mgr1Tok,
    items: [
      {
        action: 'sms_log_add',
        request_id: 'req-sms-1',
        id: 'sms-t1',
        kind: 'tuition',
        student_id: 11,
        student_name: 'رضا کریمی',
        school_id: 1,
        phone: '09131112233',
        amount: 4500000,
        overdue_days: 12,
        message: 'یادآوری شهریه رضا',
        status: 'sent',
        sent_at: '2026-12-06T10:00:00Z',
        sent_by: 'مدیر شعبه یک',
      },
    ],
  });
  assert.equal(b1.success, true);
  assert.equal(b1.results[0].success, true);

  const r2 = post({
    action: 'sms_log_add',
    token: mgr2Tok,
    id: 'sms-a2',
    kind: 'announcement',
    student_id: 22,
    student_name: 'مهدی حسینی',
    school_id: 2,
    grade: 'سوم',
    recipient: 'mother',
    phone: '09134445566',
    message: 'اطلاعیه جلسه اولیا',
    status: 'accepted',
    sent_at: '2026-12-06T11:00:00Z',
    sent_by: 'مدیر شعبه دو',
  });
  assert.equal(r2.success, true);

  // Deduplication check
  const dup = post({
    action: 'sms_log_add',
    token: mgr2Tok,
    id: 'sms-a2',
    kind: 'announcement',
    student_name: 'مهدی حسینی',
    school_id: 2,
    phone: '09134445566',
    message: 'اطلاعیه جلسه اولیا',
    status: 'accepted',
  });
  assert.equal(dup.duplicate, true);

  // Senior sees ALL managers' SMS logs in sync payload and sms_logs
  const seniorSync = post({ action: 'sync', token: seniorTok });
  assert.equal(seniorSync.success, true);
  assert.equal(seniorSync.smsLogs.length, 2);
  assert.ok(seniorSync.smsLogs.some((l) => l.id === 'sms-t1' && l.sent_by === 'مدیر شعبه یک'));
  assert.ok(seniorSync.smsLogs.some((l) => l.id === 'sms-a2' && l.sent_by === 'مدیر شعبه دو' && l.kind === 'announcement'));

  // Manager 1 sees only school 1 / own logs
  const mgr1Logs = post({ action: 'sms_logs', token: mgr1Tok });
  assert.equal(mgr1Logs.success, true);
  assert.equal(mgr1Logs.data.length, 1);
  assert.equal(mgr1Logs.data[0].id, 'sms-t1');
});

test('GAS sms_logs_clear respects optional kind filter and senior-only access', () => {
  const denied = post({ action: 'sms_logs_clear', token: mgr1Tok });
  assert.equal(denied.success, false);

  const clearedTuition = post({ action: 'sms_logs_clear', token: seniorTok, kind: 'tuition' });
  assert.equal(clearedTuition.success, true);

  const after = post({ action: 'sms_logs', token: seniorTok });
  assert.equal(after.data.length, 1);
  assert.equal(after.data[0].id, 'sms-a2');
});

console.log(`ALL PASSED (${passed})`);
