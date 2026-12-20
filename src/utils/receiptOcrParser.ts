import { daysInMonth, latinDigits } from './jalali';
import { normalizeReceiptScan, type ReceiptScan } from './receiptScan';

/**
 * Normalizes noisy Persian/Arabic/English OCR output from Iranian POS slips and banking screenshots.
 */
export function normalizeOcrText(raw: string): string {
  return latinDigits(String(raw || ''))
    .replace(/[\u200c\u200d\u200e\u200f\u202a-\u202e\u2066-\u2069\u0640\ufeff]/g, ' ')
    .replace(/[ي]/g, 'ی')
    .replace(/[ك]/g, 'ک')
    .replace(/[ة]/g, 'ه')
    .replace(/[أإآ]/g, 'ا')
    .replace(/[؛]/g, ':')
    .replace(/[،٫٬]/g, ',')
    .replace(/[‐‑‒–—]/g, '-')
    .replace(/\r\n?/g, '\n');
}

const CARD_BIN_PREFIXES =
  /^(?:6037|6219|5022|6104|5892|6273|6274|6277|6280|6276|6063|5057|5029|5859|6362|6393|6396|5894|5041|5058|5028|6369|6221|6034|6279|5047|6395|6278|6062|5076|6367|6271|6036|6391|5818|5816)\d{12}$/;

const RECEIPT_KEYWORDS = [
  'مبلغ', 'تراکنش', 'پیگیری', 'مرجع', 'ارجاع', 'رهگیری', 'موفق', 'ناموفق',
  'پایانه', 'پذیرنده', 'ترمینال', 'کارت', 'شاپرک', 'ریال', 'تومان', 'تومن',
  'واریز', 'پرداخت', 'رسید', 'انتقال', 'بانک', 'شبا', 'پایا', 'ساتنا',
  'خرید', 'مبدا', 'مقصد', 'سند', 'سریال', 'صادرکننده', 'فروشگاه',
  'pos', 'rrn', 'trace', 'ref', 'irr', 'terminal', 'receipt', 'amount', 'merchant',
];

const FAIL_RE =
  /(ناموفق|نا\s*موفق|انجام\s*نشد|لغو\s*شد|رد\s*شد|خطا\s*در|برگشت\s*خورده|موجودی\s*کافی\s*نیست|\bunsuccessful\b|\bfailed\b|\bdeclined\b|\bcancel{1,2}ed\b)/i;

const TRANSFER_RE =
  /(کارت\s*به\s*کارت|انتقال\s*وجه|کارت\s*مبدا|کارت\s*مقصد|از\s*کارت|به\s*کارت|واریز\s*کننده|دریافت\s*کننده|حساب\s*مقصد|شماره\s*شبا|\bpaya\b|\bsatna\b|\biban\b|\btransfer\b|پایا|ساتنا|شبا)/i;

const POS_RE =
  /(کارت\s*خوان|کارتخوان|پایانه|پذیرنده|ترمینال|شاپرک|\bpos\b|\bterminal\b|\bmerchant\b|\bshaparak\b|به\s*پرداخت|سامان\s*کیش|آسان\s*پرداخت|سپهر|ایران\s*کیش)/i;

const EXCLUDE_AMOUNT_LINE_RE =
  /(موجودی|مانده|کارمزد|مالیات|سقف|محدودیت|تخفیف|\bbalance\b|\bfee\b|\btax\b|\blimit\b)/i;

const WEAK_AMOUNT_CONTEXT_RE =
  /(پیگیری|مرجع|ارجاع|رهگیری|پایانه|ترمینال|پذیرنده|شبا|حساب|تلفن|موبایل|کد\s*ملی|شماره\s*کارت|کارت\s*مبدا|کارت\s*مقصد|\brrn\b|\btrace\b|\bref\b|\bterminal\b|\bmerchant\b|\bcard\b|\biban\b)/i;

const AMOUNT_LABEL_RE = /(مبلغ|مقدار|قابل\s*پرداخت|جمع\s*کل|جمع|\bamount\b|\btotal\b)/i;

const TERMINAL_LABEL_RE = /(کد\s*پایانه|شماره\s*پایانه|پایانه|شماره\s*ترمینال|ترمینال|\bterminal\b|\bterm\b|\bpos(?:\s*id)?\b)/i;

