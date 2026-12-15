const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');
const assert = require('assert/strict');
const esbuild = require('esbuild');

function loadTsModule(relPath) {
  const fullPath = path.join(__dirname, '..', relPath);
  const res = esbuild.buildSync({
    entryPoints: [fullPath],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    write: false,
    external: ['@capacitor/core'],
  });
  const code = res.outputFiles[0].text;
  const mod = { exports: {} };
  const fn = new Function('exports', 'require', 'module', '__filename', '__dirname', code);
  fn(mod.exports, (id) => (id === '@capacitor/core' ? { Capacitor: { getPlatform: () => 'web', isPluginAvailable: () => false }, registerPlugin: () => ({}) } : require(id)), mod, fullPath, path.dirname(fullPath));
  return mod.exports;
}

const todoHelpers = loadTsModule('src/utils/bankTodoHelpers.ts');
const biometric = loadTsModule('src/utils/biometricAuth.ts');

// 1) mergeTodoWithBank must preserve server school_id when local BankTransaction has school_id = 0
const merged = todoHelpers.mergeTodoWithBank(
  { id: 101, date: '2026-10-12', amount: 5000000, school_id: '5', kind: 'school', manager_ids: ['12'] },
  { id: 101, date: '2026-10-12', amount: 5000000, school_id: 0, terminal_number: '99213505', tracking_code: 'TRK-77', reconciled: false, bank_account: '002' }
);
assert.equal(String(merged.school_id), '5', 'Server school_id must never be overwritten by local bank.school_id=0');
assert.equal(merged.terminal, '99213505');
assert.equal(merged.tracking_code, 'TRK-77');

// 2) buildManagerFilterOptions must include manager, senior/admin, and petty-cash cardholders like Hashemian & Golzari
const sampleUsers = [
  { id: 1, name: 'سیدمهدی گلزاری', username: 'golzari', role: 'senior', active: true },
  { id: 2, name: 'مدیر نور ۱', username: 'noor1', role: 'manager', school_id: 1, school_ids: [1], active: true },
];
const options = todoHelpers.buildManagerFilterOptions({
  users: sampleUsers,
  pettyCards: todoHelpers.DEFAULT_KNOWN_PETTY_CARDS,
  schools: [{ id: 1, name: 'نور ۱', code: 'NOOR1', active: true }],
});
assert.ok(options.some((o) => o.name.includes('هاشمیان')), 'Hashemian from pettyCashCards must appear in managers list');
assert.ok(options.some((o) => o.name.includes('گلزاری')), 'Golzari (senior + pettyCashCard) must appear in managers list');
assert.ok(options.some((o) => o.name === 'مدیر نور ۱'), 'School manager must appear in list');

// 3) rowMatchesManagerOption resolves rows via card number and card_owner_name even if manager_ids is empty
const hashemianOpt = options.find((o) => o.name.includes('هاشمیان'));
const pettyRow = {
  id: 202,
  date: '2026-10-15',
  amount: 2500000,
  direction: 'withdrawal',
  kind: 'petty',
  source_card: '6037691263357071',
  card: '6037691263357071',
  manager_ids: [],
};
assert.equal(todoHelpers.rowMatchesManagerOption(pettyRow, hashemianOpt.key, options, todoHelpers.DEFAULT_KNOWN_PETTY_CARDS), true);
assert.deepEqual(todoHelpers.resolveRowManagerNames(pettyRow, options, todoHelpers.DEFAULT_KNOWN_PETTY_CARDS), ['علی هاشمیان']);

// 4) synthesizeLocalTodoRows builds fallback pending rows offline (excluding bank fees & excluded account 009)
const fallback = todoHelpers.synthesizeLocalTodoRows({
  bankTransactions: [
    { id: 1, date: '2026-10-10', amount: 3000000, bank_account: '002', direction: 'withdrawal', source_card_number: '6037691263357089', tracking_code: '11', reconciled: false },
    { id: 2, date: '2026-10-10', amount: 15000, bank_account: '002', direction: 'withdrawal', description: 'کارمزد انتقال وجه', tracking_code: '12', reconciled: false },
    { id: 3, date: '2026-10-10', amount: 4000000, bank_account: '009', account_suffix: '009', direction: 'deposit', tracking_code: '13', reconciled: false },
  ],
  bankAccounts: [],
  schools: [{ id: 1, name: 'نور ۱', code: 'NOOR1', active: true }],
  users: sampleUsers,
  pettyCards: todoHelpers.DEFAULT_KNOWN_PETTY_CARDS,
  posTerminals: [],
  posAccounts: [],
  currentUser: sampleUsers[0],
  allowedSchoolIds: [1],
});
assert.equal(fallback.length, 1);
assert.equal(fallback[0].kind, 'petty');
assert.equal(fallback[0].card_owner_name, 'سید محمدرضا گلزاری');

