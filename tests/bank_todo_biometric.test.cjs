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
    external: ['@capacitor/core', '@capacitor/filesystem'],
  });
  const code = res.outputFiles[0].text;
  const mod = { exports: {} };
  const fn = new Function('exports', 'require', 'module', '__filename', '__dirname', code);
  fn(
    mod.exports,
    (id) => {
      if (id === '@capacitor/core') {
        return { Capacitor: { getPlatform: () => 'web', isPluginAvailable: () => false }, WebPlugin: class {}, registerPlugin: () => ({}) };
      }
      if (id === '@capacitor/filesystem') {
        return { Filesystem: {}, Directory: {}, Encoding: {} };
      }
      return require(id);
    },
    mod,
    fullPath,
    path.dirname(fullPath)
  );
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

// 4b) mergeTodoWithBank must suppress stale auto-annotation student assignments on unmatched rows,
// while preserving genuine non-stale notes.
const mergedStale = todoHelpers.mergeTodoWithBank(
  {
    id: 102,
    date: '2026-10-12',
    amount: 4500000,
    assigned_student_id: 99,
    assigned_student_name: 'دانش‌آموز آزمایشی',
    assigned_purpose: 'شهریه دانش‌آموز: دانش‌آموز آزمایشی',
  },
  { id: 102, date: '2026-10-12', amount: 4500000, reconciled: false }
);
assert.equal(mergedStale.assigned_student_id, undefined, 'Stale auto-annotation student_id must be suppressed when unmatched');
assert.equal(mergedStale.assigned_student_name, undefined);
assert.equal(mergedStale.assigned_purpose, undefined);

const mergedManualNote = todoHelpers.mergeTodoWithBank(
  {
    id: 103,
    date: '2026-10-12',
    amount: 4500000,
    assigned_student_id: 77,
    assigned_student_name: 'مریم رضایی',
    assigned_purpose: 'یادداشت دستی مدیر',
  },
  { id: 103, date: '2026-10-12', amount: 4500000, reconciled: false }
);
assert.equal(mergedManualNote.assigned_student_id, 77);
assert.equal(mergedManualNote.assigned_purpose, 'یادداشت دستی مدیر');

// 4c) filterActionableTodoRows must hide reconciled rows, ledger-linked rows, duplicate-import twins, and Shaparak aggregates
const filteredTodos = todoHelpers.filterActionableTodoRows({
  rows: [
    { id: 10, date: '2026-10-12', amount: 5000000, bank_account: '002', tracking_code: 'TRK-RECONCILED' },
    { id: 11, date: '2026-10-12', amount: 5000000, bank_account: '002', tracking_code: 'TRK-RECONCILED' }, // duplicate twin of #10
    { id: 12, date: '2026-10-13', amount: 3000000, bank_account: '002', tracking_code: 'TRK-LEDGER' }, // linked via Transactions.bank_transaction_id
    { id: 13, date: '2026-10-14', amount: 9000000, bank_account: '002', tracking_code: 'TRK-SHAPARAK' }, // settled shaparak aggregate
    { id: 14, date: '2026-10-15', amount: 2100000, bank_account: '002', tracking_code: 'TRK-OPEN' }, // truly open
  ],
  bankTransactions: [
    { id: 10, date: '2026-10-12', school_id: 1, amount: 5000000, description: 'واریز', tracking_code: 'TRK-RECONCILED', bank_account: '002', reconciled: true, matched_transaction_id: 9001 },
    { id: 11, date: '2026-10-12', school_id: 1, amount: 5000000, description: 'واریز', tracking_code: 'TRK-RECONCILED', bank_account: '002', reconciled: false },
    { id: 12, date: '2026-10-13', school_id: 1, amount: 3000000, description: 'واریز', tracking_code: 'TRK-LEDGER', bank_account: '002', reconciled: false },
    { id: 13, date: '2026-10-14', school_id: 1, amount: 9000000, description: 'پایا شاپرک', tracking_code: 'TRK-SHAPARAK', bank_account: '002', reconciled: false },
    { id: 14, date: '2026-10-15', school_id: 1, amount: 2100000, description: 'واریز', tracking_code: 'TRK-OPEN', bank_account: '002', reconciled: false },
  ],
  transactions: [
    { id: 9002, date: '2026-10-13', school_id: 1, kind: 'شهریه', amount: 3000000, description: 'شهریه', tracking_code: 'TRK-LEDGER', reconciled: false, approved: true, bank_transaction_id: 12 },
  ],
  settledBankIds: new Set([13]),
});
assert.deepEqual(
  filteredTodos.map((r) => r.id),
  [14],
  'filterActionableTodoRows must exclude reconciled, twin, ledger-linked, and Shaparak-settled rows'
);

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

