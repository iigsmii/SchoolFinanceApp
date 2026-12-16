import {
  JALALI_MONTH_NAMES,
  fromGregorian,
  jalaliToIso,
  latinDigits,
  todayJalali as getTodayJalali,
} from './jalali';

export type VoiceTransactionKind = 'expense' | 'tuition';
export type VoiceExpensePaymentSource = 'petty_cash' | 'own' | 'bank';
export type VoiceTuitionPaymentMethod = 'کارت خوان' | 'کارت به کارت' | 'پول نقد' | 'چک';
export type VoiceCurrencySpoken = 'toman' | 'rial' | 'assumed_toman';

export interface VoiceSchoolOption {
  id: number;
  name: string;
  code?: string;
}

export interface VoiceCategoryOption {
  id: string;
  name: string;
}

export interface VoiceStudentOption {
  id: number;
  name: string;
  grade?: string;
  school_id?: number;
}

export interface VoiceTransactionContext {
  todayJalali?: string;
  defaultSchoolId?: number;
  preferredKind?: VoiceTransactionKind;
  schools: VoiceSchoolOption[];
  categories: VoiceCategoryOption[];
  students: VoiceStudentOption[];
}

export interface ParsedVoiceTransaction {
  transcript: string;
  kind: VoiceTransactionKind;
  school_id?: number;
  category_id: string;
  category_name: string;
  student_id?: number;
  student_name: string;
  amount_rial: number;
  currency_spoken: VoiceCurrencySpoken;
  jalali_date: string;
  date_explicit?: boolean;
  payment_source: VoiceExpensePaymentSource;
  payment_method: VoiceTuitionPaymentMethod;
  tracking_code: string;
  description: string;
  confidence_note: string;
}

export function normalizePersianVoiceText(input: string = ''): string {
  return latinDigits(String(input || ''))
    .replace(/[يى]/g, 'ی')
    .replace(/[ك]/g, 'ک')
    .replace(/[ۀة]/g, 'ه')
    .replace(/[أإآ]/g, 'ا')
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/\u200c/g, ' ')
    .replace(/[،,؛;!؟?«»()（）[\]]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const SINGLE_WORDS: Record<string, number> = {
  صفر: 0,
  یک: 1,
  یه: 1,
  دو: 2,
  دوتا: 2,
  سه: 3,
  چهار: 4,
  پنج: 5,
  شش: 6,
  شیش: 6,
  هفت: 7,
  هشت: 8,
  نه: 9,
  ده: 10,
  یازده: 11,
  دوازده: 12,
  سیزده: 13,
  چهارده: 14,
  پانزده: 15,
  پونزده: 15,
  شانزده: 16,
  شونزده: 16,
  هفده: 17,
  هیفده: 17,
  هجده: 18,
  هیجده: 18,
  نوزده: 19,
  بیست: 20,
  سی: 30,
  چهل: 40,
  پنجاه: 50,
  شصت: 60,
  هفتاد: 70,
  هشتاد: 80,
  نود: 90,
  صد: 100,
  یکصد: 100,
  دویست: 200,
  سیصد: 300,
  چهارصد: 400,
  پانصد: 500,
  پونصد: 500,
  ششصد: 600,
  شیشصد: 600,
  هفتصد: 700,
  هشتصد: 800,
  نهصد: 900,
};

const REAL_SCALES: Record<string, number> = {
  هزار: 1_000,
  میلیون: 1_000_000,
  ملیون: 1_000_000,
  میلیارد: 1_000_000_000,
  ملیارد: 1_000_000_000,
};

function parseWordGroup(tokens: string[]): number | null {
  if (tokens.length === 0) return null;

  let total = 0;
  let current = 0;
  let seenNumber = false;
  let pendingHalf = false;

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (token === 'و') continue;

    if (token === 'نیم') {
      if (seenNumber) {
        current += 0.5;
      } else {
        current = 0.5;
        seenNumber = true;
      }
      pendingHalf = true;
      continue;
    }

    if (/^\d+(?:[./]\d+)?$/.test(token)) {
      const val = Number(token.replace('/', '.'));
      if (Number.isFinite(val)) {
        current += val;
        seenNumber = true;
      }
      continue;
    }

    if (token in SINGLE_WORDS) {
      current += SINGLE_WORDS[token];
      seenNumber = true;
      continue;
    }

    if (token in REAL_SCALES) {
      const scale = REAL_SCALES[token];
      if (!seenNumber) {
        current = 1;
        seenNumber = true;
      }
      // Handle phrases like "دویست و نیم میلیون" or "یک و نیم میلیون"
      total += current * scale;
      current = 0;
      pendingHalf = false;
      continue;
    }

    // Special Persian colloquial: "یک میلیون و دویست" (after million, trailing 1..999 means * 1000)
    return null;
  }

  if (!seenNumber) return null;

  // Handle "یک میلیون و دویست" where total >= 1_000_000 and current in (1..999) without explicit "هزار"
  if (total >= 1_000_000 && current > 0 && current < 1000 && !pendingHalf) {
    total += current * 1000;
  } else {
    total += current;
  }

  return Math.round(total);
}