const MERCHANT_LABEL_RE = /(کد\s*پذیرنده|شماره\s*پذیرنده|پذیرنده|\bmerchant\b)/i;

const TRACKING_PRIMARY_RE =
  /(کد\s*پیگیری|شماره\s*پیگیری|پیگیری|شماره\s*مرجع|کد\s*مرجع|مرجع|شماره\s*ارجاع|کد\s*ارجاع|ارجاع|کد\s*رهگیری|شماره\s*رهگیری|رهگیری|\brrn\b|\bref(?:erence)?\b|\btrace\b)/i;

const TRACKING_SECONDARY_RE =
  /(شماره\s*سند|کد\s*سند|سند|شماره\s*سریال|سریال|کد\s*تایید|کد\s*مجوز|شماره\s*تراکنش|کد\s*تراکنش|\bauth\b|\bserial\b|\bseq\b|\bbatch\b|\bapproval\b)/i;

const DATE_LABEL_RE = /(تاریخ|زمان|\bdate\b|\btime\b)/i;

const UNIT_TOMAN_RE = /(تومان|تومن|تومار|\btoman\b|\btmn\b)/i;
const UNIT_HEZAR_TOMAN_RE = /(هزار\s*(?:تومان|تومن|تومار))/i;
const UNIT_RIAL_RE = /(ریال|رال|\brial\b|\birr\b|\brl\b)/i;

/** Fixes common single-letter OCR confusions inside mostly-numeric tokens. */
function fixNumericToken(token: string): string {
  return token
    .replace(/[OoQD]/g, '0')
    .replace(/[Il|!]/g, '1')
    .replace(/[Ss]/g, '5')
    .replace(/[Bb]/g, '8')
    .replace(/[Zz]/g, '2');
}

function isValidJalali(y: number, m: number, d: number): boolean {
  if (y < 1380 || y > 1500 || m < 1 || m > 12) return false;
  return d >= 1 && d <= daysInMonth(y, m);
}

function formatDate(y: number, m: number, d: number): string {
  return `${y}/${String(m).padStart(2, '0')}/${String(d).padStart(2, '0')}`;
}

function extractJalaliDate(lines: string[], fullText: string): { date: string; lineIndex: number } {
  // 1) Full 4-digit Jalali year across each line (allow minor OCR letter slips like l405 / 14O5)
  const fullRe = /(?:^|[^\dA-Za-z])([1lI][34][0-9OoSs][0-9OoSs])\s*[/\-. ]\s*(\d{1,2})\s*[/\-. ]\s*(\d{1,2})(?=$|[^\d])/g;
  let best = { date: '', lineIndex: -1, score: -1 };
  lines.forEach((line, idx) => {
    fullRe.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = fullRe.exec(line)) !== null) {
      const y = Number(fixNumericToken(m[1]));
      const mo = Number(m[2]);
      const d = Number(m[3]);
      if (!isValidJalali(y, mo, d)) continue;
      let score = 5;
      if (DATE_LABEL_RE.test(line)) score += 6;
      if (/[/\-.]/.test(m[0])) score += 3;
      if (y >= 1400 && y <= 1410) score += 2;
      if (score > best.score) best = { date: formatDate(y, mo, d), lineIndex: idx, score };
    }
  });
  if (best.date) return { date: best.date, lineIndex: best.lineIndex };

  // 2) Reversed RTL OCR ordering: DD/MM/YYYY
  const revRe = /(?:^|[^\d])(\d{1,2})\s*[/\-.]\s*(\d{1,2})\s*[/\-.]\s*([1lI][34][0-9OoSs][0-9OoSs])(?=$|[^\d])/g;
  lines.forEach((line, idx) => {
    revRe.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = revRe.exec(line)) !== null) {
      const d = Number(m[1]);
      const mo = Number(m[2]);
      const y = Number(fixNumericToken(m[3]));
      if (!isValidJalali(y, mo, d)) continue;
      let score = 4;
      if (DATE_LABEL_RE.test(line)) score += 6;
      if (score > best.score) best = { date: formatDate(y, mo, d), lineIndex: idx, score };
    }
  });
  if (best.date) return { date: best.date, lineIndex: best.lineIndex };

  // 3) 2-digit Jalali year (e.g. 05/08/03 or 04/12/29). Prefer labeled lines; allow clean slash/dash dates anywhere as fallback.
  const shortRe = /(?:^|[^\d])(0[0-9]|9\d)\s*[/\-]\s*(\d{1,2})\s*[/\-]\s*(\d{1,2})(?=$|[^\d])/g;
  lines.forEach((line, idx) => {
    const labeled = DATE_LABEL_RE.test(line) || /\d{1,2}:\d{2}/.test(line);
    shortRe.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = shortRe.exec(line)) !== null) {
      const yy = Number(m[1]);
      const y = yy >= 90 ? 1300 + yy : 1400 + yy;
      const mo = Number(m[2]);
      const d = Number(m[3]);
      if (!isValidJalali(y, mo, d)) continue;
      if (!labeled && (mo < 1 || mo > 12 || d < 1 || d > 31)) continue;
      const score = labeled ? 3 : 1;
      if (score > best.score) best = { date: formatDate(y, mo, d), lineIndex: idx, score };
    }
  });
  if (best.date) return { date: best.date, lineIndex: best.lineIndex };

  // 4) Fallback global search for compact YYYYMMDD inside full text if labeled
  const compactMatch = fullText.match(/(?:تاریخ|date)\D{0,10}(140\d)(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])/i);
  if (compactMatch) {
    const y = Number(compactMatch[1]), mo = Number(compactMatch[2]), d = Number(compactMatch[3]);
    if (isValidJalali(y, mo, d)) return { date: formatDate(y, mo, d), lineIndex: -1 };
  }
  return { date: '', lineIndex: -1 };
}

