import type { InsurancePdfRow, StaffMember } from '../types';
import { getStaffSchoolIds } from './staffHelpers';
import { latinDigits, toPersianDigits } from './jalali';

export interface ParsedInsurancePdfResult {
  rows: InsurancePdfRow[];
  periodText?: string;
  trackingCode?: string;
  receiptDateJalali?: string; // e.g. 1405/08/28
  expectedCount?: number;
  summaryEmployee7Pct?: number;
  summaryEmployer20Pct?: number;
  summaryUnemployment3Pct?: number;
  summaryTotal30Pct?: number;
  pdfTotalRial: number;
  extractedTextLength: number;
  pageCount: number;
  method: 'local_pdf' | 'ai_pdf' | 'empty';
  warning?: string;
}

export interface PdfTextItem {
  x: number;
  y: number;
  w: number;
  text: string;
}

export interface PdfRowBucket {
  y: number;
  items: PdfTextItem[];
  text: string;
}

/** Normalize Arabic Presentation Forms, Persian/Arabic characters, and whitespace for reliable matching. */
export function normalizePersianText(input: string): string {
  const nfkc = String(input || '').normalize('NFKC');
  return latinDigits(nfkc)
    .replace(/[يى]/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[\u200c\u200d\u200e\u200f\ufeff]/g, ' ')
    .replace(/[^\u0600-\u06FFa-zA-Z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Normalize digits/punctuation while preserving slashes, colons, commas, and percent signs for metadata regexes. */
function normalizeKeepPunct(input: string): string {
  return latinDigits(String(input || '').normalize('NFKC'))
    .replace(/[يى]/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/[\u064B-\u065F\u0670\u0640\u200c\u200d\u200e\u200f\ufeff]/g, '')
    .replace(/(\d)\s*([,،٬])\s*(\d)/g, '$1,$3')
    .replace(/[،٬]/g, ',')
    .replace(/٪/g, '%')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanDigits(input: string): string {
  return latinDigits(String(input || '').normalize('NFKC')).replace(/\D/g, '');
}

function isValidIranianNationalId(code: string): boolean {
  if (!/^\d{10}$/.test(code)) return false;
  if (/^(\d)\1{9}$/.test(code)) return false;
  const check = Number(code[9]);
  let sum = 0;
  for (let i = 0; i < 9; i++) {
    sum += Number(code[i]) * (10 - i);
  }
  const rem = sum % 11;
  return (rem < 2 && check === rem) || (rem >= 2 && check === 11 - rem);
}

function reverseString(str: string): string {
  return Array.from(str).reverse().join('');
}

function tokenizeName(name: string): string[] {
  const stopWords = new Set(['خانم', 'اقای', 'آقای', 'دکتر', 'مهندس', 'سیده', 'سید', 'حاج', 'حاجی', 'کربلایی', 'مربی', 'معلم']);
  return normalizePersianText(name)
    .split(' ')
    .filter((t) => t.length >= 2 && !stopWords.has(t));
}

function scoreNameMatch(rawName: string, staffName: string): number {
  const normRaw = normalizePersianText(rawName);
  const normStaff = normalizePersianText(staffName);
  if (!normRaw || !normStaff) return 0;

  const compactRaw = normRaw.replace(/\s+/g, '');
  const compactStaff = normStaff.replace(/\s+/g, '');
  if (compactRaw === compactStaff) return 1;

  const revCompact = reverseString(normRaw).replace(/\s+/g, '');
  if (revCompact === compactStaff) return 0.98;

  const rawTokens = tokenizeName(normRaw);
  const staffTokens = tokenizeName(normStaff);
  if (!rawTokens.length || !staffTokens.length) return 0;

  const matched = staffTokens.filter((st) =>
    rawTokens.some((rt) => rt === st || (st.length >= 4 && rt.length >= 4 && (rt.includes(st) || st.includes(rt))))
  );
  if (matched.length === staffTokens.length && staffTokens.length >= 2) {
    // Prefer exact token count match over partial subset match
    return rawTokens.length === staffTokens.length ? 0.97 : 0.9;
  }
  if (matched.length >= 2 && matched.length / Math.max(staffTokens.length, rawTokens.length) >= 0.65) return 0.8;

  const revTokens = tokenizeName(reverseString(normRaw));
  const revMatched = staffTokens.filter((st) =>
    revTokens.some((rt) => rt === st || (st.length >= 4 && rt.length >= 4 && (rt.includes(st) || st.includes(rt))))
  );
  if (revMatched.length === staffTokens.length && staffTokens.length >= 2) {
    return revTokens.length === staffTokens.length ? 0.94 : 0.88;
  }
  if (revMatched.length >= 2 && revMatched.length / Math.max(staffTokens.length, revTokens.length) >= 0.65) return 0.78;

  return 0;
}

/** Matches a parsed PDF row to the best staff member in the app (national ID -> insurance code -> name). */
export function matchRowToStaff(
  row: Pick<InsurancePdfRow, 'full_name' | 'national_id' | 'insurance_code'>,
  staffMembers: StaffMember[]
): { staff?: StaffMember; confidence: InsurancePdfRow['match_confidence'] } {
  const rawNid = cleanDigits(row.national_id || '');
  const nid = rawNid.padStart(10, '0');
  const insCode = cleanDigits(row.insurance_code || '').replace(/^0+/, '');

  if (rawNid.length >= 8 && rawNid.length <= 10) {
    const exact = staffMembers.find((s) => {
      const sn = cleanDigits(s.national_id || '');
      return sn.length >= 8 && sn.padStart(10, '0') === nid;
    });
    if (exact) return { staff: exact, confidence: 'national_id' };
  }

  if (insCode.length >= 6) {
    const exact = staffMembers.find((s) => cleanDigits(s.insurance_code || '').replace(/^0+/, '') === insCode);
    if (exact) return { staff: exact, confidence: 'insurance_code' };
  }

  if (row.full_name) {
    let best: StaffMember | undefined;
    let bestScore = 0;
    for (const s of staffMembers) {
      const score = scoreNameMatch(row.full_name, s.name);
      if (score > bestScore) {
        bestScore = score;
        best = s;
      }
    }
    if (best && bestScore >= 0.75) {
      return { staff: best, confidence: 'name' };
    }
  }

  return { staff: undefined, confidence: 'none' };
}

export function attachStaffMatches(
  rows: InsurancePdfRow[],
  staffMembers: StaffMember[],
  fallbackSchoolId?: number
): InsurancePdfRow[] {
  return rows.map((row) => {
    const match = matchRowToStaff(row, staffMembers);
    const staffSchools = match.staff ? getStaffSchoolIds(match.staff) : [];
    const schoolId = match.staff?.school_id || staffSchools[0] || fallbackSchoolId || undefined;
    return {
      ...row,
      staff_id: match.staff?.id,
      staff_name: match.staff?.name,
      match_confidence: match.confidence,
      school_id: row.school_id || schoolId,
    };
  });
}

function parseIntMoney(str: string): number {
  const digits = cleanDigits(str);
  if (!digits) return 0;
  const n = Number(digits);
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

function parseMoneyTokens(line: string): number[] {
  const clean = normalizeKeepPunct(line);
  // Capture comma-formatted numbers (even with spaces collapsed) OR raw 6-12 digit numbers
  const matches = clean.match(/\b\d{1,3}(?:,\d{3})+\b|\b\d{6,12}\b/g) || [];
  return matches
    .map((m) => Number(m.replace(/\D/g, '')))
    .filter((n) => Number.isFinite(n) && n >= 100_000 && n <= 500_000_000_000);
}

/**
 * Computes exact Tamin Ejtemaei 30% breakdown from a gross wage and optional 7% employee share.
 * Guarantees employee_share + employer_share + unemployment === total_rial === Math.round(gross * 0.30)
 * with zero per-row rounding inflation.
 */
function buildSharesFromGross(gross: number, explicitEmp7?: number): {
  wage: number;
  emp: number;
  er: number;
  unemp: number;
  total: number;
} {
  const g = Math.max(0, Math.round(gross));
  if (g <= 0) return { wage: 0, emp: 0, er: 0, unemp: 0, total: 0 };
  const expectedEmp = Math.round(g * 0.07);
  const emp =
    explicitEmp7 && Math.abs(explicitEmp7 - expectedEmp) <= Math.max(100, g * 0.0005)
      ? Math.round(explicitEmp7)
      : expectedEmp;
  const total = Math.round(g * 0.3);
  const er = Math.round(g * 0.2);
  const unemp = Math.max(0, total - emp - er);
  return { wage: g, emp, er, unemp, total };
}

/**
 * Finds the exact Tamin Page 1 summary quadruple using the 3% : 7% : 20% : 30% invariant.
 * Works regardless of whether values sit on the next line, have commas, or RTL/LTR order flips.
 */
function findSummary30Quadruple(lines: string[]): {
  unemp3?: number;
  emp7?: number;
  er20?: number;
  total30?: number;
} {
  // Check each line and consecutive pair of lines first (tightest match)
  const candidates: string[] = [...lines];
  for (let i = 0; i < lines.length - 1; i++) {
    candidates.push(`${lines[i]} ${lines[i + 1]}`);
  }
  if (lines.length >= 4) {
    for (let i = 0; i <= lines.length - 4; i++) {
      candidates.push(lines.slice(i, i + 4).join(' '));
    }
  }

  for (const chunk of candidates) {
    const nums = parseMoneyTokens(chunk);
    if (nums.length < 4) continue;
    const unique = Array.from(new Set(nums)).sort((a, b) => a - b);
    for (let ti = unique.length - 1; ti >= 3; ti--) {
      const t = unique[ti];
      // Look for 3 smaller numbers summing to t in ~3:7:20 ratio (0.10, 0.2333, 0.6667 of t)
      const uHit = unique.find((x) => x < t && Math.abs(x / t - 3 / 30) < 0.005);
      const eHit = unique.find((x) => x < t && Math.abs(x / t - 7 / 30) < 0.005);
      const rHit = unique.find((x) => x < t && Math.abs(x / t - 20 / 30) < 0.005);
      if (uHit && eHit && rHit && Math.abs(uHit + eHit + rHit - t) <= 10) {
        return { unemp3: uHit, emp7: eHit, er20: rHit, total30: t };
      }
    }
  }
  return {};
}

/** Extracts Page 1 metadata from official Iranian Tamin Ejtemaei "رسید بیمه شدگان لیست اینترنتی". */
export function extractTaminHeaderMeta(fullText: string, pageLines: string[] = []): {
  periodText?: string;
  trackingCode?: string;
  receiptDateJalali?: string;
  expectedCount?: number;
  summaryEmployee7Pct?: number;
  summaryEmployer20Pct?: number;
  summaryUnemployment3Pct?: number;
  summaryTotal30Pct?: number;
} {
  const cleanText = normalizeKeepPunct(fullText);
  const norm = normalizePersianText(fullText);

  // Tracking code: "کد پیگیری لیست: 672676243"
  const trackingMatch =
    /کد\s*پیگیری(?:\s*لیست)?\s*[:：]?\s*(\d{5,18})/.exec(cleanText) ||
    /(\d{6,14})\s*[:：]?\s*تسیل\s*یریگیپ\s*دک/.exec(cleanText);
  const trackingCode = trackingMatch?.[1];

  // Date: "تاریخ : 1405/08/28" (put 2-digit branches FIRST so "28" is never truncated to "2"!)
  let receiptDateJalali: string | undefined;
  const dateMatch = /(14\d{2})\s*\/\s*(1[0-2]|0?[1-9])\s*\/\s*(3[01]|[12]\d|0?[1-9])(?!\d)/.exec(cleanText);
  if (dateMatch) {
    receiptDateJalali = `${dateMatch[1]}/${String(dateMatch[2]).padStart(2, '0')}/${String(dateMatch[3]).padStart(2, '0')}`;
  } else {
    const revDate = /(?<!\d)(3[01]|[12]\d|0?[1-9])\s*\/\s*(1[0-2]|0?[1-9])\s*\/\s*(14\d{2})(?!\d)/.exec(cleanText);
    if (revDate) {
      receiptDateJalali = `${revDate[3]}/${String(revDate[2]).padStart(2, '0')}/${String(revDate[1]).padStart(2, '0')}`;
    }
  }

  // Year & Month: "سال : 1405" and "ماه : مهر"
  const monthNames = ['فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور', 'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند'];
  let periodText: string | undefined;
  const yearMatch = /سال\s*[:：]?\s*(13\d{2}|14\d{2})/.exec(norm);
  const monthMatch = /ماه\s*[:：]?\s*(فروردین|اردیبهشت|خرداد|تیر|مرداد|شهریور|مهر|آبان|ابان|آذر|اذر|دی|بهمن|اسفند)/.exec(norm);
  if (yearMatch && monthMatch) {
    const m = monthMatch[1] === 'ابان' ? 'آبان' : monthMatch[1] === 'اذر' ? 'آذر' : monthMatch[1];
    periodText = `${m} ${toPersianDigits(yearMatch[1])}`;
  } else {
    for (const m of monthNames) {
      const mAlt = m === 'آبان' ? '(?:آبان|ابان)' : m === 'آذر' ? '(?:آذر|اذر)' : m;
      const rx = new RegExp(`(${mAlt})\\s*(?:ماه)?\\s*(13\\d{2}|14\\d{2})`);
      const hit = rx.exec(norm);
      if (hit) {
        periodText = `${m} ${toPersianDigits(hit[2])}`;
        break;
      }
    }
  }

  // Headcount: "تعداد نفرات : 42"
  const countMatch = /تعداد\s*نفرات\s*[:：]?\s*(\d{1,4})/.exec(norm);
  const expectedCount = countMatch ? Number(countMatch[1]) : undefined;

  // Exact summary shares via 3:7:20:30 mathematical invariant first (handles multi-line footer bar!)
  const linesToScan = pageLines.length ? pageLines : fullText.split('\n');
  const quad = findSummary30Quadruple(linesToScan);

  const pickAfterLabel = (pattern: RegExp): number | undefined => {
    const m = pattern.exec(cleanText);
    if (!m) return undefined;
    const n = Number(m[1].replace(/\D/g, ''));
    return Number.isFinite(n) && n >= 100_000 ? n : undefined;
  };

  const summaryUnemployment3Pct =
    quad.unemp3 || pickAfterLabel(/بیکاری\s*\(\s*3\s*%?\s*\)\s*[:：]?\s*([\d,]{6,15})/);
  const summaryEmployer20Pct =
    quad.er20 || pickAfterLabel(/کارفرما\s*\(\s*20\s*%?\s*\)\s*[:：]?\s*([\d,]{6,15})/);
  const summaryEmployee7Pct =
    quad.emp7 || pickAfterLabel(/بیمه\s*شده\s*\(\s*7\s*%?\s*\)\s*[:：]?\s*([\d,]{6,15})/);
  const summaryTotal30Pct =
    quad.total30 ||
    pickAfterLabel(/جمع\s*\(\s*30\s*%?\s*\)\s*[:：]?\s*([\d,]{6,15})/) ||
    (summaryEmployee7Pct && summaryEmployer20Pct && summaryUnemployment3Pct
      ? summaryEmployee7Pct + summaryEmployer20Pct + summaryUnemployment3Pct
      : undefined);

  return {
    periodText,
    trackingCode,
    receiptDateJalali,
    expectedCount,
    summaryEmployee7Pct,
    summaryEmployer20Pct,
    summaryUnemployment3Pct,
    summaryTotal30Pct,
  };
}

function isSummaryOrHeaderLine(line: string): boolean {
  const n = normalizePersianText(line);
  const rev = reverseString(n);
  const rx = /(جمع کل دستمزد|جمع روزهای کارکرد|جمع دستمزد|جمع مزایا|قابل پرداخت|مبلغ قابل|لیست کارکنان کارگاه|رسید بیمه شدگان|شماره کارگاه|کد کارگاه|نام کارگاه|کد شعبه|نام شعبه|نام استان|نرخ حق بیمه|استعلام اصالت|ردیف پیمان|طریقه ارسال|کاربر ارسال|شماره لیست|کد پیگیری|تعداد نفرات|ریز اطلاعات لیست|بسمه تعالی|حق بیمه بیکاری|سهم کارفرما|سهم بیمه شده|صفحه \d+ از \d+|نام و نام خانوادگی|مزایای ماهانه مشمول|دستمزد روزانه|دستمزد ماهانه)/;
  return rx.test(n) || rx.test(rev);
}

/** True when Page 1 is an official Tamin Ejtemaei receipt/summary cover page with no employee rows. */
function isTaminReceiptCoverPage(pageText: string, pageLines: string[]): boolean {
  const n = normalizePersianText(pageText);
  const rev = reverseString(n);
  const coverSignals = [
    /(رسید بیمه شدگان|لیست اینترنتی|ریز اطلاعات لیست|استعلام اصالت|eservice)/.test(n) ||
      /(رسید بیمه شدگان|لیست اینترنتی|ریز اطلاعات لیست)/.test(rev),
    /(تعداد نفرات|نرخ حق بیمه|جمع دستمزد و مزایای ماهانه)/.test(n) ||
      /(تعداد نفرات|نرخ حق بیمه)/.test(rev),
    /(کد کارگاه|نام کارگاه|کاربر ارسال کننده)/.test(n) ||
      /(کد کارگاه|نام کارگاه)/.test(rev),
    Boolean(findSummary30Quadruple(pageLines).total30),
  ];
  return coverSignals.filter(Boolean).length >= 2;
}

/**
 * Exact solver for Iranian Tamin Ejtemaei row amounts:
 * Columns: ردیف | کد ملی | نام و نام خانوادگی | شماره بیمه | شغل | کارکرد | دستمزد روزانه | دستمزد ماهانه | حق بیمه (7%) | مزایای ماهانه مشمول | جمع کل دستمزد و مزایا
 */
function solveTaminRowAmounts(amounts: number[], daysWorked?: number): {
  wage: number;
  emp: number;
  er: number;
  unemp: number;
  total: number;
} {
  const filtered = amounts.filter((a) => a >= 100_000 && a < 5_000_000_000);
  if (!filtered.length) return { wage: 0, emp: 0, er: 0, unemp: 0, total: 0 };

  const sortedDesc = [...filtered].sort((a, b) => b - a);

  // Best invariant: find gross candidate g where BOTH (a + b ≈ g) AND (x ≈ 0.07 * g) hold
  for (const g of sortedDesc) {
    const exact7 = filtered.find(
      (x) => x !== g && Math.abs(x - g * 0.07) <= Math.max(100, g * 0.0005)
    );
    if (!exact7) continue;
    let hasSumPair = false;
    for (let a = 0; a < sortedDesc.length; a++) {
      if (sortedDesc[a] >= g) continue;
      for (let b = a + 1; b < sortedDesc.length; b++) {
        if (Math.abs(sortedDesc[a] + sortedDesc[b] - g) <= 20) {
          hasSumPair = true;
          break;
        }
      }
      if (hasSumPair) break;
    }
    if (hasSumPair) {
      return buildSharesFromGross(g, exact7);
    }
  }

  // Secondary invariant: exact 7% match against any candidate gross (handles missing benefits/monthly column)
  for (const g of sortedDesc) {
    const exact7 = filtered.find(
      (x) => x !== g && Math.abs(x - g * 0.07) <= Math.max(100, g * 0.0005)
    );
    if (exact7) {
      return buildSharesFromGross(g, exact7);
    }
  }

  // Tertiary invariant: monthly_wage + benefits === gross
  for (let i = 0; i < sortedDesc.length; i++) {
    const g = sortedDesc[i];
    for (let a = i + 1; a < sortedDesc.length; a++) {
      for (let b = a + 1; b < sortedDesc.length; b++) {
        if (Math.abs(sortedDesc[a] + sortedDesc[b] - g) <= 20) {
          return buildSharesFromGross(g);
        }
      }
    }
  }

  // Generic 30% table fallback (7% + 20% + 3% = total)
  const unique = Array.from(new Set(filtered)).sort((a, b) => a - b);
  for (let i = unique.length - 1; i >= 0; i--) {
    const candidateTotal = unique[i];
    for (let a = 0; a < i; a++) {
      for (let b = a + 1; b < i; b++) {
        for (let c = b + 1; c < i; c++) {
          if (Math.abs(unique[a] + unique[b] + unique[c] - candidateTotal) <= 2000) {
            const parts = [unique[a], unique[b], unique[c]].sort((x, y) => x - y);
            return { wage: 0, unemp: parts[0], emp: parts[1], er: parts[2], total: candidateTotal };
          }
        }
      }
    }
  }

  const grossCandidate = sortedDesc[0];
  if (filtered.length === 1) {
    const t = filtered[0];
    const emp = Math.round((t * 7) / 30);
    const er = Math.round((t * 20) / 30);
    return { wage: 0, emp, er, unemp: t - emp - er, total: t };
  }

  const likelyTotal =
    daysWorked && daysWorked > 0 && grossCandidate > 35_000_000
      ? Math.round(grossCandidate * 0.3)
      : grossCandidate;
  const emp = Math.round((likelyTotal * 7) / 30);
  const er = Math.round((likelyTotal * 20) / 30);
  return {
    wage: grossCandidate > likelyTotal ? grossCandidate : 0,
    emp,
    er,
    unemp: likelyTotal - emp - er,
    total: likelyTotal,
  };
}

const JOB_TITLE_TOKENS = new Set([
  'مربی', 'کمک', 'مهد', 'کودک', 'مستخدم', 'متصدی', 'خدمات', 'حسابدار', 'معلم', 'آموزگار',
  'مدیر', 'معاون', 'دفتری', 'اداری', 'نگهبان', 'سرایدار', 'راننده', 'مربیگری', 'مشاور',
]);

function cleanExtractedName(raw: string): string {
  const norm = normalizePersianText(raw);
  const parts = norm.split(' ').filter((w) => {
    if (!/^[\u0600-\u06FF]{1,}$/.test(w)) return false;
    if (w.length === 1 && w !== 'و') return false;
    if (/^(ریال|تومان|روز|کارکرد|سهم|بیمه|مزد|ماهیانه|ماهانه|روزانه|شغل|ردیف|نام|خانوادگی|کدملی|ملی|شماره|تامین|اجتماعی|جمع|مزایا|مشمول|کل)$/.test(w)) {
      return false;
    }
    return true;
  });
  while (parts.length > 2 && JOB_TITLE_TOKENS.has(parts[parts.length - 1])) {
    parts.pop();
  }
  return parts.slice(0, 5).join(' ').trim();
}

type TaminColKey =
  | 'row_no'
  | 'national_id'
  | 'full_name'
  | 'insurance_code'
  | 'job'
  | 'days'
  | 'daily_wage'
  | 'monthly_wage'
  | 'ins_7'
  | 'benefits'
  | 'gross';

interface ColumnAnchor {
  key: TaminColKey;
  xCenter: number;
}

/** Joins text items inside one horizontal line (sorted right-to-left) cleanly without splitting numbers/words. */
export function joinRowBucketItems(items: PdfTextItem[]): string {
  if (!items.length) return '';
  const sorted = [...items].sort((a, b) => b.x - a.x);
  let out = sorted[0].text;
  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1];
    const curr = sorted[i];
    const gap = prev.x - (curr.x + Math.max(0, curr.w));
    const prevEndsComma = /[,،٬]$/.test(prev.text);
    const currStartsComma = /^[,،٬]/.test(curr.text);
    const bothDigitLike = /^[\d۰-۹٠-٩,،٬]+$/.test(prev.text) && /^[\d۰-۹٠-٩,،٬]+$/.test(curr.text);
    if ((bothDigitLike && gap < 4) || prevEndsComma || currStartsComma || (gap >= -2 && gap < 1.2)) {
      out += curr.text;
    } else {
      out += ` ${curr.text}`;
    }
  }
  return out.replace(/\s+/g, ' ').trim();
}

/** Groups pdfjs text content items into visual rows using a tight Y tolerance. */
export function buildRowBuckets(rawItems: PdfTextItem[], yTolerance = 3.5): PdfRowBucket[] {
  const buckets: Array<{ y: number; items: PdfTextItem[] }> = [];
  for (const item of rawItems) {
    const txt = String(item.text || '').trim();
    if (!txt) continue;
    let bucket = buckets.find((b) => Math.abs(b.y - item.y) <= yTolerance);
    if (!bucket) {
      bucket = { y: item.y, items: [] };
      buckets.push(bucket);
    }
    bucket.items.push({ ...item, text: txt });
  }
  buckets.sort((a, b) => b.y - a.y);
  return buckets.map((b) => {
    const sorted = [...b.items].sort((x, y) => y.x - x.x);
    return {
      y: b.y,
      items: sorted,
      text: joinRowBucketItems(sorted),
    };
  });
}

/**
 * Detects column X-centers from the official Tamin table header rows (handles 2-row merged headers like
 * "دستمزد" over "روزانه | ماهانه").
 */
function detectTaminColumnMap(buckets: PdfRowBucket[]): { columns: ColumnAnchor[]; headerEndIndex: number } | null {
  let headerStart = -1;
  for (let i = 0; i < Math.min(12, buckets.length); i++) {
    const n = normalizePersianText(buckets[i].text);
    const rev = reverseString(n);
    const matches = [
      /(کد ملی|ملی)/.test(n) || /ملی/.test(rev),
      /(شماره بیمه|بیمه)/.test(n) || /بیمه/.test(rev),
      /(کارکرد)/.test(n) || /کارکرد/.test(rev),
      /(دستمزد|مزایا)/.test(n) || /(دستمزد|مزایا)/.test(rev),
      /(حق بیمه)/.test(n) || /حق بیمه/.test(rev),
    ].filter(Boolean).length;
    if (matches >= 3) {
      headerStart = i;
      break;
    }
  }
  if (headerStart === -1) return null;

  // Include an immediately following sub-header line if it contains "روزانه" / "ماهانه" / "مشمول" / "و مزایا"
  let headerEnd = headerStart;
  if (headerStart + 1 < buckets.length) {
    const nextNorm = normalizePersianText(buckets[headerStart + 1].text);
    const nextRev = reverseString(nextNorm);
    const hasNoNationalId = !/\b\d{8,10}\b/.test(latinDigits(buckets[headerStart + 1].text));
    if (
      hasNoNationalId &&
      (/(روزانه|ماهانه|مشمول|مزایا)/.test(nextNorm) || /(روزانه|ماهانه|مشمول|مزایا)/.test(nextRev))
    ) {
      headerEnd = headerStart + 1;
    }
  }

  // Group items from the header line(s) by X to detect exact column centers
  const headerItems: PdfTextItem[] = [];
  for (let i = headerStart; i <= headerEnd; i++) {
    headerItems.push(...buckets[i].items);
  }

  const centerOf = (it: PdfTextItem) => it.x + Math.max(0, it.w) / 2;
  const clusters: Array<{ xs: number[]; texts: string[] }> = [];
  for (const it of headerItems) {
    const c = centerOf(it);
    let cl = clusters.find((k) => Math.abs(k.xs.reduce((s, v) => s + v, 0) / k.xs.length - c) <= 18);
    if (!cl) {
      cl = { xs: [], texts: [] };
      clusters.push(cl);
    }
    cl.xs.push(c);
    cl.texts.push(it.text);
  }

  const findClusterX = (predicate: (norm: string, rev: string) => boolean): number | undefined => {
    for (const cl of clusters) {
      const joined = normalizePersianText(cl.texts.join(' '));
      const rev = reverseString(joined);
      if (predicate(joined, rev)) {
        return cl.xs.reduce((s, v) => s + v, 0) / cl.xs.length;
      }
    }
    return undefined;
  };

  // Match distinct column labels (order-sensitive to avoid "حق بیمه" matching "شماره بیمه")
  const rawAnchors: Array<{ key: TaminColKey; x?: number }> = [
    { key: 'row_no', x: findClusterX((n, r) => /ردیف/.test(n) || /ردیف/.test(r)) },
    { key: 'national_id', x: findClusterX((n, r) => /ملی/.test(n) || /ملی/.test(r)) },
    { key: 'full_name', x: findClusterX((n, r) => /(خانوادگی|نام و نام)/.test(n) || /خانوادگی/.test(r)) },
    { key: 'insurance_code', x: findClusterX((n, r) => /شماره/.test(n) || /شماره/.test(r)) },
    { key: 'job', x: findClusterX((n, r) => /شغل/.test(n) || /شغل/.test(r)) },
    { key: 'days', x: findClusterX((n, r) => /کارکرد/.test(n) || /کارکرد/.test(r)) },
    { key: 'daily_wage', x: findClusterX((n, r) => /روزانه/.test(n) || /روزانه/.test(r)) },
    {
      key: 'monthly_wage',
      x: findClusterX(
        (n, r) => (/ماهانه/.test(n) && !/مزایا/.test(n)) || (/ماهانه/.test(r) && !/مزایا/.test(r))
      ),
    },
    { key: 'ins_7', x: findClusterX((n, r) => /حق/.test(n) || /حق/.test(r)) },
    {
      key: 'benefits',
      x: findClusterX(
        (n, r) => (/مزایا/.test(n) && !/جمع/.test(n) && !/کل/.test(n)) || (/مزایا/.test(r) && !/جمع/.test(r))
      ),
    },
    { key: 'gross', x: findClusterX((n, r) => /(جمع|کل)/.test(n) || /(جمع|کل)/.test(r)) },
  ];

  const columns: ColumnAnchor[] = rawAnchors
    .filter((a): a is { key: TaminColKey; x: number } => typeof a.x === 'number' && Number.isFinite(a.x))
    .map((a) => ({ key: a.key, xCenter: a.x }))
    // Keep strictly descending X (right-to-left)
    .sort((a, b) => b.xCenter - a.xCenter);

  // Need at least national_id/name + gross/ins_7/days to trust geometric parsing
  const keys = new Set(columns.map((c) => c.key));
  const hasIdentity = keys.has('national_id') || keys.has('full_name');
  const hasAmounts = [keys.has('gross'), keys.has('ins_7'), keys.has('benefits'), keys.has('monthly_wage')].filter(Boolean).length >= 2;
  if (!hasIdentity || !hasAmounts) return null;

  return { columns, headerEndIndex: headerEnd };
}

function assignRowToColumns(bucket: PdfRowBucket, columns: ColumnAnchor[]): Partial<Record<TaminColKey, string>> {
  const map: Partial<Record<TaminColKey, PdfTextItem[]>> = {};
  for (const item of bucket.items) {
    const cx = item.x + Math.max(0, item.w) / 2;
    let bestCol = columns[0];
    let bestDist = Infinity;
    for (const col of columns) {
      const dist = Math.abs(cx - col.xCenter);
      if (dist < bestDist) {
        bestDist = dist;
        bestCol = col;
      }
    }
    if (!map[bestCol.key]) map[bestCol.key] = [];
    map[bestCol.key]!.push(item);
  }
  const out: Partial<Record<TaminColKey, string>> = {};
  for (const [k, items] of Object.entries(map)) {
    if (items && items.length) {
      out[k as TaminColKey] = joinRowBucketItems(items);
    }
  }
  return out;
}

function parseRowWithColumnMap(
  bucket: PdfRowBucket,
  columns: ColumnAnchor[],
  fallbackIdx: number
): InsurancePdfRow | null {
  if (isSummaryOrHeaderLine(bucket.text)) return null;
  const cells = assignRowToColumns(bucket, columns);

  const rowNoRaw = cleanDigits(cells.row_no || '');
  const rowNo = rowNoRaw && Number(rowNoRaw) >= 1 && Number(rowNoRaw) <= 999 ? Number(rowNoRaw) : undefined;

  const nidRaw = cleanDigits(cells.national_id || '');
  const insRaw = cleanDigits(cells.insurance_code || '');
  const nationalId = nidRaw.length >= 8 && nidRaw.length <= 10 ? nidRaw.padStart(10, '0') : '';
  const insuranceCode = insRaw.length >= 6 && insRaw.length <= 12 ? insRaw.padStart(10, '0') : '';

  const daysRaw = cleanDigits(cells.days || '');
  const daysNum = Number(daysRaw);
  const daysWorked = daysNum >= 1 && daysNum <= 31 ? daysNum : undefined;

  const monthly = parseIntMoney(cells.monthly_wage || '');
  const benefits = parseIntMoney(cells.benefits || '');
  const ins7 = parseIntMoney(cells.ins_7 || '');
  const grossCell = parseIntMoney(cells.gross || '');

  // Cross-verify gross: prefer grossCell if coherent with monthly+benefits or 7%, else monthly+benefits
  let gross = grossCell;
  const sumMB = monthly > 0 && benefits >= 0 ? monthly + benefits : 0;
  if (gross <= 0 && sumMB > 0) {
    gross = sumMB;
  } else if (sumMB > 0 && Math.abs(sumMB - gross) > 100 && ins7 > 0) {
    if (Math.abs(Math.round(sumMB * 0.07) - ins7) <= Math.max(100, sumMB * 0.001)) {
      gross = sumMB;
    }
  }

  let amt = { wage: 0, emp: 0, er: 0, unemp: 0, total: 0 };
  if (gross >= 100_000) {
    amt = buildSharesFromGross(gross, ins7 || undefined);
  } else {
    // Strictly collect ONLY numeric values from wage/benefit/insurance columns (never national_id or insurance_code!)
    const moneyCandidates = [
      parseIntMoney(cells.daily_wage || ''),
      monthly,
      ins7,
      benefits,
      grossCell,
    ].filter((n) => n >= 100_000 && n < 5_000_000_000);
    if (moneyCandidates.length > 0) {
      amt = solveTaminRowAmounts(moneyCandidates, daysWorked);
    }
  }

  const rawName = (cells.full_name || '').trim();
  const fullName = cleanExtractedName(rawName) || rawName;
  const hasIdentity = Boolean(nationalId || (fullName && fullName.length >= 3));
  if (!hasIdentity || amt.total <= 0) return null;

  return {
    row_id: `ins-row-${Date.now()}-${fallbackIdx}`,
    row_number: rowNo,
    full_name: fullName || `ردیف ${rowNo || fallbackIdx}`,
    national_id: nationalId || undefined,
    insurance_code: insuranceCode || undefined,
    days_worked: daysWorked,
    wage_rial: amt.wage || undefined,
    employee_share_rial: amt.emp,
    employer_share_rial: amt.er,
    unemployment_rial: amt.unemp,
    total_rial: amt.total,
    included: true,
  };
}

function parseLinesIntoInsuranceRowsFallback(lines: string[], staffMembers: StaffMember[]): InsurancePdfRow[] {
  const rows: InsurancePdfRow[] = [];
  const seenKeys = new Set<string>();
  let idx = 0;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.length < 10) continue;
    if (isSummaryOrHeaderLine(line)) continue;

    const clean = normalizeKeepPunct(line);
    // Extract 8-10 digit unformatted ID tokens (without commas — commas indicate money!)
    const rawIdTokens: string[] = clean.match(/(?<![\d,])\d{8,10}(?![\d,])/g) || [];
    const tenDigitTokens = rawIdTokens.filter((t) => t.length === 10);
    const nationalId =
      tenDigitTokens.find((c) => isValidIranianNationalId(c)) ||
      tenDigitTokens[0] ||
      rawIdTokens[0]?.padStart(10, '0') ||
      '';
    const insuranceRaw =
      rawIdTokens.find((c) => c.padStart(10, '0') !== nationalId && c !== nationalId) || '';
    const insuranceCode = insuranceRaw ? insuranceRaw.padStart(10, '0') : '';

    // Never let raw unformatted ID tokens leak into monetary amounts!
    const lineWithoutIds = rawIdTokens.reduce<string>((acc, tok) => acc.replace(tok, ' '), clean);

    // Best staff name match (not first match!)
    let bestStaffName = '';
    let bestScore = 0;
    const cleanedNameCandidate = cleanExtractedName(line);
    for (const st of staffMembers) {
      const sc = scoreNameMatch(cleanedNameCandidate || line, st.name);
      if (sc > bestScore) {
        bestScore = sc;
        bestStaffName = st.name;
      }
    }
    const extractedName = bestScore >= 0.85 ? bestStaffName : cleanedNameCandidate;

    // Leading row number (rightmost small integer) and days worked (1..31)
    const leadingMatch = /^(\d{1,3})\s+/.exec(clean);
    const rowNo = leadingMatch ? Number(leadingMatch[1]) : undefined;
    const smallInts = (clean.match(/(?<![\d,/])([1-9]|[12]\d|3[01])(?![\d,/])/g) || []).map(Number);
    const daysWorked = rowNo && smallInts[0] === rowNo && smallInts.length >= 2 ? smallInts[1] : smallInts[0];

    const rawMoney = parseMoneyTokens(lineWithoutIds);
    const hasIdentity = Boolean(nationalId || bestScore >= 0.85);
    if (!hasIdentity || rawMoney.length === 0) continue;

    const dedupeKey = nationalId || `${normalizePersianText(extractedName)}_${rawMoney[0]}`;
    if (seenKeys.has(dedupeKey)) continue;
    seenKeys.add(dedupeKey);

    const amt = solveTaminRowAmounts(rawMoney, daysWorked);
    if (amt.total <= 0) continue;

    idx += 1;
    rows.push({
      row_id: `ins-row-${Date.now()}-${idx}`,
      row_number: rowNo,
      full_name: extractedName || `ردیف ${rowNo || idx}`,
      national_id: nationalId || undefined,
      insurance_code: insuranceCode || undefined,
      days_worked: daysWorked,
      wage_rial: amt.wage || undefined,
      employee_share_rial: amt.emp,
      employer_share_rial: amt.er,
      unemployment_rial: amt.unemp,
      total_rial: amt.total,
      included: true,
    });
  }

  return rows;
}

/**
 * Pure entry point that parses already-extracted per-page pdfjs row buckets.
 * Exported so unit tests can verify exact Tamin Ejtemaei Page 1 + Page 2+ geometry without a browser.
 */
export function parseInsurancePdfPages(
  pages: PdfRowBucket[][],
  staffMembers: StaffMember[],
  fallbackSchoolId?: number
): ParsedInsurancePdfResult {
  const pageTexts = pages.map((buckets) => buckets.map((b) => b.text).join('\n'));
  const fullText = pageTexts.join('\n');
  const firstPageLines = pages[0]?.map((b) => b.text) || [];

  // Extract metadata primarily from Page 1 (fall back to fullText only if Page 1 lacks something)
  const p1Meta = extractTaminHeaderMeta(pageTexts[0] || '', firstPageLines);
  const allMeta =
    !p1Meta.summaryTotal30Pct || !p1Meta.expectedCount || !p1Meta.trackingCode || !p1Meta.periodText
      ? extractTaminHeaderMeta(fullText, pages.flat().map((b) => b.text))
      : p1Meta;
  const meta = {
    periodText: p1Meta.periodText || allMeta.periodText,
    trackingCode: p1Meta.trackingCode || allMeta.trackingCode,
    receiptDateJalali: p1Meta.receiptDateJalali || allMeta.receiptDateJalali,
    expectedCount: p1Meta.expectedCount || allMeta.expectedCount,
    summaryEmployee7Pct: p1Meta.summaryEmployee7Pct || allMeta.summaryEmployee7Pct,
    summaryEmployer20Pct: p1Meta.summaryEmployer20Pct || allMeta.summaryEmployer20Pct,
    summaryUnemployment3Pct: p1Meta.summaryUnemployment3Pct || allMeta.summaryUnemployment3Pct,
    summaryTotal30Pct: p1Meta.summaryTotal30Pct || allMeta.summaryTotal30Pct,
  };

  // CRITICAL: Skip Page 1 completely when it is the Tamin receipt/summary cover page!
  const skipFirstPage =
    pages.length >= 2 && isTaminReceiptCoverPage(pageTexts[0] || '', firstPageLines);
  const employeePages = skipFirstPage ? pages.slice(1) : pages;

  // Attempt exact column-geometry parsing across employee pages (reuse Page 2's column map for Page 3+)
  let sharedColumnMap: ColumnAnchor[] | null = null;
  const geoRows: InsurancePdfRow[] = [];
  const seenGeoKeys = new Set<string>();
  let fallbackCounter = 0;

  for (const pageBuckets of employeePages) {
    const detected = detectTaminColumnMap(pageBuckets);
    const activeColumns = detected?.columns || sharedColumnMap;
    if (detected?.columns) {
      sharedColumnMap = detected.columns;
    }
    if (!activeColumns) continue;

    const startIdx = detected ? detected.headerEndIndex + 1 : 0;
    for (let i = startIdx; i < pageBuckets.length; i++) {
      fallbackCounter += 1;
      const parsed = parseRowWithColumnMap(pageBuckets[i], activeColumns, fallbackCounter);
      if (!parsed) continue;
      const dedupeKey =
        parsed.national_id ||
        `${parsed.row_number || ''}_${normalizePersianText(parsed.full_name)}_${parsed.total_rial}`;
      if (seenGeoKeys.has(dedupeKey)) continue;
      seenGeoKeys.add(dedupeKey);
      geoRows.push(parsed);
    }
  }

  let rawRows: InsurancePdfRow[];
  if (geoRows.length > 0 && (!meta.expectedCount || geoRows.length >= Math.min(meta.expectedCount, 1))) {
    rawRows = geoRows;
  } else {
    const employeeLines = employeePages.flatMap((buckets) => buckets.map((b) => b.text));
    const fallbackRows = parseLinesIntoInsuranceRowsFallback(employeeLines, staffMembers);
    rawRows = fallbackRows.length > geoRows.length ? fallbackRows : geoRows;
  }

  // Always preserve official PDF row order (ردیف ۱, ۲, ۳, ...)
  if (rawRows.some((r) => typeof r.row_number === 'number' && r.row_number > 0)) {
    rawRows.sort((a, b) => {
      const na = a.row_number && a.row_number > 0 ? a.row_number : Number.MAX_SAFE_INTEGER;
      const nb = b.row_number && b.row_number > 0 ? b.row_number : Number.MAX_SAFE_INTEGER;
      return na - nb;
    });
  }

  const rows = attachStaffMatches(rawRows, staffMembers, fallbackSchoolId);
  const rowsSum = rows.reduce((s, r) => s + r.total_rial, 0);
  const pdfTotalRial = meta.summaryTotal30Pct || rowsSum;

  const warnings: string[] = [];
  if (fullText.trim().length < 40) {
    warnings.push('این فایل PDF احتمالاً تصویری (اسکن‌شده) است؛ از دکمه «تحلیل دقیق‌تر PDF» استفاده کنید.');
  } else if (rows.length === 0) {
    warnings.push('ردیف کارمندان به‌صورت خودکار در متن PDF تشخیص داده نشد؛ می‌توانید از «تحلیل دقیق‌تر PDF» یا افزودن دستی استفاده کنید.');
  } else {
    if (meta.expectedCount && rows.length !== meta.expectedCount) {
      warnings.push(
        `طبق رسید، تعداد نفرات ${toPersianDigits(meta.expectedCount)} نفر است اما ${toPersianDigits(rows.length)} ردیف خوانده شد. از «تحلیل دقیق‌تر PDF» استفاده کنید.`
      );
    }
    if (meta.summaryTotal30Pct && Math.abs(rowsSum - meta.summaryTotal30Pct) > 500) {
      warnings.push(
        `جمع ردیف‌ها (${rowsSum.toLocaleString('fa-IR')} ریال) با جمع ۳۰٪ صفحه اول رسید (${meta.summaryTotal30Pct.toLocaleString('fa-IR')} ریال) اختلاف دارد؛ لطفاً ردیف‌ها را بررسی یا از «تحلیل دقیق‌تر PDF» استفاده کنید.`
      );
    }
  }

  return {
    rows,
    ...meta,
    pdfTotalRial,
    extractedTextLength: fullText.trim().length,
    pageCount: pages.length,
    method: 'local_pdf',
    warning: warnings.length ? warnings.join(' ') : undefined,
  };
}

/**
 * Extracts all pages from an uploaded Tamin Ejtemaei PDF completely on-device via `pdfjs-dist`.
 */
export async function parseInsurancePdfLocally(
  file: File,
  staffMembers: StaffMember[],
  fallbackSchoolId?: number
): Promise<ParsedInsurancePdfResult> {
  const pdfjsLib = await import('pdfjs-dist');
  const workerMod = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
  pdfjsLib.GlobalWorkerOptions.workerSrc = workerMod.default;

  const buffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: buffer });
  const pdf = await loadingTask.promise;

  const pages: PdfRowBucket[][] = [];

  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p);
    const content = await page.getTextContent();
    const items: PdfTextItem[] = [];
    for (const rawItem of content.items as any[]) {
      const str = String(rawItem?.str || '').trim();
      if (!str) continue;
      items.push({
        x: Number(rawItem.transform?.[4] ?? 0),
        y: Number(rawItem.transform?.[5] ?? 0),
        w: Number(rawItem.width ?? 0),
        text: str,
      });
    }
    pages.push(buildRowBuckets(items, 3.5));
  }

  return parseInsurancePdfPages(pages, staffMembers, fallbackSchoolId);
}

