/* Node-only unit & VM verification for reference-number bank reconciliation, Excel parsing, and fast sync. */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');
const assert = require('assert/strict');
const { execFileSync } = require('child_process');

process.env.NODE_PATH = path.join(process.cwd(), 'node_modules');
require('module').Module._initPaths();

// ---------------------------------------------------------------------------
// Part 1: Compile client TS utils (bankReconcile.ts & bankExcel.ts) to /tmp/tsc_test
// ---------------------------------------------------------------------------
const outDir = '/tmp/tsc_test_' + process.pid;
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
  buildTerminalRegistry,
  bankMatchesTxCode,
  extractBankCodes,
  codeOf,
  sameBankCode,
  buildReconciledBankLookup,
  getTransactionReconcileLock,
} = require(path.join(outDir, 'utils/bankReconcile.js'));
const { parseBankExcel } = require(path.join(outDir, 'utils/bankExcel.js'));

try {
  // Normalization checks
  assert.equal(codeOf('۱۲۳۴۵.۰'), '12345');
  assert.equal(codeOf('0083363'), '83363');
  assert.deepEqual(extractBankCodes('111222 / ۹۹۹۸۸۸۷۷۷۶۶۶'), ['111222999888777666', '111222', '999888777666']);
  assert.equal(sameBankCode('999888777666', '777666'), true);
  assert.equal(sameBankCode('999888777666', '666'), false);
  assert.equal(
    bankMatchesTxCode(
      { tracking_code: '4455', reference_number: '009876543210.0', pos_reference_code: 'HAV-77' },
      '۹۸۷۶۵۴۳۲۱۰',
    ),
    true,
  );
  assert.equal(
    bankMatchesTxCode(
      { tracking_code: '', reference_number: '', pos_reference_code: 'FSH-889911' },
      'FSH889911',
    ),
    true,
  );

  // Client autoMatchBankRows scenarios
  const registry = buildTerminalRegistry([], [{ id: 1, pos_terminal_number: '123456' }], []);
  const tx = (id, overrides = {}) => ({
    id,
    date: '2026-10-15',
    school_id: 1,
    kind: 'شهریه',
    amount: 5000000,
    description: 'test',
    tracking_code: '',
    reconciled: false,
    approved: true,
    review_status: 'approved',
    ...overrides,
  });
  const bank = (id, overrides = {}) => ({
    id,
    date: '2026-10-15',
    school_id: 0,
    amount: 5000000,
    description: 'بانکی',
    tracking_code: '',
    bank_account: '6037',
    reconciled: false,
    direction: 'deposit',
    ...overrides,
  });

  const clientMatches = autoMatchBankRows(
    [
      // 1) Manager typed reference_number with Persian digits & no tracking_code on bank
      bank(101, { tracking_code: '1001', reference_number: '009876543210.0' }),
      // 2) Manager typed 6-digit RRN suffix, 20 days apart (<= 45d wide window), direction unknown
      bank(102, { date: '2026-10-25', tracking_code: '2002', reference_number: '612345789012', direction: 'unknown', amount: 4200000 }),
      // 3) Compound voucher/pos_reference_code on withdrawal expense
      bank(103, { tracking_code: '', pos_reference_code: '5511 / 992200', direction: 'withdrawal', amount: 1800000 }),
      // 4) Ambiguous bank row with two matching txs on the same date -> should NOT auto-pick arbitrarily
      bank(104, { date: '2026-10-15', tracking_code: '333444', amount: 3000000 }),
    ],
    [
      tx(1, { tracking_code: '۹۸۷۶۵۴۳۲۱۰' }),
      tx(2, { date: '2026-10-05', tracking_code: '789012', amount: 4200000 }),
      tx(3, { kind: 'هزینه', tracking_code: '992200', amount: 1800000 }),
      tx(4, { date: '2026-10-15', tracking_code: '333444', amount: 3000000 }),
      tx(5, { date: '2026-10-15', tracking_code: '333444', amount: 3000000 }),
    ],
    [],
    { registry, cards: [], account: null },
  );

  assert.deepEqual(
    clientMatches.map((m) => [m.bankId, m.txId]),
    [[101, 1], [103, 3], [102, 2]],
  );

  // Card-to-card regressions:
  // a) 6-digit trace embedded inside 12-digit RRN + 5-digit suffix match
  assert.equal(sameBankCode('777666', '117776662233'), true);
  assert.equal(sameBankCode('83363', '991100183363'), true);
  // b) Inter-bank card-to-card where sender receipt code != receiving bank statement code (Tier 3b 1-to-1 ±1..3d)
  // c) Shared legacy account (no explicit school_ids) allows unique card-to-card from School 2
  // d) Ambiguous duplicate card-to-card amount within guard window MUST stay unmatched
  const legacyCentralAcc = { id: 1, name: 'صادرات مرکزی', bank_name: 'صادرات', account_number: '6037', school_id: 1, active: true };
  const c2cClientMatches = autoMatchBankRows(
    [
      bank(301, { date: '2026-11-10', tracking_code: '112233', amount: 14750000, description: 'انتقال کارت به کارت' }),
      bank(302, { date: '2026-11-12', tracking_code: '', reference_number: '115544332299', amount: 22300000, description: 'واریز شتابی' }),
      bank(303, { date: '2026-11-15', tracking_code: '900001', amount: 10000000, description: 'انتقال کارت به کارت' }),
    ],
    [
      tx(31, { date: '2026-11-09', school_id: 2, tracking_code: '884411', amount: 14750000, payment_source: 'کارت به کارت', payment_method: 'کارت به کارت' }),
      tx(32, { date: '2026-11-12', school_id: 2, tracking_code: '554433', amount: 22300000, payment_source: 'کارت به کارت', payment_method: 'کارت به کارت' }),
      tx(33, { date: '2026-11-15', school_id: 1, tracking_code: '100001', amount: 10000000, payment_source: 'کارت به کارت', payment_method: 'کارت به کارت' }),
      tx(34, { date: '2026-11-16', school_id: 2, tracking_code: '100002', amount: 10000000, payment_source: 'کارت به کارت', payment_method: 'کارت به کارت' }),
    ],
    [],
    { registry, cards: [], account: legacyCentralAcc },
  );
  assert.deepEqual(
    c2cClientMatches.map((m) => [m.bankId, m.txId]),
    [[302, 32], [301, 31]],
    'Client autoMatchBankRows must match 6-digit-in-12-RRN, 1-to-1 card-to-card across ±1..3d, and skip ambiguous equal amounts',
  );

  // Explicit allow-listed account ([1]) must NOT use Tier 3b to match School 2
  const explicitAcc1 = { id: 2, name: 'اختصاصی ۱', bank_name: 'صادرات', account_number: '6038', school_id: 1, school_ids: [1], active: true };
  assert.equal(
    autoMatchBankRows(
      [bank(304, { date: '2026-11-18', bank_account: '6038', amount: 9150000, tracking_code: '' })],
      [tx(35, { date: '2026-11-18', school_id: 2, amount: 9150000, payment_method: 'کارت به کارت', tracking_code: '' })],
      [],
      { registry, cards: [], account: explicitAcc1 },
    ).length,
    0,
    'Explicit single-school account must remain isolated from School 2 card-to-card rows',
  );

  // Ali Yazdani scenario: 21-digit composite mobile-bank code, description-embedded trace (card excluded), Jalali vs ISO dates
  assert.equal(sameBankCode('687524', '140509120603276875242'), true);
  assert.equal(sameBankCode('060327687524', '140509120603276875242'), true);
  assert.equal(
    bankMatchesTxCode(
      { tracking_code: '', description: 'انتقال کارت به کارت 6037998123456789 پیگیری 774455', source_card_number: '6037998123456789' },
      '774455',
    ),
    true,
  );
  assert.equal(
    bankMatchesTxCode(
      { tracking_code: '', description: 'انتقال کارت 6037998123456789 به حساب', source_card_number: '6037998123456789' },
      '6037998123456789',
    ),
    false,
  );
  const yazdaniMatches = autoMatchBankRows(
    [
      bank(201, { date: '2026-12-03', tracking_code: '', description: 'انتقال کارت · پیگیری ۶۸۷۵۲۴', amount: 40000000 }),
      bank(202, { date: '2026-12-04', tracking_code: '', terminal_number: '123456', direction: 'pos_sale', amount: 15000000 }),
    ],
    [
      tx(21, { date: '1405/09/12', tracking_code: '140509120603276875242', amount: 40000000, payment_source: 'کارت به کارت' }),
      tx(22, { date: '2026-12-04', tracking_code: 'ندارد', amount: 15000000, payment_source: 'کارت خوان' }),
    ],
    [],
    { registry, cards: [], account: null },
  );
  assert.deepEqual(
    yazdaniMatches.map((m) => [m.bankId, m.txId]),
    [[201, 21], [202, 22]],
  );

  // Personal-pocket / non-bank expenses MUST be excluded from bank reconciliation; manager settlements (تسویه_مدیر) MUST match
  const { isBankEligibleTransaction, txSchoolIds } = require(path.join(outDir, 'utils/bankReconcile.js'));
  for (const src of ['own', 'own_settled', 'personal', 'حساب شخصی', 'از حساب خودم', 'از حساب مدیر', 'نقدی', 'پول نقد', 'تخفیف / بورسیه']) {
    assert.equal(
      isBankEligibleTransaction(tx(900, { kind: 'هزینه', payment_source: src }), []),
      false,
      `Source "${src}" must NOT be bank-eligible`,
    );
  }
  const settlementTx = tx(901, {
    kind: 'تسویه_مدیر',
    school_id: 1,
    linked_account_name: '1,2',
    payment_source: 'bank',
    tracking_code: 'SET-7788',
    amount: 9500000,
    date: '2026-12-05',
  });
  assert.equal(isBankEligibleTransaction(settlementTx, []), true);
  assert.deepEqual(txSchoolIds(settlementTx), [1, 2]);
  const personalBlockedTx = tx(902, {
    kind: 'هزینه',
    school_id: 2,
    payment_source: 'own',
    tracking_code: 'OWN-5566',
    amount: 1200000,
    date: '2026-12-05',
  });
  const claimMatches = autoMatchBankRows(
    [
      bank(210, { date: '2026-12-05', school_id: 2, direction: 'withdrawal', tracking_code: 'OWN-5566', amount: 1200000 }),
      bank(211, { date: '2026-12-05', school_id: 2, direction: 'withdrawal', tracking_code: 'SET-7788', amount: 9500000 }),
    ],
    [personalBlockedTx, settlementTx],
    [],
    { registry, cards: [], account: null },
  );
  assert.deepEqual(
    claimMatches.map((m) => [m.bankId, m.txId]),
    [[211, 901]],
    'Personal-pocket expenses must be ignored while multi-school manager settlements match',
  );

  // Reconcile lock lookup checks across direct flag, reverse bank matched_transaction_id, and bank_transaction_id
  const lockLookup = buildReconciledBankLookup([
    bank(501, { reconciled: true, matched_transaction_id: 100501 }),
    bank(502, { reconciled: true, matched_transaction_id: undefined }),
    bank(503, { reconciled: false, matched_transaction_id: 100503 }),
  ]);
  assert.deepEqual(
    (() => {
      const r = getTransactionReconcileLock(tx(100501, { reconciled: false, bank_transaction_id: undefined }), lockLookup);
      return { effectivelyReconciled: r.effectivelyReconciled, linkedBankId: r.linkedBankId };
    })(),
    { effectivelyReconciled: true, linkedBankId: 501 },
    'Reverse matched_transaction_id on reconciled bank row must lock the expense even if tx.reconciled is false',
  );
  assert.deepEqual(
    (() => {
      const r = getTransactionReconcileLock(tx(100502, { reconciled: false, bank_transaction_id: 502 }), lockLookup);
      return { effectivelyReconciled: r.effectivelyReconciled, linkedBankId: r.linkedBankId };
    })(),
    { effectivelyReconciled: true, linkedBankId: 502 },
    'Direct bank_transaction_id to reconciled bank row must lock the transaction',
  );
  assert.deepEqual(
    (() => {
      const r = getTransactionReconcileLock(tx(100503, { reconciled: false, bank_transaction_id: 503 }), lockLookup);
      return { effectivelyReconciled: r.effectivelyReconciled, linkedBankId: r.linkedBankId };
    })(),
    { effectivelyReconciled: false, linkedBankId: 0 },
    'Unreconciled bank row must not treat transaction as bank-locked',
  );

  // Client Excel parsing: generic Excel with reference & voucher & .0 suffixes
  const makeXlsxBuffer = (aoa) => {
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    XLSX.utils.book_append_sheet(wb, ws, 'Sheet1');
    return XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
  };
  const account = { id: 1, name: 'صادرات', bank_name: 'صادرات', account_number: '0109988776601', active: true };

  const genericBuf = makeXlsxBuffer([
    ['تاریخ', 'شرح', 'واریز', 'برداشت', 'شماره پیگیری', 'کد مرجع', 'شماره حواله'],
    ['1405/07/23', 'حواله پایا', 2500000, 0, '112233.0', '998877665544.0', 'HAV-441.0'],
  ]);
  const parsedGeneric = parseBankExcel(genericBuf, 'statement', account);
  assert.equal(parsedGeneric.format, 'generic');
  assert.equal(parsedGeneric.rows.length, 1);
  assert.equal(parsedGeneric.rows[0].tracking_code, '112233');
  assert.equal(parsedGeneric.rows[0].reference_number, '998877665544');
  assert.equal(parsedGeneric.rows[0].pos_reference_code, 'HAV-441');

  const saderatBuf = makeXlsxBuffer([
    ['ردیف', 'تاریخ', 'شرح تراکنش', 'برداشت', 'واریز', 'مانده', 'شماره پیگیری', 'شماره مرجع/قرارداد', 'فیش / حواله'],
    ['1', '1405/07/23', 'انتقال پایا', 0, 5000000, 15000000, '550011.0', '008877665544', '900123'],
  ]);
  const parsedSaderat = parseBankExcel(saderatBuf, 'statement', account);
  assert.equal(parsedSaderat.format, 'saderat_statement');
  assert.equal(parsedSaderat.rows[0].tracking_code, '550011');
  assert.equal(parsedSaderat.rows[0].reference_number, '008877665544');
  assert.equal(parsedSaderat.rows[0].pos_reference_code, '900123');

  // Saderat statement lacking 'ردیف' column and using hyphen/space header punctuation must still parse codes
  const saderatNoRowNoBuf = makeXlsxBuffer([
    ['تاریخ', 'شرح تراکنش', 'برداشت', 'واریز', 'مانده', 'کد رهگیری', 'شماره مرجع - قرارداد', 'فیش - حواله'],
    ['1405/07/24', 'انتقال کارت به کارت', 0, 7250000, 22250000, '334455', '991122334455', '881122'],
  ]);
  const parsedNoRowNo = parseBankExcel(saderatNoRowNoBuf, 'statement', account);
  assert.equal(parsedNoRowNo.format, 'saderat_statement');
  assert.equal(parsedNoRowNo.rows.length, 1);
  assert.equal(parsedNoRowNo.rows[0].tracking_code, '334455');
  assert.equal(parsedNoRowNo.rows[0].reference_number, '991122334455');
  assert.equal(parsedNoRowNo.rows[0].pos_reference_code, '881122');

  const posBuf = makeXlsxBuffer([
    ['ردیف', 'تاریخ تراکنش', 'شماره پایانه', 'مبلغ', 'کارمزد', 'شماره پیگیری', 'شماره ارجاع'],
    ['1', '1405/07/23', '123456', 3200000, 0, '441122.0', '009911223344.0'],
  ]);
  const parsedPos = parseBankExcel(posBuf, 'pos', account);
  assert.equal(parsedPos.format, 'pos_shaparak');
  assert.equal(parsedPos.rows[0].tracking_code, '441122');
  assert.equal(parsedPos.rows[0].reference_number, '009911223344');

  // Preserve formatted cell.w text (leading zeros via number format z) & >15-digit string codes & scientific notation
  const dispWb = XLSX.utils.book_new();
  const dispWs = XLSX.utils.aoa_to_sheet([
    ['تاریخ', 'شرح', 'واریز', 'برداشت', 'شماره پیگیری', 'کد مرجع', 'شماره حواله'],
    ['1405/09/12', 'کارت به کارت', 40000000, 0, '140509120603276875242', 9876543210, '1.40509e+15'],
  ]);
  dispWs['F2'].z = '000000000000';
  XLSX.utils.book_append_sheet(dispWb, dispWs, 'Sheet1');
  const dispBuf = XLSX.write(dispWb, { type: 'array', bookType: 'xlsx' });
  const parsedDisp = parseBankExcel(dispBuf, 'statement', account);
  assert.equal(parsedDisp.rows[0].tracking_code, '140509120603276875242');
  assert.equal(parsedDisp.rows[0].reference_number, '009876543210');
  assert.equal(parsedDisp.rows[0].pos_reference_code, '1405090000000000');
} finally {
  fs.rmSync(outDir, { recursive: true, force: true });
}

