/* Unit tests for Tamin Ejtemaei insurance PDF parser (Page 1 summary, Row 1 geometry, zero-drift 30% math). */
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { execFileSync } = require('child_process');

const outDir = '/tmp/tsc_ins_test_' + process.pid;
fs.rmSync(outDir, { recursive: true, force: true });

const resCompile = require('child_process').spawnSync(
  path.join(process.cwd(), 'node_modules/.bin/tsc'),
  [
    'src/utils/insurancePdfParser.ts',
    '--outDir', outDir,
    '--module', 'commonjs',
    '--moduleResolution', 'node',
    '--target', 'ES2020',
    '--types', 'vite/client',
    '--esModuleInterop',
    '--skipLibCheck',
  ],
  { cwd: process.cwd(), encoding: 'utf8' }
);
if (resCompile.status !== 0) {
  console.error(resCompile.stdout, resCompile.stderr);
  process.exit(1);
}

const {
  buildRowBuckets,
  extractTaminHeaderMeta,
  parseInsurancePdfPages,
  normalizePersianText,
} = require(path.join(outDir, 'utils/insurancePdfParser.js'));

const makeRow = (y, cells) =>
  buildRowBuckets(
    cells.map(([x, w, text]) => ({ x, y, w, text })),
    3.5
  )[0];

// Simulated Page 1 (exact text & multi-line footer bar from real Tamin Ejtemaei PDF)
const page1 = [
  makeRow(790, [[50, 80, 'تاریخ : 1405/08/28'], [260, 80, 'بسمه تعالی']]),
  makeRow(740, [[190, 200, 'رسید بیمه شدگان لیست اینترنتی']]),
  makeRow(700, [[150, 140, 'کد کارگاه : 6708210103'], [410, 140, 'نام کارگاه : مدرسه القرآن کریم']]),
  makeRow(640, [[160, 100, 'ماه : مهر'], [280, 90, 'سال : 1405'], [410, 140, 'کد پیگیری لیست: 672676243']]),
  makeRow(615, [[150, 140, 'طریقه ارسال : لیست آنلاین'], [410, 90, 'شماره لیست : 4']]),
  // Notice submitter matches a real staff member (سیدمحمدرضا گلزاری) and has a valid 10-digit national ID!
  makeRow(590, [[140, 180, 'کد کاربر ارسال کننده : 1199059838'], [360, 190, 'کاربر ارسال کننده : سیدمحمدرضا گلزاری']]),
  makeRow(500, [[150, 120, 'تعداد نفرات : 42'], [410, 120, 'جمع روزهای کارکرد : 960']]),
  makeRow(475, [[150, 120, 'نرخ حق بیمه : 23'], [410, 150, 'جمع دستمزد روزانه : 232,757,700 ریال']]),
  makeRow(450, [[120, 210, 'جمع مزایای ماهانه مشمول : 1,787,833,333 ریال'], [380, 190, 'جمع دستمزد ماهانه : 5,521,475,094 ریال']]),
  makeRow(410, [[200, 260, 'جمع دستمزد و مزایای ماهانه مشمول : 7,309,308,427 ریال']]),
  // Two-line footer bar (labels on y=330, unformatted numbers on y=310!)
  makeRow(330, [
    [60, 90, 'جمع (30%) :'],
    [180, 130, 'حق بیمه سهم بیمه شده (7%) :'],
    [330, 130, 'حق بیمه سهم کارفرما (20%) :'],
    [470, 100, 'حق بیمه بیکاری (3%) :'],
  ]),
  makeRow(310, [
    [65, 80, '2192792528'],
    [195, 80, '511651590'],
    [345, 80, '1461861685'],
    [480, 75, '219279253'],
  ]),
];

// Simulated Page 2 (exact 11-column RTL geometry from real Tamin Ejtemaei PDF)
const colX = {
  gross: 20,
  benefits: 80,
  ins_7: 135,
  monthly: 190,
  daily: 245,
  days: 295,
  job: 330,
  ins_code: 385,
  full_name: 445,
  nid: 515,
  row_no: 560,
};

