const assert = require('node:assert/strict');
const path = require('node:path');
const esbuild = require('esbuild');

const root = path.join(__dirname, '..');
const built = esbuild.buildSync({
  entryPoints: [path.join(root, 'src/services/googleSheets.ts')],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  write: false,
});
const loadedModule = { exports: {} };
new Function('module', 'exports', 'require', built.outputFiles[0].text)(loadedModule, loadedModule.exports, require);
const { loadDataFromAppsScript, parseSheetAmount } = loadedModule.exports;

assert.equal(parseSheetAmount('۱۲۳٬۴۵۶'), 123456);
assert.equal(parseSheetAmount('١٢٣،٤٥٦'), 123456);
assert.equal(parseSheetAmount('1,234,567'), 1234567);
assert.equal(parseSheetAmount(''), 0);

(async () => {
  global.localStorage = {
    getItem(key) {
      if (key === 'school_finance_auth_token') return 'mock-token';
      if (key === 'school_finance_current_user') return JSON.stringify({ role: 'senior' });
      return null;
    },
    setItem() {},
    removeItem() {},
  };
  global.fetch = async () => ({
    ok: true,
    status: 200,
    json: async () => ({
      success: true,
      students: [{ id: 1, name: 'دانش‌آموز', school_id: 1 }],
      schools: [{ id: 1, name: 'مدرسه' }],
      tuition: [{ id: 10, type: 'debt', amount: '۱۲۳٬۴۵۶', student_id: 1, school_id: 1 }],
      expenses: [{ id: 20, amount: '١٢٣،٤٥٦', school_id: 1, description: 'هزینه' }],
      transactions: [{ id: 30, kind: 'cash_receipt', amount: 'نامعتبر', school_id: 1 }],
      cheques: [{ id: 40, amount: '1,234,567', student_id: 1, school_id: 1 }],
      bank: [{ id: 50, amount: '۱۲۳٬۴۵۶', date: '2026-12-01' }],
    }),
  });

  const warnings = [];
  const originalWarn = console.warn;
  console.warn = (...args) => warnings.push(args);
  try {
    const result = await loadDataFromAppsScript('https://mock.invalid/exec');
    assert.equal(result.success, true);
    const byId = new Map(result.transactions.map((item) => [item.id, item]));
    assert.equal(byId.get(10).amount, 123456, 'Persian amount in tuition snapshot is parsed');
    assert.equal(byId.get(20 + 100000).amount, 123456, 'Arabic amount in expense snapshot is parsed');
    assert.equal(byId.get(200000030).amount, 0, 'invalid ledger amount remains finite and safe');
    assert.equal(result.cheques[0].amount, 1234567, 'comma-separated cheque amount is parsed');
    assert.equal(result.bankTransactions[0].amount, 123456, 'Persian bank amount is parsed');
    assert(warnings.some((args) => String(args[0]).includes('Invalid financial amount')), 'invalid non-empty amounts are explicitly warned');
  } finally {
    console.warn = originalWarn;
    delete global.fetch;
    delete global.localStorage;
  }
  console.log('sheets_amount.test.cjs: ALL ASSERTIONS PASSED');
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
