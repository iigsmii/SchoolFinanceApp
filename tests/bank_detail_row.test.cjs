/* A stale BankDetails row sharing a bank id must not hide the newer one. */
const fs = require('fs'), vm = require('vm'), assert = require('assert/strict');
const src = fs.readFileSync('SchoolFinanceApp_GoogleAppsScript_FINAL.gs', 'utf8');
const fn = src.slice(src.indexOf('function bankDetailRow_'), src.indexOf('function nextId_'));
const rows = [
  { row: 2, obj: { bank_id: 2070, direction: 'deposit' } },
  { row: 3, obj: { bank_id: 9, direction: 'withdrawal' } },
  { row: 4, obj: { bank_id: 2070, direction: 'withdrawal' } },
];
const ctx = { rows_: () => rows };
vm.runInNewContext(fn, ctx);
assert.equal(ctx.bankDetailRow_('2070').obj.direction, 'withdrawal');
assert.equal(ctx.bankDetailRow_(9).row, 3);
assert.equal(ctx.bankDetailRow_(1), undefined);
console.log('bank_detail_row: ok');
