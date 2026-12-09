/* Node-only unit & Apps Script VM tests for multi-school staff CRUD, roster completeness, and portrait photos. */
const fs = require('fs');
const vm = require('vm');
const assert = require('assert/strict');
const crypto = require('crypto');
const path = require('path');

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log('PASS ' + name);
}

// ── Part 1: Verify INITIAL_STAFF roster completeness & mappings ──
const initialStaffSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'data', 'initialStaff.ts'), 'utf8');
const idxEq = initialStaffSrc.indexOf('= [');
assert.ok(idxEq !== -1, 'Expected INITIAL_STAFF array literal');
const arrEnd = initialStaffSrc.lastIndexOf('];');
const staffRoster = JSON.parse(initialStaffSrc.slice(idxEq + 2, arrEnd + 1));

test('INITIAL_STAFF has all 85 deduplicated staff records with unique national_ids and valid mobile phones', () => {
  assert.equal(staffRoster.length, 85);
  const nids = new Set();
  for (const s of staffRoster) {
    assert.ok(s.name && s.name.length >= 3, `Missing name on id ${s.id}`);
    assert.match(String(s.national_id), /^\d{10}$/, `Bad national_id for ${s.name}: ${s.national_id}`);
    assert.ok(!nids.has(s.national_id), `Duplicate national_id: ${s.national_id}`);
    nids.add(s.national_id);
    assert.match(String(s.phone), /^09\d{9}$/, `Bad phone for ${s.name}: ${s.phone}`);
    assert.ok(Array.isArray(s.school_ids) && s.school_ids.length >= 1, `Missing school_ids for ${s.name}`);
  }
});

test('سیده مرضیه قریشی (مهدالرضا امام هادی) maps explicitly to مهدالرضا تبیان ۲ (id 10)', () => {
  const marzieh = staffRoster.find((s) => s.national_id === '1209856379');
  assert.ok(marzieh, 'سیده مرضیه قریشی missing');
  assert.equal(marzieh.school_id, 10);
  assert.deepEqual(marzieh.school_ids, [10]);
  assert.equal(marzieh.is_all_schools, false);
});

test('Multi-school and whole-organization staff are mapped properly', () => {
  const sadri = staffRoster.find((s) => s.national_id === '1199208310');
  assert.ok(sadri, 'ام البنین صدری missing');
  assert.equal(sadri.is_all_schools, true);

  const nabati = staffRoster.find((s) => s.national_id === '1190023717');
  assert.ok(nabati, 'الهه نباتی missing');
  assert.deepEqual(nabati.school_ids, [3, 4]);

  const karimi = staffRoster.find((s) => s.national_id === '1199099902');
  assert.ok(karimi, 'حکیمه کریمی missing');
  assert.deepEqual(karimi.school_ids, [3, 9]);

  const dehghanpour = staffRoster.find((s) => s.national_id === '1990433537');
  assert.ok(dehghanpour, 'زهره دهقانپور missing');
  assert.deepEqual(dehghanpour.school_ids, [5, 6]);

  const nosrat = staffRoster.find((s) => s.national_id === '1199342718');
  assert.ok(nosrat, 'علیرضا نصرت missing');
  assert.equal(nosrat.father_name, 'قاسم');
  assert.equal(nosrat.phone, '09132223262');
  assert.equal(nosrat.school_id, 1);
});

// ── Part 2: Apps Script VM tests for manager multi-school staff permissions & portrait attachments ──
const gsSource = fs.readFileSync(path.join(__dirname, '..', 'SchoolFinanceApp_GoogleAppsScript_FINAL.gs'), 'utf8');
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
      getValues: () => Array.from({ length: n }, (_, i) => Array.from({ length: m }, (_, j) => sh.cells[r - 1 + i]?.[c - 1 + j] ?? '')),
      getDisplayValues() {
        return this.getValues().map((row) => row.map(String));
      },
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
      setNumberFormat() {
        return this;
      },
      clearContent() {
        return this.setValues(Array.from({ length: n }, () => Array(m).fill('')));
      },
    };
  }
}