export function parsePersianAmountFromText(rawText: string): {
  amountRial: number;
  currencySpoken: VoiceCurrencySpoken;
  matchedPhrase: string;
} {
  // Pre-clean formatted digits like 250,000 or ۲۵۰٬۰۰۰ and Persian decimal slash
  const cleanedRaw = latinDigits(String(rawText || ''))
    .replace(/(\d)[,٬_](\d)/g, '$1$2')
    .replace(/(\d)\s*[/٫]\s*(\d)/g, '$1.$2');

  const norm = normalizePersianVoiceText(cleanedRaw);
  if (!norm) {
    return { amountRial: 0, currencySpoken: 'assumed_toman', matchedPhrase: '' };
  }

  // Mask out dates and full tracking-code spans (including spaced / spoken digits) before scanning amounts
  const trackingMatch = extractTrackingCodeMatch(cleanedRaw);
  const withoutTracking = trackingMatch.matchedSegment
    ? norm.replace(trackingMatch.matchedSegment, ' ')
    : norm;
  const masked = withoutTracking
    .replace(/\b1[34]\d{2}\s*\/\s*\d{1,2}\s*\/\s*\d{1,2}\b/g, ' ')
    .replace(/(?:کد|شماره|شناسه)\s*(?:پیگیری|ارجاع|مرجع|رهگیری|رسید|فیش|چک|کارت)\s*[:：]?\s*[\d\s-]{4,35}/g, ' ');

  const tokens = masked.split(' ').filter(Boolean);

  const isAmountToken = (t: string) =>
    t === 'و' ||
    t === 'نیم' ||
    t in SINGLE_WORDS ||
    t in REAL_SCALES ||
    /^\d+(?:\.\d+)?$/.test(t);

  let bestValue = 0;
  let bestPhrase = '';
  let bestCurrency: VoiceCurrencySpoken = 'assumed_toman';

  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t === 'و') continue;
    if (!isAmountToken(t)) continue;

    // Collect contiguous amount tokens
    let j = i;
    while (j < tokens.length && isAmountToken(tokens[j])) {
      j++;
    }
    const slice = tokens.slice(i, j);
    // Avoid parsing standalone Jalali years like 1404/1405 as amounts if not followed by currency or scale
    const nextToken = tokens[j] || '';
    const hasCurrencyAfter = nextToken === 'تومان' || nextToken === 'تومن' || nextToken === 'ریال';
    const hasCurrencyBefore =
      i > 0 && (tokens[i - 1] === 'مبلغ' || tokens[i - 1] === 'به‌مبلغ' || tokens[i - 1] === 'به');

    // Trim trailing 'و'
    while (slice.length > 0 && slice[slice.length - 1] === 'و') slice.pop();

    const parsed = parseWordGroup(slice);
    if (parsed && parsed > 0) {
      const onlySingleYearDigit =
        slice.length === 1 && /^1[34]\d{2}$/.test(slice[0]) && !hasCurrencyAfter;
      const singleSmallCount =
        slice.length === 1 &&
        parsed < 100 &&
        !hasCurrencyAfter &&
        !hasCurrencyBefore &&
        !/هزار|میلیون|ملیون|میلیارد|ملیارد/.test(slice.join(' ')) &&
        nextToken !== 'تا';

      if (!onlySingleYearDigit && !singleSmallCount) {
        let spoken: VoiceCurrencySpoken = 'assumed_toman';
        if (nextToken === 'ریال') spoken = 'rial';
        else if (nextToken === 'تومان' || nextToken === 'تومن') spoken = 'toman';
        else if (/(?:^|\s)ریال(?=\s|$)/.test(masked) && !/(?:^|\s)توم[ا]?ن(?=\s|$)/.test(masked)) spoken = 'rial';

        const candidateRial = spoken === 'rial' ? parsed : parsed * 10;
        // Prefer candidate explicitly tagged with currency, or larger money value
        const isCurrentTagged = hasCurrencyAfter;
        const isBestTagged = /(?:^|\s)(تومان|تومن|ریال)(?=\s|$)/.test(bestPhrase);
        if (
          bestValue === 0 ||
          (isCurrentTagged && !isBestTagged) ||
          (isCurrentTagged === isBestTagged && candidateRial > bestValue)
        ) {
          bestValue = candidateRial;
          bestCurrency = spoken;
          bestPhrase = [...slice, ...(hasCurrencyAfter ? [nextToken] : [])].join(' ');
        }
      }
    }

    i = j - 1;
  }

  return {
    amountRial: bestValue,
    currencySpoken: bestCurrency,
    matchedPhrase: bestPhrase,
  };
}