// ---------------------------------------------------------------------------
// Part 2: Apps Script VM tests for bankReconcile_, bankMatch_, bankReview_, bankUpload_, bank_, syncPayload_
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
store.Managers.appendRow([2, 'Manager', 'manager', run("sha256_('manager-password')"), '1', 'manager', true, '']);
store.Schools.appendRow([1, 'School 1', 'S1', true, '']);
store.Students.appendRow([1, 'Student 1', 'اول', '09120000000', '0012345678', '1', '67', '3', '0012345678', true, '']);

const senior = run("login_({username:'admin',password:'test-password-long'})").token;
const post = (b) => JSON.parse(vm.runInContext('doPost(input)', Object.assign(context, { input: { postData: { contents: JSON.stringify(b) } } })));

// Upload rows: one has ONLY reference_number (no tracking_code), one has ONLY pos_reference_code, one has both tracking & ref
const upRes = post({
  action: 'bank_upload',
  token: senior,
  rows: [
    { date: '2026-10-15', amount: 5000000, tracking_code: '', reference_number: '009876543210.0', direction: 'deposit', bank_account: '6037', description: 'حواله بانکی' },
    { date: '2026-10-25', amount: 4200000, tracking_code: '2002', reference_number: '612345789012', direction: 'unknown', bank_account: '6037', description: 'واریزی' },
    { date: '2026-10-16', amount: 1800000, tracking_code: '', pos_reference_code: '5511 / 992200', direction: 'withdrawal', bank_account: '6037', description: 'برداشت هزینه' },
    { date: '2026-10-17', amount: 2600000, tracking_code: '440011', reference_number: '777111222333', pos_reference_code: 'HAV-909', direction: 'deposit', bank_account: '6037', description: 'واریزی شهریه' },
  ],
});
assert.equal(upRes.success, true);
assert.equal(upRes.count, 4, 'bankUpload_ must accept rows that only carry reference_number or pos_reference_code');

