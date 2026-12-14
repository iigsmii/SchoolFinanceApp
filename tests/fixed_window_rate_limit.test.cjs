const assert = require('node:assert/strict');
const path = require('node:path');
const esbuild = require('esbuild');

const built = esbuild.buildSync({
  entryPoints: [path.join(__dirname, '..', 'src/utils/fixedWindowRateLimit.ts')],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  write: false,
});
const loadedModule = { exports: {} };
new Function('module', 'exports', built.outputFiles[0].text)(loadedModule, loadedModule.exports);
const { createFixedWindowRateLimiter } = loadedModule.exports;

const limit = createFixedWindowRateLimiter({ maxRequests: 2, windowMs: 10, maxBuckets: 2 });
assert.equal(limit('a', 0), true);
assert.equal(limit('a', 1), true);
assert.equal(limit('a', 2), false);
assert.equal(limit('b', 2), true);
assert.equal(limit('c', 2), false, 'new IP keys are refused when all bounded buckets remain live');
assert.equal(limit('c', 10), true, 'expired buckets are evicted before a new key is refused');
assert.equal(limit('c', 11), true);
assert.equal(limit('c', 12), false);
console.log('fixed_window_rate_limit.test.cjs: ALL ASSERTIONS PASSED');