// 6) Verify GAS bankActionableRows_, weak-tracking annotation scoping, tuitionAdd_ with bank_transaction_id, and bankUnmatch_
const gsSource = fs.readFileSync(path.join(__dirname, '..', 'SchoolFinanceApp_GoogleAppsScript_FINAL.gs'), 'utf8');
class Sheet {
  constructor(name, headers) { this.name = name; this.cells = [headers.slice()]; }
  getLastRow() {
    let n = this.cells.length;
    while (n > 0 && this.cells[n - 1].every((v) => v === '' || v === undefined)) n--;
    return n;
  }
  getLastColumn() { return Math.max(1, ...this.cells.map((r) => r.length)); }
  getMaxRows() { return 10000; }
  appendRow(row) { this.cells[this.getLastRow()] = row.slice(); return this; }
  setFrozenRows() {}
  getRange(r, c, n = 1, m = 1) {
    const sh = this;
    return {
      getValues: () => Array.from({ length: n }, (_, i) => Array.from({ length: m }, (__, j) => sh.cells[r - 1 + i]?.[c - 1 + j] ?? '')),
      getDisplayValues() { return this.getValues().map((row) => row.map(String)); },
      getValue: () => sh.cells[r - 1]?.[c - 1] ?? '',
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
const sheets = {};
const gsCache = new Map();
const gsProps = new Map();
let gsUuid = 0;
let gsLocked = false;
const gsCtx = vm.createContext({
  console, Date, JSON, Math,
  SpreadsheetApp: { openById: () => ({ getSheetByName: (n) => sheets[n], insertSheet: (n) => (sheets[n] = new Sheet(n, [])) }), flush() {} },
  LockService: { getScriptLock: () => ({ waitLock() { gsLocked = true; }, releaseLock() { gsLocked = false; } }) },
  CacheService: { getScriptCache: () => ({ get: (k) => gsCache.get(k) || null, put: (k, v) => gsCache.set(k, v), remove: (k) => gsCache.delete(k) }) },
  PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => gsProps.get(k) || null, setProperty: (k, v) => gsProps.set(k, v), deleteProperty: (k) => gsProps.delete(k) }) },
  Utilities: {
    getUuid: () => `00000000-0000-4000-8000-${String(++gsUuid).padStart(12, '0')}`,
    DigestAlgorithm: { SHA_256: 'sha256' },
    Charset: { UTF_8: 'utf8' },
    computeDigest: (_, s) => Array.from(crypto.createHash('sha256').update(String(s)).digest()),
    formatDate: () => '2026-10-15',
    base64Decode: (s) => Array.from(Buffer.from(s, 'base64')),
    base64Encode: (s) => Buffer.from(s).toString('base64'),
    newBlob: () => ({}),
  },
  Session: { getScriptTimeZone: () => 'Asia/Tehran' },
  ContentService: { MimeType: { JSON: 'json' }, createTextOutput: (s) => ({ setMimeType: () => s }) },
  DriveApp: { getFileById: () => ({}) },
});
vm.runInContext(gsSource, gsCtx);
const hdrs = vm.runInContext('HEADERS', gsCtx);
const rowOf = (name, obj) => hdrs[name].map((h) => (obj[h] === undefined ? '' : obj[h]));
for (const [k, v] of Object.entries(hdrs)) sheets[k] = new Sheet(k, v);
sheets.Schools.appendRow([1, 'مدرسه نور', 'NOOR1', true, '']);
sheets.Managers.appendRow([10, 'سید محمدرضا گلزاری', 'golzari_sr', vm.runInContext("sha256_('golzari-pass-123')", gsCtx), '', 'senior', true, '']);
sheets.Managers.appendRow([11, 'مدیر نور', 'noor_mgr', vm.runInContext("sha256_('noor-pass-1234')", gsCtx), '1', 'manager', true, '']);
sheets.Students.appendRow([42, 'زهرا کریمی', 'دوم', '09121112233', '1234567890', '1', '67', '3', '1234567890', true, '']);
sheets.Bank.appendRow([501, '2026-10-15', '', '2500000', 'برداشت کارت تن‌خواه', 'T1', '001', '', '', false, '']);
sheets.BankDetails.appendRow([501, '6037691263357089', '', '', 'withdrawal', '', '', '', '', '001', '', '']);

