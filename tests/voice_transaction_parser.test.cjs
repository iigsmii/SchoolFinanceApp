/* Unit tests for Hesabgo-style Persian voice transaction parser & normalizer. */
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { execFileSync } = require('child_process');

const outDir = '/tmp/tsc_voice_test_' + process.pid;
fs.rmSync(outDir, { recursive: true, force: true });

execFileSync(
  path.join(process.cwd(), 'node_modules/.bin/tsc'),
  [
    'src/utils/voiceTransactionParser.ts',
    '--outDir', outDir,
    '--module', 'commonjs',
    '--moduleResolution', 'node',
    '--target', 'ES2020',
    '--esModuleInterop',
    '--skipLibCheck',
  ],
  { cwd: process.cwd(), stdio: 'pipe' }
);

const {
  parsePersianAmountFromText,
  resolvePersianDateFromText,
  resolvePersianDateDetails,
  extractTrackingCodeFromText,
  parsePersianTransactionLocally,
  normalizeParsedVoiceTransaction,
} = require(path.join(outDir, 'voiceTransactionParser.js'));

const sampleContext = {
  todayJalali: '1405/09/15',
  defaultSchoolId: 1,
  schools: [
    { id: 1, name: 'دبستان دخترانه نور ۱' },
    { id: 2, name: 'دبستان پسرانه نور ۲' },
    { id: 3, name: 'دبستان تبیان ۱' },
  ],
  categories: [
    { id: '1', name: 'لوازم‌التحریر و اداری' },
    { id: '2', name: 'ایاب و ذهاب و حمل‌ونقل' },
    { id: '3', name: 'قبوض و انرژی' },
    { id: '4', name: 'پذیرایی و جلسات' },
    { id: '5', name: 'سایر هزینه‌ها' },
  ],
  students: [
    { id: 101, name: 'علی یزدانی', grade: 'ششم', school_id: 2 },
    { id: 102, name: 'فاطمه احمدی', grade: 'سوم', school_id: 1 },
    { id: 103, name: 'زهرا کریمی', grade: 'چهارم', school_id: 3 },
  ],
};