/**
 * Optional online extraction via authenticated `/api/ai/parse-insurance-pdf` server route.
 * Best for scanned/image-only or complex Persian Tamin Ejtemaei PDFs.
 */
export async function parseInsurancePdfWithServer(
  file: File,
  staffMembers: StaffMember[],
  fallbackSchoolId?: number
): Promise<ParsedInsurancePdfResult> {
  const token =
    (typeof localStorage !== 'undefined' ? localStorage.getItem('school_finance_auth_token') : '') || '';
  if (!token) {
    throw new Error('برای تحلیل دقیق فایل PDF باید ابتدا آنلاین وارد سامانه شوید.');
  }

  const base64 = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      resolve(result.replace(/^data:[^;]+;base64,/i, ''));
    };
    reader.onerror = () => reject(new Error('خطا در خواندن فایل PDF'));
    reader.readAsDataURL(file);
  });

  const response = await fetch('/api/ai/parse-insurance-pdf', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      pdfBase64: base64,
      fileName: file.name,
      staff: staffMembers.slice(0, 300).map((s) => ({
        id: s.id,
        name: s.name,
        national_id: s.national_id || '',
        insurance_code: s.insurance_code || '',
      })),
    }),
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok || !payload?.success) {
    throw new Error(payload?.error || 'تحلیل فایل PDF روی سرور انجام نشد.');
  }

  const parsed = payload.parsed || {};
  const rawRows: InsurancePdfRow[] = Array.isArray(parsed.rows)
    ? parsed.rows
        .map((r: any, idx: number): InsurancePdfRow => {
          const wage = Math.max(0, Math.round(Number(r?.wage_rial || 0)));
          const rawEmp = Math.max(0, Math.round(Number(r?.employee_share_rial || 0)));
          const rawEr = Math.max(0, Math.round(Number(r?.employer_share_rial || 0)));
          const rawUnemp = Math.max(0, Math.round(Number(r?.unemployment_rial || 0)));
          const rowNo = Number(r?.row_number || 0) || idx + 1;

          let emp = rawEmp;
          let er = rawEr;
          let unemp = rawUnemp;
          let total = Math.max(0, Math.round(Number(r?.total_rial || 0)));

          if (wage > 0) {
            const exact = buildSharesFromGross(wage, rawEmp || undefined);
            emp = exact.emp;
            er = exact.er;
            unemp = exact.unemp;
            total = exact.total;
          } else {
            const computed = emp + er + unemp;
            total = total >= computed * 0.9 ? total : computed;
          }

          return {
            row_id: `ins-ai-${Date.now()}-${idx + 1}`,
            row_number: rowNo,
            full_name: String(r?.full_name || `ردیف ${rowNo}`).trim(),
            national_id: r?.national_id ? cleanDigits(String(r.national_id)).padStart(10, '0') : undefined,
            insurance_code: r?.insurance_code ? cleanDigits(String(r.insurance_code)).padStart(10, '0') : undefined,
            days_worked: Number(r?.days_worked || 0) || undefined,
            wage_rial: wage || undefined,
            employee_share_rial: emp,
            employer_share_rial: er,
            unemployment_rial: unemp,
            total_rial: total,
            included: total > 0,
          };
        })
        .filter((r: InsurancePdfRow) => r.total_rial > 0 || r.full_name)
    : [];

  rawRows.sort((a, b) => (a.row_number || 9999) - (b.row_number || 9999));

  const rows = attachStaffMatches(rawRows, staffMembers, fallbackSchoolId);
  const rowsSum = rows.reduce((s, r) => s + r.total_rial, 0);
  const summaryEmployee7Pct = Math.max(0, Math.round(Number(parsed.summary_employee_7_pct || 0))) || undefined;
  const summaryEmployer20Pct = Math.max(0, Math.round(Number(parsed.summary_employer_20_pct || 0))) || undefined;
  const summaryUnemployment3Pct = Math.max(0, Math.round(Number(parsed.summary_unemployment_3_pct || 0))) || undefined;
  const summaryTotal30Pct = Math.max(0, Math.round(Number(parsed.total_paid_rial || 0))) || undefined;
  const expectedCount = Number(parsed.expected_count || 0) || undefined;
  const totalPaid = summaryTotal30Pct || rowsSum;

  const warnings: string[] = [];
  if (expectedCount && rows.length !== expectedCount) {
    warnings.push(
      `طبق رسید، تعداد نفرات ${toPersianDigits(expectedCount)} نفر است اما ${toPersianDigits(rows.length)} ردیف خوانده شد.`
    );
  }
  if (summaryTotal30Pct && Math.abs(rowsSum - summaryTotal30Pct) > 500) {
    warnings.push(
      `جمع ردیف‌ها (${rowsSum.toLocaleString('fa-IR')} ریال) با جمع ۳۰٪ صفحه اول رسید (${summaryTotal30Pct.toLocaleString('fa-IR')} ریال) اختلاف دارد.`
    );
  }

  return {
    rows,
    periodText: typeof parsed.period_text === 'string' && parsed.period_text.trim() ? parsed.period_text.trim() : undefined,
    trackingCode: typeof parsed.tracking_code === 'string' && parsed.tracking_code.trim() ? cleanDigits(parsed.tracking_code) : undefined,
    receiptDateJalali:
      typeof parsed.receipt_date_jalali === 'string' && parsed.receipt_date_jalali.trim()
        ? latinDigits(parsed.receipt_date_jalali.trim())
        : undefined,
    expectedCount,
    summaryEmployee7Pct,
    summaryEmployer20Pct,
    summaryUnemployment3Pct,
    summaryTotal30Pct,
    pdfTotalRial: totalPaid,
    extractedTextLength: rows.length * 40,
    pageCount: 1,
    method: 'ai_pdf',
    warning: warnings.length ? warnings.join(' ') : undefined,
  };
}