const context = vm.createContext({
  console,
  Date,
  JSON,
  Math,
  SpreadsheetApp: { openById: () => ({ getSheetByName: (n) => store[n], insertSheet: (n) => (store[n] = new Sheet(n, [])) }), flush() {} },
  LockService: { getScriptLock: () => ({ waitLock() { if (held) throw Error('Nested lock'); held = true; }, releaseLock() { held = false; } }) },
  CacheService: { getScriptCache: () => ({ get: (k) => cache.get(k) || null, put: (k, v) => cache.set(k, v), remove: (k) => cache.delete(k) }) },
  PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props.get(k) || null, setProperty: (k, v) => props.set(k, v), deleteProperty: (k) => props.delete(k) }) },
  Utilities: {
    getUuid: () => `00000000-0000-4000-8000-${String(++uuid).padStart(12, '0')}`,
    DigestAlgorithm: { SHA_256: 'sha256' },
    Charset: { UTF_8: 'utf8' },
    computeDigest: (_, s) => Array.from(crypto.createHash('sha256').update(String(s)).digest()),
    formatDate: (d, tz, format) => {
      const local = new Date(d.getTime() + 210 * 60000);
      return format === 'yyyy-MM-dd' ? local.toISOString().slice(0, 10) : local.toISOString().replace('T', ' ').slice(0, 19);
    },
    base64Decode: (s) => Array.from(Buffer.from(s, 'base64')),
    base64Encode: (s) => Buffer.from(s).toString('base64'),
    newBlob: () => ({}),
  },
  Session: { getScriptTimeZone: () => 'Asia/Tehran' },
  ContentService: { MimeType: { JSON: 'json' }, createTextOutput: (s) => ({ setMimeType: () => s }) },
  DriveApp: {
    getFileById: () => ({ getSize: () => 4, getBlob: () => ({ getBytes: () => [65, 66] }) }),
    getFoldersByName: () => ({ hasNext: () => true, next: () => ({ createFile: () => ({ getUrl: () => 'https://drive.google.com/file/d/staff-photo-1/view', getId: () => 'staff-photo-1' }) }) }),
  },
});

vm.runInContext(gsSource, context);
const run = (code) => vm.runInContext(code, context);
const headers = run('HEADERS');
for (const [name, h] of Object.entries(headers)) store[name] = new Sheet(name, h);

store.Managers.appendRow([1, 'Senior Admin', 'senior', run("sha256_('senior-pass-123')"), '', 'senior', true, '']);
store.Managers.appendRow([2, 'Manager 1', 'mgr1', run("sha256_('mgr1-pass-123')"), '1', 'manager', true, '']);
store.Managers.appendRow([3, 'Manager 2', 'mgr2', run("sha256_('mgr2-pass-123')"), '2', 'manager', true, '']);
store.Managers.appendRow([4, 'Manager 3', 'mgr3', run("sha256_('mgr3-pass-123')"), '3', 'manager', true, '']);
store.Schools.appendRow([1, 'دبستان نور ۱', 'NOOR1', true, '']);
store.Schools.appendRow([2, 'دبستان نور ۲', 'NOOR2', true, '']);
store.Schools.appendRow([3, 'دبستان تبیان ۱', 'TEBYAN1', true, '']);

const seniorToken = run("login_({username:'senior',password:'senior-pass-123'})").token;
const mgr1Token = run("login_({username:'mgr1',password:'mgr1-pass-123'})").token;
const mgr2Token = run("login_({username:'mgr2',password:'mgr2-pass-123'})").token;
const mgr3Token = run("login_({username:'mgr3',password:'mgr3-pass-123'})").token;
const call = (fn, b) => {
  context.input = b;
  return run(`${fn}(input)`);
};
const post = (b) => JSON.parse(call('doPost', { postData: { contents: JSON.stringify(b) } }));

test('School manager can add staff for own school, blocked for foreign school or is_all_schools', () => {
  const added = call('staffAdd_', {
    token: mgr1Token,
    name: 'مریم رضایی',
    national_id: '1191112223',
    phone: '09131112233',
    school_id: 1,
    school_ids: [1],
    role_title: 'آموزگار',
    father_name: 'حسین',
    hourly_rate: 5000000, // non-senior cannot set payroll rates
  });
  assert.equal(added.success, true);
  const row = run(`findRow_('Staff', ${added.id}).obj`);
  assert.equal(row.father_name, 'حسین');
  assert.equal(Number(row.hourly_rate), 0);

  assert.throws(() =>
    call('staffAdd_', { token: mgr1Token, name: 'تست', school_id: 2, school_ids: [2] })
  );
  assert.throws(() =>
    call('staffAdd_', { token: mgr1Token, name: 'تست', school_id: 1, is_all_schools: true })
  );
});