function addDaysToJalali(baseJalali: string, deltaDays: number): string {
  try {
    const iso = jalaliToIso(baseJalali);
    const [gy, gm, gd] = iso.split('-').map(Number);
    const dt = new Date(Date.UTC(gy, gm - 1, gd));
    dt.setUTCDate(dt.getUTCDate() + deltaDays);
    const [jy, jm, jd] = fromGregorian(
      dt.getUTCFullYear(),
      dt.getUTCMonth() + 1,
      dt.getUTCDate()
    );
    return `${jy}/${String(jm).padStart(2, '0')}/${String(jd).padStart(2, '0')}`;
  } catch {
    return baseJalali;
  }
}

const WEEKDAY_MAP: Record<string, number> = {
  یکشنبه: 0,
  یک‌شنبه: 0,
  دوشنبه: 1,
  دو‌شنبه: 1,
  سهشنبه: 2,
  سه‌شنبه: 2,
  چهارشنبه: 3,
  چهار‌شنبه: 3,
  پنجشنبه: 4,
  پنج‌شنبه: 4,
  جمعه: 5,
  شنبه: 6,
};

export function resolvePersianDateDetails(
  rawText: string,
  todayJalaliInput?: string
): { jalaliDate: string; explicit: boolean } {
  const baseToday = normalizeJalaliString(todayJalaliInput) || getTodayJalali();
  const norm = normalizePersianVoiceText(rawText);
  if (!norm) return { jalaliDate: baseToday, explicit: false };

  const explicitMatch = norm.match(/\b(13\d{2}|14\d{2})\s*[/\-.]\s*(\d{1,2})\s*[/\-.]\s*(\d{1,2})\b/);
  if (explicitMatch) {
    const jy = Number(explicitMatch[1]);
    const jm = Number(explicitMatch[2]);
    const jd = Number(explicitMatch[3]);
    try {
      jalaliToIso(`${jy}/${jm}/${jd}`);
      return { jalaliDate: `${jy}/${String(jm).padStart(2, '0')}/${String(jd).padStart(2, '0')}`, explicit: true };
    } catch {
      /* ignore invalid */
    }
  }

  for (let mIdx = 0; mIdx < JALALI_MONTH_NAMES.length; mIdx++) {
    const mName = normalizePersianVoiceText(JALALI_MONTH_NAMES[mIdx]);
    const re = new RegExp(`(\\d{1,2})\\s+${mName}(?:\\s+(13\\d{2}|14\\d{2}))?`);
    const m = norm.match(re);
    if (m) {
      const todayYear = Number(baseToday.split('/')[0]);
      const jy = m[2] ? Number(m[2]) : todayYear;
      const jm = mIdx + 1;
      const jd = Number(m[1]);
      try {
        jalaliToIso(`${jy}/${jm}/${jd}`);
        return { jalaliDate: `${jy}/${String(jm).padStart(2, '0')}/${String(jd).padStart(2, '0')}`, explicit: true };
      } catch {
        /* ignore invalid */
      }
    }
  }

  if (/(?:^|\s)پس\s*پریروز(?=\s|$)/.test(norm)) return { jalaliDate: addDaysToJalali(baseToday, -3), explicit: true };
  if (/(?:^|\s)پریروز(?=\s|$)/.test(norm)) return { jalaliDate: addDaysToJalali(baseToday, -2), explicit: true };
  if (/(?:^|\s)دیروز(?=\s|$)/.test(norm)) return { jalaliDate: addDaysToJalali(baseToday, -1), explicit: true };
  if (/(?:^|\s)امروز(?=\s|$)/.test(norm)) return { jalaliDate: baseToday, explicit: true };

  const nDaysMatch = norm.match(/(\d+|یک|دو|سه|چهار|پنج|شش|هفت)\s+روز\s+(?:پیش|قبل|گذشته)/);
  if (nDaysMatch) {
    const rawNum = nDaysMatch[1];
    const num = /^\d+$/.test(rawNum) ? Number(rawNum) : SINGLE_WORDS[rawNum] || 0;
    if (num > 0 && num <= 60) {
      return { jalaliDate: addDaysToJalali(baseToday, -num), explicit: true };
    }
  }

  if (/(?:^|\s)هفته\s+(?:پیش|قبل|گذشته)(?=\s|$)/.test(norm)) {
    return { jalaliDate: addDaysToJalali(baseToday, -7), explicit: true };
  }

  const compactWeek = norm.replace(/\s+/g, '');
  for (const [dayName, targetDow] of Object.entries(WEEKDAY_MAP)) {
    const cleanDay = dayName.replace(/\u200c/g, '');
    if (norm.includes(dayName.replace(/\u200c/g, ' ')) || compactWeek.includes(cleanDay)) {
      try {
        const iso = jalaliToIso(baseToday);
        const [gy, gm, gd] = iso.split('-').map(Number);
        const currentDow = new Date(Date.UTC(gy, gm - 1, gd)).getUTCDay();
        let diff = (currentDow - targetDow + 7) % 7;
        if (diff === 0 && /(?:پیش|قبل|گذشته)/.test(norm)) diff = 7;
        return { jalaliDate: addDaysToJalali(baseToday, -diff), explicit: true };
      } catch {
        break;
      }
    }
  }

  return { jalaliDate: baseToday, explicit: false };
}

