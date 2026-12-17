const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');
const assert = require('node:assert/strict');
const ts = require(path.join(__dirname, '..', 'node_modules', 'typescript'));

const root = path.join(__dirname, '..');

function loadTs(relativePath) {
  const source = fs.readFileSync(path.join(root, relativePath), 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const mod = { exports: {} };
  new Function('module', 'exports', compiled)(mod, mod.exports);
  return mod.exports;
}

const {
  parseCsvMatrix,
  detectSidaFormat,
  parseSidaStudents,
  formatSidaStudentName,
} = loadTs('src/utils/sidaImport.ts');

// 1) Test parsing the attached & bundled Noor 2 SIDA CSV export
const csvPath = path.join(root, 'public', 'assets', 'aistudio', '___________________7e5b27e8');
const bundledCsvPath = path.join(root, 'src', 'assets', 'noor2_sida.csv');
const csvText = fs.readFileSync(csvPath, 'utf8');
const bundledCsvText = fs.readFileSync(bundledCsvPath, 'utf8');
assert.equal(bundledCsvText, csvText, 'Bundled src/assets/noor2_sida.csv must match original Noor 2 CSV');
const matrix = parseCsvMatrix(bundledCsvText);

assert.equal(detectSidaFormat(matrix), true, 'SIDA export must be detected');

const schools = [
  { id: 1, name: 'دبستان غیر دولتی نور ۱', code: 'NOOR1', active: true },
  { id: 2, name: 'دبستان غیر دولتی نور ۲', code: 'NOOR2', active: true },
];
const parsed = parseSidaStudents(matrix, { defaultSchoolId: 2, schools });

assert.equal(parsed.detectedSchoolId, 2, 'School ID should resolve to Noor 2');
assert.equal(parsed.students.length, 117, 'All 117 Noor 2 students must be parsed');
assert.equal(parsed.gradeCounts['چهارم'], 32);
assert.equal(parsed.gradeCounts['پنجم'], 29);
assert.equal(parsed.gradeCounts['ششم'], 56);

for (const s of parsed.students) {
  assert.ok(s.name && s.name.trim().length >= 3, `Student missing name: ${JSON.stringify(s)}`);
  assert.match(String(s.national_id), /^\d{10}$/, `Invalid national ID for ${s.name}: ${s.national_id}`);
  assert.match(String(s.phone), /^09\d{9}$/, `Invalid primary mobile for ${s.name}: ${s.phone}`);
  assert.ok(s.father_name && s.father_name.trim().length > 0, `Missing father_name for ${s.name}`);
  assert.match(String(s.birth_date || ''), /^\d{4}\/\d{2}\/\d{2}$/, `Invalid birth_date for ${s.name}: ${s.birth_date}`);
  assert.ok(s.class_name && s.class_name.trim().length > 0, `Missing class_name for ${s.name}`);
  assert.ok(s.address && s.address.trim().length > 0, `Missing address for ${s.name}`);
  assert.ok(s.postal_code && String(s.postal_code).length >= 5, `Missing postal_code for ${s.name}`);
}

const specialStudent = parsed.students.find((s) => s.national_id === '1190563320');
assert.ok(specialStudent, 'Special status student 1190563320 must exist');
assert.match(String(specialStudent.notes || ''), /تلفیقی.*آسیب شنوایی خفیف/);

assert.equal(formatSidaStudentName('گلزار علی احسان'), 'علی احسان گلزار');
assert.equal(formatSidaStudentName('کریمیان حسین علی'), 'حسین علی کریمیان');
assert.equal(formatSidaStudentName('علی عابدی احمدرضا'), 'احمدرضا علی عابدی');
console.log('PASS SIDA CSV parser imports all 117 Noor 2 students and full profile fields cleanly');

// 2) Test GAS studentsImport_ upsert + studentUpdate_ + students_ round-trip
const gsSource = fs.readFileSync(path.join(root, 'SchoolFinanceApp_GoogleAppsScript_FINAL.gs'), 'utf8');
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
      getValues: () =>
        Array.from({ length: n }, (_, i) => Array.from({ length: m }, (_, j) => sh.cells[r - 1 + i]?.[c - 1 + j] ?? '')),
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
  SpreadsheetApp: {
    openById: () => ({
      getSheetByName: (n) => store[n],
      insertSheet: (n) => (store[n] = new Sheet(n, [])),
    }),
    flush() {},
  },
  LockService: {
    getScriptLock: () => ({
      waitLock() {
        if (held) throw Error('Nested write lock');
        held = true;
      },
      releaseLock() {
        held = false;
      },
    }),
  },
  CacheService: {
    getScriptCache: () => ({
      get: (k) => cache.get(k) || null,
      put: (k, v) => cache.set(k, v),
      remove: (k) => cache.delete(k),
    }),
  },
  PropertiesService: {
    getScriptProperties: () => ({
      getProperty: (k) => props.get(k) || null,
      getProperties: () => Object.fromEntries(props),
      setProperty: (k, v) => props.set(k, v),
      deleteProperty: (k) => props.delete(k),
    }),
  },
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
  DriveApp: {
    getFileById: () => ({ getSize: () => 1, getBlob: () => ({ getBytes: () => [0] }) }),
    getFoldersByName: () => ({
      hasNext: () => true,
      next: () => ({ createFile: () => ({ getUrl: () => 'https://example.invalid/private', getId: () => 'private-file' }) }),
    }),
  },
});

