const path = require('path');
const assert = require('assert/strict');
const esbuild = require('esbuild');

// Compile the real TypeScript helper in-memory so the test exercises production code.
const bundle = esbuild.buildSync({
  entryPoints: [path.join(__dirname, '..', 'src', 'utils', 'pagination.ts')],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  write: false,
});
const mod = { exports: {} };
new Function('module', 'exports', bundle.outputFiles[0].text)(mod, mod.exports);
const { paginate } = mod.exports;

const list = Array.from({ length: 1700 }, (_, i) => i);

let p = paginate(list, 0, 50);
assert.equal(p.items.length, 50);
assert.equal(p.pageCount, 34);
assert.equal(p.startIndex, 0);
assert.equal(p.endIndex, 50);
assert.equal(p.items[0], 0);
assert.equal(p.items[49], 49);

p = paginate(list, 33, 50);
assert.equal(p.items.length, 50);
assert.equal(p.items[0], 1650);

// partial last page
p = paginate(list.slice(0, 120), 2, 50);
assert.equal(p.items.length, 20);
assert.equal(p.pageCount, 3);
assert.equal(p.startIndex, 100);
assert.equal(p.endIndex, 120);

// clamping when the list shrinks or the page is out of range / invalid
p = paginate(list.slice(0, 60), 30, 50);
assert.equal(p.page, 1);
assert.equal(p.items.length, 10);
assert.equal(paginate(list, -5, 50).page, 0);
assert.equal(paginate(list, NaN, 50).page, 0);
assert.equal(paginate(list, 1.9, 50).page, 1);

// empty list: one (empty) page, no negative ranges
p = paginate([], 3, 50);
assert.deepEqual({ page: p.page, pageCount: p.pageCount, startIndex: p.startIndex, endIndex: p.endIndex, n: p.items.length }, { page: 0, pageCount: 1, startIndex: 0, endIndex: 0, n: 0 });

// exact multiple has no phantom trailing page
assert.equal(paginate(list.slice(0, 100), 0, 50).pageCount, 2);

// degenerate page size is treated as 1
assert.equal(paginate([1, 2, 3], 1, 0).items[0], 2);

console.log('pagination tests passed');