function extractTime(lines: string[]): string {
  const timeRe = /(?:^|[^\d])([0-2]?\d)\s*:\s*([0-5]\d)(?:\s*:\s*([0-5]\d))?(?=$|[^\d])/g;
  let best = { time: '', score: -1 };
  lines.forEach((line) => {
    timeRe.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = timeRe.exec(line)) !== null) {
      const hh = Number(m[1]), mm = Number(m[2]), ss = Number(m[3] || 0);
      if (hh > 23 || mm > 59 || ss > 59) continue;
      let score = 2;
      if (m[3] !== undefined) score += 3;
      if (/(ساعت|زمان|تاریخ|\btime\b|\bdate\b)/i.test(line)) score += 5;
      const formatted = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
      if (score > best.score) best = { time: formatted, score };
    }
  });
  return best.time;
}

function isLikelyCardOrPhoneOrDate(digits: string, dateDigits: string, timeDigits: string): boolean {
  if (!digits) return true;
  if (digits.length === 16 && CARD_BIN_PREFIXES.test(digits)) return true;
  if (/^09\d{9}$/.test(digits)) return true;
  if (dateDigits && (digits === dateDigits || digits.startsWith(dateDigits))) return true;
  if (timeDigits && digits === timeDigits) return true;
  if (digits.length >= 16 && /^\d+$/.test(digits)) {
    // 16-digit PAN starting with 5 or 6
    if (digits.length === 16 && /^[56]/.test(digits)) return true;
  }
  return false;
}

function extractDigitsAfterLabel(line: string, nextLine: string | undefined, minLen: number, maxLen: number): string[] {
  const candidates: string[] = [];
  const collect = (text: string) => {
    // Match digit groups (possibly spaced/hyphenated inside a single code)
    const clean = text
      .replace(/IR\s*\d{20,26}/gi, ' ')
      .replace(/\d{4}\s*[*xX•-]{2,}\s*\d{2,4}/g, ' ');
    const tokens = clean.match(/\b[\dOoIl|SsBbZz]{4,24}\b/g) || [];
    for (const tok of tokens) {
      const fixed = fixNumericToken(tok).replace(/\D/g, '');
      if (fixed.length >= minLen && fixed.length <= maxLen) candidates.push(fixed);
    }
    // Also allow spaced numeric code like "8662 0978 0711" on strongly labeled lines
    const spaced = clean.match(/(?:\d[\d ]{4,24}\d)/g) || [];
    for (const sp of spaced) {
      if (/[,.]/.test(sp)) continue;
      const joined = sp.replace(/\s+/g, '');
      if (joined.length >= minLen && joined.length <= maxLen && !candidates.includes(joined)) {
        candidates.push(joined);
      }
    }
  };
  collect(line);
  if (!candidates.length && nextLine && !AMOUNT_LABEL_RE.test(nextLine)) {
    collect(nextLine);
  }
  return candidates;
}

