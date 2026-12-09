const fs = require('fs');
const vm = require('vm');
const path = require('path');
const assert = require('assert/strict');
const crypto = require('crypto');
const esbuild = require('esbuild');

// 1) Bundle real TypeScript staffBirthdays module
const bundle = esbuild.buildSync({
  entryPoints: [path.join(__dirname, '..', 'src', 'utils', 'staffBirthdays.ts')],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  write: false,
});
const exportsObj = {};
const moduleObj = { exports: exportsObj };
vm.runInNewContext(bundle.outputFiles[0].text, {
  module: moduleObj,
  exports: exportsObj,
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
  JSON,
  localStorage: (() => {
    const m = new Map();
    return {
      getItem: (k) => (m.has(k) ? m.get(k) : null),
      setItem: (k, v) => m.set(k, String(v)),
      removeItem: (k) => m.delete(k),
    };
  })(),
});

const {
  parseStaffBirthMonthDay,
  getUpcomingStaffBirthdays,
  renderStaffSmsTemplate,
  countSmsPages,
  wasStaffGreetedRecently,
} = moduleObj.exports;

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log('PASS ' + name);
}

const schools = [
  { id: 1, name: 'دبستان نور ۱', code: 'NOOR1', active: true },
  { id: 2, name: 'دبستان تبیان ۱', code: 'TEBYAN1', active: true },
];

const manager1 = { id: 10, name: 'مدیر نور ۱', username: 'noor1', role: 'manager', school_id: 1, school_ids: [1], active: true };
const senior = { id: 1, name: 'مدیر ارشد', username: 'admin', role: 'senior', school_id: 1, active: true };

test('parseStaffBirthMonthDay parses compact, slashed, Persian-digit and Gregorian dates', () => {
  assert.equal(parseStaffBirthMonthDay('13620609').mmdd, '0609');
  assert.equal(parseStaffBirthMonthDay('۱۳۶۲/۶/۹').mmdd, '0609');
  assert.equal(parseStaffBirthMonthDay('1365-11-22').mmdd, '1122');
  // 1990-03-21 is 1369/01/01 Jalali
  assert.equal(parseStaffBirthMonthDay('1990-03-21').mmdd, '0101');
  assert.equal(parseStaffBirthMonthDay('invalid'), null);
});

test('getUpcomingStaffBirthdays handles 0..7 window, Esfand->Farvardin rollover, and school scoping', () => {
  // 2026-03-17 is 1404/12/26 Jalali -> +7 days is 2026-03-24 = 1405/01/04
  const refIso = '2026-03-17';
  const staffList = [
    { id: 101, name: 'زهرا رضایی', role_title: 'آموزگار', phone: '09131111111', birth_date: '1365/12/26', school_id: 1, school_ids: [1], active: true, contract_type: 'hourly' },
    { id: 102, name: 'مریم کریمی', role_title: 'مربی', phone: '09132222222', birth_date: '13700103', school_id: 1, school_ids: [1], active: true, contract_type: 'hourly' },
    { id: 103, name: 'مینا حسینی', role_title: 'معاون', phone: '', birth_date: '1368-12-28', school_id: 1, school_ids: [1], active: true, contract_type: 'monthly' },
    // School 2 colleague -> hidden for manager 1, visible for senior
    { id: 104, name: 'سارا محمدی', role_title: 'آموزگار', phone: '09134444444', birth_date: '1371/12/27', school_id: 2, school_ids: [2], active: true, contract_type: 'hourly' },
    // Out of 7-day range (+8 days = 1405/01/05)
    { id: 105, name: 'لیلا احمدی', role_title: 'مربی', phone: '09135555555', birth_date: '1369/01/05', school_id: 1, school_ids: [1], active: true, contract_type: 'hourly' },
  ];

  const mgrItems = getUpcomingStaffBirthdays(staffList, manager1, schools, 7, refIso);
  assert.deepEqual(mgrItems.map((i) => i.staff.id), [101, 103, 102]);
  assert.equal(mgrItems[0].daysUntil, 0);
  assert.equal(mgrItems[0].hasValidPhone, true);
  assert.equal(mgrItems[1].daysUntil, 2);
  assert.equal(mgrItems[1].hasValidPhone, false);
  assert.equal(mgrItems[2].daysUntil, 6);

  const seniorItems = getUpcomingStaffBirthdays(staffList, senior, schools, 7, refIso);
  assert.ok(seniorItems.some((i) => i.staff.id === 104 && i.daysUntil === 1));
  assert.equal(seniorItems.some((i) => i.staff.id === 105), false);
});

