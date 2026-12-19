/* Unit & VM tests for bank fee detection (<= 500,000 Rials, ACH/AHC exclusion), Tier 4 matching, and auto-registration. */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');
const assert = require('assert/strict');
const { execFileSync } = require('child_process');

process.env.NODE_PATH = path.join(process.cwd(), 'node_modules');
require('module').Module._initPaths();

// ---------------------------------------------------------------------------
// Part 1: Client TS utils (bankReconcile.ts & bankExcel.ts)
// ---------------------------------------------------------------------------
const outDir = '/tmp/tsc_fee_test_' + process.pid;
fs.rmSync(outDir, { recursive: true, force: true });
execFileSync(
  path.join(process.cwd(), 'node_modules/.bin/tsc'),
  [
    'src/utils/bankReconcile.ts',
    'src/utils/bankExcel.ts',
    '--outDir', outDir,
    '--module', 'commonjs',
    '--moduleResolution', 'node',
    '--target', 'ES2020',
    '--esModuleInterop',
    '--skipLibCheck',
  ],
  { cwd: process.cwd(), stdio: 'pipe' },
);

const XLSX = require('xlsx');
const {
  autoMatchBankRows,
  bankAccountSchoolIds,
  ownerOfRow,
  buildTerminalRegistry,
  classifyStream,
  isBankFeeRow,
  isFeeExpenseTx,
  MAX_BANK_FEE_AMOUNT,
} = require(path.join(outDir, 'utils/bankReconcile.js'));
const { parseBankExcel } = require(path.join(outDir, 'utils/bankExcel.js'));