function extractTerminal(lines: string[], dateDigits: string, timeDigits: string): string {
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!TERMINAL_LABEL_RE.test(line)) continue;
    if (MERCHANT_LABEL_RE.test(line) && !/پایانه|ترمینال|term|pos/i.test(line)) continue;
    const nums = extractDigitsAfterLabel(line, lines[i + 1], 6, 10)
      .filter((d) => !isLikelyCardOrPhoneOrDate(d, dateDigits, timeDigits));
    if (nums.length) {
      // Iranian POS terminal IDs are most often 8 digits
      const exact8 = nums.find((n) => n.length === 8);
      return exact8 || nums[0];
    }
  }
  return '';
}

function detectGlobalUnit(text: string): 'rial' | 'toman' {
  const hasToman = UNIT_TOMAN_RE.test(text);
  const hasRial = UNIT_RIAL_RE.test(text);
  if (hasToman && !hasRial) return 'toman';
  return 'rial';
}

function extractAmount(
  lines: string[],
  fullText: string,
  dateDigits: string,
  timeDigits: string,
  terminal: string
): { amountPrinted: string; currencyPrinted: 'rial' | 'toman' } {
  const globalUnit = detectGlobalUnit(fullText);
  let best = { value: 0, unit: globalUnit as 'rial' | 'toman', score: -999 };

  const parseCandidatesFromLine = (line: string, isHezarToman: boolean): Array<{ value: number; hasSep: boolean; rawDigits: string }> => {
    const out: Array<{ value: number; hasSep: boolean; rawDigits: string }> = [];
    // Mask out masked cards (6037-****-****-1234), full IBANs, dates, and times
    const cleaned = line
      .replace(/IR\s*\d{16,26}/gi, ' ')
      .replace(/\d{4}\s*[*xX•\-]+\s*[*xX•\-]*\s*\d{2,4}/g, ' ')
      .replace(/1[34]\d{2}\s*[/\-.]\s*\d{1,2}\s*[/\-.]\s*\d{1,2}/g, ' ')
      .replace(/\d{1,2}\s*:\s*\d{2}(?:\s*:\s*\d{2})?/g, ' ');

    // 1) Formatted numbers with comma/dot/space thousand separators: e.g. 15,000,000 or 15, 000, 000 or 15 000 000
    const sepRe = /(?:^|[^\d])(\d{1,3}(?:\s*[,.\s]\s*\d{3}){1,4})(?=$|[^\d])/g;
    let m: RegExpExecArray | null;
    while ((m = sepRe.exec(cleaned)) !== null) {
      const rawDigits = m[1].replace(/\D/g, '');
      const value = Number(rawDigits);
      if (Number.isFinite(value) && value >= 1000 && value <= 50_000_000_000) {
        out.push({ value, hasSep: true, rawDigits });
      }
    }

    // 2) Plain integers (only consider if they don't look like tracking/terminal/phone/card)
    const plainRe = isHezarToman ? /(?:^|[^\d])(\d{1,9})(?=$|[^\d])/g : /(?:^|[^\d])(\d{4,11})(?=$|[^\d])/g;
    const minVal = isHezarToman ? 1 : 1000;
    while ((m = plainRe.exec(cleaned)) !== null) {
      const rawDigits = m[1];
      if (out.some((o) => o.rawDigits === rawDigits)) continue;
      if (rawDigits.startsWith('09') && rawDigits.length === 11) continue;
      if (rawDigits === terminal) continue;
      const value = Number(rawDigits);
      if (Number.isFinite(value) && value >= minVal && value <= 50_000_000_000) {
        out.push({ value, hasSep: false, rawDigits });
      }
    }
    return out;
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const prevLine = i > 0 ? lines[i - 1] : '';
    const lineIsExcluded = EXCLUDE_AMOUNT_LINE_RE.test(line);
    const lineHasAmountLabel = AMOUNT_LABEL_RE.test(line);
    const prevHasAmountLabel = AMOUNT_LABEL_RE.test(prevLine) && !/\d{4}/.test(prevLine);
    const lineHasWeakCtx = WEAK_AMOUNT_CONTEXT_RE.test(line);
    const lineHasRial = UNIT_RIAL_RE.test(line);
    const lineHasToman = UNIT_TOMAN_RE.test(line);
    const lineHasHezarToman = UNIT_HEZAR_TOMAN_RE.test(line);

    const candidates = parseCandidatesFromLine(line, lineHasHezarToman);
    for (const c of candidates) {
      if (isLikelyCardOrPhoneOrDate(c.rawDigits, dateDigits, timeDigits)) continue;
      if (terminal && c.rawDigits === terminal) continue;
      // Plain unseparated numbers on non-labeled lines are only safe as a fallback when they look like round money (ending in 000).
      const looksLikeRoundMoney = !lineIsExcluded && !lineHasWeakCtx && c.value >= 10_000 && c.value % 1000 === 0 && c.rawDigits.length >= 5 && c.rawDigits.length <= 10;
      if (!c.hasSep && !lineHasAmountLabel && !prevHasAmountLabel && !lineHasRial && !lineHasToman && !looksLikeRoundMoney) continue;

      let value = c.value;
      let unit: 'rial' | 'toman' = globalUnit;
      if (lineHasHezarToman) {
        value = c.value * 1000;
        unit = 'toman';
      } else if (lineHasToman && !lineHasRial) {
        unit = 'toman';
      } else if (lineHasRial) {
        unit = 'rial';
      } else if (prevHasAmountLabel && UNIT_TOMAN_RE.test(prevLine) && !UNIT_RIAL_RE.test(prevLine)) {
        unit = 'toman';
      } else if (prevHasAmountLabel && UNIT_RIAL_RE.test(prevLine)) {
        unit = 'rial';
      }

      let score = 0;
      if (lineHasAmountLabel) score += 12;
      if (prevHasAmountLabel) score += 7;
      if (lineHasRial || lineHasToman) score += 6;
      if (c.hasSep) score += 5;
      if (value % 1000 === 0) score += 3;
      else if (value % 100 === 0) score += 1;
      if (value >= 100_000) score += 1;
      // Penalize lines that are clearly tracking, balance, fee, terminal, etc.
      if (lineIsExcluded) score -= 20;
      if (lineHasWeakCtx && !lineHasAmountLabel) score -= 12;
      if (c.rawDigits.length >= 10 && !c.hasSep && !lineHasRial && !lineHasToman) score -= 10;

      if (score > best.score) {
        best = { value, unit, score };
      }
    }
  }

  if (best.value > 0 && (best.score >= 3 || (best.score >= 2 && best.value >= 10_000 && best.value % 1000 === 0))) {
    return { amountPrinted: String(best.value), currencyPrinted: best.unit };
  }
  return { amountPrinted: '', currencyPrinted: globalUnit };
}