// Create matching app transactions using reference/voucher codes & Persian digits & 6-digit RRN suffix & 20-day gap
store.Transactions.appendRow(rowOf('Transactions', {
  id: 1, date: '2026-10-15', school_id: '1', kind: 'payment', amount: 5000000,
  tracking_code: '۹۸۷۶۵۴۳۲۱۰', created_by: 2, reconciled: false, approved: true, source_id: 301, payment_source: 'کارت به کارت',
}));
store.Transactions.appendRow(rowOf('Transactions', {
  id: 2, date: '2026-10-05', school_id: '1', kind: 'payment', amount: 4200000,
  tracking_code: '789012', created_by: 2, reconciled: false, approved: true, source_id: 302, payment_source: 'کارت به کارت',
}));
store.Transactions.appendRow(rowOf('Transactions', {
  id: 3, date: '2026-10-16', school_id: '1', kind: 'expense', amount: 1800000,
  tracking_code: '992200', created_by: 2, reconciled: false, approved: true, source_id: 401, payment_source: '',
}));
// Transaction 4 intentionally waits for manual bankReview_ / bankMatch_ using pos_reference_code
store.Transactions.appendRow(rowOf('Transactions', {
  id: 4, date: '2026-10-17', school_id: '1', kind: 'payment', amount: 2600000,
  tracking_code: 'HAV-909', created_by: 2, reconciled: false, approved: true, source_id: 304, payment_source: 'کارت به کارت',
}));

