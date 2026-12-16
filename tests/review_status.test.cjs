const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const ts = require(path.join(__dirname, '..', 'node_modules', 'typescript'));
const source = fs.readFileSync(path.join(__dirname, '..', 'src/utils/reviewStatus.ts'), 'utf8');
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const mod = { exports: {} };
new Function('module', 'exports', compiled)(mod, mod.exports);
const { resolveReviewStatus, isManagerReviewQueueItem } = mod.exports;

// Bank fees use a legacy auto-approved default, but explicit server workflow states must win.
assert.equal(resolveReviewStatus({ review_status: 'pending', approved: false }, true), 'pending');
assert.equal(resolveReviewStatus({ review_status: 'delete_pending', approved: true }, true), 'delete_pending');
assert.equal(resolveReviewStatus({ review_status: 'rejected', approved: false }, true), 'rejected');
assert.equal(resolveReviewStatus({ review_status: 'approved', approved: false }, false), 'approved');
assert.equal(resolveReviewStatus({ approved: true }, false), 'approved');
assert.equal(resolveReviewStatus({ approved: false }, true), 'approved');
assert.equal(resolveReviewStatus({ approved: false }, false), 'pending');
console.log('PASS explicit pending/delete/rejected server states override legacy auto-approval defaults');

assert.equal(isManagerReviewQueueItem('pending', 'هزینه'), true);
assert.equal(isManagerReviewQueueItem('pending', 'شهریه_بدهی'), false);
assert.equal(isManagerReviewQueueItem('delete_pending', 'شهریه_بدهی'), true);
assert.equal(isManagerReviewQueueItem('approved', 'هزینه'), false);
console.log('PASS senior action queue excludes ordinary tuition debt but retains all deletion requests');
