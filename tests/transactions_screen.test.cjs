const fs = require('fs');
const path = require('path');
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
const { initialTransactionStatusFilter, matchesTransactionStatus, safeTransactionPage } = loadTs('src/utils/transactionsScreen.ts');
const { canDeleteTransaction } = loadTs('src/utils/transactionPermissions.ts');

assert.equal(initialTransactionStatusFilter('needs_action'), 'needs_action');
assert.equal(initialTransactionStatusFilter('rejected'), 'rejected');
assert.equal(initialTransactionStatusFilter(null), 'all');
console.log('PASS dashboard review navigation opens the unified manager-action filter');

assert.equal(matchesTransactionStatus('pending', 'needs_action'), true);
assert.equal(matchesTransactionStatus('delete_pending', 'needs_action'), true);
assert.equal(matchesTransactionStatus('approved', 'needs_action'), false);
assert.equal(matchesTransactionStatus('pending', 'pending'), true);
assert.equal(matchesTransactionStatus('delete_pending', 'pending'), false);
assert.equal(matchesTransactionStatus(undefined, 'approved'), true);
console.log('PASS manager-action filter includes pending records and deletion requests only');

assert.equal(safeTransactionPage(1, 51, 50), 1);
assert.equal(safeTransactionPage(1, 50, 50), 0);
assert.equal(safeTransactionPage(8, 0, 50), 0);
assert.equal(safeTransactionPage(-2, 51, 50), 0);
console.log('PASS current page is clamped after the result set shrinks');

assert.equal(canDeleteTransaction(false, 22, 22), true);
assert.equal(canDeleteTransaction(false, 22, 23), false);
assert.equal(canDeleteTransaction(false, undefined, 23), false);
assert.equal(canDeleteTransaction(true, 22, 23), true);
console.log('PASS school managers can delete only their own documents');
