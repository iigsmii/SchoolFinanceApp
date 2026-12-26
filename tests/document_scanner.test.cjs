/* Tests for CamScanner-style document corner detection and sizing utilities. */
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { execFileSync } = require('child_process');

const outDir = '/tmp/tsc_doc_scanner_' + process.pid;
fs.rmSync(outDir, { recursive: true, force: true });
execFileSync(
  path.join(process.cwd(), 'node_modules/.bin/tsc'),
  [
    'src/utils/documentScanner.ts',
    '--outDir',
    outDir,
    '--module',
    'commonjs',
    '--moduleResolution',
    'node',
    '--target',
    'ES2020',
    '--esModuleInterop',
    '--skipLibCheck',
  ],
  { cwd: process.cwd(), stdio: 'pipe' }
);

const {
  orderQuadPoints,
  detectDocumentCornersFromImageData,
  isNearlyFullFrame,
  estimateDataUrlBytes,
  measureBlur,
  BLUR_LIMIT,
} = require(path.join(outDir, 'documentScanner.js'));

function makeImageData(w, h, fillFn) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const [r, g, b] = fillFn(x, y);
      const i = (y * w + x) * 4;
      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;
      data[i + 3] = 255;
    }
  }
  return { width: w, height: h, data };
}

// 1) orderQuadPoints reliably sorts scrambled corners
const ordered = orderQuadPoints([
  { x: 0.8, y: 0.9 },
  { x: 0.1, y: 0.2 },
  { x: 0.2, y: 0.85 },
  { x: 0.82, y: 0.18 },
]);
assert.equal(ordered[0].x, 0.1); // TL
assert.equal(ordered[1].x, 0.82); // TR
assert.equal(ordered[2].x, 0.8); // BR
assert.equal(ordered[3].x, 0.2); // BL

// 2) White receipt on a dark wooden desk is detected cleanly
const deskReceipt = makeImageData(120, 120, (x, y) => {
  const inside = x >= 24 && x <= 96 && y >= 18 && y <= 104;
  return inside ? [242, 240, 236] : [80, 58, 42];
});
const d1 = detectDocumentCornersFromImageData(deskReceipt);
assert.equal(isNearlyFullFrame(d1.quad), false);
assert.ok(d1.quad[0].x > 0.12 && d1.quad[0].x < 0.25);
assert.ok(d1.quad[1].x > 0.75 && d1.quad[1].x < 0.88);
assert.ok(d1.quad[0].y > 0.08 && d1.quad[0].y < 0.20);
assert.ok(d1.quad[2].y > 0.82 && d1.quad[2].y < 0.94);

// 3) Uniform white mobile screenshot stays full frame (never cropped!)
const whiteScreenshot = makeImageData(100, 100, (x, y) => {
  const isText = y >= 40 && y <= 46 && x >= 20 && x <= 80;
  return isText ? [30, 30, 30] : [250, 250, 250];
});
const d2 = detectDocumentCornersFromImageData(whiteScreenshot);
assert.equal(isNearlyFullFrame(d2.quad), true);

// 4) Uniform dark banking screenshot stays full frame
const darkScreenshot = makeImageData(100, 100, () => [20, 24, 30]);
const d3 = detectDocumentCornersFromImageData(darkScreenshot);
assert.equal(isNearlyFullFrame(d3.quad), true);

// Rotated slip with printed lines: all four real corners are found, so no printed area is cut.
function inPoly(q, x, y) {
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const a = q[i], b = q[(i + 1) % 4];
    const c = (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]);
    if (c !== 0) { if (sign && Math.sign(c) !== sign) return false; sign = Math.sign(c); }
  }
  return true;
}
for (const deg of [0, 8, 20, 35, 44]) {
  const rad = (deg * Math.PI) / 180;
  const q = [[-60, -95], [60, -95], [60, 95], [-60, 95]].map(([x, y]) => [
    150 + x * Math.cos(rad) - y * Math.sin(rad),
    150 + x * Math.sin(rad) + y * Math.cos(rad),
  ]);
  const img = makeImageData(300, 300, (x, y) => {
    if (!inPoly(q, x, y)) return [120, 90, 66];
    return y % 14 < 4 && x % 9 < 6 && Math.hypot(x - 150, y - 150) < 50 ? [50, 50, 55] : [228, 226, 220];
  });
  const found = detectDocumentCornersFromImageData(img);
  assert.equal(isNearlyFullFrame(found.quad), false, `rotated ${deg} detected`);
  for (const [px, py] of q) {
    const near = Math.min(...found.quad.map((p) => Math.hypot(p.x * 299 - px, p.y * 299 - py)));
    assert.ok(near < 12, `rotated ${deg}: corner off by ${near.toFixed(1)}px`);
  }
}

// An irregular bright area (not a four-sided sheet) keeps the whole photo instead of cropping at random.
const lShape = makeImageData(200, 200, (x, y) =>
  (x > 30 && x < 90 && y > 20 && y < 180) || (x >= 90 && x < 170 && y > 130 && y < 180) ? [235, 232, 228] : [90, 70, 55]
);
assert.equal(isNearlyFullFrame(detectDocumentCornersFromImageData(lShape).quad), true);

// A shaken or out-of-focus photo is flagged; a sharp one is not.
function textRows(w, h) {
  const g = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) g[y * w + x] = y % 32 < 14 && x % 22 < 10 ? 50 : 220;
  return g;
}
function smear(g, w, h, dx, dy, len) {
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let s = 0;
    for (let k = 0; k < len; k++) s += g[Math.min(h - 1, y + k * dy) * w + Math.min(w - 1, x + k * dx)];
    out[y * w + x] = Math.round(s / len);
  }
  return out;
}
const sharp = textRows(240, 240);
assert.ok(measureBlur(sharp, 240, 240) < BLUR_LIMIT);
assert.ok(measureBlur(smear(sharp, 240, 240, 1, 0, 9), 240, 240) > BLUR_LIMIT);
assert.ok(measureBlur(smear(sharp, 240, 240, 0, 1, 9), 240, 240) > BLUR_LIMIT);

// 5) Base64 byte size calculation is exact
assert.equal(estimateDataUrlBytes('data:image/jpeg;base64,QUJD'), 3); // "ABC"
assert.equal(estimateDataUrlBytes('data:image/jpeg;base64,QUI='), 2); // "AB"
assert.equal(estimateDataUrlBytes('data:image/jpeg;base64,QQ=='), 1); // "A"

fs.rmSync(outDir, { recursive: true, force: true });
console.log('document_scanner: ok');