// Deposit #502 (for school 1) with an orphan auto-annotation on same-amount weak tracking 'بانکی'
sheets.Bank.appendRow([502, '2026-10-15', '1', '5000000', 'واریز شهریه', 'بانکی', '001', '', '', false, '']);
sheets.BankDetails.appendRow([502, '', '', '', 'deposit', '', '', '', '', '001', '', '']);
// Another unrelated row #503 on another date with weak tracking 'بانکی' & same amount 5000000
sheets.Bank.appendRow([503, '2026-10-18', '1', '5000000', 'واریز شهریه جدید', 'بانکی', '001', '', '', false, '']);
sheets.BankDetails.appendRow([503, '', '', '', 'deposit', '', '', '', '', '001', '', '']);
sheets.BankAnnotations.appendRow(rowOf('BankAnnotations', {
  date: '2026-10-15',
  amount: 5000000,
  tracking_code: 'بانکی',
  bank_account: '001',
  school_id: '1',
  student_id: 42,
  student_name: 'زهرا کریمی',
  purpose: 'شهریه دانش‌آموز: زهرا کریمی',
}));

const gasRows = vm.runInContext('bankActionableRows_()', gsCtx);
const r501 = gasRows.find((r) => Number(r.id) === 501);
const r502 = gasRows.find((r) => Number(r.id) === 502);
const r503 = gasRows.find((r) => Number(r.id) === 503);
assert.ok(r501 && r502 && r503);
assert.equal(r501.kind, 'petty');
assert.deepEqual(Array.from(r501.manager_ids), ['10'], 'GAS must resolve senior petty-cash card owner to user id');
assert.equal(r501.card_owner_name, 'سید محمدرضا گلزاری');
assert.equal(r502.assigned_student_id, undefined, 'Orphan auto-annotation must NOT show student on unmatched row #502');
assert.equal(r503.assigned_student_id, undefined, 'Weak tracking "بانکی" must NOT leak annotation across dates onto #503');
assert.equal(r502.tracking_code, 'بانکی', 'bankActionableRows_ must include tracking_code');

// School manager (non-senior) directly registers tuition linked to Bank #502 via tuition_add
const mgrToken = vm.runInContext("login_({username:'noor_mgr',password:'noor-pass-1234'})", gsCtx).token;
const postGs = (b) => JSON.parse(vm.runInContext('doPost(input)', Object.assign(gsCtx, { input: { postData: { contents: JSON.stringify(b) } } })));
const tuitionLinked = postGs({
  action: 'tuition_add',
  token: mgrToken,
  student_id: 42,
  school_id: 1,
  type: 'payment',
  amount: 5000000,
  date: '2026-10-15',
  description: 'پرداخت شهریه مستقیم از لیست انتظار',
  tracking_code: 'بانکی',
  payment_method: 'کارت به کارت',
  bank_transaction_id: 502,
});
assert.equal(tuitionLinked.success, true);
assert.equal(tuitionLinked.matched, true, 'tuitionAdd_ with bank_transaction_id must immediately reconcile Bank row');

// Duplicate twin bank row #504 (same account, date, amount, strong ref/pos code? No, test strong tracking twin separately!)
sheets.Bank.appendRow([505, '2026-10-20', '1', '3200000', 'انتقال پایا', 'TRK-STRONG-99', '001', '', 999, true, true]);
sheets.BankDetails.appendRow([505, '', '', '', 'deposit', '', '', '', '', '001', '', '']);
sheets.Bank.appendRow([506, '2026-10-20', '1', '3200000', 'انتقال پایا', 'TRK-STRONG-99', '001', '', '', false, false]);
sheets.BankDetails.appendRow([506, '', '', '', 'deposit', '', '', '', '', '001', '', '']);

const todoAfter = postGs({ action: 'bank_todo', token: mgrToken });
assert.equal(todoAfter.success, true);
assert.equal(todoAfter.data.some((r) => Number(r.id) === 502), false, 'Reconciled #502 must disappear from bank_todo immediately');
assert.equal(todoAfter.data.some((r) => Number(r.id) === 506), false, 'Duplicate-import twin #506 of matched #505 must be excluded from bank_todo');

// bankUnmatch_ clears matched flag AND clears stale BankAnnotations student fields
const seniorToken = vm.runInContext("login_({username:'golzari_sr',password:'golzari-pass-123'})", gsCtx).token;
assert.ok(seniorToken, 'seniorToken must exist');
const unmatch502 = postGs({ action: 'bank_unmatch', token: seniorToken, id: 502 });
assert.equal(unmatch502.success, true, unmatch502.error || unmatch502.message || 'bank_unmatch must succeed');
const annAfterUnmatch = vm.runInContext("rows_('BankAnnotations').find(x=>String(x.obj.student_id)==='42')", gsCtx);
assert.equal(annAfterUnmatch, undefined, 'bankUnmatch_ must clear stale BankAnnotations student assignment');

