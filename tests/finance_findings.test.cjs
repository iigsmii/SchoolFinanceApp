const assert = require('node:assert/strict');
const path = require('node:path');
const esbuild = require('esbuild');

const root = path.join(__dirname, '..');
function load(entry) {
  const result = esbuild.buildSync({
    entryPoints: [path.join(root, entry)],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    write: false,
  });
  const module = { exports: {} };
  new Function('module', 'exports', result.outputFiles[0].text)(module, module.exports);
  return module.exports;
}

const debt = load('src/utils/debt.ts');
const claims = load('src/utils/claims.ts');
const bank = load('src/utils/bankReconcile.ts');
const cheques = load('src/utils/cheques.ts');

assert.equal(debt.parseTuitionAmount('۱۲۳٬۴۵۶'), 123456);
assert.equal(debt.parseTuitionAmount('١٢٣،٤٥٦'), 123456);
assert.equal(debt.parseTuitionAmount('1,000'), 1000);
assert.equal(debt.parseTuitionAmount('not-an-amount'), null);
assert.equal(debt.isFinancialReportApproved(undefined), true);
assert.equal(debt.isFinancialReportApproved('approved'), true);
for (const status of ['pending', 'delete_pending', 'rejected', 'unknown']) {
  assert.equal(debt.isFinancialReportApproved(status), false, `${status} must not enter confirmed financial totals`);
}

assert.equal(claims.isOutsideMainBank({ kind: 'شهریه', payment_method: 'پول نقد' }), true);
assert.equal(claims.isOutsideMainBank({ kind: 'شهریه', payment_method: 'کارت به کارت' }), false);
const openCheque = {
  id: 7, school_id: 1, school_name: 'مدرسه', amount: 100, due_date: '2026-12-20', issue_date: '2026-12-01',
  received_confirmed: true, in_favor_confirmed: true, status: 'approved', collection_status: 'on_account', tuition_id: 12,
};
assert.equal(cheques.isUncollectedChequeTx({ id: 12, payment_method: 'چک', school_id: 1, amount: 100 }, [openCheque]), true);

const settlement = { id: 1, date: '2026-12-01', school_id: 1, manager_id: 2, amount: 300, expense_ids: ['1', '2'] };
const partial = claims.splitSettlementBySchool(settlement, [
  { id: 100001, kind: 'هزینه', school_id: 1, amount: 100, debit: 100 },
]);
assert.equal([...partial.values()].reduce((sum, value) => sum + value, 0), 300);
assert.equal(partial.get(1), 300);
const noSchool = claims.splitSettlementBySchool({ ...settlement, school_id: '', expense_ids: [] }, []);
assert.equal(noSchool.get(0), 300, 'unallocated settlement remainder must be visible as unassigned');
const overpaid = claims.splitSettlementBySchool({ ...settlement, amount: 150 }, [
  { id: 100001, kind: 'هزینه', school_id: 1, amount: 100, debit: 100 },
  { id: 100002, kind: 'هزینه', school_id: 2, amount: 100, debit: 100 },
]);
assert.equal([...overpaid.values()].reduce((sum, value) => sum + value, 0), 150);

const accounts = [
  { id: 1, name: 'A', account_number: '111111', school_id: 1 },
  { id: 2, name: 'B', account_number: '222222', school_id: 1 },
];
assert.equal(bank.uniqueBankAccountForRow({ bank_account: '111111' }, accounts).id, 1);
assert.equal(bank.uniqueBankAccountForRow({ bank_account: '' }, accounts), undefined);
assert.equal(bank.uniqueBankAccountForRow({ bank_account: '999999' }, accounts), undefined);
assert.equal(bank.safeDayDiff('not-a-date', '2020-01-01'), Infinity);
assert.equal(bank.safeDayDiff('2026-02-30', '2026-02-28'), Infinity);
const tx = {
  id: 12, kind: 'شهریه', amount: 100, date: '2020-01-01', school_id: 1,
  tracking_code: '123456', review_status: 'approved', payment_method: 'کارت به کارت',
};
const row = {
  id: 2, date: 'not-a-date', amount: 100, school_id: 1, tracking_code: '123456', direction: 'deposit', reconciled: false,
};
assert.deepEqual(bank.autoMatchBankRows([row], [tx], [], {
  registry: bank.buildTerminalRegistry([], []), cards: [], account: null,
}), []);

console.log('finance_findings.test.cjs: ALL ASSERTIONS PASSED');
