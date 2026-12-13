/* Staff edits must reach the sheet and every other device. Node-only, in-memory Apps Script mocks (never touches live data). */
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
  SpreadsheetApp: { openById: () => ({ getSheetByName: (n) => store[n], insertSheet: (n) => (store[n] = new Sheet(n, [])), getLastUpdated: () => new Date(1700000000000) }), flush() {} },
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

test('Emptying an optional field on a staff member clears it in the sheet; omitted keys stay untouched', () => {
  const added = call('staffAdd_', {
    token: seniorToken, name: 'پرسنل پاک‌کردنی', national_id: '1197778889', phone: '09137778899',
    school_id: 1, school_ids: [1], role_title: 'آموزگار', address: 'آدرس قدیمی', home_phone: '0311111', children_count: 3, father_name: 'علی',
  });
  assert.equal(run(`findRow_('Staff', ${added.id}).obj`).address, 'آدرس قدیمی');
  // key omitted (what JSON.stringify did for `undefined`) -> unchanged
  call('staffUpdate_', { token: seniorToken, id: added.id, phone: '09137778800' });
  let row = run(`findRow_('Staff', ${added.id}).obj`);
  assert.equal(row.address, 'آدرس قدیمی');
  assert.equal(Number(row.children_count), 3);
  // explicit '' -> cleared
  call('staffUpdate_', { token: seniorToken, id: added.id, address: '', home_phone: '', children_count: '' });
  row = run(`findRow_('Staff', ${added.id}).obj`);
  assert.equal(row.address, '');
  assert.equal(row.home_phone, '');
  assert.equal(row.children_count, '');
  assert.equal(row.father_name, 'علی');
});

test('sync_stamp changes after every staff write even when the spreadsheet last-updated time does not move', () => {
  const stamp = () => post({ action: 'sync_stamp', token: seniorToken }).stamp;
  const s0 = stamp();
  assert.ok(s0.startsWith('1700000000000|'));
  const row = run("findStaffByNationalId_('1197778889').obj");
  const viaBatch = post({ action: 'outbox_batch', token: seniorToken, items: [{ action: 'staff_update', request_id: 'req-stamp-1', id: row.id, address: 'آدرس جدید' }] });
  assert.equal(viaBatch.results[0].success, true);
  const s1 = stamp();
  assert.notEqual(s1, s0);
  const single = post({ action: 'staff_update', token: seniorToken, id: row.id, address: 'آدرس دوم' });
  assert.equal(single.success, true);
  assert.notEqual(stamp(), s1);
  const list = post({ action: 'staff', token: mgr1Token }).data;
  assert.equal(list.find((x) => x.id === row.id).address, 'آدرس دوم');
});

test('TypeScript: buildStaffPayload sends "" for emptied fields on update; mergeServerWins lets the server row win', () => {
  const esbuild = require('esbuild');
  const bundle = (entry) => esbuild.buildSync({
    entryPoints: [path.join(__dirname, '..', entry)], bundle: true, write: false, platform: 'node', format: 'cjs',
    external: ['xlsx', '@capacitor/*'], logLevel: 'silent', define: { 'import.meta.env': '{}' },
  }).outputFiles[0].text;
  const load = (code) => { const m = { exports: {} }; new Function('module', 'exports', 'require', code)(m, m.exports, require); return m.exports; };
  const { buildStaffPayload } = load(bundle('src/services/googleSheets.ts'));
  const payload = buildStaffPayload({ id: 7, name: 'الف', phone: '09120000000', school_id: 1, school_ids: [1], address: undefined, children_count: undefined, father_name: 'ب' }, 'update');
  assert.equal(payload.address, '');
  assert.equal(payload.children_count, '');
  assert.equal(payload.father_name, 'ب');
  assert.equal(JSON.parse(JSON.stringify(payload)).address, '', 'must survive JSON.stringify');
  const added = buildStaffPayload({ id: 7, name: 'الف', school_id: 1 }, 'add');
  assert.equal(added.address, undefined);

  const { mergeServerWins } = load(bundle('src/utils/staffHelpers.ts'));
  const local = [{ id: 1, name: 'A', phone: '0911', photo_url: 'old.jpg' }, { id: 900000001, name: 'unsent' }];
  const remote = [{ id: 1, name: 'A2', phone: '', photo_url: undefined }, { id: 2, name: 'B' }];
  const merged = mergeServerWins(remote, local);
  assert.deepEqual(merged.map((x) => x.id), [1, 900000001, 2]);
  assert.equal(merged[0].name, 'A2');
  assert.equal(merged[0].phone, '');
  assert.equal(merged[0].photo_url, undefined);
});

console.log(`ALL ${passed} TESTS PASSED`);