export function resolvePersianDateFromText(
  rawText: string,
  todayJalaliInput?: string
): string {
  return resolvePersianDateDetails(rawText, todayJalaliInput).jalaliDate;
}

export function normalizeJalaliString(input?: string): string {
  if (!input) return '';
  const clean = latinDigits(String(input)).trim();
  const m = clean.match(/^(13\d{2}|14\d{2})\s*[/\-.]\s*(\d{1,2})\s*[/\-.]\s*(\d{1,2})$/);
  if (!m) return '';
  const jy = Number(m[1]);
  const jm = Number(m[2]);
  const jd = Number(m[3]);
  try {
    jalaliToIso(`${jy}/${jm}/${jd}`);
    return `${jy}/${String(jm).padStart(2, '0')}/${String(jd).padStart(2, '0')}`;
  } catch {
    return '';
  }
}

const TRACKING_STOP_TOKENS = new Set([
  'تومان', 'تومن', 'ریال', 'تاریخ', 'بابت', 'برای', 'دانش', 'اموز', 'آموز',
  'مدرسه', 'مهد', 'هزینه', 'شهریه', 'قسط', 'توضیح', 'توضیحات', 'شرح',
  'با', 'از', 'در', 'کارت', 'پوز', 'کارتخوان', 'نقد', 'نقدی', 'چک', 'صیادی',
  'امروز', 'دیروز', 'پریروز', 'شنبه', 'یکشنبه', 'دوشنبه', 'سهشنبه', 'چهارشنبه', 'پنجشنبه', 'جمعه',
  'مبلغ', 'به', 'تایید', 'ثبت', 'شد', 'انجام',
  ...JALALI_MONTH_NAMES.map((m) => normalizePersianVoiceText(m)),
]);
const TRACKING_FILLER_TOKENS = new Set(['به', 'شماره', 'کد', 'است', 'هست', 'میشه', 'می', 'شه', 'ان', 'آن']);
const MONEY_SCALE_TOKENS = new Set(['تومان', 'تومن', 'ریال', 'هزار', 'میلیون', 'ملیون', 'میلیارد', 'ملیارد']);

function extractTrackingCodeMatch(rawText: string): { code: string; matchedSegment: string } {
  const preClean = latinDigits(String(rawText || ''))
    .replace(/(\d)[-–—_٬,](\d)/g, '$1 $2');
  const norm = normalizePersianVoiceText(preClean);
  if (!norm) return { code: '', matchedSegment: '' };

  const cueRe = /(?:(?:کد|شماره|شناسه)\s*(?:پیگیری|ارجاع|مرجع|رهگیری|فیش|رسید|تراکنش|سند|چک)|پیگیری|ارجاع|رهگیری)\s*[:：]?/g;
  let m: RegExpExecArray | null;
  while ((m = cueRe.exec(norm)) !== null) {
    const afterStart = m.index + m[0].length;
    const tail = norm.slice(afterStart).trim();
    if (!tail) continue;
    const tokens = tail.split(' ').filter(Boolean);
    const consumed: string[] = [];
    let digitsOut = '';
    let i = 0;

    // Skip short speech filler right after keyword ("شماره پیگیری است ...")
    while (i < tokens.length && i < 3 && TRACKING_FILLER_TOKENS.has(tokens[i])) {
      consumed.push(tokens[i]);
      i++;
    }

    while (i < tokens.length) {
      const tok = tokens[i];
      if (/^1[34]\d{2}\/\d{1,2}\/\d{1,2}$/.test(tok)) break;
      if (TRACKING_STOP_TOKENS.has(tok) || MONEY_SCALE_TOKENS.has(tok)) break;

      if (/^\d+$/.test(tok)) {
        const nextTok = tokens[i + 1] || '';
        // If this number immediately precedes "تومان/ریال/هزار/میلیون" and we already collected >=4 digits, stop (it's the amount!)
        if (digitsOut.length >= 4 && MONEY_SCALE_TOKENS.has(nextTok)) break;
        digitsOut += tok;
        consumed.push(tok);
        i++;
        continue;
      }

      if (tok in SINGLE_WORDS) {
        // Group 'و'-joined Persian number words (e.g. "بیست و پنج" -> "25", "دوازده" -> "12", "سه" -> "3")
        const groupTokens: string[] = [tok];
        let k = i + 1;
        while (k + 1 < tokens.length && tokens[k] === 'و' && tokens[k + 1] in SINGLE_WORDS) {
          groupTokens.push('و', tokens[k + 1]);
          k += 2;
        }
        const afterGroup = tokens[k] || '';
        if (digitsOut.length >= 4 && MONEY_SCALE_TOKENS.has(afterGroup)) break;
        const val = parseWordGroup(groupTokens);
        if (val === null || val < 0) break;
        digitsOut += String(val);
        consumed.push(...groupTokens);
        i = k;
        continue;
      }

      break;
    }

    if (digitsOut.length >= 4) {
      const cleanDigits = digitsOut.slice(0, 24);
      const matchedSegment = `${m[0]} ${consumed.join(' ')}`.replace(/\s+/g, ' ').trim();
      return { code: cleanDigits, matchedSegment };
    }
  }

  return { code: '', matchedSegment: '' };
}

