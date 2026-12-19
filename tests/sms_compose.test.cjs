/* SMS is opened in the phone's own messaging app: grouping of recipients and the sms: link. */
const fs = require('fs'), path = require('path'), assert = require('assert/strict');
const { execFileSync } = require('child_process');
const outDir = '/tmp/tsc_sms_compose_' + process.pid;
fs.rmSync(outDir, { recursive: true, force: true });
execFileSync(path.join(process.cwd(), 'node_modules/.bin/tsc'),
  ['src/services/nativeSms.ts', '--outDir', outDir, '--module', 'commonjs', '--moduleResolution', 'node', '--target', 'ES2020', '--esModuleInterop', '--skipLibCheck', '--rootDir', 'src'],
  { cwd: process.cwd(), stdio: 'pipe' });
process.env.NODE_PATH = path.join(process.cwd(), 'node_modules');
require('module').Module._initPaths();
const { groupSmsByMessage, buildSmsHref } = require(path.join(outDir, 'services/nativeSms.js'));

const e = (phone, message, item) => ({ phone, message, item });

// same text -> one group, numbers normalised (+98, Persian digits) and de-duplicated
let g = groupSmsByMessage([
  e('09121111111', 'سلام', 1), e('+989122222222', 'سلام', 2), e('۰۹۱۲۳۳۳۳۳۳۳', 'سلام', 3), e('0912 111 1111', 'سلام', 4),
]);
assert.equal(g.length, 1);
assert.deepEqual(g[0].phones, ['09121111111', '09122222222', '09123333333']);
assert.deepEqual(g[0].items, [1, 2, 3, 4]);

// different texts -> separate groups, in first-seen order
g = groupSmsByMessage([e('09121111111', 'الف', 1), e('09122222222', 'ب', 2), e('09123333333', 'الف', 3)]);
assert.deepEqual(g.map((x) => [x.message, x.phones]), [['الف', ['09121111111', '09123333333']], ['ب', ['09122222222']]]);

// invalid phones and empty texts are dropped; surrounding spaces in the text do not split a group
g = groupSmsByMessage([e('123', 'الف', 1), e('09121111111', '   ', 2), e('09121111111', ' الف ', 3), e('09122222222', 'الف', 4)]);
assert.equal(g.length, 1);
assert.deepEqual(g[0].items, [3, 4]);
assert.deepEqual(groupSmsByMessage([]), []);

// browser fallback link: several numbers in one link, text encoded
assert.equal(buildSmsHref(['09121111111', '09122222222'], 'سلام 1'), 'sms:09121111111;09122222222?body=' + encodeURIComponent('سلام 1'));
assert.equal(buildSmsHref(['09121111111', '09122222222'], 'x', true), 'sms:09121111111,09122222222&body=x');
console.log('sms_compose: ok');