try {
  assert.equal(MAX_BANK_FEE_AMOUNT, 500000);
  const registry = buildTerminalRegistry([], [{ id: 1, pos_terminal_number: '123456' }], []);
  const accSchool1 = { id: 10, name: 'حساب اول', bank_name: 'صادرات', account_number: '010001', school_id: 1, kol_code: '10', moeen_code: '01', is_active: true };
  const accShared = { id: 11, name: 'حساب مشترک', bank_name: 'صادرات', account_number: '010002', school_id: 0, kol_code: '10', moeen_code: '01', is_active: true };

  // ACH / AHC / compound / deposit / > 500,000 rows MUST NOT be classified as fees
  const achDepositHigh = { id: 1, date: '2026-11-17', school_id: 0, amount: 130000000, description: 'حواله ACH و کارمزد · (ACHXBSIR)', tracking_code: '', bank_account: '010001', direction: 'deposit', reconciled: false };
  const achDepositSmall = { id: 2, date: '2026-11-18', school_id: 0, amount: 300000, description: 'حواله ACH و کارمزد · (ACHXBSIR)', tracking_code: '', bank_account: '010001', direction: 'deposit', reconciled: false };
  const achWithdrawal = { id: 3, date: '2026-11-18', school_id: 0, amount: 300000, description: 'حواله ACH و کارمزد · (ACHXBSIR)', tracking_code: '', bank_account: '010001', direction: 'withdrawal', reconciled: false, fee_amount: 300000, assigned_purpose: 'کارمزد' };
  const ahcWithdrawal = { id: 4, date: '2026-11-18', school_id: 0, amount: 450000, description: 'حواله AHC بین بانکی', tracking_code: '', bank_account: '010001', direction: 'withdrawal', reconciled: false };
  const overCapFee = { id: 5, date: '2026-11-18', school_id: 0, amount: 600000, description: 'کارمزد خدمات بانکی', tracking_code: '', bank_account: '010001', direction: 'withdrawal', reconciled: false };

  for (const row of [achDepositHigh, achDepositSmall, achWithdrawal, ahcWithdrawal, overCapFee]) {
    assert.equal(isBankFeeRow(row), false, `Row ${row.id} (${row.description}) must NOT be fee`);
    assert.equal(classifyStream(row, registry, [], accSchool1), 'other', `Row ${row.id} stream should be other`);
  }

  // Real standalone bank fees <= 500,000 Rials (including transfer-named fees starting with کارمزد) MUST be classified as fees
  const feePaya = { id: 10, date: '2026-11-18', school_id: 0, amount: 7200, description: 'کارمزد حواله پایا', tracking_code: '9001', bank_account: '010001', direction: 'withdrawal', reconciled: false };
  const feeTransfer = { id: 11, date: '2026-11-18', school_id: 0, amount: 6000, description: 'کارمزد انتقال وجه · (INTERNET)', tracking_code: '9002', bank_account: '010001', direction: 'withdrawal', reconciled: false };
  const feeSatna = { id: 12, date: '2026-11-18', school_id: 0, amount: 150000, description: 'کارمزد ساتنا', tracking_code: '9003', bank_account: '010001', direction: 'withdrawal', reconciled: false };
  const feeCard = { id: 13, date: '2026-11-18', school_id: 0, amount: 7200, description: 'کارمزد کارت به کارت', tracking_code: '9004', bank_account: '010001', direction: 'withdrawal', reconciled: false };
  const feeSub = { id: 14, date: '2026-11-18', school_id: 0, amount: 500000, description: 'آبونمان خدمات پیامک', tracking_code: '9005', bank_account: '010001', direction: 'withdrawal', reconciled: false };

  for (const row of [feePaya, feeTransfer, feeSatna, feeCard, feeSub]) {
    assert.equal(isBankFeeRow(row), true, `Row ${row.id} (${row.description}) must be fee`);
    assert.equal(classifyStream(row, registry, [], accSchool1), 'fees', `Row ${row.id} stream should be fees`);
  }

  // Excel parsing (saderat_statement) respects ACH exclusion & 500,000 cap
  const makeXlsxBuffer = (aoa) => {
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    XLSX.utils.book_append_sheet(wb, ws, 'Sheet1');
    return XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
  };
  const saderatBuf = makeXlsxBuffer([
    ['ردیف', 'تاریخ', 'شرح تراکنش', 'برداشت', 'واریز', 'مانده', 'شماره پیگیری'],
    ['1', '1405/08/26', 'حواله ACH و کارمزد', 0, 130000000, 200000000, '111'],
    ['2', '1405/08/26', 'حواله ACH و کارمزد', 300000, 0, 199700000, '112'],
    ['3', '1405/08/26', 'کارمزد حواله پایا', 7200, 0, 199692800, '113'],
    ['4', '1405/08/26', 'کارمزد ساتنا ویژه', 650000, 0, 199042800, '114'],
  ]);
  const parsedSaderat = parseBankExcel(saderatBuf, 'statement', accSchool1);
  assert.equal(parsedSaderat.feeRows, 1);
  assert.equal(parsedSaderat.rows[0].fee_amount, undefined);
  assert.equal(parsedSaderat.rows[1].fee_amount, undefined);
  assert.equal(parsedSaderat.rows[2].fee_amount, 7200);
  assert.equal(parsedSaderat.rows[3].fee_amount, undefined);

  // Tier 4 matching: matches existing "کارمزد بانک" expenses without code and pairs two same-day identical fees 1-to-1
  const tx = (id, overrides = {}) => ({
    id,
    date: '2026-11-18',
    school_id: 1,
    kind: 'هزینه',
    expense_category_id: '10',
    expense_category_name: 'کارمزد بانک',
    amount: 7200,
    description: 'کارمزد بانکی',
    tracking_code: 'FEE-100',
    reconciled: false,
    review_status: 'approved',
    ...overrides,
  });
  assert.equal(isFeeExpenseTx(tx(1)), true);

  const feeMatches = autoMatchBankRows(
    [feePaya, feeCard, achWithdrawal],
    [tx(1, { tracking_code: 'FEE-101' }), tx(2, { tracking_code: 'کارمزد بانکی' }), tx(3, { amount: 300000, tracking_code: '' })],
    [],
    { registry, cards: [], account: accSchool1 },
  );
  assert.deepEqual(
    feeMatches.map((m) => [m.bankId, m.txId, m.tier]),
    [
      [10, 1, 'bank_fee'],
      [13, 2, 'bank_fee'],
    ],
  );

  // A shared account limits code-based matches to its explicitly linked schools, but permits any of them.
  const accSharedLinked = { ...accShared, school_id: 1, school_ids: [1, 2] };
  const sharedCardToCard = {
    id: 26, date: '2026-11-18', school_id: 0, amount: 25000000,
    description: 'انتقال کارت به کارت', tracking_code: '636060', reference_number: '734388849171',
    bank_account: '010002', direction: 'deposit', reconciled: false,
  };
  const sharedTuition = tx(26, {
    date: '2026-11-18', school_id: 2, kind: 'شهریه', amount: 25000000,
    tracking_code: '734388849171', payment_source: 'کارت به کارت',
  });
  assert.deepEqual(bankAccountSchoolIds(accSharedLinked), [1, 2]);
  assert.deepEqual(ownerOfRow(sharedCardToCard, registry, [], accSharedLinked).candidateSchoolIds, [1, 2]);
  assert.deepEqual(
    autoMatchBankRows([sharedCardToCard], [sharedTuition], [], { registry, cards: [], account: accSharedLinked })
      .map((m) => [m.bankId, m.txId, m.tier]),
    [[26, 26, 'reference']],
  );
  // School is not a condition for an exact long reference + amount + date: the payment's school wins.
  assert.deepEqual(
    autoMatchBankRows([sharedCardToCard], [tx(27, { school_id: 3, kind: 'شهریه', amount: 25000000, tracking_code: '734388849171' })], [], { registry, cards: [], account: accSharedLinked })
      .map((m) => [m.bankId, m.txId, m.schoolId]),
    [[26, 27, 3]],
  );

  // Shared account with two DIFFERENT schools both having 7,200 fees and generic descriptions must NOT guess arbitrarily
  const ambiguousShared = autoMatchBankRows(
    [{ ...feePaya, id: 20, bank_account: '010002' }],
    [tx(11, { school_id: 1 }), tx(12, { school_id: 2 })],
    [],
    { registry, cards: [], account: accShared },
  );
  assert.equal(ambiguousShared.length, 0);

  // Shared account Tier 4 disambiguation by bank description when only one school matches description text
  const descMatchShared = autoMatchBankRows(
    [{ ...feePaya, id: 21, bank_account: '010002', description: 'کارمزد وارده پایا-شاپرک' }],
    [
      tx(13, { school_id: 1, description: 'کارمزد عادی' }),
      tx(14, { school_id: 2, description: 'کارمزد و خدمات بانکی خودکار - کارمزد وارده پایا-شاپرک' }),
    ],
    [],
    { registry, cards: [], account: accShared },
  );
  assert.deepEqual(
    descMatchShared.map((m) => [m.bankId, m.txId, m.tier]),
    [[21, 14, 'bank_fee']],
  );

  // Tier 0 recovery: reproduces googleSheets.ts attaching matched_transaction_id when reconciled===false & Bank.school_id===0
  const tier0Shaparak = {
    id: 22,
    date: '2026-12-06',
    school_id: 0,
    amount: 30000,
    description: 'کارمزد وارده پایا-شاپرک · (SHAPARAK)',
    tracking_code: '',
    bank_account: '010002',
    direction: 'withdrawal',
    reconciled: false,
    matched_transaction_id: 100501,
  };
  const tier0Tx = tx(100501, {
    date: '2026-12-06',
    school_id: 1,
    amount: 30000,
    tracking_code: 'کارمزد بانکی',
    description: 'کارمزد و خدمات بانکی خودکار - کارمزد وارده پایا-شاپرک · (SHAPARAK)',
    bank_transaction_id: 22,
    reconciled: false,
  });
  const recovered = autoMatchBankRows(
    [tier0Shaparak],
    [tier0Tx],
    [],
    { registry, cards: [], account: accShared },
  );
  assert.deepEqual(
    recovered.map((m) => [m.bankId, m.txId, m.tier]),
    [[22, 100501, 'bank_fee']],
  );

  // Withdrawal explicit fee rows with "برداشت کارمزد..." or terminal_number (SHAPARAK) MUST be classified as fees
  const feeWithdrawalPrefix = { id: 23, date: '2026-12-06', school_id: 0, amount: 7200, description: 'برداشت کارمزد حواله پایا', tracking_code: '', bank_account: '010001', direction: 'withdrawal', reconciled: false };
  const feeShaparakWithTerm = { id: 24, date: '2026-12-06', school_id: 0, amount: 30000, description: 'کارمزد وارده پایا-شاپرک · (SHAPARAK)', tracking_code: '', bank_account: '010001', direction: 'withdrawal', terminal_number: '123456', reconciled: false };
  assert.equal(isBankFeeRow(feeWithdrawalPrefix), true);
  assert.equal(classifyStream(feeWithdrawalPrefix, registry, [], accSchool1), 'fees');
  assert.equal(isBankFeeRow(feeShaparakWithTerm), true);
  assert.equal(classifyStream(feeShaparakWithTerm, registry, [], accSchool1), 'fees');

  // Tier 4 wide window (6..45 days) matches unambiguous bank fee when recorded late
  const lateFeeMatches = autoMatchBankRows(
    [{ id: 25, date: '2026-12-20', school_id: 0, amount: 45000, description: 'آبونمان خدمات پیامک', tracking_code: '', bank_account: '010001', direction: 'withdrawal', reconciled: false }],
    [tx(100502, { date: '2026-11-18', school_id: 1, amount: 45000, description: 'آبونمان پیامک ماهانه', tracking_code: 'کارمزد بانکی' })],
    [],
    { registry, cards: [], account: accSchool1 },
  );
  assert.deepEqual(
    lateFeeMatches.map((m) => [m.bankId, m.txId, m.tier]),
    [[25, 100502, 'bank_fee']],
  );
} finally {
  fs.rmSync(outDir, { recursive: true, force: true });
}