/** Switches every row's active allocated amount between full 30% (bank transfer) and 23% (employer + unemployment only). */
export function applyInsuranceRateBasis(
  rows: InsurancePdfRow[],
  basis: 'full_30' | 'employer_23'
): InsurancePdfRow[] {
  return rows.map((r) => {
    const baseTotal =
      basis === 'employer_23'
        ? Math.max(0, r.employer_share_rial + r.unemployment_rial)
        : Math.max(0, r.employee_share_rial + r.employer_share_rial + r.unemployment_rial);
    return {
      ...r,
      total_rial: baseTotal > 0 ? baseTotal : r.total_rial,
    };
  });
}

/**
 * Proportionally adjusts every included row's total so the sum equals `targetTotalRial`
 * (handles rounding differences, penalties, or lump-sum receipts cleanly).
 */
export function allocateLumpSumProportionally(
  rows: InsurancePdfRow[],
  targetTotalRial: number
): InsurancePdfRow[] {
  const target = Math.max(0, Math.round(targetTotalRial));
  const included = rows.filter((r) => r.included);
  if (!included.length || target <= 0) return rows;

  const baseSum = included.reduce((s, r) => s + Math.max(0, r.total_rial), 0);
  if (baseSum <= 0) {
    const each = Math.floor(target / included.length);
    let rem = target - each * included.length;
    return rows.map((r) => {
      if (!r.included) return r;
      const amt = each + (rem > 0 ? 1 : 0);
      if (rem > 0) rem -= 1;
      return { ...r, total_rial: amt };
    });
  }

  let running = 0;
  const lastIncludedId = included[included.length - 1].row_id;
  return rows.map((r) => {
    if (!r.included) return r;
    if (r.row_id === lastIncludedId) {
      return { ...r, total_rial: Math.max(0, target - running) };
    }
    const scaled = Math.round((Math.max(0, r.total_rial) / baseSum) * target);
    running += scaled;
    return { ...r, total_rial: scaled };
  });
}

