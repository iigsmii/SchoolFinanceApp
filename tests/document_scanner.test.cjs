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

// 5) Base64 byte size calculation is exact
assert.equal(estimateDataUrlBytes('data:image/jpeg;base64,QUJD'), 3); // "ABC"
assert.equal(estimateDataUrlBytes('data:image/jpeg;base64,QUI='), 2); // "AB"
assert.equal(estimateDataUrlBytes('data:image/jpeg;base64,QQ=='), 1); // "A"

fs.rmSync(outDir, { recursive: true, force: true });
console.log('document_scanner: ok');