// ---------------------------------------------------------------------------
// Part 2: Apps Script VM tests
// ---------------------------------------------------------------------------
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

// Existing manual fee expense without tracking code
store.Expenses.appendRow(rowOf('Expenses', {
  id: 1, date: '2026-11-18', school_id: '1', category: 'کارمزد بانک', amount: 7200,
  description: 'کارمزد ثبت‌شده دستی', tracking_code: 'FEE-999', created_by: 1, reconciled: false, approved: true, payment_source: 'bank', category_id: '10',
}));
store.Transactions.appendRow(rowOf('Transactions', {
  id: 1, date: '2026-11-18', school_id: '1', kind: 'expense', amount: 7200,
  description: 'کارمزد ثبت‌شده دستی', tracking_code: 'FEE-999', created_by: 1, reconciled: false, approved: true, source_id: 1, payment_source: 'bank',
}));

const uploadRes = post({
  action: 'bank_upload',
  token: senior,
  rows: [
    // 1) Matches existing manual fee expense (7,200)
    { date: '2026-11-18', amount: 7200, tracking_code: '551100', direction: 'withdrawal', bank_account: '010001', description: 'کارمزد حواله پایا', fee_amount: 7200 },
    // 2) New unmatched standalone fee (6,000) -> auto-registered as Expenses + Transactions and matched!
    { date: '2026-11-18', amount: 6000, tracking_code: '551101', direction: 'withdrawal', bank_account: '010001', description: 'کارمزد انتقال وجه' },
    // 3) ACH compound withdrawal (300,000) -> MUST NOT auto-register or be hidden as fee
    { date: '2026-11-18', amount: 300000, tracking_code: '551102', direction: 'withdrawal', bank_account: '010001', description: 'حواله ACH و کارمزد · (ACHXBSIR)', fee_amount: 300000 },
    // 4) Over-cap fee (650,000) -> MUST NOT auto-register
    { date: '2026-11-18', amount: 650000, tracking_code: '551103', direction: 'withdrawal', bank_account: '010001', description: 'کارمزد ویژه', fee_amount: 650000 },
  ],
});