// 5) Biometric preference default=true, toggling off disables login fail-closed
const storeMap = new Map();
const storage = {
  getItem: (k) => (storeMap.has(k) ? storeMap.get(k) : null),
  setItem: (k, v) => storeMap.set(k, String(v)),
  removeItem: (k) => storeMap.delete(k),
};
assert.equal(biometric.isBiometricEnabled(storage), true, 'Biometric setting defaults to enabled');
biometric.setBiometricEnabledPref(false, storage);
assert.equal(biometric.isBiometricEnabled(storage), false);
(async () => {
  const denied = await biometric.verifyBiometricLogin('golzari', storage);
  assert.equal(denied.ok, false);
  assert.match(denied.error, /غیرفعال/);
})();

// 6) Verify GAS bankActionableRows_ resolves senior card owner (Golzari) & populates card_owner_name
const gsSource = fs.readFileSync(path.join(__dirname, '..', 'SchoolFinanceApp_GoogleAppsScript_FINAL.gs'), 'utf8');
class Sheet {
  constructor(name, headers) { this.name = name; this.cells = [headers.slice()]; }
  getLastRow() { return this.cells.length; }
  getLastColumn() { return Math.max(1, ...this.cells.map((r) => r.length)); }
  appendRow(row) { this.cells.push(row.slice()); return this; }
  getRange(r, c, n = 1, m = 1) {
    const sh = this;
    return {
      getValues: () => Array.from({ length: n }, (_, i) => Array.from({ length: m }, (_, j) => sh.cells[r - 1 + i]?.[c - 1 + j] ?? '')),
      getDisplayValues() { return this.getValues().map((row) => row.map(String)); },
      getValue: () => sh.cells[r - 1]?.[c - 1] ?? '',
    };
  }
}
const sheets = {};
const gsCtx = vm.createContext({
  console, Date, JSON, Math,
  SpreadsheetApp: { openById: () => ({ getSheetByName: (n) => sheets[n], insertSheet: (n) => (sheets[n] = new Sheet(n, [])) }), flush() {} },
  LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
  CacheService: { getScriptCache: () => ({ get: () => null, put() {}, remove() {} }) },
  PropertiesService: { getScriptProperties: () => ({ getProperty: () => null, setProperty() {} }) },
  Utilities: {
    getUuid: () => '00000000-0000-4000-8000-000000000001',
    DigestAlgorithm: { SHA_256: 'sha256' },
    Charset: { UTF_8: 'utf8' },
    computeDigest: (_, s) => Array.from(crypto.createHash('sha256').update(String(s)).digest()),
    formatDate: () => '2026-10-15',
  },
  Session: { getScriptTimeZone: () => 'Asia/Tehran' },
  ContentService: { MimeType: { JSON: 'json' }, createTextOutput: (s) => ({ setMimeType: () => s }) },
  DriveApp: { getFileById: () => ({}) },
});
vm.runInContext(gsSource, gsCtx);
const hdrs = vm.runInContext('HEADERS', gsCtx);
for (const [k, v] of Object.entries(hdrs)) sheets[k] = new Sheet(k, v);
sheets.Managers.appendRow([10, 'سید محمدرضا گلزاری', 'golzari_sr', 'hash', '', 'senior', true, '']);
sheets.Bank.appendRow([501, '2026-10-15', '', '2500000', 'برداشت کارت تن‌خواه', 'T1', '001', '', '', false, '']);
sheets.BankDetails.appendRow([501, '6037691263357089', '', '', 'withdrawal', '', '', '', '', '001', '', '']);
const gasRows = vm.runInContext('bankActionableRows_()', gsCtx);
assert.equal(gasRows.length, 1);
assert.equal(gasRows[0].kind, 'petty');
assert.deepEqual(Array.from(gasRows[0].manager_ids), ['10'], 'GAS must resolve senior petty-cash card owner to user id');
assert.equal(gasRows[0].card_owner_name, 'سید محمدرضا گلزاری');

console.log('PASS bankTodoHelpers, GAS senior card-owner resolution, and biometricAuth verification');