function extractTrackingCodes(
  lines: string[],
  amountDigits: string,
  dateDigits: string,
  timeDigits: string,
  terminal: string
): { trackingCode: string; secondaryCode: string } {
  const scored: Array<{ code: string; score: number }> = [];
  const push = (code: string, score: number) => {
    if (!code || code.length < 4 || code.length > 22) return;
    if (isLikelyCardOrPhoneOrDate(code, dateDigits, timeDigits)) return;
    if (terminal && code === terminal) return;
    if (amountDigits && (code === amountDigits || (amountDigits.length >= 5 && code === amountDigits.slice(0, -1)))) {
      return;
    }
    const existing = scored.find((s) => s.code === code);
    if (existing) {
      if (score > existing.score) existing.score = score;
      return;
    }
    scored.push({ code, score });
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const nextLine = lines[i + 1];
    const isPrimary = TRACKING_PRIMARY_RE.test(line);
    const isSecondary = TRACKING_SECONDARY_RE.test(line);
    const isMerchant = MERCHANT_LABEL_RE.test(line) && !isPrimary && !isSecondary;

    if (isPrimary) {
      const strongRef = /(مرجع|ارجاع|\brrn\b|\bref)/i.test(line);
      const base = strongRef ? 15 : 13;
      const nums = extractDigitsAfterLabel(line, nextLine, 4, 20);
      nums.forEach((n, idx) => {
        let s = base - idx;
        if (n.length >= 6 && n.length <= 16) s += 3;
        if (n.length === 12) s += 2; // standard Shaparak RRN
        push(n, s);
      });
    } else if (isSecondary) {
      const nums = extractDigitsAfterLabel(line, nextLine, 4, 20);
      nums.forEach((n, idx) => {
        let s = 8 - idx;
        if (n.length >= 6 && n.length <= 14) s += 2;
        push(n, s);
      });
    } else if (!isMerchant && !TERMINAL_LABEL_RE.test(line) && !AMOUNT_LABEL_RE.test(line) && !EXCLUDE_AMOUNT_LINE_RE.test(line)) {
      // Unlabeled fallback candidates: promote standard 12-digit Shaparak RRNs even when Persian label is garbled.
      const tokens = line.match(/\b\d{6,14}\b/g) || [];
      tokens.forEach((n) => {
        if (n.length === 12 && !/00000$/.test(n)) {
          push(n, 5);
        } else {
          push(n, 1);
        }
      });
    }
  }

  scored.sort((a, b) => b.score - a.score || b.code.length - a.code.length);
  const trackingCode = scored[0]?.score >= 4 ? scored[0].code : '';
  const secondaryCode = scored.find((s) => s.code !== trackingCode && s.score >= 4)?.code || '';
  return { trackingCode, secondaryCode };
}