assert.equal(uploadRes.success, true);
assert.equal(uploadRes.count, 4);
assert.deepEqual(uploadRes.row_ids, [1, 2, 3, 4], 'bankUpload_ should return aligned server Bank IDs');
assert.equal(uploadRes.fees_registered, 1, 'Only the 1 unmatched <=500k non-ACH fee should be auto-registered');
assert.equal(uploadRes.matched, 2, 'Should match the existing 7,200 fee AND register+match the 6,000 fee');

const bankList = post({ action: 'bank', token: senior }).data;
assert.equal(bankList.find((x) => Number(x.id) === 1).reconciled, true);
assert.equal(bankList.find((x) => Number(x.id) === 2).reconciled, true);
assert.equal(bankList.find((x) => Number(x.id) === 3).reconciled, false, 'ACH transfer must stay unmatched');
assert.equal(bankList.find((x) => Number(x.id) === 4).reconciled, false, '>500k row must stay unmatched');

// ACH row must appear in bankActionableRows_ (todo)
const todo = post({ action: 'bank_todo', token: senior }).data;
assert.ok(todo.some((r) => Number(r.id) === 3), 'ACH row must stay actionable in bank_todo');
assert.ok(todo.some((r) => Number(r.id) === 4), '>500k row must stay actionable in bank_todo');

// Re-running bank_reconcile must NOT create duplicate expenses
const expCountBefore = store.Expenses.getLastRow() - 1;
const reRec = post({ action: 'bank_reconcile', token: senior });
assert.equal(reRec.success, true);
assert.equal(reRec.fees_registered, 0);
assert.equal(store.Expenses.getLastRow() - 1, expCountBefore);

// Subsequent client expense_add referencing remapped bank_transaction_id=2 returns idempotent duplicate without error
const dupCheck = post({
  action: 'expense_add',
  token: senior,
  school_id: '1',
  category_id: '10',
  amount: 6000,
  date: '2026-11-18',
  tracking_code: '551101',
  payment_source: 'bank',
  description: 'کارمزد انتقال وجه',
  bank_transaction_id: 2,
});
assert.equal(dupCheck.success, true);
assert.equal(dupCheck.duplicate, true);
assert.equal(store.Expenses.getLastRow() - 1, expCountBefore);

