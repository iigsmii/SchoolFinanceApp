'use strict';
// buildTuitionBalanceIndex must give exactly the same answer as the per-student scan it replaces.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const out = fs.mkdtempSync(path.join(os.tmpdir(), 'tsc_balance_'));
execFileSync(process.execPath, [
  path.join(__dirname, '..', 'node_modules', 'typescript', 'bin', 'tsc'),
  path.join(__dirname, '..', 'src', 'utils', 'debt.ts'),
  '--outDir', out, '--module', 'commonjs', '--target', 'es2020', '--skipLibCheck', '--esModuleInterop', '--moduleResolution', 'node',
], { stdio: 'pipe' });
const { calculateStudentTuitionBalance, buildTuitionBalanceIndex } = require(path.join(out, 'utils', 'debt.js'));

const KINDS = ['شهریه', 'شهریه_بدهی', 'تخفیف_شهریه', 'هزینه', 'کمک به مجموعه'];
const STATUS = [undefined, 'approved', 'pending', 'rejected', 'delete_pending', 'APPROVED'];
function makeTx(n) {
  let seed = 7;
  const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  return Array.from({ length: n }, (_, i) => ({
    id: i + 1,
    student_id: rnd() < 0.05 ? undefined : (i % 40) + (rnd() < 0.3 ? 0 : 1),
    kind: KINDS[Math.floor(rnd() * KINDS.length)],
    amount: Math.floor(rnd() * 50) * 1000000,
    debit: rnd() < 0.4 ? undefined : Math.floor(rnd() * 30) * 1000000,
    credit: rnd() < 0.4 ? undefined : String(Math.floor(rnd() * 30) * 1000000),
    review_status: STATUS[Math.floor(rnd() * STATUS.length)],
  }));
}

test('index equals the per-student scan for every student, including unknown ids', () => {
  const tx = makeTx(900);
  const lookup = buildTuitionBalanceIndex(tx);
  for (let id = 0; id <= 45; id++) {
    assert.deepStrictEqual(lookup(id), calculateStudentTuitionBalance(id, tx), `student ${id}`);
  }
});

test('repeated lookups are stable and an empty ledger gives zeros', () => {
  const lookup = buildTuitionBalanceIndex([]);
  assert.strictEqual(lookup(5), lookup(5));
  assert.deepStrictEqual(lookup(5), { transactions: [], totalDebit: 0, totalCredit: 0, balance: 0, debt: 0, credit: 0 });
});

test('string student ids match numerically like the scan does', () => {
  const tx = [{ id: 1, student_id: '12', kind: 'شهریه_بدهی', amount: 100 }, { id: 2, student_id: 12, kind: 'شهریه', amount: 40 }];
  const lookup = buildTuitionBalanceIndex(tx);
  assert.deepStrictEqual(lookup(12), calculateStudentTuitionBalance(12, tx));
  assert.strictEqual(lookup('12').balance, 60);
});
