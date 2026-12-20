/* On-device digit reader: synthetic receipt rows + receipt-field selection logic. */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const assert = require('assert/strict');
const { execFileSync } = require('child_process');

const outDir = '/tmp/tsc_digit_ocr_' + process.pid;
fs.rmSync(outDir, { recursive: true, force: true });
execFileSync(
  path.join(process.cwd(), 'node_modules/.bin/tsc'),
  [
    'src/services/digitOcr/digitReader.ts',
    'src/services/digitOcr/receiptFromDigits.ts',
    'src/services/digitOcr/scanFromDigits.ts',
    '--outDir', outDir, '--module', 'commonjs', '--moduleResolution', 'node', '--target', 'ES2020',
    '--esModuleInterop', '--skipLibCheck', '--lib', 'ES2020,DOM',
  ],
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
const { readDigitLinesConsensus } = require(find('digitReader.js'));
const { readReceiptDigits } = require(find('receiptFromDigits.js'));
const { scanFromDigitRead } = require(find('scanFromDigits.js'));

(async () => {
  const W = 1200;
  const H = 520;
  const gray = new Uint8Array(zlib.inflateSync(fs.readFileSync('tests/fixtures/digit_ocr_rows.gray.z')));
  assert.equal(gray.length, W * H);
  const img = { data: gray, width: W, height: H };

  // 1) every number printed on the rows is read exactly
  const lines = readDigitLinesConsensus(img);
  const all = lines.flatMap((l) => l.tokens.map((t) => t.text.replace(/\s+/g, '')));
  for (const expected of ['40,000,000', '1405/06/09', '10:53:07', '187950860275', '14050609060298000828']) {
    assert.ok(all.includes(expected), `expected ${expected} in ${JSON.stringify(all)}`);
  }

  // 2) the label reader is only used for the words beside the digits (crops never contain the digits themselves)
  const labels = ['مبلغ', 'تاریخ تراکنش', 'زمان تراکنش', 'شماره پیگیری', 'شناسه پیگیری'];
  let call = 0;
  const read = await readReceiptDigits(img, async (crop) => {
    assert.ok(crop.width > 0 && crop.height > 0);
    return labels[call++] || '';
  });
  assert.ok(call >= 3, 'label reader should be asked for the interesting rows');
  const scan = scanFromDigitRead(read);
  assert.equal(scan.amountRial, 40000000);
  assert.equal(scan.jalaliDate, '1405/06/09');
  assert.equal(scan.trackingCode, '187950860275');

  // 3) blank / handwritten-like noise never produces numbers
  const noise = new Uint8Array(W * 300);
  let seed = 7;
  for (let i = 0; i < noise.length; i++) {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    noise[i] = 150 + (seed % 90);
  }
  const noiseRead = await readReceiptDigits({ data: noise, width: W, height: 300 });
  const noiseScan = scanFromDigitRead(noiseRead);
  assert.equal(noiseScan.amountRial, 0);
  assert.equal(noiseScan.trackingCode, '');

  // 4) Paya-style tracking id that starts with the date is accepted even without a readable label
  const fake = {
    text: 'مبلغ: 40,000,000\n1405/06/09 10:53\n14050609060298000828',
    lines: [
      { label: 'مبلغ', tokens: ['40,000,000'] },
      { label: '', tokens: ['1405/06/09 10:53'] },
      { label: '', tokens: ['14050609060298000828'] },
    ],
    durationMs: 1,
  };
  assert.equal(scanFromDigitRead(fake).trackingCode, '14050609060298000828');
  // an IBAN body or a 16-digit card number is never taken as a tracking id
  const fakeIban = {
    text: 'مبلغ: 40,000,000\n960190000000111889212002',
    lines: [{ label: 'مبلغ', tokens: ['40,000,000'] }, { label: 'شبا', tokens: ['960190000000111889212002'] }],
    durationMs: 1,
  };
  assert.equal(scanFromDigitRead(fakeIban).trackingCode, '');

  console.log('digit_ocr tests passed');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