// Regression test: pre-existing fee expense with reconciled=false, school_id='0' on Bank, and explicit bank_transaction_id
// recovers both Transactions + Expenses + Bank flags on bank_reconcile without creating duplicates
const preBankId = 99;
store.Bank.appendRow(rowOf('Bank', {
  id: preBankId, date: '2026-12-06', school_id: '0', amount: 30000,
  description: 'کارمزد وارده پایا-شاپرک · (SHAPARAK)', tracking_code: '',
  bank_account: '010001', created_at: '2026-12-06', matched_transaction_id: '', matched: false, approved: true,
}));
store.BankDetails.appendRow(rowOf('BankDetails', {
  bank_id: preBankId, direction: 'withdrawal', fee_amount: 30000,
}));
store.Expenses.appendRow(rowOf('Expenses', {
  id: 50, date: '2026-12-06', school_id: '1', category: 'کارمزد بانک', amount: 30000,
  description: 'کارمزد و خدمات بانکی خودکار - کارمزد وارده پایا-شاپرک · (SHAPARAK)',
  tracking_code: 'کارمزد بانکی', created_by: 1, reconciled: false, approved: true,
  payment_source: 'bank', category_id: '10', bank_transaction_id: preBankId,
}));
store.Transactions.appendRow(rowOf('Transactions', {
  id: 50, date: '2026-12-06', school_id: '1', kind: 'expense', amount: 30000,
  description: 'کارمزد و خدمات بانکی خودکار - کارمزد وارده پایا-شاپرک · (SHAPARAK)',
  tracking_code: 'کارمزد بانکی', created_by: 1, reconciled: false, approved: true,
  source_id: 50, payment_source: 'bank', bank_transaction_id: '',
}));
const expCountBeforePre = store.Expenses.getLastRow() - 1;
const preRec = post({ action: 'bank_reconcile', token: senior });
assert.equal(preRec.success, true);
assert.equal(preRec.fees_registered, 0, 'Must NOT duplicate linked fee expense');
assert.equal(store.Expenses.getLastRow() - 1, expCountBeforePre);
const bankAfter = run("rows_('Bank')").find((r) => Number(r.obj.id) === preBankId).obj;
const txAfter = run("rows_('Transactions')").find((r) => Number(r.obj.id) === 50).obj;
const expAfter = run("rows_('Expenses')").find((r) => Number(r.obj.id) === 50).obj;
assert.equal(String(bankAfter.matched), 'true', 'Bank row must be matched');
assert.equal(String(bankAfter.matched_transaction_id), '50', 'Bank matched_transaction_id must point to Tx 50');
assert.equal(String(txAfter.reconciled), 'true', 'Transactions row must be reconciled');
assert.equal(String(txAfter.bank_transaction_id), String(preBankId), 'Transactions bank_transaction_id must be synced');
assert.equal(String(expAfter.reconciled), 'true', 'Expenses row must be reconciled');

// Regression test: duplicate Expenses sharing the same bank_transaction_id + uppercase 'TRUE' sheet booleans
const dupBankId = 199;
store.Bank.appendRow(rowOf('Bank', {
  id: dupBankId, date: '2026-12-07', school_id: '1', amount: 12000,
  description: 'کارمزد خدمات', tracking_code: '',
  bank_account: '010001', created_at: '2026-12-07', matched_transaction_id: '60', matched: 'TRUE', approved: 'TRUE',
}));
store.BankDetails.appendRow(rowOf('BankDetails', { bank_id: dupBankId, direction: 'withdrawal', fee_amount: 12000 }));
store.Expenses.appendRow(rowOf('Expenses', {
  id: 60, date: '2026-12-07', school_id: '1', category: 'کارمزد بانک', amount: 12000,
  description: 'کارمزد خودکار', tracking_code: 'کارمزد بانکی', created_by: 1, reconciled: 'TRUE', approved: 'TRUE',
  payment_source: 'bank', category_id: '10', bank_transaction_id: dupBankId,
}));
store.Transactions.appendRow(rowOf('Transactions', {
  id: 60, date: '2026-12-07', school_id: '1', kind: 'expense', amount: 12000,
  description: 'کارمزد خودکار', tracking_code: 'کارمزد بانکی', created_by: 1, reconciled: 'TRUE', approved: 'TRUE',
  source_id: 60, payment_source: 'bank', bank_transaction_id: dupBankId,
}));
store.Expenses.appendRow(rowOf('Expenses', {
  id: 61, date: '2026-12-07', school_id: '1', category: 'کارمزد بانک', amount: 12000,
  description: 'کارمزد تکراری', tracking_code: 'کارمزد بانکی', created_by: 1, reconciled: false, approved: true,
  payment_source: 'bank', category_id: '10', bank_transaction_id: dupBankId,
}));
store.Transactions.appendRow(rowOf('Transactions', {
  id: 61, date: '2026-12-07', school_id: '1', kind: 'expense', amount: 12000,
  description: 'کارمزد تکراری', tracking_code: 'کارمزد بانکی', created_by: 1, reconciled: false, approved: true,
  source_id: 61, payment_source: 'bank', bank_transaction_id: dupBankId,
}));
post({ action: 'bank_reconcile', token: senior });
const tx60After = run("findRow_('Transactions',60).obj");
const tx61After = run("findRow_('Transactions',61).obj");
const exp61After = run("findRow_('Expenses',61).obj");
assert.equal(String(tx60After.bank_transaction_id), String(dupBankId));
assert.equal(String(tx61After.bank_transaction_id || ''), '', 'Orphaned duplicate bank_transaction_id must be stripped from Transaction');
assert.equal(String(exp61After.bank_transaction_id || ''), '', 'Orphaned duplicate bank_transaction_id must be stripped from Expense');