try {
  // 1. Toman vs Rial amount parsing
  {
    const a1 = parsePersianAmountFromText('دویست و پنجاه هزار تومان بابت خرید ماژیک');
    assert.equal(a1.amountRial, 2_500_000);
    assert.equal(a1.currencySpoken, 'toman');

    const a2 = parsePersianAmountFromText('۳ میلیون شهریه علی');
    assert.equal(a2.amountRial, 30_000_000);
    assert.equal(a2.currencySpoken, 'assumed_toman');

    const a3 = parsePersianAmountFromText('یک و نیم میلیون تومن کرایه');
    assert.equal(a3.amountRial, 15_000_000);
    assert.equal(a3.currencySpoken, 'toman');

    const a4 = parsePersianAmountFromText('پانصد هزار ریال کارمزد بانک');
    assert.equal(a4.amountRial, 500_000);
    assert.equal(a4.currencySpoken, 'rial');

    const a5 = parsePersianAmountFromText('تاریخ 1405/09/12 مبلغ ۲۵۰,۰۰۰ تومان کد پیگیری 482910');
    assert.equal(a5.amountRial, 2_500_000);

    // Ensure spaced long tracking code is NOT mistaken for monetary amount
    const a6 = parsePersianAmountFromText('سه میلیون تومان شهریه علی یزدانی کد پیگیری ۹۸۷۶ ۵۴۳۲ ۱۰۹۸ ۷۶۵۴');
    assert.equal(a6.amountRial, 30_000_000);
  }

  // 2. Jalali relative & named date resolution + date_explicit flag
  {
    assert.equal(resolvePersianDateFromText('امروز خرید ماژیک', '1405/09/15'), '1405/09/15');
    assert.equal(resolvePersianDateFromText('دیروز واریز شهریه', '1405/09/15'), '1405/09/14');
    assert.equal(resolvePersianDateFromText('پریروز قبض آب', '1405/09/15'), '1405/09/13');
    assert.equal(resolvePersianDateFromText('۳ روز پیش خرید کاغذ', '1405/09/15'), '1405/09/12');
    assert.equal(resolvePersianDateFromText('۱۲ آذر فیش شهریه', '1405/09/15'), '1405/09/12');
    assert.equal(resolvePersianDateFromText('تاریخ 1405/9/2 واریز', '1405/09/15'), '1405/09/02');

    assert.equal(resolvePersianDateDetails('شهریه علی یزدانی ۳ میلیون تومان', '1405/09/15').explicit, false);
    assert.equal(resolvePersianDateDetails('امروز شهریه علی یزدانی ۳ میلیون تومان', '1405/09/15').explicit, true);
    assert.equal(resolvePersianDateDetails('۱۴۰۵/۰۹/۱۲ شهریه علی', '1405/09/15').explicit, true);
  }

  // 3. Tracking code extraction (short, long, spaced, hyphenated, and spoken Persian digits)
  {
    assert.equal(extractTrackingCodeFromText('کارت خوان کد پیگیری ۴۸۲۹۱۰ انجام شد'), '482910');
    assert.equal(extractTrackingCodeFromText('شماره ارجاع 99123456 ثبت شد'), '99123456');
    assert.equal(
      extractTrackingCodeFromText('کد پیگیری ۹۸۷۶ ۵۴۳۲ ۱۰۹۸ ۷۶۵۴ برای شهریه'),
      '9876543210987654'
    );
    assert.equal(
      extractTrackingCodeFromText('شماره پیگیری 1234-5678-9012-3456-7890 مبلغ ۲ میلیون'),
      '12345678901234567890'
    );
    assert.equal(
      extractTrackingCodeFromText('کد پیگیری است یک دو سه چهار پنج شش هفت هشت نه صفر'),
      '1234567890'
    );
  }

  // 4. End-to-end local parsing: Expense from personal account
  {
    const res = parsePersianTransactionLocally(
      'دیروز پانصد هزار تومان کرایه اسنپ برای مدرسه نور ۱ از جیب خودم کد پیگیری ۷۷۴۴۱۱',
      sampleContext
    );
    assert.equal(res.kind, 'expense');
    assert.equal(res.school_id, 1);
    assert.equal(res.category_id, '2');
    assert.equal(res.amount_rial, 5_000_000);
    assert.equal(res.jalali_date, '1405/09/14');
    assert.equal(res.date_explicit, true);
    assert.equal(res.payment_source, 'own');
    assert.equal(res.tracking_code, '774411');
  }

  // 5. End-to-end local parsing: Tuition payment without date leaves date_explicit=false & parses 16-digit tracking
  {
    const res = parsePersianTransactionLocally(
      '۳ میلیون تومان شهریه علی یزدانی مدرسه نور ۲ با کارت به کارت شماره پیگیری ۱۲۳۴ ۵۶۷۸ ۹۰۱۲ ۳۴۵۶',
      sampleContext
    );
    assert.equal(res.kind, 'tuition');
    assert.equal(res.student_id, 101);
    assert.equal(res.student_name, 'علی یزدانی');
    assert.equal(res.school_id, 2);
    assert.equal(res.amount_rial, 30_000_000);
    assert.equal(res.date_explicit, false);
    assert.equal(res.payment_method, 'کارت به کارت');
    assert.equal(res.tracking_code, '1234567890123456');
  }

  // 6. Normalizer guards against out-of-range AI outputs & truncated tracking code fallback
  {
    const normalized = normalizeParsedVoiceTransaction(
      {
        transcript: 'شهریه فاطمه احمدی کد پیگیری ۹۹۸۸ ۷۷۶۶ ۵۵۴۴ ۳۳۲۲ ۱۱۰۰',
        kind: 'tuition',
        school_id: 9999,
        category_id: 'invalid',
        student_id: 9999,
        student_name: 'فاطمه احمدی',
        amount_rial: '1500000',
        currency_spoken: 'toman',
        jalali_date: 'invalid-date',
        payment_source: 'unknown',
        payment_method: 'کارت خوان',
        tracking_code: '9988',
        description: 'شهریه',
      },
      sampleContext
    );
    assert.equal(normalized.school_id, 1);
    assert.equal(normalized.student_id, 102);
    assert.equal(normalized.amount_rial, 1_500_000);
    assert.equal(normalized.jalali_date, '1405/09/15');
    assert.equal(normalized.date_explicit, false);
    assert.equal(normalized.payment_source, 'petty_cash');
    assert.equal(normalized.tracking_code, '99887766554433221100');
  }

  // 7. Spoken ordinal/cardinal Jalali dates, space-separated dates, yearless slash dates & دیشب
  {
    assert.deepEqual(
      resolvePersianDateDetails('پانزدهم آذر شهریه علی یزدانی', '1405/09/15'),
      { jalaliDate: '1405/09/15', explicit: true }
    );
    assert.deepEqual(
      resolvePersianDateDetails('بیست و پنجم دی ماه ۱۴۰۵ شهریه', '1405/09/15'),
      { jalaliDate: '1405/10/25', explicit: true }
    );
    assert.deepEqual(
      resolvePersianDateDetails('اول بهمن هزینه کاغذ', '1405/09/15'),
      { jalaliDate: '1405/11/01', explicit: true }
    );
    assert.deepEqual(
      resolvePersianDateDetails('تاریخ 1405 9 25 واریز', '1405/09/15'),
      { jalaliDate: '1405/09/25', explicit: true }
    );
    assert.deepEqual(
      resolvePersianDateDetails('تاریخ 25/9 شهریه', '1405/09/15'),
      { jalaliDate: '1405/09/25', explicit: true }
    );
    assert.deepEqual(
      resolvePersianDateDetails('دیشب قبض برق', '1405/09/15'),
      { jalaliDate: '1405/09/14', explicit: true }
    );
    assert.deepEqual(
      resolvePersianDateDetails('ده روز پیش خرید ماژیک', '1405/09/15'),
      { jalaliDate: '1405/09/05', explicit: true }
    );
  }

  // 8. Month "دی" must NOT falsely match "-دی" surnames, and spaced compound names must match accurately
  {
    const extContext = {
      ...sampleContext,
      students: [
        ...sampleContext.students,
        { id: 104, name: 'امیرحسین رضایی', grade: 'پنجم', school_id: 2 },
        { id: 105, name: 'امیرحسین محمدی', grade: 'پنجم', school_id: 1 },
      ],
    };
    const res1 = parsePersianTransactionLocally(
      'اول دی دو میلیون شهریه امیر حسین رضایی کد پیگیری 11223344',
      extContext
    );
    assert.equal(res1.student_id, 104);
    assert.equal(res1.student_name, 'امیرحسین رضایی');
    assert.equal(res1.jalali_date, '1405/10/01');
    assert.equal(res1.date_explicit, true);

    // Normalizer recovers exact student & ordinal date when AI picks wrong student_id or omits date_explicit
    const res2 = normalizeParsedVoiceTransaction(
      {
        transcript: 'بیست و یکم دی ماه سه میلیون شهریه زهرا کریمی کد پیگیری 44556677',
        kind: 'tuition',
        school_id: 1,
        student_id: 102, // wrong AI student ID (فاطمه احمدی)
        student_name: 'فاطمه احمدی',
        amount_rial: 30_000_000,
        currency_spoken: 'toman',
        jalali_date: '',
        date_explicit: false,
        payment_source: 'petty_cash',
        payment_method: 'کارت خوان',
        tracking_code: '44556677',
        description: 'شهریه',
      },
      extContext
    );
    assert.equal(res2.student_id, 103);
    assert.equal(res2.student_name, 'زهرا کریمی');
    assert.equal(res2.school_id, 3);
    assert.equal(res2.jalali_date, '1405/10/21');
    assert.equal(res2.date_explicit, true);
  }

  console.log('ALL VOICE TRANSACTION PARSER TESTS PASSED');
} finally {
  fs.rmSync(outDir, { recursive: true, force: true });
}