// Check bankReview_ sees #4 via pos_reference_code even though Bank row #4 has empty school_id
const revBefore = post({ action: 'bank_review', token: senior });
assert.equal(revBefore.success, true);
const rev4 = revBefore.data.find((x) => String(x.id) === '4');
assert.equal(Boolean(rev4 && rev4.bank_found), true, 'bankReview_ should suggest bank row via pos_reference_code');
assert.equal(String(rev4.bank_id), '4');

// Reset #4 tracking briefly? Actually let bankReconcile_ match 1..3 first while #4 temporarily has non-matching code, then restore #4 and test bankMatch_ with reference_number only
const recRes = post({ action: 'bank_reconcile', token: senior });
assert.equal(recRes.success, true);
assert.equal(recRes.matched, 4, 'bankReconcile_ must match reference_number, 6-digit RRN <=45d, compound pos_reference_code, and HAV code');

// Verify Bank sheet rows now have matched=true and school_id='1'
const bankRes = post({ action: 'bank', token: senior });
assert.equal(bankRes.success, true);
assert.equal(bankRes.data.length, 4);
assert.equal(bankRes.data[0].matched_app_transaction_id, 301);
assert.equal(bankRes.data[2].matched_app_transaction_id, 100401);
assert.equal(bankRes.data[3].matched_app_transaction_id, 304);