test('Senior can create multi-school and org-wide staff; visibility & edit isolation work cleanly', () => {
  const shared = call('staffAdd_', {
    token: seniorToken,
    name: 'معلم مشترک',
    national_id: '1192223334',
    phone: '09132223344',
    school_id: 1,
    school_ids: [1, 2],
    role_title: 'مربی قرآن',
    hourly_rate: 1500000,
    insurance_code: '00771234',
  });
  const orgWide = call('staffAdd_', {
    token: seniorToken,
    name: 'نیروی کل مجموعه',
    national_id: '1193334445',
    phone: '09133334455',
    school_id: 1,
    is_all_schools: true,
    role_title: 'مشاور',
  });

  // Mgr1 sees shared & orgWide; Mgr3 sees only orgWide (not shared 1,2)
  const list1 = call('staff_', { token: mgr1Token }).data;
  const list3 = call('staff_', { token: mgr3Token }).data;
  assert.ok(list1.some((s) => s.id === shared.id));
  assert.ok(list1.some((s) => s.id === orgWide.id));
  assert.ok(!list3.some((s) => s.id === shared.id));
  assert.ok(list3.some((s) => s.id === orgWide.id));

  // Mgr1 editing shared preserves School 2 and keeps senior's hourly_rate intact
  call('staffUpdate_', {
    token: mgr1Token,
    id: shared.id,
    school_ids: [1], // tries sending only [1]
    address: 'خیابان امام خمینی',
    hourly_rate: 9999999,
  });
  const updatedShared = run(`findRow_('Staff', ${shared.id}).obj`);
  assert.equal(updatedShared.address, 'خیابان امام خمینی');
  assert.equal(Number(updatedShared.hourly_rate), 1500000);
  assert.deepEqual(String(updatedShared.school_ids).split(','), ['1', '2']);

  // Mgr1 cannot edit org-wide staff
  assert.throws(() => call('staffUpdate_', { token: mgr1Token, id: orgWide.id, phone: '09130000000' }));
});

test('Deleting multi-school staff as one manager detaches only their school; second manager deactivates fully', () => {
  const shared = call('staffAdd_', {
    token: seniorToken,
    name: 'نیروی قابل جداسازی',
    national_id: '1194445556',
    phone: '09134445566',
    school_id: 1,
    school_ids: [1, 2],
    role_title: 'آموزگار',
  });

  // Foreign manager 3 blocked
  assert.throws(() => call('staffDelete_', { token: mgr3Token, id: shared.id }));

  // Manager 1 removes -> detached from School 1, still active in School 2
  const res1 = call('staffDelete_', { token: mgr1Token, id: shared.id });
  assert.equal(res1.detached, true);
  let row = run(`findRow_('Staff', ${shared.id}).obj`);
  assert.equal(row.active, true);
  assert.equal(String(row.school_id), '2');
  assert.equal(String(row.school_ids), '2');

  // Manager 2 removes last remaining school -> fully deactivated
  const res2 = call('staffDelete_', { token: mgr2Token, id: shared.id });
  assert.equal(res2.detached, false);
  row = run(`findRow_('Staff', ${shared.id}).obj`);
  assert.equal(row.active, false);
});

test('Portrait photo upload/read enforces school scope & upsert updates by national_id', () => {
  const up = call('staffUpdate_', {
    token: mgr1Token,
    id: 999999,
    national_id: '1191112223',
    upsert: true,
    education_degree: 'فوق لیسانس',
    base64: Buffer.from('fake-jpeg').toString('base64'),
    file_name: 'portrait.jpg',
    mime_type: 'image/jpeg',
  });
  assert.equal(up.photo_url, 'https://drive.google.com/file/d/staff-photo-1/view');
  const row = run("findStaffByNationalId_('1191112223').obj");
  assert.equal(row.education_degree, 'فوق لیسانس');

  // Mgr1 can read staff portrait; Mgr3 cannot read Staff #1 portrait
  const readOk = call('attachmentRead_', { token: mgr1Token, url: up.photo_url });
  assert.equal(readOk.success, true);
  assert.throws(() => call('attachmentRead_', { token: mgr3Token, url: up.photo_url }));
});