/** Computes exact per-school insurance totals taking multi-school splits into account. */
export function computeInsuranceSchoolTotals(
  rows: InsurancePdfRow[],
  schools: Array<{ id: number; name: string }>
): Array<{ school_id: number; school_name: string; amount: number; count: number }> {
  const map = new Map<number, { school_id: number; school_name: string; amount: number; staffSet: Set<string> }>();
  const nameOf = (sid: number) => schools.find((s) => s.id === sid)?.name || `مدرسه ${sid}`;

  const add = (sid: number, amt: number, rowId: string) => {
    if (!sid || amt <= 0) return;
    let bucket = map.get(sid);
    if (!bucket) {
      bucket = { school_id: sid, school_name: nameOf(sid), amount: 0, staffSet: new Set() };
      map.set(sid, bucket);
    }
    bucket.amount += Math.round(amt);
    bucket.staffSet.add(rowId);
  };

  for (const r of rows) {
    if (!r.included || r.total_rial <= 0) continue;
    if (Array.isArray(r.splits) && r.splits.length > 0) {
      for (const sp of r.splits) {
        add(Number(sp.school_id), Number(sp.amount || 0), r.row_id);
      }
    } else if (r.school_id) {
      add(Number(r.school_id), r.total_rial, r.row_id);
    }
  }

  return Array.from(map.values())
    .map((x) => ({ school_id: x.school_id, school_name: x.school_name, amount: x.amount, count: x.staffSet.size }))
    .sort((a, b) => b.amount - a.amount);
}