// Test manual bankMatch_ triggered ONLY by reference_number (no tracking_code, no bank id)
store.Bank.appendRow(rowOf('Bank', {
  id: 5, date: '2026-10-18', school_id: '', amount: 7100000, description: 'پایا',
  tracking_code: '9001', bank_account: '6037', created_at: '2026-10-18 10:00:00', matched_transaction_id: '', matched: false, approved: false,
}));
store.BankDetails.appendRow(rowOf('BankDetails', { bank_id: 5, reference_number: 'RRN5544332211', direction: 'deposit' }));
store.Transactions.appendRow(rowOf('Transactions', {
  id: 5, date: '2026-10-18', school_id: '1', kind: 'payment', amount: 7100000,
  tracking_code: '5544332211', created_by: 2, reconciled: false, approved: true, source_id: 305, payment_source: 'کارت به کارت',
}));

const matchByRefRes = post({
  action: 'bank_match',
  token: senior,
  reference_number: '5544332211',
  amount: 7100000,
  date: '2026-10-18',
  school_id: '1',
  source_type: 'payment',
  source_id: 305,
});
assert.equal(matchByRefRes.success, true, 'bankMatch_ must resolve by reference_number even when tracking_code is omitted');

// Test syncPayload_ includes activityLogs for senior and bankTransactions with matched_app_transaction_id
store.ActivityLogs.appendRow(rowOf('ActivityLogs', { id: 1, date: '2026-10-18 11:00:00', user_id: 1, user_name: 'Senior', role: 'senior', action: 'login', description: 'ok' }));
const syncRes = post({ action: 'sync', token: senior });
assert.equal(syncRes.success, true);
assert.ok(Array.isArray(syncRes.activityLogs) && syncRes.activityLogs.some((x) => x.description === 'ok'), 'syncPayload_ must include activityLogs for senior');
assert.equal(syncRes.bankTransactions.find((x) => Number(x.id) === 5).matched_app_transaction_id, 305);