test('outboxBatch processes staff_add and staff_update entries in chunks cleanly', () => {
  const batchRes = post({
    action: 'outbox_batch',
    token: seniorToken,
    items: [
      {
        action: 'staff_add',
        request_id: 'req-staff-batch-1',
        name: 'مربی تست بچ',
        national_id: '1195556667',
        phone: '09135556677',
        school_id: 3,
        school_ids: [3],
        role_title: 'مربی',
      },
      {
        action: 'staff_update',
        request_id: 'req-staff-batch-2',
        national_id: '1195556667',
        upsert: true,
        father_name: 'رضا',
      },
    ],
  });
  assert.equal(batchRes.success, true);
  assert.equal(batchRes.results.length, 2);
  assert.equal(batchRes.results[0].success, true);
  assert.equal(batchRes.results[1].success, true);
  const row = run("findStaffByNationalId_('1195556667').obj");
  assert.equal(row.father_name, 'رضا');
});

test('Apps Script enforces hire_year, senior-only seniority_monthly_amount, worklog upsert & v228 structure', () => {
  assert.match(gsSource, /structure_ready_v228/);
  assert.ok(headers.Staff.includes('hire_year'));
  assert.ok(headers.Staff.includes('seniority_monthly_amount'));
  assert.ok(headers.StaffWorkLogs.includes('leave_paid_hours'));
  assert.ok(headers.StaffWorkLogs.includes('leave_unpaid_hours'));
  assert.ok(headers.StaffWorkLogs.includes('seniority_monthly_amount'));

  // Non-senior manager can save hire_year, but seniority_monthly_amount is blocked/zeroed
  const mgrAdded = call('staffAdd_', {
    token: mgr1Token,
    name: 'معلم سنوات تست',
    national_id: '1196667778',
    phone: '09136667788',
    school_id: 1,
    school_ids: [1],
    role_title: 'آموزگار',
    hire_year: 1396,
    seniority_monthly_amount: 5000000,
  });
  let stRow = run(`findRow_('Staff', ${mgrAdded.id}).obj`);
  assert.equal(Number(stRow.hire_year), 1396);
  assert.equal(Number(stRow.seniority_monthly_amount), 0);

  // Senior updates seniority_monthly_amount; non-senior cannot overwrite it
  call('staffUpdate_', {
    token: seniorToken,
    id: mgrAdded.id,
    seniority_monthly_amount: 4200000,
  });
  call('staffUpdate_', {
    token: mgr1Token,
    id: mgrAdded.id,
    hire_year: 1395,
    seniority_monthly_amount: 9999999,
  });
  stRow = run(`findRow_('Staff', ${mgrAdded.id}).obj`);
  assert.equal(Number(stRow.hire_year), 1395);
  assert.equal(Number(stRow.seniority_monthly_amount), 4200000);

  // Worklog saves leave_paid_hours, leave_unpaid_hours, seniority_monthly_amount and upserts on same month/school
  const wl1 = call('staffWorkLogAdd_', {
    token: mgr1Token,
    staff_id: mgrAdded.id,
    school_id: 1,
    month_name: 'مهر ۱۴۰۵',
    work_hours: 80,
    absent_hours: 4,
    leave_paid_hours: 6,
    leave_unpaid_hours: 2,
    seniority_monthly_amount: 4200000,
  });
  assert.equal(wl1.success, true);
  assert.equal(wl1.updated, false);

  const wl2 = call('staffWorkLogAdd_', {
    token: mgr1Token,
    staff_id: mgrAdded.id,
    school_id: 1,
    month_name: 'مهر ۱۴۰۵',
    work_hours: 70,
    absent_hours: 2,
    leave_paid_hours: 8,
    leave_unpaid_hours: 4,
    seniority_monthly_amount: 4200000,
  });
  assert.equal(wl2.success, true);
  assert.equal(wl2.updated, true);
  assert.equal(wl2.id, wl1.id);

  const logs = call('staffWorkLogs_', { token: mgr1Token }).data.filter((l) => l.staff_id === mgrAdded.id);
  assert.equal(logs.length, 1);
  assert.equal(logs[0].work_hours, 70);
  assert.equal(logs[0].absent_hours, 2);
  assert.equal(logs[0].leave_paid_hours, 8);
  assert.equal(logs[0].leave_unpaid_hours, 4);
  assert.equal(logs[0].seniority_monthly_amount, 4200000);
});

