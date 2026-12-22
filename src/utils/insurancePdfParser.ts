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

/** Normalize Persian/Arabic characters and whitespace for reliable staff name matching. */
export function normalizePersianText(input: string): string {
  return latinDigits(String(input || ''))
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

function cleanDigits(input: string): string {
  return latinDigits(String(input || '')).replace(/\D/g, '');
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
  if (matched.length === staffTokens.length && staffTokens.length >= 2) return 0.95;
  if (matched.length >= 2 && matched.length / Math.max(staffTokens.length, rawTokens.length) >= 0.65) return 0.8;

  const revTokens = tokenizeName(reverseString(normRaw));
  const revMatched = staffTokens.filter((st) =>
    revTokens.some((rt) => rt === st || (st.length >= 4 && rt.length >= 4 && (rt.includes(st) || st.includes(rt))))
  );
  if (revMatched.length === staffTokens.length && staffTokens.length >= 2) return 0.92;
  if (revMatched.length >= 2 && revMatched.length / Math.max(staffTokens.length, revTokens.length) >= 0.65) return 0.78;

  return 0;
}

/** Matches a parsed PDF row to the best staff member in the app (national ID -> insurance code -> name). */
export function matchRowToStaff(
  row: Pick<InsurancePdfRow, 'full_name' | 'national_id' | 'insurance_code'>,
  staffMembers: StaffMember[]
): { staff?: StaffMember; confidence: InsurancePdfRow['match_confidence'] } {
  const nid = cleanDigits(row.national_id || '').padStart(10, '0');
  const rawNid = cleanDigits(row.national_id || '');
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

function parseMoneyTokens(line: string): number[] {
  const ascii = latinDigits(line);
  const matches = ascii.match(/\b\d{1,3}(?:[,،٬]\d{3})+\b|\b\d{6,11}\b/g) || [];
  return matches
    .map((m) => Number(m.replace(/\D/g, '')))
    .filter((n) => Number.isFinite(n) && n >= 100_000 && n <= 500_000_000_000);
}

/** Extracts Page 1 metadata from official Iranian Tamin Ejtemaei "رسید بیمه شدگان لیست اینترنتی". */
function extractTaminHeaderMeta(fullText: string): {
  periodText?: string;
  trackingCode?: string;
  receiptDateJalali?: string;
  expectedCount?: number;
  summaryEmployee7Pct?: number;
  summaryEmployer20Pct?: number;
  summaryUnemployment3Pct?: number;
  summaryTotal30Pct?: number;
} {
  const ascii = latinDigits(fullText);
  const norm = normalizePersianText(fullText);

  // Tracking code: "کد پیگیری لیست: 672676243"
  const trackingMatch =
    /کد\s*پیگیری(?:\s*لیست)?\s*[:：]?\s*(\d{5,18})/.exec(ascii) ||
    /(\d{6,14})\s*[:：]?\s*تسیل\s*یریگیپ\s*دک/.exec(ascii);
  const trackingCode = trackingMatch?.[1];

  // Date: "تاریخ : 1405/08/28"
  const dateMatch = /(14\d{2})\s*\/\s*(0?[1-9]|1[0-2])\s*\/\s*(0?[1-9]|[12]\d|3[01])/.exec(ascii);
  const receiptDateJalali = dateMatch
    ? `${dateMatch[1]}/${String(dateMatch[2]).padStart(2, '0')}/${String(dateMatch[3]).padStart(2, '0')}`
    : undefined;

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

  // Exact summary shares on Page 1 footer: 3%, 20%, 7%, 30%
  const pickAfterLabel = (pattern: RegExp): number | undefined => {
    const m = pattern.exec(ascii);
    if (!m) return undefined;
    const n = Number(m[1].replace(/\D/g, ''));
    return Number.isFinite(n) && n >= 100_000 ? n : undefined;
  };

  // Match either inline or right below label (compact digits or comma-formatted)
  const summaryUnemployment3Pct = pickAfterLabel(/بیکاری\s*\(\s*3\s*%?\s*\)\s*[:：]?\s*([\d,،٬]{6,15})/);
  const summaryEmployer20Pct = pickAfterLabel(/کارفرما\s*\(\s*20\s*%?\s*\)\s*[:：]?\s*([\d,،٬]{6,15})/);
  const summaryEmployee7Pct = pickAfterLabel(/بیمه\s*شده\s*\(\s*7\s*%?\s*\)\s*[:：]?\s*([\d,،٬]{6,15})/);
  const summaryTotal30Pct = pickAfterLabel(/جمع\s*\(\s*30\s*%?\s*\)\s*[:：]?\s*([\d,،٬]{6,15})/);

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
  return /(جمع کل دستمزد|جمع روزهای کارکرد|جمع دستمزد|جمع مزایا|قابل پرداخت|مبلغ قابل|لیست کارکنان کارگاه|رسید بیمه شدگان|شماره کارگاه|کد کارگاه|کد شعبه|نام استان|نرخ حق بیمه|استعلام اصالت|ردیف پیمان|طریقه ارسال|کاربر ارسال)/.test(
    n
  );
}

/**
 * Exact solver for Iranian Tamin Ejtemaei table rows (Pages 2+):
 * Columns: ردیف | کد ملی | نام و نام خانوادگی | شماره بیمه | شغل | کارکرد | دستمزد روزانه | دستمزد ماهانه | حق بیمه (7%) | مزایای ماهانه مشمول | جمع کل دستمزد و مزایا
 * CRITICAL: In official Tamin PDF lists, the "حق بیمه" column is ONLY the 7% employee share!
 * Employer (20%) + Unemployment (3%) + Employee (7%) = 30% of "جمع کل دستمزد و مزایا".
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
  const grossCandidate = sortedDesc[0];

  // Check exact Tamin 7% invariant: there is an amount matching Math.round(gross * 0.07) within ±100 rial
  const exact7Pct = filtered.find(
    (x) => Math.abs(x - grossCandidate * 0.07) <= Math.max(100, grossCandidate * 0.0005)
  );
  if (exact7Pct) {
    const emp = exact7Pct;
    const er = Math.round(grossCandidate * 0.2);
    const unemp = Math.round(grossCandidate * 0.03);
    return {
      wage: grossCandidate,
      emp,
      er,
      unemp,
      total: emp + er + unemp,
    };
  }

  // Secondary check: monthly_wage + benefits = grossCandidate (and no explicit 7% parsed cleanly)
  for (let i = 0; i < sortedDesc.length; i++) {
    const g = sortedDesc[i];
    for (let a = i + 1; a < sortedDesc.length; a++) {
      for (let b = a + 1; b < sortedDesc.length; b++) {
        if (Math.abs(sortedDesc[a] + sortedDesc[b] - g) <= 10) {
          const emp = Math.round(g * 0.07);
          const er = Math.round(g * 0.2);
          const unemp = Math.round(g * 0.03);
          return { wage: g, emp, er, unemp, total: emp + er + unemp };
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

  // Single number fallback: if clearly a wage (> 40M for full month), take 30%; otherwise take as total paid
  if (filtered.length === 1) {
    const t = filtered[0];
    const emp = Math.round((t * 7) / 30);
    const er = Math.round((t * 20) / 30);
    return { wage: 0, emp, er, unemp: t - emp - er, total: t };
  }

  // Last fallback: compute 30% from the largest column if daysWorked looks like a wage table
  const likelyTotal = daysWorked && daysWorked > 0 && grossCandidate > 35_000_000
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

function cleanExtractedName(line: string): string {
  const norm = normalizePersianText(line);
  const parts = norm.split(' ').filter((w) => {
    if (!/^[\u0600-\u06FF]{2,}$/.test(w)) return false;
    if (/^(ریال|تومان|روز|کارکرد|سهم|بیمه|مزد|ماهیانه|روزانه|شغل|ردیف|نام|خانوادگی|کدملی|ملی|شماره|تامین|اجتماعی|جمع|مزایا|مشمول)$/.test(w)) {
      return false;
    }
    return true;
  });
  // Drop trailing job title words ("مربی", "کمک مربی مهد کودک", "متصدی خدمات", "حسابدار", "مستخدم")
  while (parts.length > 2 && JOB_TITLE_TOKENS.has(parts[parts.length - 1])) {
    parts.pop();
  }
  return parts.slice(0, 4).join(' ').trim();
}

function parseLinesIntoInsuranceRows(lines: string[], staffMembers: StaffMember[]): {
  rows: InsurancePdfRow[];
} {
  const rows: InsurancePdfRow[] = [];
  const seenKeys = new Set<string>();
  let idx = 0;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.length < 10) continue;
    if (isSummaryOrHeaderLine(line)) continue;

    const ascii = latinDigits(line);
    // Find 10-digit tokens without commas (national ID and insurance number)
    const idTokens = ascii.match(/(?<![\d,،٬])\d{10}(?![\d,،٬])/g) || [];
    const nationalId = idTokens.find((c) => isValidIranianNationalId(c)) || idTokens[0] || '';
    const insuranceCode = idTokens.find((c) => c !== nationalId) || '';

    // Check known staff names directly for rock-solid matching even if PDF font order flips
    let matchedNameFromList = '';
    for (const st of staffMembers) {
      if (scoreNameMatch(line, st.name) >= 0.85) {
        matchedNameFromList = st.name;
        break;
      }
    }

    const extractedName = matchedNameFromList || cleanExtractedName(line);

    // Days worked: standalone integer 1..31 (excluding leading row index when possible)
    const smallInts = (ascii.match(/(?<![\d,،٬/])([1-9]|[12]\d|3[01])(?![\d,،٬/])/g) || []).map(Number);
    // On Tamin rows, row number is rightmost (index 0 in RTL line) and workdays is between job and daily wage
    const daysWorked = smallInts.length >= 2 ? smallInts[1] : smallInts[0];

    // Monetary values (exclude exact 10-digit ID tokens)
    const rawMoney = parseMoneyTokens(line).filter(
      (n) => String(n).padStart(10, '0') !== nationalId && String(n).padStart(10, '0') !== insuranceCode
    );

    const hasIdentity = Boolean(nationalId || matchedNameFromList);
    if (!hasIdentity || rawMoney.length === 0) continue;

    const dedupeKey = nationalId || `${normalizePersianText(extractedName)}_${rawMoney[0]}`;
    if (seenKeys.has(dedupeKey)) continue;
    seenKeys.add(dedupeKey);

    const amt = solveTaminRowAmounts(rawMoney, daysWorked);
    if (amt.total <= 0) continue;

    idx += 1;
    rows.push({
      row_id: `ins-row-${Date.now()}-${idx}`,
      full_name: extractedName || `ردیف ${idx}`,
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

  return { rows };
}

/**
 * Extracts all pages from an uploaded Tamin Ejtemaei PDF completely on-device via `pdfjs-dist`.
 * Groups items by visual Y coordinate and orders each row right-to-left for Persian RTL tables.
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

  const allLines: string[] = [];
  let fullText = '';

  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p);
    const content = await page.getTextContent();
    const rowBuckets: Array<{ y: number; items: Array<{ x: number; text: string }> }> = [];

    for (const rawItem of content.items as any[]) {
      const str = String(rawItem?.str || '').trim();
      if (!str) continue;
      const x = Number(rawItem.transform?.[4] ?? 0);
      const y = Number(rawItem.transform?.[5] ?? 0);

      let bucket = rowBuckets.find((b) => Math.abs(b.y - y) <= 5.5);
      if (!bucket) {
        bucket = { y, items: [] };
        rowBuckets.push(bucket);
      }
      bucket.items.push({ x, text: str });
    }

    // Sort top-to-bottom
    rowBuckets.sort((a, b) => b.y - a.y);

    for (const bucket of rowBuckets) {
      // Sort right-to-left for Persian RTL tables
      bucket.items.sort((a, b) => b.x - a.x);
      const lineText = bucket.items.map((i) => i.text).join(' ').replace(/\s+/g, ' ').trim();
      if (lineText) {
        allLines.push(lineText);
        fullText += `${lineText}\n`;
      }
    }
  }

  const meta = extractTaminHeaderMeta(fullText);
  const { rows: rawRows } = parseLinesIntoInsuranceRows(allLines, staffMembers);
  const rows = attachStaffMatches(rawRows, staffMembers, fallbackSchoolId);
  const rowsSum = rows.reduce((s, r) => s + r.total_rial, 0);
  const pdfTotalRial = meta.summaryTotal30Pct || rowsSum;

  let warning: string | undefined;
  if (fullText.trim().length < 40) {
    warning = 'این فایل PDF احتمالاً تصویری (اسکن‌شده) است؛ از دکمه «تحلیل دقیق‌تر PDF» استفاده کنید.';
  } else if (rows.length === 0) {
    warning = 'ردیف کارمندان به‌صورت خودکار در متن PDF تشخیص داده نشد؛ می‌توانید از «تحلیل دقیق‌تر PDF» یا افزودن دستی استفاده کنید.';
  } else if (meta.expectedCount && rows.length !== meta.expectedCount) {
    warning = `طبق رسید، تعداد نفرات ${toPersianDigits(meta.expectedCount)} نفر است اما ${toPersianDigits(rows.length)} ردیف خوانده شد. در صورت نیاز از «تحلیل دقیق‌تر PDF» استفاده کنید.`;
  }

  return {
    rows,
    ...meta,
    pdfTotalRial,
    extractedTextLength: fullText.trim().length,
    pageCount: pdf.numPages,
    method: 'local_pdf',
    warning,
  };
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
          const emp = Math.max(0, Math.round(Number(r?.employee_share_rial || 0))) || (wage ? Math.round(wage * 0.07) : 0);
          const er = Math.max(0, Math.round(Number(r?.employer_share_rial || 0))) || (wage ? Math.round(wage * 0.2) : 0);
          const unemp = Math.max(0, Math.round(Number(r?.unemployment_rial || 0))) || (wage ? Math.round(wage * 0.03) : 0);
          const explicitTotal = Math.max(0, Math.round(Number(r?.total_rial || 0)));
          const computed = emp + er + unemp;
          const total = explicitTotal >= computed * 0.9 ? explicitTotal : computed;
          return {
            row_id: `ins-ai-${Date.now()}-${idx + 1}`,
            full_name: String(r?.full_name || `ردیف ${idx + 1}`).trim(),
            national_id: r?.national_id ? cleanDigits(String(r.national_id)).padStart(10, '0') : undefined,
            insurance_code: r?.insurance_code ? cleanDigits(String(r.insurance_code)) : undefined,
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

  const rows = attachStaffMatches(rawRows, staffMembers, fallbackSchoolId);
  const rowsSum = rows.reduce((s, r) => s + r.total_rial, 0);
  const totalPaid = Math.max(0, Math.round(Number(parsed.total_paid_rial || 0))) || rowsSum;

  return {
    rows,
    periodText: typeof parsed.period_text === 'string' && parsed.period_text.trim() ? parsed.period_text.trim() : undefined,
    trackingCode: typeof parsed.tracking_code === 'string' && parsed.tracking_code.trim() ? cleanDigits(parsed.tracking_code) : undefined,
    receiptDateJalali: typeof parsed.receipt_date_jalali === 'string' && parsed.receipt_date_jalali.trim() ? latinDigits(parsed.receipt_date_jalali.trim()) : undefined,
    expectedCount: Number(parsed.expected_count || 0) || undefined,
    pdfTotalRial: totalPaid,
    extractedTextLength: rows.length * 40,
    pageCount: 1,
    method: 'ai_pdf',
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