const page2 = [
  makeRow(800, [[180, 220, 'لیست کارکنان کارگاه : مدرسه القرآن کریم']]),
  // 2-row merged header ("دستمزد" over "ماهانه | روزانه")
  makeRow(770, [
    [colX.gross, 50, 'جمع کل'],
    [colX.benefits, 50, 'مزایای ماهانه'],
    [colX.ins_7, 45, 'حق بیمه'],
    [215, 50, 'دستمزد'],
    [colX.days, 30, 'کارکرد'],
    [colX.job, 30, 'شغل'],
    [colX.ins_code, 50, 'شماره بیمه'],
    [colX.full_name, 65, 'نام و نام خانوادگی'],
    [colX.nid, 38, 'کد ملی'],
    [colX.row_no, 20, 'ردیف'],
  ]),
  makeRow(755, [
    [colX.gross, 50, 'دستمزد و مزایا'],
    [colX.benefits, 50, 'مشمول'],
    [colX.monthly, 40, 'ماهانه'],
    [colX.daily, 40, 'روزانه'],
  ]),
  // Row 1: زهرا دهقانی بوانی
  makeRow(735, [
    [colX.gross, 50, '186,046,250'],
    [colX.benefits, 45, '47,500,000'],
    [colX.ins_7, 45, '13,023,238'],
    [colX.monthly, 48, '138,546,250'],
    [colX.daily, 42, '5,541,850'],
    [colX.days, 20, '25'],
    [colX.job, 30, 'مربی'],
    [colX.ins_code, 50, '0077556426'],
    [colX.full_name, 65, 'زهرا دهقانی بوانی'],
    [colX.nid, 45, '1199659795'],
    [colX.row_no, 15, '1'],
  ]),
  // Row 2: فاطمه یوسفی
  makeRow(712, [
    [colX.gross, 50, '59,534,800'],
    [colX.benefits, 45, '15,200,000'],
    [colX.ins_7, 45, '4,167,436'],
    [colX.monthly, 48, '44,334,800'],
    [colX.daily, 42, '5,541,850'],
    [colX.days, 20, '8'],
    [colX.job, 30, 'مربی'],
    [colX.ins_code, 50, '0013403005'],
    [colX.full_name, 65, 'فاطمه یوسفی'],
    [colX.nid, 45, '1200212940'],
    [colX.row_no, 15, '2'],
  ]),
  // Row 5: میثم سالک شهرضائی (with leading zeros stripped from insurance code -> 77578633 > gross 43,651,100!)
  makeRow(689, [
    [colX.gross, 50, '43,651,100'],
    [colX.benefits, 45, '10,400,000'],
    [colX.ins_7, 45, '3,055,577'],
    [colX.monthly, 48, '33,251,100'],
    [colX.daily, 42, '5,541,850'],
    [colX.days, 20, '6'],
    [colX.job, 30, 'مربی'],
    [colX.ins_code, 50, '77578633'],
    [colX.full_name, 65, 'میثم سالک شهرضائی'],
    [colX.nid, 45, '1190391096'],
    [colX.row_no, 15, '5'],
  ]),
];

// Simulated Page 3 (continuation page WITHOUT repeating table header!)
const page3 = [
  makeRow(790, [
    [colX.gross, 50, '89,302,200'],
    [colX.benefits, 45, '22,800,000'],
    [colX.ins_7, 45, '6,251,154'],
    [colX.monthly, 48, '66,502,200'],
    [colX.daily, 42, '5,541,850'],
    [colX.days, 20, '12'],
    [colX.job, 30, 'مربی'],
    [colX.ins_code, 50, '0077546866'],
    [colX.full_name, 65, 'اعظم شاملی'],
    [colX.nid, 45, '1199294691'],
    [colX.row_no, 15, '42'],
  ]),
];

const staff = [
  { id: 1, name: 'سیدمحمدرضا گلزاری', national_id: '1199059838', school_id: 1 },
  { id: 2, name: 'زهرا دهقانی بوانی', national_id: '1199659795', school_id: 1 },
  { id: 3, name: 'فاطمه یوسفی', national_id: '1200212940', school_id: 2 },
  { id: 4, name: 'میثم سالک شهرضائی', national_id: '1190391096', school_id: 1 },
  { id: 5, name: 'اعظم شاملی', national_id: '1199294691', school_id: 2 },
];