// Regression test: 21-digit composite student card-to-card payment in School 2 + Jalali date + description-embedded trace + Tier 3 POS
store.Schools.appendRow([2, 'مهدالرضا', 'S2', true, '']);
store.BankAccounts.appendRow(rowOf('BankAccounts', { id: 10, name: 'حساب مشترک مرکزی', bank_name: 'صادرات', account_number: '6037', school_id: 0, is_active: true }));
run("sheet_('Settings').appendRow(['pos_terminal_2','998877'])");

// Bank row 6 has legacy school_id='1' on shared account, ISO date '2026-12-03', description trace '687524'
store.Bank.appendRow(rowOf('Bank', {
  id: 6, date: '2026-12-03', school_id: '1', amount: 40000000,
  description: 'کارت به کارت واریزی پیگیری 687524', tracking_code: '',
  bank_account: '6037', created_at: '2026-12-03 10:00:00', matched_transaction_id: '', matched: false, approved: false,
}));
store.BankDetails.appendRow(rowOf('BankDetails', { bank_id: 6, direction: 'deposit' }));
store.Transactions.appendRow(rowOf('Transactions', {
  id: 6, date: '1405/09/12', school_id: '2', kind: 'payment', amount: 40000000,
  tracking_code: '140509120603276875242', created_by: 2, reconciled: false, approved: true, source_id: 306, payment_source: 'کارت به کارت',
}));

// Bank row 7 has registered POS terminal 998877 (School 2), tx has no matching tracking code -> Tier 3 POS
store.Bank.appendRow(rowOf('Bank', {
  id: 7, date: '2026-12-04', school_id: '', amount: 18500000,
  description: 'تسویه پایانه فروش', tracking_code: 'POS-888',
  bank_account: '6037', created_at: '2026-12-04 10:00:00', matched_transaction_id: '', matched: false, approved: false,
}));
store.BankDetails.appendRow(rowOf('BankDetails', { bank_id: 7, direction: 'pos_sale', terminal_number: '998877' }));
store.Transactions.appendRow(rowOf('Transactions', {
  id: 7, date: '1405/09/13', school_id: '2', kind: 'payment', amount: 18500000,
  tracking_code: 'POS-TX', created_by: 2, reconciled: false, approved: true, source_id: 307, payment_source: 'کارت خوان',
}));

const recStudentRes = post({ action: 'bank_reconcile', token: senior });
assert.equal(recStudentRes.success, true);
const b6After = run("findRow_('Bank',6).obj");
const tx6After = run("findRow_('Transactions',6).obj");
const b7After = run("findRow_('Bank',7).obj");
const tx7After = run("findRow_('Transactions',7).obj");
assert.equal(String(b6After.matched), 'true', 'Student composite card-to-card must match across shared legacy bank tag & Jalali date');
assert.equal(String(tx6After.reconciled), 'true');
assert.equal(String(b7After.matched), 'true', 'Student POS payment must reconcile via Tier 3 registered terminal');
assert.equal(String(tx7After.reconciled), 'true');

// Regression tests:
// 1) Personal-pocket expenses ('own', 'own_settled', 'حساب شخصی') MUST NOT reconcile with bank rows & dirty flags are stripped
// 2) Manager settlement (claimSettle_ + pre-existing ClaimSettlements backfill) enters bank reconciliation as 'claim_settlement'
store.Expenses.appendRow(rowOf('Expenses', {
  id: 801, date: '2026-12-05', school_id: '2', category: 'لوازم مصرفی', amount: 1200000,
  description: 'خرید با پول شخصی مدیر', tracking_code: 'OWN-7711', created_by: 2,
  reconciled: true, approved: true, payment_source: 'own', bank_transaction_id: '',
}));
store.Transactions.appendRow(rowOf('Transactions', {
  id: 801, date: '2026-12-05', school_id: '2', kind: 'expense', amount: 1200000,
  description: 'خرید با پول شخصی مدیر', tracking_code: 'OWN-7711', created_by: 2,
  reconciled: true, approved: true, source_id: 801, payment_source: 'own', bank_transaction_id: '',
}));
store.Bank.appendRow(rowOf('Bank', {
  id: 8, date: '2026-12-05', school_id: '2', amount: 1200000,
  description: 'برداشت پایا', tracking_code: 'OWN-7711',
  bank_account: '6037', created_at: '2026-12-05 10:00:00', matched_transaction_id: '', matched: false, approved: true,
}));
store.BankDetails.appendRow(rowOf('BankDetails', { bank_id: 8, direction: 'withdrawal' }));