// Regression test: bank_unmatch succeeds cleanly even if Bank row is missing and clears dangling links on Expenses/Transactions
store.Expenses.appendRow(rowOf('Expenses', {
  id: 62, date: '2026-12-07', school_id: '1', category: 'هزینه متفرقه', amount: 50000,
  description: 'تست قطع اتصال', tracking_code: '999888', created_by: 1, reconciled: true, approved: true,
  payment_source: 'bank', category_id: '1', bank_transaction_id: 9999,
}));
store.Transactions.appendRow(rowOf('Transactions', {
  id: 62, date: '2026-12-07', school_id: '1', kind: 'expense', amount: 50000,
  description: 'تست قطع اتصال', tracking_code: '999888', created_by: 1, reconciled: true, approved: true,
  source_id: 62, payment_source: 'bank', bank_transaction_id: 9999,
}));
const unmatchMissing = post({ action: 'bank_unmatch', token: senior, id: 9999 });
assert.equal(unmatchMissing.success, true);
assert.equal(String(run("findRow_('Transactions',62).obj.bank_transaction_id || ''")), '');
assert.equal(String(run("findRow_('Expenses',62).obj.bank_transaction_id || ''")), '');

// Regression test: GAS auto-registers withdrawal SHAPARAK fee (with terminal_number) + "برداشت کارمزد..."
// AND matches category-10 Expenses (whose description omits "کارمزد") across shared account legacy school_id & <=45d gap
store.BankAccounts.appendRow(rowOf('BankAccounts', { id: 2, name: 'حساب مشترک', bank_name: 'صادرات', account_number: '010099', school_id: 1, school_ids: '1,2', is_active: true }));
store.Bank.appendRow(rowOf('Bank', {
  id: 201, date: '2026-12-08', school_id: '0', amount: 30000,
  description: 'کارمزد وارده پایا-شاپرک · (SHAPARAK)', tracking_code: '',
  bank_account: '010001', created_at: '2026-12-08', matched_transaction_id: '', matched: false, approved: true,
}));
store.BankDetails.appendRow(rowOf('BankDetails', { bank_id: 201, direction: 'withdrawal', terminal_number: '123456' }));
store.Bank.appendRow(rowOf('Bank', {
  id: 202, date: '2026-12-08', school_id: '0', amount: 7200,
  description: 'برداشت کارمزد حواله پایا', tracking_code: '',
  bank_account: '010001', created_at: '2026-12-08', matched_transaction_id: '', matched: false, approved: true,
}));
store.BankDetails.appendRow(rowOf('BankDetails', { bank_id: 202, direction: 'withdrawal' }));

// Existing category-10 expense in School 2 (20 days earlier) with description omitting "کارمزد" vs Bank row carrying legacy school_id='1'
store.Bank.appendRow(rowOf('Bank', {
  id: 203, date: '2026-12-20', school_id: '1', amount: 45000,
  description: 'آبونمان خدمات پیامک', tracking_code: '',
  bank_account: '010099', created_at: '2026-12-20', matched_transaction_id: '', matched: false, approved: true,
}));
store.BankDetails.appendRow(rowOf('BankDetails', { bank_id: 203, direction: 'withdrawal', fee_amount: 45000 }));
store.Expenses.appendRow(rowOf('Expenses', {
  id: 63, date: '2026-11-30', school_id: '2', category: 'کارمزد بانک', amount: 45000,
  description: 'هزینه سرویس دوره', tracking_code: 'ندارد', created_by: 1, reconciled: false, approved: true,
  payment_source: 'bank', category_id: '10',
}));
store.Transactions.appendRow(rowOf('Transactions', {
  id: 63, date: '2026-11-30', school_id: '2', kind: 'expense', amount: 45000,
  description: 'هزینه سرویس دوره', tracking_code: 'ندارد', created_by: 1, reconciled: false, approved: true,
  source_id: 63, payment_source: 'bank',
}));