export function extractTrackingCodeFromText(rawText: string): string {
  return extractTrackingCodeMatch(rawText).code;
}

function scoreMatchTokens(needleTokens: string[], haystack: string): number {
  const cleanHaystack = normalizePersianVoiceText(haystack);
  if (!cleanHaystack) return 0;
  const hayTokens = cleanHaystack.split(' ').filter((t) => t.length >= 2);
  let score = 0;

  for (const nt of needleTokens) {
    if (nt.length < 2) continue;
    if (hayTokens.includes(nt)) score += 3;
    else if (cleanHaystack.includes(nt)) score += 1.5;
  }
  return score;
}

function matchSchool(normText: string, schools: VoiceSchoolOption[], defaultSchoolId?: number): number | undefined {
  if (!schools.length) return defaultSchoolId;

  let bestId: number | undefined;
  let bestScore = 0;

  for (const s of schools) {
    const sNorm = normalizePersianVoiceText(s.name);
    if (!sNorm) continue;

    let score = 0;
    if (normText.includes(sNorm)) {
      score += 10 + sNorm.length;
    } else {
      const tokens = sNorm.split(' ').filter((t) => t.length >= 2 && !['مدرسه', 'مهد', 'ابتدایی', 'قران', 'شعبه'].includes(t));
      for (const tok of tokens) {
        if (normText.includes(tok)) score += 3;
      }
      // Common short aliases: نور ۱، نور ۲، تبیان ۱، تبیان ۲، سروستان، منظریه
      const numMatch = sNorm.match(/([12])/);
      if (numMatch && sNorm.includes('نور') && new RegExp(`نور\\s*${numMatch[1]}`).test(normText)) {
        score += 8;
      }
      if (numMatch && sNorm.includes('تبیان') && new RegExp(`تبیان\\s*${numMatch[1]}`).test(normText)) {
        score += 8;
      }
    }

    if (score > bestScore) {
      bestScore = score;
      bestId = s.id;
    }
  }

  return bestScore >= 3 ? bestId : defaultSchoolId || schools[0]?.id;
}

const CATEGORY_SYNONYMS: Array<{ keywords: string[]; categoryTerms: string[] }> = [
  {
    keywords: ['ماژیک', 'کاغذ', 'خودکار', 'مداد', 'دفتر', 'پرینت', 'فتوکپی', 'تایپ', 'چاپ', 'تخته', 'لوازم', 'پوشه', 'کلاسور', 'منگنه', 'چسب'],
    categoryTerms: ['لوازم', 'التحریر', 'تحریر', 'اداری', 'آموزشی', 'ملزومات'],
  },
  {
    keywords: ['کرایه', 'اسنپ', 'تاکسی', 'آژانس', 'حمل', 'نقل', 'سرویس', 'بنزین', 'سوخت', 'پست', 'پیک'],
    categoryTerms: ['ایاب', 'ذهاب', 'حمل', 'نقل', 'سرویس'],
  },
  {
    keywords: ['برق', 'آب', 'گاز', 'تلفن', 'اینترنت', 'شارژ', 'قبض', 'قبوض', 'مخابرات'],
    categoryTerms: ['قبض', 'قبوض', 'انرژی', 'آب', 'برق', 'گاز'],
  },
  {
    keywords: ['تعمیر', 'تعمیرات', 'لامپ', 'مهتابی', 'کلید', 'پریز', 'لوله', 'جوشکاری', 'نقاشی', 'قفل', 'شیشه', 'تاسیسات', 'کولر', 'بخاری'],
    categoryTerms: ['تعمیر', 'نگهداری', 'تاسیسات', 'ساختمان'],
  },
  {
    keywords: ['چای', 'قند', 'شیرینی', 'میوه', 'کیک', 'آبمیوه', 'ناهار', 'صبحانه', 'شام', 'پذیرایی', 'افطاری', 'بوفه', 'آشپزخانه'],
    categoryTerms: ['پذیرایی', 'خوراکی', 'جلسات', 'مراسم'],
  },
  {
    keywords: ['دستمال', 'شوینده', 'مایع', 'صابون', 'وایتکس', 'کیسه', 'زباله', 'نظافت', 'بهداشت', 'تی', 'جارو', 'پاک'],
    categoryTerms: ['بهداشت', 'نظافت', 'شوینده'],
  },
  {
    keywords: ['جشن', 'مسابقه', 'جایزه', 'هدیه', 'اردو', 'پرورشی', 'فرهنگی', 'قرآنی', 'بنر', 'تبلیغات', 'چفیه', 'پوستر'],
    categoryTerms: ['فرهنگی', 'پرورشی', 'مراسم', 'جشن', 'فوق', 'اردو'],
  },
  {
    keywords: ['کارمزد', 'ساتنا', 'پایا', 'شاپرک', 'بانکی'],
    categoryTerms: ['کارمزد', 'بانک'],
  },
  {
    keywords: ['اجاره', 'رهن'],
    categoryTerms: ['اجاره'],
  },
  {
    keywords: ['حقوق', 'دستمزد', 'پاداش', 'عیدی', 'بیمه', 'تدریس'],
    categoryTerms: ['حقوق', 'دستمزد', 'پرسنل', 'مزایا'],
  },
];