/**
 * Extracts structured ReceiptScan fields from raw OCR text of an Iranian payment receipt.
 * Works 100% offline with zero network or API key dependency.
 */
export function parseReceiptOcrText(rawText: string): ReceiptScan {
  const text = normalizeOcrText(rawText);
  const lines = text
    .split('\n')
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter((l) => l.length > 0);
  const lower = text.toLowerCase();

  let keywordHits = 0;
  for (const kw of RECEIPT_KEYWORDS) {
    if (lower.includes(kw)) keywordHits++;
  }

  const failed = FAIL_RE.test(text);
  const hasTransfer = TRANSFER_RE.test(text);
  const hasPos = POS_RE.test(text);
  const { date: jalaliDate } = extractJalaliDate(lines, text);
  const dateDigits = jalaliDate.replace(/\D/g, '');
  const time = extractTime(lines);
  const timeDigits = time.replace(/\D/g, '');
  const terminal = extractTerminal(lines, dateDigits, timeDigits);
  const { amountPrinted, currencyPrinted } = extractAmount(lines, text, dateDigits, timeDigits, terminal);
  const { trackingCode, secondaryCode } = extractTrackingCodes(
    lines,
    amountPrinted,
    dateDigits,
    timeDigits,
    terminal
  );

  // Infer payment kind even if Persian label words were partially garbled by OCR
  const hasIban = /IR\s*\d{20,26}/i.test(text);
  const paymentKind: 'pos' | 'transfer' | 'other' =
    hasTransfer && !hasPos
      ? 'transfer'
      : hasPos && !hasTransfer
      ? 'pos'
      : hasTransfer && /کارت\s*به\s*کارت|انتقال\s*وجه/.test(text)
      ? 'transfer'
      : hasIban && !terminal
      ? 'transfer'
      : hasPos || terminal
      ? 'pos'
      : 'other';

  const strongFields = (amountPrinted ? 1 : 0) + (trackingCode ? 1 : 0) + (jalaliDate ? 1 : 0);
  const anyField = strongFields + (terminal ? 1 : 0);
  const isReceipt =
    strongFields >= 2 ||
    (anyField >= 1 && keywordHits >= 1) ||
    Boolean(amountPrinted) ||
    trackingCode.length === 12 ||
    keywordHits >= 3;

  const confidence: 'high' | 'medium' | 'low' =
    isReceipt && amountPrinted && trackingCode && jalaliDate
      ? 'high'
      : isReceipt && amountPrinted && (trackingCode || jalaliDate)
      ? 'medium'
      : 'low';

  return normalizeReceiptScan({
    is_receipt: isReceipt,
    status: failed ? 'failed' : 'success',
    payment_kind: paymentKind,
    amount_printed: amountPrinted,
    currency_printed: currencyPrinted,
    jalali_date: jalaliDate,
    time,
    tracking_code: trackingCode,
    secondary_code: secondaryCode,
    terminal_number: terminal,
    confidence,
  });
}