test('TypeScript computeStaffPayroll deducts absence & unpaid leave, keeps paid leave intact, and calculates seniority pay', () => {
  const { execFileSync } = require('child_process');
  const outDir = '/tmp/tsc_staff_payroll_' + process.pid;
  fs.rmSync(outDir, { recursive: true, force: true });
  execFileSync(
    path.join(process.cwd(), 'node_modules/.bin/tsc'),
    [
      'src/utils/staffHelpers.ts',
      '--outDir', outDir,
      '--module', 'commonjs',
      '--moduleResolution', 'node',
      '--target', 'ES2020',
      '--esModuleInterop',
      '--skipLibCheck',
    ],
    { cwd: process.cwd(), stdio: 'pipe' }
  );
  const { computeStaffPayroll } = require(path.join(outDir, 'utils', 'staffHelpers.js'));

  try {
    // Case 1: Hourly staff (17.5 weekly * 4 = 70 monthly hours), paid leave 10h (no deduction), absent 4h + unpaid 3h = 7h (10% deduction)
    const hourlyStaff = {
      id: 10,
      school_id: 1,
      name: 'معلم ساعتی',
      national_id: '1190000001',
      phone: '09130000001',
      role_title: 'آموزگار',
      contract_type: 'hourly',
      weekly_hours: '17.5',
      hire_year: 1398,
      hourly_rate: 1000000,
      base_salary: 0,
      seniority_monthly_amount: 2000000,
      insurance_employer_share: 0,
      insurance_employee_share: 500000,
      bank_card_or_sheba: '',
      active: true,
      created_at: '1405/07/01',
    };
    const logs = [
      {
        id: 1,
        staff_id: 10,
        staff_name: 'معلم ساعتی',
        school_id: 1,
        month_name: 'مهر ۱۴۰۵',
        work_hours: 70, // 17.5 * 4
        overtime_hours: 0,
        sessions_count: 0,
        absent_hours: 4,
        leave_paid_hours: 10,
        leave_unpaid_hours: 3,
        seniority_monthly_amount: 2000000,
        recorded_by: 'مدیر',
        date: '1405/07/30',
      },
    ];
    const p1 = computeStaffPayroll(hourlyStaff, logs, 'مهر ۱۴۰۵');
    assert.equal(p1.workHours, 70);
    assert.equal(p1.paidLeaveHours, 10);
    assert.equal(p1.absentHours, 4);
    assert.equal(p1.unpaidLeaveHours, 3);
    assert.equal(p1.payableHours, 63); // 70 - 4 - 3 (10 paid leave kept)
    assert.equal(p1.hourlyWorkPay, 63000000);
    assert.equal(p1.seniorityPay, 1800000); // 2,000,000 * (1 - 7/70)
    assert.equal(p1.grossAmount, 64800000);
    assert.equal(p1.netPayable, 64300000);
    assert.equal(
      p1.baseSalaryPay + p1.seniorityPay + p1.hourlyWorkPay + p1.sessionsPay + p1.overtimePay,
      p1.grossAmount
    );

    // Case 2: Monthly staff (20 weekly * 4 = 80h), 8h unpaid leave (10% deduction) on base_salary + seniority
    const monthlyStaff = {
      ...hourlyStaff,
      id: 11,
      contract_type: 'monthly',
      weekly_hours: '20',
      hourly_rate: 0,
      base_salary: 100000000,
      seniority_monthly_amount: 5000000,
      insurance_employee_share: 7000000,
    };
    const mLogs = [
      {
        ...logs[0],
        staff_id: 11,
        work_hours: 80,
        absent_hours: 0,
        leave_paid_hours: 4,
        leave_unpaid_hours: 8,
        seniority_monthly_amount: 5000000,
      },
    ];
    const p2 = computeStaffPayroll(monthlyStaff, mLogs, 'مهر ۱۴۰۵');
    assert.equal(p2.baseSalaryPay, 90000000);
    assert.equal(p2.seniorityPay, 4500000);
    assert.equal(p2.grossAmount, 94500000);
    assert.equal(p2.netPayable, 87500000);
  } finally {
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

console.log(`ALL ${passed} TESTS PASSED`);