function matchCategory(normText: string, categories: VoiceCategoryOption[]): VoiceCategoryOption | undefined {
  if (!categories.length) return undefined;

  const textTokens = normText.split(' ').filter((t) => t.length >= 2);
  let bestCat: VoiceCategoryOption | undefined;
  let bestScore = 0;

  for (const cat of categories) {
    let score = scoreMatchTokens(textTokens, cat.name);
    const catNorm = normalizePersianVoiceText(cat.name);

    for (const rule of CATEGORY_SYNONYMS) {
      const hasKeywordInText = rule.keywords.some((kw) => normText.includes(normalizePersianVoiceText(kw)));
      const catMatchesRule = rule.categoryTerms.some((term) => catNorm.includes(normalizePersianVoiceText(term)));
      if (hasKeywordInText && catMatchesRule) {
        score += 6;
      }
    }

    if (score > bestScore) {
      bestScore = score;
      bestCat = cat;
    }
  }

  return bestScore > 0 ? bestCat : categories[0];
}

const STOP_NAME_WORDS = new Set([
  'شهریه', 'قسط', 'واریز', 'واریزی', 'پرداخت', 'پرداختی', 'بابت', 'برای', 'دانش', 'اموز',
  'اقا', 'اقای', 'خانم', 'پسر', 'دختر', 'فرزند', 'ولی', 'مادر', 'پدر',
  'تومان', 'تومن', 'ریال', 'هزار', 'میلیون', 'ملیون', 'کارت', 'خوان', 'کارتخوان', 'پوز',
  'نقد', 'نقدی', 'پول', 'انتقال', 'چک', 'امروز', 'دیروز', 'پریروز', 'مدرسه', 'مهد',
  'کد', 'پیگیری', 'شماره', 'ارجاع', 'ثبت', 'کن', 'بزن', 'از', 'به', 'در', 'با', 'و', 'یا',
]);

function matchStudent(
  normText: string,
  students: VoiceStudentOption[],
  schoolId?: number
): VoiceStudentOption | undefined {
  if (!students.length) return undefined;

  const candidateTokens = normText
    .split(' ')
    .filter((t) => t.length >= 2 && !STOP_NAME_WORDS.has(t) && !/^\d+$/.test(t));

  let bestStudent: VoiceStudentOption | undefined;
  let bestScore = 0;

  for (const st of students) {
    const stNorm = normalizePersianVoiceText(st.name);
    if (!stNorm) continue;

    let score = 0;
    if (normText.includes(stNorm)) {
      score += 20;
    } else {
      const nameParts = stNorm.split(' ').filter((p) => p.length >= 2);
      let matchedParts = 0;
      for (const part of nameParts) {
        if (candidateTokens.includes(part)) {
          matchedParts += 1;
          score += 5;
        } else if (candidateTokens.some((ct) => part.includes(ct) || ct.includes(part))) {
          matchedParts += 0.5;
          score += 2;
        }
      }
      if (nameParts.length >= 2 && matchedParts >= 2) score += 6;
    }

    if (score > 0 && schoolId && Number(st.school_id) === Number(schoolId)) {
      score += 1.5;
    }

    if (score > bestScore) {
      bestScore = score;
      bestStudent = st;
    }
  }

  return bestScore >= 5 ? bestStudent : undefined;
}

function classifyKind(
  normText: string,
  matchedStudent: VoiceStudentOption | undefined,
  preferredKind?: VoiceTransactionKind
): VoiceTransactionKind {
  const tuitionSignals = [
    'شهریه', 'قسط', 'بدهی دانش', 'پیش پرداخت شهریه', 'دانش اموز',
  ];
  const expenseSignals = [
    'هزینه', 'خرید', 'خریده', 'خریدم', 'خریدیم', 'تعمیر', 'قبض', 'اجاره', 'کارمزد', 'تنخواه', 'تن خواه',
    'کرایه', 'پذیرایی', 'فاکتور', 'لوازم', 'اسنپ', 'پیک', 'پست', 'نظافت', 'ماژیک', 'کاغذ',
  ];

  const hasTuition = tuitionSignals.some((s) => normText.includes(s));
  const hasExpense = expenseSignals.some((s) => normText.includes(s));

  if (hasTuition && !hasExpense) return 'tuition';
  if (hasExpense && !hasTuition) return 'expense';
  if (hasTuition && hasExpense) return 'tuition';
  if (matchedStudent && /(واریز|پرداخت|کارتخوان|کارت به کارت|پوز|نقد)/.test(normText)) {
    return 'tuition';
  }
  return preferredKind || 'expense';
}