// 7) Complex Contribution (کمک به مجموعه) in GAS: school_id=0 + bank_transaction_id=503 reconciles, withdrawal #501 rejected
const contribOnWithdrawal = postGs({
  action: 'finance_transaction',
  token: seniorToken,
  kind: 'complex_contribution',
  school_id: 0,
  amount: 2500000,
  date: '2026-10-15',
  description: 'تست کمک روی برداشت',
  bank_transaction_id: 501,
});
assert.equal(contribOnWithdrawal.success, false, 'Complex contribution cannot be matched against a withdrawal row');

const contribLinked = postGs({
  action: 'finance_transaction',
  token: seniorToken,
  kind: 'complex_contribution',
  school_id: 0,
  donor_name: 'حاج آقا رضایی',
  amount: 5000000,
  date: '2026-10-18',
  description: 'هدیه خیرین به کل مجموعه',
  tracking_code: 'بانکی',
  payment_method: 'کارت به کارت',
  bank_transaction_id: 503,
});
assert.equal(contribLinked.success, true, contribLinked.message || 'complex_contribution must succeed');
assert.equal(contribLinked.matched, true, 'complex_contribution with bank_transaction_id=503 must reconcile Bank #503');
assert.equal(contribLinked.kind, 'complex_contribution');
const txsAfterContrib = postGs({ action: 'transactions', token: seniorToken });
assert.equal(txsAfterContrib.success, true);
const contribRowInTxs = txsAfterContrib.data.find((r) => String(r.kind) === 'complex_contribution');
assert.ok(contribRowInTxs, 'complex_contribution must appear in transactions_ list');
assert.equal(contribRowInTxs.school_name, 'کل مجموعه');

// Non-senior manager can also register a complex_contribution with school_id=0 and optional (empty) image
const mgrContrib = postGs({
  action: 'finance_transaction',
  token: mgrToken,
  kind: 'complex_contribution',
  school_id: 0,
  amount: 1500000,
  date: '2026-10-19',
  description: 'کمک بدون تصویر فیش',
  payment_method: 'کارت به کارت',
  tracking_code: 'TRK-MGR-1',
});
assert.equal(mgrContrib.success, true, mgrContrib.message || 'Manager complex_contribution with school_id=0 and no image must succeed');
assert.equal(mgrContrib.image_url, '');
const mgrTxs = postGs({ action: 'transactions', token: mgrToken });
assert.equal(mgrTxs.success, true);
assert.ok(mgrTxs.data.some((r) => String(r.id) === String(mgrContrib.id) && r.school_name === 'کل مجموعه'), 'Manager must see own complex_contribution for کل مجموعه');

// 8) bankReconcile.ts + parsian.ts support for 'کمک به مجموعه'
const bankReconcileMod = loadTsModule('src/utils/bankReconcile.ts');
const parsianMod = loadTsModule('src/utils/parsian.ts');
assert.equal(bankReconcileMod.MATCHABLE_KINDS.has('کمک به مجموعه'), true);
const registry = bankReconcileMod.buildTerminalRegistry([], [{ id: 1 }]);
const matches = bankReconcileMod.autoMatchBankRows(
  [{ id: 701, date: '2026-10-18', school_id: 0, amount: 5000000, description: 'واریز خیر', tracking_code: 'TRK-C', direction: 'deposit', reconciled: false }],
  [{ id: 200000001, date: '2026-10-18', school_id: 0, school_name: 'کل مجموعه', kind: 'کمک به مجموعه', amount: 5000000, credit: 5000000, debit: 0, student_name: 'خیر محترم', description: 'کمک به مجموعه', tracking_code: 'TRK-C', bank_transaction_id: 701, reconciled: false, approved: true }],
  [],
  { registry, cards: [], account: null }
);
assert.equal(matches.length, 1, 'Tier 0 must match complex_contribution with school_id=0');
assert.equal(matches[0].bankId, 701);
assert.equal(matches[0].txId, 200000001);

const journalEntries = parsianMod.generateParsianJournalEntries(
  [{ id: 200000001, date: '2026-10-18', school_id: 0, school_name: 'کل مجموعه', kind: 'کمک به مجموعه', amount: 5000000, credit: 5000000, debit: 0, student_name: 'خیر محترم', description: 'کمک به مجموعه', tracking_code: 'TRK-C', reconciled: true, approved: true }],
  [],
  [{ id: 1, name: 'نور ۱', code: 'NOOR1', active: true }],
  []
);
assert.equal(journalEntries.length, 1);
assert.equal(journalEntries[0].source_type, 'complex_contribution');
assert.equal(journalEntries[0].is_balanced, true);
assert.equal(journalEntries[0].total_debit, 5000000);
assert.equal(journalEntries[0].total_credit, 5000000);

console.log('PASS bankTodoHelpers, GAS bank_todo/tuitionAdd_/complex_contribution/bankUnmatch_, bankReconcile, parsian, and biometricAuth verification');


