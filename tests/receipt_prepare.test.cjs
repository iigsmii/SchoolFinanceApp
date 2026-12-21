/* Photo clean-up before digit reading: paper crop, quarter turns, tilt, dark bands (synthetic bitmaps only). */
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const test = require('node:test');
const { execFileSync } = require('child_process');

const outDir = '/tmp/tsc_receipt_prepare_' + process.pid;
fs.rmSync(outDir, { recursive: true, force: true });
execFileSync(
  path.join(process.cwd(), 'node_modules/.bin/tsc'),
  ['src/services/digitOcr/prepare.ts', '--outDir', outDir, '--module', 'commonjs', '--moduleResolution', 'node', '--target', 'ES2020', '--esModuleInterop', '--skipLibCheck', '--lib', 'ES2020,DOM'],
  { cwd: process.cwd(), stdio: 'pipe' }
);
const find = (name) => {
  const hit = [];
  (function walk(dir) {
    for (const f of fs.readdirSync(dir)) {
      const p = path.join(dir, f);
      if (fs.statSync(p).isDirectory()) walk(p);
      else if (f === name) hit.push(p);
    }
  })(outDir);
  return hit[0];
};
const P = require(find('prepare.js'));

const blank = (w, h, v) => ({ data: new Uint8Array(w * h).fill(v), width: w, height: h });
const fillRect = (img, x0, y0, x1, y1, v) => {
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) img.data[y * img.width + x] = v;
};
/** rows of "text": thin dark bars, tilted by `deg` */
function textRows(w, h, deg) {
  const img = blank(w, h, 240);
  const t = Math.tan((deg * Math.PI) / 180);
  for (let row = 0; row < 10; row++) {
    const y0 = 60 + row * 45;
    for (let x = 40; x < w - 40; x += 14) {
      for (let k = 0; k < 8; k++) {
        const y = Math.round(y0 + (x - w / 2) * t) + k;
        const yy = y + 6;
        if (y >= 0 && yy < h) fillRect(img, x, y, x + 9, y + 18, 20);
      }
    }
  }
  return img;
}

test('rotate90: four turns are the identity and sizes swap', () => {
  const a = blank(30, 20, 0);
  a.data[5 * 30 + 7] = 200;
  const r1 = P.rotate90(a, 1);
  assert.equal(r1.width, 20);
  assert.equal(r1.height, 30);
  let r = a;
  for (let i = 0; i < 4; i++) r = P.rotate90(r, 1);
  assert.deepEqual(Array.from(r.data), Array.from(a.data));
  // clockwise: top-left pixel goes to the top-right
  const c = blank(4, 3, 0);
  c.data[0] = 255;
  const cr = P.rotate90(c, 1);
  assert.equal(cr.data[cr.width - 1], 255);
});

test('findPaperBox finds a bright slip on a dark background and ignores a full page', () => {
  const photo = blank(600, 800, 70);
  fillRect(photo, 120, 200, 480, 600, 235);
  const box = P.findPaperBox(photo);
  assert.ok(box, 'box expected');
  assert.ok(box.x0 <= 130 && box.x0 >= 90 && box.x1 >= 470 && box.x1 <= 510, JSON.stringify(box));
  assert.ok(box.y0 <= 210 && box.y1 >= 590);
  assert.equal(P.findPaperBox(blank(600, 800, 235)), null);
});

test('estimateSkew recovers a small tilt and straightening does not break flat pages', () => {
  const tilted = textRows(600, 560, 2);
  const a = P.estimateSkew(tilted);
  assert.ok(Math.abs(Math.abs(a) - 2) <= 0.75, 'angle ' + a);
  assert.equal(P.estimateSkew(blank(600, 400, 240)), 0);
});

test('invertDarkBands turns a black strip into a light one and leaves a dark picture alone', () => {
  const img = blank(600, 400, 235);
  fillRect(img, 40, 150, 560, 230, 30);
  fillRect(img, 100, 175, 130, 205, 240); // light "digit" on the strip
  const out = P.invertDarkBands(img);
  assert.ok(out.data[160 * 600 + 300] > 200, 'strip becomes light');
  assert.ok(out.data[190 * 600 + 115] < 60, 'digit becomes dark');
  const night = blank(600, 400, 25);
  assert.equal(P.invertDarkBands(night), night);
});
