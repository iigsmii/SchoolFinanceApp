import { daysInMonth, latinDigits } from './jalali';

/** What the AI read from a payment receipt photo, cleaned and validated. Unknown values are '' / 0. */
export interface ReceiptScan {
  isReceipt: boolean;
  failed: boolean;
  amountRial: number;
  jalaliDate: string; // YYYY/MM/DD
  time: string; // HH:MM:SS
  trackingCode: string; // digits only: the number to type in the "tracking / reference" field
  secondaryCode: string;
  method: '' | 'کارت خوان' | 'کارت به کارت';
  terminal: string;
  confidence: 'high' | 'medium' | 'low';
}

const digitsOnly = (v: unknown): string => latinDigits(String(v ?? '')).replace(/\D/g, '');

const cleanDate = (v: unknown): string => {
  const m = latinDigits(String(v ?? '')).trim().match(/^(\d{4})[/\-. ](\d{1,2})[/\-. ](\d{1,2})$/);
  if (!m) return '';
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
  if (y < 1380 || y > 1500 || mo < 1 || mo > 12 || d < 1 || d > daysInMonth(y, mo)) return '';
  return `${y}/${String(mo).padStart(2, '0')}/${String(d).padStart(2, '0')}`;
};

const cleanTime = (v: unknown): string => {
  const m = latinDigits(String(v ?? '')).match(/(\d{1,2}):(\d{2})(?::(\d{2}))?/);
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59 || Number(m[3] || 0) > 59) return '';
  return `${m[1].padStart(2, '0')}:${m[2]}:${(m[3] || '00').padStart(2, '0')}`;
};

/** Turns the raw JSON of the AI endpoint into a safe ReceiptScan. The printed amount is converted to rial here, not by the model. */
export function normalizeReceiptScan(raw: any): ReceiptScan {
  const printed = Number(digitsOnly(raw?.amount_printed));
  const unit = String(raw?.currency_printed || '').toLowerCase();
  const amountRial = Number.isFinite(printed) && printed > 0 ? (unit === 'toman' ? printed * 10 : printed) : 0;
  const code = digitsOnly(raw?.tracking_code);
  const method = raw?.payment_kind === 'pos' ? 'کارت خوان' : raw?.payment_kind === 'transfer' ? 'کارت به کارت' : '';
  const confidence = raw?.confidence === 'high' || raw?.confidence === 'low' ? raw.confidence : 'medium';
  return {
    isReceipt: raw?.is_receipt !== false,
    failed: raw?.status === 'failed',
    amountRial,
    jalaliDate: cleanDate(raw?.jalali_date),
    time: cleanTime(raw?.time),
    trackingCode: code.length >= 4 ? code : '',
    secondaryCode: digitsOnly(raw?.secondary_code),
    method,
    terminal: digitsOnly(raw?.terminal_number),
    confidence,
  };
}

export interface ReceiptFormState {
  amount: string; // as typed, may contain separators
  date: string; // Jalali as typed
  tracking: string;
  method?: string;
  terminal?: string;
}

export interface ReceiptFillPlan {
  fill: Partial<Record<'amount' | 'date' | 'tracking' | 'method' | 'terminal', string>>;
  /** Short lines telling what was filled in. */
  filled: string[];
  /** Differences between the receipt and what the user already typed; the typed value is kept. */
  warnings: string[];
}

const fmtRial = (n: number) => n.toLocaleString('en-US');

/**
 * Decides what the receipt may put into the form. Typed values are never overwritten: the amount and the tracking
 * number are only filled when empty (a difference becomes a warning), the date is filled when empty or still today's
 * default, and the payment method follows the receipt unless it is a cheque.
 */
export function planReceiptFill(current: ReceiptFormState, scan: ReceiptScan, todayJalali: string, opts: { canSetMethod?: boolean; fillDate?: boolean } = {}): ReceiptFillPlan {
  const plan: ReceiptFillPlan = { fill: {}, filled: [], warnings: [] };
  if (!scan.isReceipt) {
    plan.warnings.push('عکس شبیه رسید پرداخت نیست؛ چیزی در فرم پر نشد.');
    return plan;
  }
  if (scan.failed) plan.warnings.push('این رسید «ناموفق» است؛ مطمئن شوید پرداخت انجام شده است.');

  const curAmount = Number(digitsOnly(current.amount));
  if (scan.amountRial) {
    if (!curAmount) {
      plan.fill.amount = fmtRial(scan.amountRial);
      plan.filled.push(`مبلغ ${fmtRial(scan.amountRial)} ریال`);
    } else if (curAmount !== scan.amountRial) {
      plan.warnings.push(`مبلغ رسید ${fmtRial(scan.amountRial)} ریال است ولی مبلغ واردشده ${fmtRial(curAmount)} است.`);
    }
  }

  if (scan.jalaliDate) {
    const cur = cleanDate(current.date);
    if (opts.fillDate === false) {
      // The user has to pick the date; the receipt may only remind or contradict.
      if (!cur) plan.warnings.push(`تاریخ روی رسید ${scan.jalaliDate} است؛ تاریخ را خودتان انتخاب کنید.`);
      else if (cur !== scan.jalaliDate) plan.warnings.push(`تاریخ رسید ${scan.jalaliDate} است ولی تاریخ واردشده ${current.date}.`);
    } else if (!current.date.trim() || cur === cleanDate(todayJalali)) {
      if (cur !== scan.jalaliDate) {
        plan.fill.date = scan.jalaliDate;
        plan.filled.push(`تاریخ ${scan.jalaliDate}${scan.time ? ` ساعت ${scan.time}` : ''}`);
      }
    } else if (cur !== scan.jalaliDate) {
      plan.warnings.push(`تاریخ رسید ${scan.jalaliDate} است ولی تاریخ واردشده ${current.date}.`);
    }
  }

  if (scan.trackingCode) {
    const cur = digitsOnly(current.tracking);
    if (!cur) {
      plan.fill.tracking = scan.trackingCode;
      plan.filled.push(`کد پیگیری/مرجع ${scan.trackingCode}`);
    } else if (cur !== scan.trackingCode && cur !== scan.secondaryCode) {
      plan.warnings.push(`کد روی رسید ${scan.trackingCode} است ولی کد واردشده ${cur}.`);
    }
  }

  if (opts.canSetMethod && scan.method && current.method !== scan.method && current.method !== 'چک') {
    plan.fill.method = scan.method;
    plan.filled.push(`روش پرداخت «${scan.method}»`);
  }

  if (scan.terminal && current.terminal !== undefined && !current.terminal.trim()) {
    plan.fill.terminal = scan.terminal;
    plan.filled.push(`شماره پایانه ${scan.terminal}`);
  }
  return plan;
}
