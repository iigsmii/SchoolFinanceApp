/* Dot-matrix specialist: model integrity and "never invents a reading" on synthetic bitmaps (no receipt photos here). */
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const test = require('node:test');
const { execFileSync } = require('child_process');

const outDir = '/tmp/tsc_dot_matrix_' + process.pid;
fs.rmSync(outDir, { recursive: true, force: true });
execFileSync(
  path.join(process.cwd(), 'node_modules/.bin/tsc'),
  ['src/services/digitOcr/dotMatrix.ts', '--outDir', outDir, '--module', 'commonjs', '--moduleResolution', 'node', '--target', 'ES2020', '--esModuleInterop', '--skipLibCheck', '--lib', 'ES2020,DOM'],
  { cwd: process.cwd(), stdio: 'pipe' }
);
const find = (name) => {
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
  return walk(outDir).find((f) => f.endsWith(name));
};
const dm = require(find('dotMatrix.js'));
const model = require(find('dotMatrixModel.js'));

test('model data is consistent', () => {
  assert.equal(model.DM_TEMPLATE_LABELS.length, model.DM_TEMPLATE_COUNT);
  const raw = Buffer.from(model.DM_TEMPLATES_B64, 'base64');
  assert.equal(raw.length, model.DM_TEMPLATE_COUNT * model.DM_TEMPLATE_ROWS * model.DM_TEMPLATE_COLS);
  const coef = Buffer.from(model.DM_LR_COEF_B64, 'base64');
  assert.equal(coef.length, 3 * 40 * 34 * 4);
  for (const ch of '0123456789,/:#') assert.ok(model.DM_TEMPLATE_LABELS.includes(ch), `missing class ${ch}`);
});

test('blank and noise pages are never read as a slip', () => {
  const w = 1200;
  const h = 1500;
  const blank = { data: new Uint8Array(w * h).fill(235), width: w, height: h };
  assert.equal(dm.readDotMatrixSlip(blank), null);
  let seed = 12345;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  const noise = { data: new Uint8Array(w * h), width: w, height: h };
  for (let i = 0; i < noise.data.length; i++) noise.data[i] = 200 + Math.floor(rnd() * 55);
  assert.equal(dm.readDotMatrixSlip(noise), null);
});

test('a regular grid of meaningless marks is not read as a slip', () => {
  const w = 1200;
  const h = 800;
  const data = new Uint8Array(w * h).fill(240);
  const pitch = 27;
  for (let row = 0; row < 12; row++) {
    const y0 = 60 + row * 60;
    for (let col = 0; col < 40; col++) {
      for (let y = 0; y < 30; y++) for (let x = 0; x < 6; x++) data[(y0 + y) * w + 40 + col * pitch + x] = 40; // bars
    }
  }
  assert.equal(dm.readDotMatrixSlip({ data, width: w, height: h }), null);
});