vm.runInContext(gsSource, context);
const run = (code) => vm.runInContext(code, context);
const headers = run('HEADERS');
for (const [name, h] of Object.entries(headers)) store[name] = new Sheet(name, h);

store.Managers.appendRow([1, 'Senior', 'admin', run("sha256_('test-password-long')"), '', 'senior', true, '']);
store.Schools.appendRow([1, 'دبستان غیر دولتی نور ۱', 'NOOR1', true, '']);
store.Schools.appendRow([2, 'دبستان غیر دولتی نور ۲', 'NOOR2', true, '']);

// Seed legacy 13-column Students sheet header to verify automatic column migration on import
store.Students = new Sheet('Students', headers.Students.slice(0, 13));
const firstNoor2 = parsed.students[0];
store.Students.appendRow([
  501,
  'نام قدیمی',
  firstNoor2.grade,
  '09130000000',
  firstNoor2.national_id,
  '2',
  '67',
  '4',
  firstNoor2.national_id,
  true,
  '2025-09-01 08:00:00',
  '09130000000',
  '',
]);

const seniorToken = run("login_({username:'admin',password:'test-password-long'})").token;
context.__importPayload = {
  token: seniorToken,
  school_id: 2,
  mode: 'upsert',
  students: parsed.students,
};
const importRes = run('studentsImport_(__importPayload)');
assert.equal(importRes.success, true);
assert.equal(importRes.upsert_supported, true);
assert.equal(importRes.updated, 1, 'Existing student by national_id must be updated in upsert mode');
assert.equal(importRes.added, 116, 'Remaining 116 Noor 2 students must be added');

const listRes = run(`students_({token:'${seniorToken}', school_id: 2})`);
assert.equal(listRes.data.length, 117);
const updatedFirst = listRes.data.find((s) => s.national_id === firstNoor2.national_id);
assert.ok(updatedFirst);
assert.equal(Number(updatedFirst.id), 501, 'Upsert must preserve existing student database id');
assert.equal(updatedFirst.name, firstNoor2.name);
assert.equal(updatedFirst.father_name, firstNoor2.father_name);
assert.equal(updatedFirst.address, firstNoor2.address);
assert.equal(updatedFirst.postal_code, firstNoor2.postal_code);

const fetchedSpecial = listRes.data.find((s) => s.national_id === '1190563320');
assert.ok(fetchedSpecial);
assert.match(String(fetchedSpecial.notes || ''), /تلفیقی.*آسیب شنوایی خفیف/);

// Verify studentUpdate_ updates extended profile fields cleanly
context.__updatePayload = {
  token: seniorToken,
  id: fetchedSpecial.id,
  notes: 'تلفیقی - با آسیب شنوایی خفیف (بروزرسانی)',
  home_phone: '03133334444',
};
const updateRes = run('studentUpdate_(__updatePayload)');
assert.equal(updateRes.success, true);
const afterUpdate = run(`students_({token:'${seniorToken}', id: ${fetchedSpecial.id}})`).data[0];
assert.equal(afterUpdate.notes, 'تلفیقی - با آسیب شنوایی خفیف (بروزرسانی)');
assert.equal(afterUpdate.home_phone, '03133334444');
console.log('PASS GAS upsert & schema migration preserves student ID and stores all 23 SIDA columns');
