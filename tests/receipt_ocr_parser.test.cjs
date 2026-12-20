/* Offline Iranian receipt OCR parser tests + local OCR asset presence check. */
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { execFileSync } = require('child_process');

const outDir = '/tmp/tsc_receipt_ocr_' + process.pid;
fs.rmSync(outDir, { recursive: true, force: true });
execFileSync(
  path.join(process.cwd(), 'node_modules/.bin/tsc'),
  [
    'src/utils/receiptOcrParser.ts',
    'src/utils/receiptScan.ts',
    'src/utils/jalali.ts',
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
const { parseReceiptOcrText } = require(path.join(outDir, 'receiptOcrParser.js'));

// 1) All offline OCR assets must be bundled under public/ocr/
for (const file of [
  'worker.min.js',
  'tesseract-core-simd-lstm.wasm.js',
  'tesseract-core-lstm.wasm.js',
  'fas.traineddata',
  'eng.traineddata',
]) {
  const fullPath = path.join(process.cwd(), 'public', 'ocr', file);
  assert.ok(fs.existsSync(fullPath), `Missing bundled offline OCR asset: ${file}`);
  assert.ok(fs.statSync(fullPath).size > 50_000, `Unexpectedly small offline OCR asset: ${file}`);
}

// 2) Typical Iranian POS thermal slip (with balance & fee decoys!)
const posSlip = `
به پرداخت ملت
رسید خرید
پایانه: ۲۱۴۳۵۳۱۳
پذیرنده: ۹۹۸۸۷۷۶۶۵۵۴۴۳۳۲
تاریخ: ۱۴۰۵/۰۸/۰۳   ساعت: ۱۰:۲۵:۰۹
کارت: 6037-****-****-1234
شماره پیگیری: ۶۵۴۳۲۱
شماره مرجع: ۸۶۶۲۰۹۷۸۰۷۱۱
کارمزد: ۵,۰۰۰ ریال
مبلغ: ۱۵,۰۰۰,۰۰۰ ریال
موجودی: ۱۲۰,۵۰۰,۰۰۰ ریال
تراکنش موفق
`;
let r = parseReceiptOcrText(posSlip);
assert.equal(r.isReceipt, true);
assert.equal(r.failed, false);
assert.equal(r.method, 'کارت خوان');
assert.equal(r.amountRial, 15000000);
assert.equal(r.jalaliDate, '1405/08/03');
assert.equal(r.time, '10:25:09');
assert.equal(r.terminal, '21435313');
assert.equal(r.trackingCode, '866209780711');
assert.equal(r.secondaryCode, '654321');
assert.equal(r.confidence, 'high');

// 3) Mobile banking card-to-card screenshot in Toman
const c2c = `
رسید انتقال وجه کارت به کارت
تراکنش موفق
مبلغ: ۱,۵۰۰,۰۰۰ تومان
کارت مبدا: 6219-8610-****-1111
کارت مقصد: 6037-9975-****-2222
کد پیگیری: 9876543210
تاریخ: 1405/09/15 14:32
کارمزد: 900 تومان
`;
r = parseReceiptOcrText(c2c);
assert.equal(r.isReceipt, true);
assert.equal(r.failed, false);
assert.equal(r.method, 'کارت به کارت');
assert.equal(r.amountRial, 15000000); // converted from Toman -> Rial
assert.equal(r.jalaliDate, '1405/09/15');
assert.equal(r.time, '14:32:00');
assert.equal(r.trackingCode, '9876543210');

// 4) Failed receipt detection
const failedSlip = `
رسید تراکنش
تراکنش ناموفق - موجودی کافی نیست
مبلغ: ۲,۰۰۰,۰۰۰ ریال
شماره پیگیری: 445566
۱۴۰۵/۰۷/۲۰ ۱۱:۱۰:۰۰
`;
r = parseReceiptOcrText(failedSlip);
assert.equal(r.isReceipt, true);
assert.equal(r.failed, true);
assert.equal(r.amountRial, 2000000);
assert.equal(r.trackingCode, '445566');

// 5) Two-line label -> value layout & thousand-toman unit
const splitLines = `
رسید پرداخت بانکی
مبلغ قابل پرداخت
۲۵۰ هزار تومان
شماره ارجاع
112233445566
تاریخ: 14O5/08/12
`;
r = parseReceiptOcrText(splitLines);
assert.equal(r.isReceipt, true);
assert.equal(r.amountRial, 2500000);
assert.equal(r.jalaliDate, '1405/08/12');
assert.equal(r.trackingCode, '112233445566');

// 6) Noisy real-world OCR output where Persian labels were garbled (fas+eng recovered digits)
const garbledLabels = `
شاپرک
12, 500, 000
05/08/14
866209780711
`;
r = parseReceiptOcrText(garbledLabels);
assert.equal(r.isReceipt, true);
assert.equal(r.amountRial, 12500000);
assert.equal(r.jalaliDate, '1405/08/14');
assert.equal(r.trackingCode, '866209780711');

// 7) Plain round-money fallback with garbled label
const plainAmount = `
رسید خرید
2500000
1405/09/01
`;
r = parseReceiptOcrText(plainAmount);
assert.equal(r.isReceipt, true);
assert.equal(r.amountRial, 2500000);
assert.equal(r.jalaliDate, '1405/09/01');

// 8) Non-receipt image text & empty garbled scan
const nonReceipt = `سلام چطوری خوبی؟ فردا ساعت ۱۰ جلسه داریم.`;
r = parseReceiptOcrText(nonReceipt);
assert.equal(r.isReceipt, false);

const emptyKeywordsOnly = `رسید بانک`;
r = parseReceiptOcrText(emptyKeywordsOnly);
assert.equal(r.isReceipt, false);

// 9) Cleanup
fs.rmSync(outDir, { recursive: true, force: true });
console.log('receipt_ocr_parser: ok');