test('renderStaffSmsTemplate substitutes placeholders and countSmsPages calculates parts accurately', () => {
  const person = {
    id: 201,
    name: 'زهرا شریفی',
    role_title: 'آموزگار پایه سوم',
    phone: '09131112233',
    school_id: 1,
    school_ids: [1],
    hire_year: 1400,
    active: true,
    contract_type: 'monthly',
  };
  const rendered = renderStaffSmsTemplate('سلام {نام_کوچک} ({نام}) - {سمت} در {مدرسه} ({سابقه})', person, schools, 1);
  assert.ok(rendered.includes('سلام زهرا (زهرا شریفی)'));
  assert.ok(rendered.includes('آموزگار پایه سوم'));
  assert.ok(rendered.includes('دبستان نور ۱'));
  assert.ok(rendered.includes('سال سابقه') || rendered.includes('همکار'));

  assert.equal(countSmsPages('سلام').pages, 1);
  assert.equal(countSmsPages('ا'.repeat(71)).pages, 2);
  assert.equal(countSmsPages('A'.repeat(160)).pages, 1);
});

test('wasStaffGreetedRecently detects recent non-failed staff SMS logs', () => {
  const person = { id: 301, name: 'عاطفه راد', phone: '09137778899', role_title: 'مربی', school_id: 1, active: true, contract_type: 'hourly' };
  const now = Date.parse('2026-12-09T10:00:00Z');
  const logs = [
    { id: '1', kind: 'tuition', student_id: 301, phone: '09137778899', status: 'sent', sent_at: '2026-12-08T10:00:00Z' },
    { id: '2', kind: 'staff', student_id: 301, phone: '09137778899', status: 'failed', sent_at: '2026-12-08T10:00:00Z' },
  ];
  assert.equal(wasStaffGreetedRecently(person, logs, 10, now), false);

  logs.push({ id: '3', kind: 'staff', student_id: 301, phone: '09137778899', status: 'sent', sent_at: '2026-12-05T10:00:00Z' });
  assert.equal(wasStaffGreetedRecently(person, logs, 10, now), true);
});

// 2) GAS alerts_summary (7-day colleague birthday notifications) + staff SMS logging
const source = fs.readFileSync(path.join(__dirname, '..', 'SchoolFinanceApp_GoogleAppsScript_FINAL.gs'), 'utf8');
const store = {}, cache = new Map(), props = new Map();
let uuid = 0;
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

const RealDate = Date;
const fixedNow = RealDate.parse('2026-12-09T09:00:00Z'); // 1405/09/18
class MockDate extends RealDate {
  constructor(...args) {
    super(...(args.length ? args : [fixedNow]));
  }
  static now() { return fixedNow; }
  static UTC(...args) { return RealDate.UTC(...args); }
  static parse(s) { return RealDate.parse(s); }
}