// Test 1: Arabic Presentation Forms normalization via NFKC
const normPres = normalizePersianText('\uFEAF\uFEEB\uFEAE\uFE8D \uFEA9\uFEEB\uFED8\uFE8E\uFEE7\uFEF2');
assert.equal(normPres, 'زهرا دهقانی', 'Should normalize Arabic presentation forms to standard Persian');

// Test 2: Full Page 1 + Page 2 + Page 3 parse
const res = parseInsurancePdfPages([page1, page2, page3], staff, 1);

assert.equal(res.trackingCode, '672676243', 'Tracking code should match Page 1');
assert.equal(res.receiptDateJalali, '1405/08/28', 'Receipt date should match Page 1');
assert.equal(res.expectedCount, 42, 'Expected count should match Page 1');
assert.equal(res.periodText, 'مهر ۱۴۰۵', 'Period should match Page 1');
assert.equal(res.summaryUnemployment3Pct, 219279253, '3% unemployment share must match Page 1');
assert.equal(res.summaryEmployer20Pct, 1461861685, '20% employer share must match Page 1');
assert.equal(res.summaryEmployee7Pct, 511651590, '7% employee share must match Page 1');
assert.equal(res.summaryTotal30Pct, 2192792528, '30% total share must match Page 1');
assert.equal(res.pdfTotalRial, 2192792528, 'pdfTotalRial must match Page 1 30% total');

// Test 3: Page 1 submitter MUST NOT become Row 1! Row 1 MUST be زهرا دهقانی بوانی
assert.equal(res.rows.length, 4, 'Should parse exactly the 4 employee rows from Pages 2-3 (never Page 1)');
assert.equal(res.rows[0].row_number, 1, 'First row must be ردیف 1');
assert.equal(res.rows[0].full_name, 'زهرا دهقانی بوانی', 'Row 1 must be top row of Page 2');
assert.equal(res.rows[0].national_id, '1199659795');
assert.equal(res.rows[0].insurance_code, '0077556426');
assert.equal(res.rows[0].days_worked, 25);
assert.equal(res.rows[0].wage_rial, 186046250);
assert.equal(res.rows[0].employee_share_rial, 13023238, 'Exact 7% column value');
assert.equal(res.rows[0].employer_share_rial, 37209250, 'Exact 20% share');
assert.equal(res.rows[0].unemployment_rial, 5581387, 'Exact 3% share (zero drift)');
assert.equal(res.rows[0].total_rial, 55813875, 'Exact 30% total = 186,046,250 * 0.30');
assert.equal(
  res.rows[0].employee_share_rial + res.rows[0].employer_share_rial + res.rows[0].unemployment_rial,
  res.rows[0].total_rial,
  'Shares must sum exactly to total_rial'
);

// Test 4: Row 5 insurance code with missing leading zeros MUST NOT be treated as wage
const row5 = res.rows.find((r) => r.row_number === 5);
assert.ok(row5, 'Row 5 must exist');
assert.equal(row5.wage_rial, 43651100, 'Gross wage must be 43,651,100 (NOT insurance code 77,578,633)');
assert.equal(row5.total_rial, Math.round(43651100 * 0.30), 'Row 5 total must be exact 30% of 43,651,100');
assert.equal(row5.insurance_code, '0077578633', 'Insurance code must be padded back to 10 digits');

// Test 5: Page 3 continuation row parsed with reused column map
const row42 = res.rows.find((r) => r.row_number === 42);
assert.ok(row42, 'Row 42 from Page 3 must be parsed using Page 2 column map');
assert.equal(row42.full_name, 'اعظم شاملی');
assert.equal(row42.total_rial, Math.round(89302200 * 0.30));

// Test 6: Direct extractTaminHeaderMeta with Persian digits & reversed order
const metaCheck = extractTaminHeaderMeta(
  'جمع (۳۰٪) : ۲۱۹۲۷۹۲۵۲۸\nحق بیمه بیکاری (۳٪) : ۲۱۹۲۷۹۲۵۳\nحق بیمه سهم کارفرما (۲۰٪) : ۱۴۶۱۸۶۱۶۸۵\nحق بیمه سهم بیمه شده (۷٪) : ۵۱۱۶۵۱۵۹۰'
);
assert.equal(metaCheck.summaryTotal30Pct, 2192792528);

fs.rmSync(outDir, { recursive: true, force: true });
console.log('ALL INSURANCE PDF PARSER TESTS PASSED');