// Manager settles Expense 801 (+ an additional expense 802 in school 1) via claimSettle_ -> creates claim_settlement ledger row
store.Expenses.appendRow(rowOf('Expenses', {
  id: 802, date: '2026-12-05', school_id: '1', category: 'پذیرایی', amount: 800000,
  description: 'خرید شخصی مدرسه ۱', tracking_code: 'OWN-7712', created_by: 2,
  reconciled: false, approved: true, payment_source: 'own', bank_transaction_id: '',
}));
store.Transactions.appendRow(rowOf('Transactions', {
  id: 802, date: '2026-12-05', school_id: '1', kind: 'expense', amount: 800000,
  description: 'خرید شخصی مدرسه ۱', tracking_code: 'OWN-7712', created_by: 2,
  reconciled: false, approved: true, source_id: 802, payment_source: 'own', bank_transaction_id: '',
}));
const settleRes = post({
  action: 'claim_settle',
  token: senior,
  manager_id: 2,
  manager_name: 'Manager',
  amount: 2000000,
  date: '2026-12-06',
  tracking_code: 'SET-889900',
  expense_ids: [801, 802],
  description: 'تسویه حساب مدیر',
});
assert.equal(settleRes.success, true);
assert.ok(Number(settleRes.transaction_id) > 0, 'claimSettle_ must create and return ledger transaction_id');
const claimTxCreated = run(`findRow_('Transactions', ${Number(settleRes.transaction_id)}).obj`);
assert.equal(claimTxCreated.kind, 'claim_settlement');
assert.equal(claimTxCreated.payment_source, 'bank');
assert.equal(String(claimTxCreated.linked_account_name), '1,2');
assert.equal(String(claimTxCreated.reconciled), 'false');

// Bank withdrawal for the settlement (tagged school_id='2', matching multi-school '1,2')
store.Bank.appendRow(rowOf('Bank', {
  id: 9, date: '2026-12-06', school_id: '2', amount: 2000000,
  description: 'انتقال پایا تسویه مدیر', tracking_code: 'SET-889900',
  bank_account: '6037', created_at: '2026-12-06 10:00:00', matched_transaction_id: '', matched: false, approved: true,
}));
store.BankDetails.appendRow(rowOf('BankDetails', { bank_id: 9, direction: 'withdrawal' }));

// Historical ClaimSettlement row without ledger row -> backfilled by bank_reconcile & available for manual bank_match
store.ClaimSettlements.appendRow(rowOf('ClaimSettlements', {
  id: 99, date: '2026-12-07', school_id: '1', manager_id: 2, manager_name: 'Manager',
  amount: 3500000, tracking_code: 'SET-HIST', expense_ids: '[]', settled_by: 1,
  settled_at: '2026-12-07 09:00:00', description: 'تسویه قدیمی',
}));
store.Bank.appendRow(rowOf('Bank', {
  id: 10, date: '2026-12-07', school_id: '1', amount: 3500000,
  description: 'حواله تسویه', tracking_code: 'BANK-ONLY-CODE',
  bank_account: '6037', created_at: '2026-12-07 10:00:00', matched_transaction_id: '', matched: false, approved: true,
}));
store.BankDetails.appendRow(rowOf('BankDetails', { bank_id: 10, direction: 'withdrawal' }));

const recClaimRes = post({ action: 'bank_reconcile', token: senior });
assert.equal(recClaimRes.success, true);

// Expense 801 / 802 (own_settled) must NEVER match Bank #8 and dirty reconciled flag is cleared
assert.equal(String(run("findRow_('Bank',8).obj.matched")), 'false', 'Bank row must NOT match personal-pocket expense');
assert.equal(String(run("findRow_('Transactions',801).obj.reconciled")), 'false', 'Dirty reconciled flag on own expense must be cleared');
assert.equal(String(run("findRow_('Expenses',801).obj.reconciled")), 'false');

// Settlement #settleRes.transaction_id MUST reconcile with Bank #9 across multi-school '1,2'
assert.equal(String(run("findRow_('Bank',9).obj.matched")), 'true', 'Manager settlement must reconcile with Bank withdrawal');
assert.equal(String(run(`findRow_('Transactions', ${Number(settleRes.transaction_id)}).obj.reconciled`)), 'true');