const expBeforeFeeReg = store.Expenses.getLastRow() - 1;
const recFeeV2Res = post({ action: 'bank_reconcile', token: senior });
assert.equal(recFeeV2Res.success, true);
assert.equal(recFeeV2Res.fees_registered, 2, 'Only the 2 genuinely new fees (201, 202) should auto-register; 203 matches existing Expense #63');
assert.equal(store.Expenses.getLastRow() - 1, expBeforeFeeReg + 2);
assert.equal(String(run("findRow_('Bank',201).obj.matched")), 'true');
assert.equal(String(run("findRow_('Bank',202).obj.matched")), 'true');
assert.equal(String(run("findRow_('Bank',203).obj.matched")), 'true');
assert.equal(String(run("findRow_('Transactions',63).obj.reconciled")), 'true');
assert.equal(String(run("findRow_('Expenses',63).obj.reconciled")), 'true');

// A card-to-card deposit on a shared central account can match a payment from any linked school.
store.Bank.appendRow(rowOf('Bank', {
  id: 204, date: '2026-12-21', school_id: '', amount: 25000000,
  description: 'انتقال کارت به کارت', tracking_code: '636060', bank_account: '010099',
  created_at: '2026-12-21', matched_transaction_id: '', matched: false, approved: true,
}));
store.BankDetails.appendRow(rowOf('BankDetails', {
  bank_id: 204, direction: 'deposit', reference_number: '734388849171',
}));
store.Transactions.appendRow(rowOf('Transactions', {
  id: 70, date: '2026-12-21', school_id: '2', kind: 'payment', amount: 25000000,
  description: 'پرداخت شهریه از کارت به کارت', tracking_code: '734388849171',
  created_by: 1, reconciled: false, approved: true, source_id: 70, payment_source: 'کارت به کارت',
}));
const sharedAccountReconcile = post({ action: 'bank_reconcile', token: senior });
assert.equal(sharedAccountReconcile.success, true);
assert.equal(String(run("findRow_('Bank',204).obj.matched")), 'true', 'Shared account deposit must match a transaction from linked school 2');
assert.equal(String(run("findRow_('Bank',204).obj.matched_transaction_id")), '70');
assert.equal(String(run("findRow_('Bank',204).obj.school_id")), '2', 'Matched bank row must inherit the actual transaction school, not the account primary school');
assert.equal(String(run("findRow_('Transactions',70).obj.reconciled")), 'true');

// Card-to-card regressions:
// 1) Legacy single-school default central account (school_ids empty, school_id='1') must match strong >=6-digit card-to-card from School 2
// 2) Duplicate imported Bank rows with same identity must not block unambiguous transaction match
// 3) Complex contribution with school_id='0' and labeled 5-digit trace / >45d delayed RRN
store.BankAccounts.appendRow(rowOf('BankAccounts', { id: 3, name: 'مرکزی پیش‌فرض', bank_name: 'صادرات', account_number: '010077', school_id: 1, school_ids: '', is_active: true }));
store.Bank.appendRow(rowOf('Bank', {
  id: 205, date: '2026-12-22', school_id: '0', amount: 31000000,
  description: 'واریز کارت به کارت · پیگیری: 083363', tracking_code: '', bank_account: '010077',
  created_at: '2026-12-22', matched_transaction_id: '', matched: false, approved: true,
}));
store.BankDetails.appendRow(rowOf('BankDetails', { bank_id: 205, direction: 'deposit', reference_number: '991100083363' }));
store.Transactions.appendRow(rowOf('Transactions', {
  id: 71, date: '2026-12-22', school_id: '2', kind: 'payment', amount: 31000000,
  description: 'شهریه مدرسه ۲', tracking_code: 'پیگیری: 991100083363',
  created_by: 1, reconciled: false, approved: true, source_id: 71, payment_source: 'کارت به کارت',
}));
// Duplicate copy of a different card-to-card deposit + complex_contribution school_id='0' + >45d delayed RRN
store.Bank.appendRow(rowOf('Bank', {
  id: 206, date: '2026-09-10', school_id: '0', amount: 18500000,
  description: 'کمک خیر کارت به کارت', tracking_code: '554433221100', bank_account: '010077',
  created_at: '2026-09-10', matched_transaction_id: '', matched: false, approved: true,
}));
store.Bank.appendRow(rowOf('Bank', {
  id: 207, date: '2026-09-10', school_id: '0', amount: 18500000,
  description: 'کمک خیر کارت به کارت', tracking_code: '554433221100', bank_account: '010077',
  created_at: '2026-09-10', matched_transaction_id: '', matched: false, approved: true,
}));
store.BankDetails.appendRow(rowOf('BankDetails', { bank_id: 206, direction: 'deposit' }));
store.BankDetails.appendRow(rowOf('BankDetails', { bank_id: 207, direction: 'deposit' }));
store.Transactions.appendRow(rowOf('Transactions', {
  id: 72, date: '2026-12-01', school_id: '0', kind: 'complex_contribution', amount: 18500000,
  description: 'کمک به کل مجموعه', tracking_code: '4433221100',
  created_by: 1, reconciled: false, approved: true, source_id: 0, payment_source: 'کارت به کارت',
}));
const cardToCardRes = post({ action: 'bank_reconcile', token: senior });
assert.equal(cardToCardRes.success, true);
assert.equal(String(run("findRow_('Bank',205).obj.matched")), 'true', 'Legacy default school_id=1 account must match School 2 strong card-to-card code');
assert.equal(String(run("findRow_('Bank',205).obj.matched_transaction_id")), '71');
assert.equal(String(run("findRow_('Transactions',71).obj.reconciled")), 'true');
assert.equal(String(run("findRow_('Transactions',72).obj.reconciled")), 'true', 'Unassigned complex_contribution (>45d gap) must reconcile even when duplicate Bank copy exists');

