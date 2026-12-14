const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const ts = require(path.join(__dirname, '..', 'node_modules', 'typescript'));
const source = fs.readFileSync(path.join(__dirname, '..', 'src/utils/syncReconciliation.ts'), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const mod = { exports: {} };
new Function('module', 'exports', compiled)(mod, mod.exports);
const { hasCompleteSyncArray, remapPairReferences, withTransactionAmount, isReviewStatus } = mod.exports;

assert.equal(hasCompleteSyncArray({ success: true, students: [] }, 'students'), true);
assert.equal(hasCompleteSyncArray({ success: true }, 'students'), false);
assert.equal(hasCompleteSyncArray({ success: false, students: [] }, 'students'), false);
assert.equal(hasCompleteSyncArray({ success: true, students: [] }, 'students', new Set(['students'])), false);
assert.equal(hasCompleteSyncArray({ success: true, students: {} }, 'students'), false);
console.log('PASS only explicit tables in successful snapshots may authoritatively be empty');

const pairs = [{ student_id: -10001, tmp: -20001 }, { student_id: 15, tmp: -20002 }];
assert.deepEqual(remapPairReferences(pairs, 'student_id', -10001, 45), [{ student_id: 45, tmp: -20001 }, { student_id: 15, tmp: -20002 }]);
assert.equal(remapPairReferences(undefined, 'student_id', 1, 2), undefined);
console.log('PASS nested outbox pair references follow server-assigned foreign keys');

assert.deepEqual(withTransactionAmount({ kind: 'شهریه_بدهی', amount: 100, debit: 100, credit: 0 }, 250), { kind: 'شهریه_بدهی', amount: 250, debit: 250, credit: 0 });
assert.deepEqual(withTransactionAmount({ kind: 'شهریه', amount: 100, debit: 0, credit: 100 }, 250), { kind: 'شهریه', amount: 250, debit: 0, credit: 250 });
assert.deepEqual(withTransactionAmount({ kind: 'هزینه', amount: 100, debit: 100, credit: 0 }, 0), { kind: 'هزینه', amount: 0, debit: 0, credit: 0 });
console.log('PASS edited transaction amounts keep debit and credit sides consistent');

assert.equal(isReviewStatus('approved'), true);
assert.equal(isReviewStatus('pending'), true);
assert.equal(isReviewStatus('rejected'), true);
assert.equal(isReviewStatus('unknown'), false);
console.log('PASS server review responses accept only recognized states');