// Historical settlement #99 must have backfilled claim_settlement ledger row & support manual bank_match + bank_unmatch
const histTx = run("rows_('Transactions')").find((r) => String(r.obj.kind) === 'claim_settlement' && String(r.obj.source_id) === '99');
assert.ok(histTx, 'ensureClaimSettlementLedgerRows_ must backfill historical ClaimSettlements row');
const matchHist = post({
  action: 'bank_match',
  token: senior,
  id: 10,
  transaction_id: histTx.obj.id,
  source_type: 'ledger',
});
assert.equal(matchHist.success, true, 'Manual bank_match on ledger claim_settlement must succeed');
assert.equal(String(run("findRow_('Bank',10).obj.matched")), 'true');
assert.equal(String(run(`findRow_('Transactions', ${histTx.obj.id}).obj.reconciled`)), 'true');

const unmatchHist = post({ action: 'bank_unmatch', token: senior, id: 10 });
assert.equal(unmatchHist.success, true);
assert.equal(String(run("findRow_('Bank',10).obj.matched")), 'false');
assert.equal(String(run(`findRow_('Transactions', ${histTx.obj.id}).obj.reconciled`)), 'false');

// Tier 3b Apps Script VM test: inter-bank card-to-card with mismatched sender vs receiver trace + 6-in-12 RRN
store.Bank.appendRow(rowOf('Bank', {
  id: 11, date: '2026-12-10', school_id: '', amount: 14750000,
  description: 'انتقال کارت به کارت', tracking_code: '112233',
  bank_account: '6037', created_at: '2026-12-10 10:00:00', matched_transaction_id: '', matched: false, approved: true,
}));
store.BankDetails.appendRow(rowOf('BankDetails', { bank_id: 11, direction: 'deposit' }));
store.Transactions.appendRow(rowOf('Transactions', {
  id: 950, date: '1405/09/18', school_id: '2', kind: 'payment', amount: 14750000,
  description: 'شهریه کارت به کارت بین بانکی', tracking_code: '884411',
  created_by: 2, reconciled: false, approved: true, source_id: 950, payment_source: 'کارت به کارت',
}));

store.Bank.appendRow(rowOf('Bank', {
  id: 12, date: '2026-12-12', school_id: '', amount: 22300000,
  description: 'واریز شتابی', tracking_code: '',
  bank_account: '6037', created_at: '2026-12-12 10:00:00', matched_transaction_id: '', matched: false, approved: true,
}));
store.BankDetails.appendRow(rowOf('BankDetails', { bank_id: 12, direction: 'deposit', reference_number: '115544332299' }));
store.Transactions.appendRow(rowOf('Transactions', {
  id: 951, date: '2026-12-12', school_id: '2', kind: 'payment', amount: 22300000,
  description: 'شهریه با کد ۶ رقمی داخل ۱۲ رقمی', tracking_code: '554433',
  created_by: 2, reconciled: false, approved: true, source_id: 951, payment_source: 'کارت به کارت',
}));

// Ambiguous card-to-card (two txs of 10,000,000 within guard window) must NOT auto-match
store.Bank.appendRow(rowOf('Bank', {
  id: 13, date: '2026-12-15', school_id: '', amount: 10000000,
  description: 'انتقال کارت به کارت', tracking_code: '900001',
  bank_account: '6037', created_at: '2026-12-15 10:00:00', matched_transaction_id: '', matched: false, approved: true,
}));
store.BankDetails.appendRow(rowOf('BankDetails', { bank_id: 13, direction: 'deposit' }));
store.Transactions.appendRow(rowOf('Transactions', {
  id: 952, date: '2026-12-15', school_id: '1', kind: 'payment', amount: 10000000,
  tracking_code: '100001', created_by: 2, reconciled: false, approved: true, source_id: 952, payment_source: 'کارت به کارت',
}));
store.Transactions.appendRow(rowOf('Transactions', {
  id: 953, date: '2026-12-16', school_id: '2', kind: 'payment', amount: 10000000,
  tracking_code: '100002', created_by: 2, reconciled: false, approved: true, source_id: 953, payment_source: 'کارت به کارت',
}));

const recC2cRes = post({ action: 'bank_reconcile', token: senior });
assert.equal(recC2cRes.success, true);
assert.equal(String(run("findRow_('Bank',11).obj.matched")), 'true', 'GAS Tier 3b must match unique 1-to-1 card-to-card with mismatched sender/receiver codes');
assert.equal(String(run("findRow_('Transactions',950).obj.reconciled")), 'true');
assert.equal(String(run("findRow_('Bank',12).obj.matched")), 'true', 'GAS must match 6-digit trace inside 12-digit RRN');
assert.equal(String(run("findRow_('Transactions',951).obj.reconciled")), 'true');
assert.equal(String(run("findRow_('Bank',13).obj.matched")), 'false', 'GAS Tier 3b must NOT match ambiguous equal-amount deposits');

console.log('reconcile_sync_fixes.test.cjs: ALL ASSERTIONS PASSED');