// Regression tests: deletion behavior for matched, unmatched-after-bank_unmatch, orphaned reconciled, and duplicate expenses
// 1) Genuinely live-matched Expense #63 MUST still fail expense_delete until bank_unmatch runs
assert.throws(
  () => run(`expenseDelete_({token: ${JSON.stringify(senior)}, id: 63})`),
  /تطبیق شده/,
  'Deleting a live bank-matched expense without unmatching first must throw',
);
const unmatch63 = post({ action: 'bank_unmatch', token: senior, id: 203 });
assert.equal(unmatch63.success, true);
const del63AfterUnmatch = post({ action: 'expense_delete', token: senior, id: 63 });
assert.equal(del63AfterUnmatch.success, true, 'Deleting expense AFTER bank_unmatch must succeed');

// 2) Expense with orphaned reconciled=TRUE and NO live matching Bank row must delete cleanly
store.Expenses.appendRow(rowOf('Expenses', {
  id: 764, date: '2026-12-08', school_id: '1', category: 'کارمزد بانک', amount: 15000,
  description: 'کارمزد با وضعیت معیوب', tracking_code: 'ORPH-1', created_by: 1,
  reconciled: 'TRUE', approved: true, payment_source: 'bank', category_id: '10', bank_transaction_id: 88888,
}));
store.Transactions.appendRow(rowOf('Transactions', {
  id: 764, date: '2026-12-08', school_id: '1', kind: 'expense', amount: 15000,
  description: 'کارمزد با وضعیت معیوب', tracking_code: 'ORPH-1', created_by: 1,
  reconciled: 'TRUE', approved: true, source_id: 764, payment_source: 'bank', bank_transaction_id: 88888,
}));
const delOrphan = post({ action: 'expense_delete', token: senior, id: 764 });
assert.equal(delOrphan.success, true, 'Orphaned reconciled expense without live Bank match must delete cleanly');

// 3) Duplicate expense sharing bank_transaction_id with a Bank row matched to ANOTHER expense deletes without unlinking the owner
store.Expenses.appendRow(rowOf('Expenses', {
  id: 765, date: '2026-12-07', school_id: '1', category: 'کارمزد بانک', amount: 12000,
  description: 'تکراری با پرچم اضافه', tracking_code: 'کارمزد بانکی', created_by: 1,
  reconciled: true, approved: true, payment_source: 'bank', category_id: '10', bank_transaction_id: dupBankId,
}));
store.Transactions.appendRow(rowOf('Transactions', {
  id: 765, date: '2026-12-07', school_id: '1', kind: 'expense', amount: 12000,
  description: 'تکراری با پرچم اضافه', tracking_code: 'کارمزد بانکی', created_by: 1,
  reconciled: true, approved: true, source_id: 765, payment_source: 'bank', bank_transaction_id: dupBankId,
}));
const delDup65 = post({ action: 'expense_delete', token: senior, id: 765 });
assert.equal(delDup65.success, true, 'Deleting duplicate sharing another tx bank_transaction_id must succeed');
assert.equal(String(run(`findRow_('Bank', ${dupBankId}).obj.matched`)).toLowerCase(), 'true', 'Primary matched Bank row must stay matched');

console.log('bank_fee_reconcile.test.cjs: ALL ASSERTIONS PASSED');