const ctx = vm.createContext({
  console,
  Date: MockDate,
  JSON,
  Math,
  SpreadsheetApp: { openById: () => ({ getSheetByName: (n) => store[n], insertSheet: (n) => (store[n] = new Sheet(n, [])) }), flush() {} },
  LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
  CacheService: {
    getScriptCache: () => ({
      get: (k) => { if (String(k).length > 250) throw new Error('Invalid argument: key'); return cache.get(k) || null; },
      put: (k, v) => { if (String(k).length > 250) throw new Error('Invalid argument: key'); cache.set(k, v); },
      remove: (k) => { if (String(k).length > 250) throw new Error('Invalid argument: key'); cache.delete(k); },
    }),
  },
  PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props.get(k) || null, setProperty: (k, v) => props.set(k, v), deleteProperty: (k) => props.delete(k) }) },
  Utilities: {
    getUuid: () => `00000000-0000-4000-8000-${String(++uuid).padStart(12, '0')}`,
    DigestAlgorithm: { SHA_256: 'sha256' }, Charset: { UTF_8: 'utf8' },
    computeDigest: (_, s) => Array.from(crypto.createHash('sha256').update(String(s)).digest()),
    formatDate: (d, tz, fmt) => fmt === 'yyyy-MM-dd' ? '2026-12-09' : '2026-12-09 12:30:00',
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
store.Schools.appendRow([1, 'دبستان نور ۱', 'N1', true, '']);
store.Schools.appendRow([2, 'دبستان تبیان ۱', 'T1', true, '']);
store.Managers.appendRow([1, 'مدیر ارشد', 'senior', run("sha256_('senior-pass-123')"), '', 'senior', true, '']);
store.Managers.appendRow([2, 'مدیر نور ۱', 'mgr1', run("sha256_('mgr1-pass-123')"), '1', 'manager', true, '']);

// Staff headers indices by name:
const staffH = headers.Staff;
const makeStaffRow = (obj) => staffH.map((col) => (obj[col] !== undefined ? obj[col] : ''));
store.Staff.appendRow(makeStaffRow({ id: 501, school_id: '1', school_ids: '1', name: 'زهرا امروز', role_title: 'آموزگار', birth_date: '1365/09/18', active: true }));
store.Staff.appendRow(makeStaffRow({ id: 502, school_id: '1', school_ids: '1', name: 'مریم ۶ روز بعد', role_title: 'مربی', birth_date: '13680924', active: true }));
store.Staff.appendRow(makeStaffRow({ id: 503, school_id: '2', school_ids: '2', name: 'سارا مدرسه دیگر', role_title: 'آموزگار', birth_date: '1370/09/20', active: true }));

const post = (body) => {
  ctx.__req = { postData: { contents: JSON.stringify(body) } };
  return JSON.parse(run('doPost(__req)'));
};

test('GAS alerts_summary emits scoped 7-day staff birthday notifications and sms_log_add stores kind=staff', () => {
  const mgrLogin = post({ action: 'login', username: 'mgr1', password: 'mgr1-pass-123' });
  assert.equal(mgrLogin.success, true);

  const reg = post({ action: 'alerts_register', token: mgrLogin.token });
  assert.equal(reg.success, true);
  assert.ok(reg.alert_token);

  const sumMgr = post({ action: 'alerts_summary', alert_token: reg.alert_token });
  assert.equal(sumMgr.success, true);
  assert.ok(sumMgr.items.some((it) => it.key.startsWith('bday0:501:') && it.label.includes('تولد امروز') && it.text.includes('زهرا امروز')));
  assert.ok(sumMgr.items.some((it) => it.key.startsWith('bday7:502:') && it.text.includes('مریم ۶ روز بعد') && it.text.includes('6 روز دیگر')));
  assert.equal(sumMgr.items.some((it) => it.key.includes(':503:')), false, 'Manager 1 must NOT receive birthday alert for school 2 colleague');

  // Manager can log a staff occasion SMS and sync preserves kind='staff'
  const logRes = post({
    action: 'sms_log_add',
    token: mgrLogin.token,
    id: 'staff-sms-1',
    kind: 'staff',
    student_id: 501,
    student_name: 'زهرا امروز',
    school_id: 1,
    grade: 'آموزگار',
    phone: '09131112233',
    message: 'همکار گرامی زادروزتان مبارک',
    status: 'sent',
    sent_at: '2026-12-09T09:05:00Z',
  });
  assert.equal(logRes.success, true);
  const logs = post({ action: 'sms_logs', token: mgrLogin.token });
  assert.equal(logs.success, true);
  assert.equal(logs.data[0].kind, 'staff');
});

console.log(`ALL PASSED (${passed})`);
