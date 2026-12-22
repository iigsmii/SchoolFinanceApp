import { parseReceiptOcrText } from '../../utils/receiptOcrParser';
import type { ReceiptScan } from '../../utils/receiptScan';
import type { DigitReceiptRead } from './receiptFromDigits';
import type { DotMatrixRead } from './dotMatrix';

const TRACKING_LABEL_RE = /(پیگیری|رهگیری|ارجاع|بازیابی|\brrn\b)/i;
const BLOCKED_LABEL_RE = /(شبا|\bIR\b|کارت|حساب|سپرده|پایانه|پذیرنده|تلفن|امداد|موبایل)/i;

function validJalaliMonthDay(mm: string, dd: string): boolean {
  const m = Number(mm);
  const d = Number(dd);
  return m >= 1 && m <= 12 && d >= 1 && d <= 31;
}

/**
 * Many bank apps (Paya / Sepah / Bluebank) begin the tracking id with the transaction date:
 * 14050609…  The generic parser treats such a code as a date, so pick it here when nothing else was chosen.
 */
function fallbackTracking(read: DigitReceiptRead, amountDigits: string): string {
  const candidates: Array<{ code: string; score: number }> = [];
  for (const line of read.lines) {
    for (const tok of line.tokens) {
      if (!/^\d{10,24}$/.test(tok)) continue;
      if (tok === amountDigits) continue;
      if (tok.length === 24 && tok.startsWith('96')) continue; // IBAN body
      if (/^(6037|6104|6219|5022|6221|5859|6274|6362|5894|6395|6393|5054|6273|6280|5028|5057|6392|6360)/.test(tok) && tok.length === 16) continue; // card number
      if (BLOCKED_LABEL_RE.test(line.label) && !TRACKING_LABEL_RE.test(line.label)) continue;
      let score = 0;
      if (TRACKING_LABEL_RE.test(line.label)) score += 10;
      if (/^1[34]\d{2}/.test(tok) && validJalaliMonthDay(tok.slice(4, 6), tok.slice(6, 8)) && tok.length >= 16) score += 8;
      if (score >= 8) candidates.push({ code: tok, score });
    }
  }
  candidates.sort((a, b) => b.score - a.score || b.code.length - a.code.length);
  return candidates[0]?.code || '';
}

/**
 * The amount when its label was unreadable: a grouped number ("50,000,000") that is the only one on the slip,
 * or the one on a line whose label says مبلغ / ریال.
 */
function fallbackAmount(read: DigitReceiptRead): number {
  const found: Array<{ value: number; labelled: boolean }> = [];
  for (const line of read.lines) {
    for (const tok of line.tokens) {
      if (!/^\d{1,3}(,\d{3})+$/.test(tok)) continue;
      const value = Number(tok.replace(/,/g, ''));
      if (value < 1000 || value > 99_999_999_999) continue;
      found.push({ value, labelled: /(مبلغ|ریال|amount)/i.test(line.label) });
    }
  }
  const labelled = found.filter((f) => f.labelled);
  const pool = labelled.length ? labelled : found;
  const distinct = Array.from(new Set(pool.map((f) => f.value)));
  return distinct.length === 1 ? distinct[0] : 0;
}

/** Turns the digit-reader output into a receipt scan (amount, date, time, tracking code, method...). */
export function scanFromDigitRead(read: DigitReceiptRead): ReceiptScan {
  if (read.dotMatrix) return scanFromDotMatrix(read.dotMatrix);
  const scan = scanFromDigitReadRaw(read);
  // A date or time alone, without the amount or the tracking code, is almost always a misread of a slip the reader
  // cannot handle (e.g. dot-matrix print): fill nothing rather than something wrong.
  if (!scan.amountRial && !scan.trackingCode) {
    return { ...scan, jalaliDate: '', time: '', secondaryCode: '', isReceipt: false, confidence: 'low' } as ReceiptScan;
  }
  return scan;
}

function scanFromDigitReadRaw(read: DigitReceiptRead): ReceiptScan {
  let scan = parseReceiptOcrText(read.text);
  if (!scan.amountRial) {
    const amount = fallbackAmount(read);
    if (amount) scan = { ...scan, amountRial: amount, isReceipt: true, confidence: scan.confidence === 'high' ? 'high' : 'medium' };
  }
  if (!scan.trackingCode) {
    const code = fallbackTracking(read, String(scan.amountRial || ''));
    if (code) {
      const confidence: ReceiptScan['confidence'] = scan.amountRial && scan.jalaliDate ? 'high' : scan.amountRial ? 'medium' : 'low';
      return { ...scan, trackingCode: code, secondaryCode: scan.secondaryCode === code ? '' : scan.secondaryCode, isReceipt: true, confidence };
    }
  }
  return scan;
}

/**
 * A slip read by the dot-matrix reader. The short follow-up code is what the bank statement lists as the tracking
 * code; the long retrieval reference is kept as the secondary code (it ends with the same six digits).
 */
function scanFromDotMatrix(dot: DotMatrixRead): ReceiptScan {
  const tracking = dot.tracking || dot.retrieval;
  const secondary = dot.tracking && dot.retrieval ? dot.retrieval : '';
  const time = dot.time ? `${dot.time}:00` : '';
  const strong = (dot.amountRial ? 1 : 0) + (tracking ? 1 : 0) + (dot.date ? 1 : 0);
  return {
    isReceipt: true,
    failed: false,
    amountRial: dot.amountRial,
    jalaliDate: dot.date,
    time,
    trackingCode: tracking,
    secondaryCode: secondary,
    method: '',
    terminal: '',
    confidence: strong >= 3 ? 'high' : 'medium',
  };
}