function detectPaymentSource(normText: string): VoiceExpensePaymentSource {
  if (/(جیب\s*خودم|حساب\s*شخصی|از\s*خودم|شخصی|جیب\s*مدیر|حساب\s*خودم)/.test(normText)) {
    return 'own';
  }
  if (/(حساب\s*مدرسه|کارت\s*مدرسه|حساب\s*بانکی|کارمزد|از\s*بانک|حساب\s*اصلی)/.test(normText)) {
    return 'bank';
  }
  return 'petty_cash';
}

function detectTuitionMethod(normText: string): VoiceTuitionPaymentMethod {
  if (/(کارت\s*به\s*کارت|انتقال|واریز|شبا|اپلیکیشن)/.test(normText)) {
    return 'کارت به کارت';
  }
  if (/(پول\s*نقد|نقدی|نقد)/.test(normText)) {
    return 'پول نقد';
  }
  if (/(?:^|\s)(?:چک|صیادی)(?=\s|$)/.test(normText)) {
    return 'چک';
  }
  return 'کارت خوان';
}

function buildCleanDescription(
  rawText: string,
  kind: VoiceTransactionKind,
  categoryName: string,
  studentName: string
): string {
  const trackingMatch = extractTrackingCodeMatch(rawText);
  let desc = normalizePersianVoiceText(rawText);
  if (trackingMatch.matchedSegment) {
    desc = desc.replace(trackingMatch.matchedSegment, ' ');
  }
  desc = desc
    .replace(/(?:ثبت\s*کن|وارد\s*کن|بزن|لطفا|لطفاً|میخوام|می‌خوام)/g, ' ')
    .replace(/(?:^|\s)(?:امروز|دیروز|پریروز|پس‌پریروز)(?=\s|$)/g, ' ')
    .replace(/(?:کد|شماره|شناسه)\s*(?:پیگیری|ارجاع|مرجع|رهگیری|رسید|فیش)\s*[:：]?\s*[\d\s-]{4,35}/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (desc.length > 140) {
    desc = `${desc.slice(0, 137)}...`;
  }
  if (desc) return desc;
  return kind === 'tuition'
    ? `پرداخت شهریه${studentName ? ` ${studentName}` : ''}`
    : `هزینه ${categoryName || 'مدرسه'}`;
}

export function parsePersianTransactionLocally(
  rawText: string,
  context: VoiceTransactionContext
): ParsedVoiceTransaction {
  const cleanTranscript = String(rawText || '').trim();
  const norm = normalizePersianVoiceText(cleanTranscript);
  const todayStr = normalizeJalaliString(context.todayJalali) || getTodayJalali();

  const schoolId = matchSchool(norm, context.schools || [], context.defaultSchoolId);
  const matchedStudent = matchStudent(norm, context.students || [], schoolId);
  const kind = classifyKind(norm, matchedStudent, context.preferredKind);
  const { amountRial, currencySpoken } = parsePersianAmountFromText(cleanTranscript);
  const dateInfo = resolvePersianDateDetails(cleanTranscript, todayStr);
  const trackingCode = extractTrackingCodeFromText(cleanTranscript);
  const matchedCategory = matchCategory(norm, context.categories || []);
  const paymentSource = detectPaymentSource(norm);
  const paymentMethod = detectTuitionMethod(norm);

  const categoryId = matchedCategory?.id || context.categories?.[0]?.id || '1';
  const categoryName = matchedCategory?.name || context.categories?.[0]?.name || 'سایر هزینه‌ها';
  const studentName = matchedStudent?.name || '';

  const notes: string[] = [];
  if (currencySpoken === 'assumed_toman' && amountRial > 0) {
    notes.push('واحد تومان در نظر گرفته شد و خودکار به ریال (×۱۰) تبدیل گردید.');
  }
  if (kind === 'tuition' && !matchedStudent) {
    notes.push('نام دانش‌آموز به صورت دقیق شناسایی نشد؛ لطفاً دانش‌آموز را انتخاب کنید.');
  }
  if (amountRial <= 0) {
    notes.push('مبلغ در متن شناسایی نشد؛ لطفاً مبلغ را به ریال وارد کنید.');
  }
  if (kind === 'tuition' && !dateInfo.explicit) {
    notes.push('تاریخ پرداخت در گفتار بیان نشد؛ انتخاب تاریخ دقیق الزامی است.');
  }
  if (kind === 'tuition' && paymentMethod !== 'پول نقد' && !trackingCode) {
    notes.push('کد پیگیری در گفتار بیان نشد؛ وارد کردن کد پیگیری الزامی است.');
  }

  return {
    transcript: cleanTranscript,
    kind,
    school_id: schoolId,
    category_id: categoryId,
    category_name: categoryName,
    student_id: matchedStudent?.id,
    student_name: studentName,
    amount_rial: amountRial,
    currency_spoken: currencySpoken,
    jalali_date: dateInfo.jalaliDate,
    date_explicit: dateInfo.explicit,
    payment_source: paymentSource,
    payment_method: paymentMethod,
    tracking_code: trackingCode,
    description: buildCleanDescription(cleanTranscript, kind, categoryName, studentName),
    confidence_note: notes.join(' '),
  };
}

export function normalizeParsedVoiceTransaction(
  raw: Record<string, unknown>,
  context: VoiceTransactionContext
): ParsedVoiceTransaction {
  const todayStr = normalizeJalaliString(context.todayJalali) || getTodayJalali();
  const transcript = String(raw.transcript || '').trim();
  const kind: VoiceTransactionKind =
    raw.kind === 'tuition' || raw.kind === 'شهریه' ? 'tuition' : 'expense';

  const schools = context.schools || [];
  const rawSchoolId = Number(raw.school_id || 0);
  const validSchool =
    schools.find((s) => Number(s.id) === rawSchoolId) ||
    schools.find((s) => Number(s.id) === Number(context.defaultSchoolId)) ||
    schools[0];

  const categories = context.categories || [];
  const rawCatId = String(raw.category_id || '').trim();
  const rawCatName = normalizePersianVoiceText(String(raw.category_name || ''));
  const validCategory =
    categories.find((c) => String(c.id) === rawCatId) ||
    categories.find((c) => normalizePersianVoiceText(c.name) === rawCatName) ||
    (rawCatName ? matchCategory(rawCatName, categories) : undefined) ||
    categories[0];

  const students = context.students || [];
  const rawStudentId = Number(raw.student_id || 0);
  const rawStudentName = String(raw.student_name || '').trim();
  const validStudent =
    students.find((s) => Number(s.id) === rawStudentId) ||
    (rawStudentName ? matchStudent(normalizePersianVoiceText(rawStudentName), students, validSchool?.id) : undefined);

  const rawAmount = Number(latinDigits(String(raw.amount_rial ?? 0)).replace(/[^\d.]/g, ''));
  const amountRial = Number.isFinite(rawAmount) && rawAmount > 0 ? Math.round(rawAmount) : 0;

  const currencySpoken: VoiceCurrencySpoken =
    raw.currency_spoken === 'rial' || raw.currency_spoken === 'toman'
      ? raw.currency_spoken
      : 'assumed_toman';

  const normalizedDate = normalizeJalaliString(String(raw.jalali_date || ''));
  const localTrackingFallback = transcript ? extractTrackingCodeFromText(transcript) : '';
  const rawTrackingDigits = latinDigits(String(raw.tracking_code || '')).replace(/\D/g, '');
  const trackingCode =
    localTrackingFallback.length > rawTrackingDigits.length ? localTrackingFallback : rawTrackingDigits;
  const dateExplicit =
    typeof raw.date_explicit === 'boolean'
      ? raw.date_explicit && Boolean(normalizedDate)
      : Boolean(normalizedDate);
  const resolvedJalali = normalizedDate || todayStr;

  const paymentSource: VoiceExpensePaymentSource =
    raw.payment_source === 'own' || raw.payment_source === 'bank'
      ? raw.payment_source
      : 'petty_cash';

  const rawMethod = String(raw.payment_method || '').trim();
  const paymentMethod: VoiceTuitionPaymentMethod =
    rawMethod === 'کارت به کارت' || rawMethod === 'پول نقد' || rawMethod === 'چک'
      ? rawMethod
      : 'کارت خوان';

  const description =
    String(raw.description || '').trim() ||
    (kind === 'tuition'
      ? `پرداخت شهریه${validStudent ? ` ${validStudent.name}` : ''}`
      : `هزینه ${validCategory?.name || 'مدرسه'}`);

  return {
    transcript,
    kind,
    school_id: validSchool?.id,
    category_id: validCategory?.id || '1',
    category_name: validCategory?.name || 'سایر هزینه‌ها',
    student_id: validStudent?.id,
    student_name: validStudent?.name || rawStudentName,
    amount_rial: amountRial,
    currency_spoken: currencySpoken,
    jalali_date: resolvedJalali,
    date_explicit: dateExplicit,
    payment_source: paymentSource,
    payment_method: paymentMethod,
    tracking_code: trackingCode,
    description,
    confidence_note: String(raw.confidence_note || '').trim(),
  };
}
