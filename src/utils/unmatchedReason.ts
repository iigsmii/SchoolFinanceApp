import type { BankTransaction, Cheque, Transaction } from '../types';
import {
  CODE_MATCH_DAYS,
  bankRowCodes,
  extractBankCodes,
  isBankEligibleTransaction,
  isOutgoingKind,
  isShaparakAggregateRow,
  normalizeTerminal,
  safeDayDiff,
  sameBankCode,
  txSchoolIds,
} from './bankReconcile';
import { jalaliFromGregorian } from './jalali';

/**
 * Why is this payment / bank row still unreconciled?
 *
 * Pure and read-only: it never changes data and never matches anything. It looks at the same facts the
 * automatic matcher uses (amount, direction, date window, school, tracking code) and names the first
 * thing that stops a safe automatic match, so the manager knows what to do instead of guessing.
 */

export type UnmatchedReasonCode =
  | 'no_bank_amount'
  | 'after_statement'
  | 'before_statement'
  | 'date_too_far'
  | 'all_taken'
  | 'ambiguous'
  | 'other_school'
  | 'code_mismatch'
  | 'no_payment_amount'
  | 'payment_too_far'
  | 'payment_all_taken'
  | 'needs_review';

export interface UnmatchedReason {
  code: UnmatchedReasonCode;
  /** One short sentence for the manager. */
  text: string;
  /** What to do next. */
  hint: string;
}

/** Same window the code-based tiers use; beyond it a same-amount row is not treated as "close". */
export const REASON_NEAR_DAYS = CODE_MATCH_DAYS;

const fa = (n: number): string => n.toLocaleString('fa-IR');

const dayOf = (value: unknown): string => String(value || '').slice(0, 10);

const shownDate = (value: unknown): string => {
  const iso = dayOf(value);
  try {
    return jalaliFromGregorian(iso) || iso;
  } catch {
    return iso;
  }
};

const directionOk = (b: Pick<BankTransaction, 'direction'>, t: Pick<Transaction, 'kind'>): boolean => {
  if (!b.direction || b.direction === 'unknown') return true;
  return b.direction === 'withdrawal' ? isOutgoingKind(t.kind) : !isOutgoingKind(t.kind);
};

const hasCodeConflict = (b: BankTransaction, t: Transaction): boolean => {
  const txCodes = extractBankCodes(t.tracking_code).filter((c) => c.length >= 4);
  const bankCodes = bankRowCodes(b).filter((c) => c.length >= 4);
  if (!txCodes.length || !bankCodes.length) return false;
  return !bankCodes.some((bc) => txCodes.some((tc) => sameBankCode(bc, tc)));
};

type Channel = 'pos' | 'bank';

/** Card-reader payments are matched with the card-reader (PSP) rows; everything else with ordinary bank rows. */
const txChannel = (t: Transaction): Channel =>
  normalizeTerminal(t.pos_terminal_number) || /کارت\s*خوان|پوز|pos/i.test(String(t.payment_method || t.payment_source || ''))
    ? 'pos'
    : 'bank';
const bankChannel = (b: BankTransaction): Channel =>
  b.direction === 'pos_sale' || normalizeTerminal(b.terminal_number) ? 'pos' : 'bank';

const pushTo = <T,>(map: Map<number, T[]>, key: number, value: T) => {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
};

export interface UnmatchedExplainer {
  forTransaction: (t: Transaction) => UnmatchedReason | null;
  forBankRow: (b: BankTransaction) => UnmatchedReason | null;
}

export function buildUnmatchedExplainer(
  bankRows: readonly BankTransaction[],
  transactions: readonly Transaction[],
  cheques: Cheque[] = [],
  schoolName: (id: number) => string = () => '',
): UnmatchedExplainer {
  const schoolLabel = (id: number): string => {
    const name = id > 0 ? schoolName(id) : '';
    return name ? `«${name}»` : id > 0 ? `شماره ${fa(id)}` : 'نامشخص';
  };
  const sharesCode = (b: BankTransaction, t: Transaction): boolean => {
    const txCodes = extractBankCodes(t.tracking_code).filter((c) => c.length >= 4);
    return bankRowCodes(b).some((bc) => bc.length >= 4 && txCodes.some((tc) => sameBankCode(bc, tc)));
  };
  const bankMaps: Record<Channel, Map<number, BankTransaction[]>> = { pos: new Map(), bank: new Map() };
  const firstDay: Record<Channel, string> = { pos: '', bank: '' };
  const lastDay: Record<Channel, string> = { pos: '', bank: '' };
  for (const b of bankRows) {
    if (isShaparakAggregateRow(b)) continue;
    const ch = bankChannel(b);
    const day = dayOf(b.date);
    if (day) {
      if (!firstDay[ch] || day < firstDay[ch]) firstDay[ch] = day;
      if (!lastDay[ch] || day > lastDay[ch]) lastDay[ch] = day;
    }
    pushTo(bankMaps[ch], Math.round(Number(b.amount || 0)), b);
  }

  const reconciledTxIds = new Set<number>();
  const openTxMaps: Record<Channel, Map<number, Transaction[]>> = { pos: new Map(), bank: new Map() };
  const allTxMaps: Record<Channel, Map<number, Transaction[]>> = { pos: new Map(), bank: new Map() };
  for (const t of transactions) {
    if (!isBankEligibleTransaction(t, cheques) || !(Number(t.amount) > 0)) continue;
    const ch = txChannel(t);
    const amount = Math.round(Number(t.amount));
    pushTo(allTxMaps[ch], amount, t);
    if (t.reconciled) reconciledTxIds.add(Number(t.id));
    else pushTo(openTxMaps[ch], amount, t);
  }

  const bankIsTaken = (b: BankTransaction): boolean =>
    Boolean(b.reconciled) ||
    (Number(b.matched_transaction_id || 0) > 0 && reconciledTxIds.has(Number(b.matched_transaction_id)));

  const txReasonCache = new WeakMap<object, UnmatchedReason | null>();
  const bankReasonCache = new WeakMap<object, UnmatchedReason | null>();

  const forTransaction = (t: Transaction): UnmatchedReason | null => {
    if (txReasonCache.has(t)) return txReasonCache.get(t)!;
    const result = computeForTransaction(t);
    txReasonCache.set(t, result);
    return result;
  };

  const computeForTransaction = (t: Transaction): UnmatchedReason | null => {
    if (t.reconciled || !isBankEligibleTransaction(t, cheques) || !(Number(t.amount) > 0)) return null;
    const amount = Math.round(Number(t.amount));
    const ch = txChannel(t);
    const where = ch === 'pos' ? 'گزارش کارت‌خوان (ریز تراکنش‌های پوز)' : 'صورتحساب بانک';
    const sameAmount = (bankMaps[ch].get(amount) || []).filter((b) => directionOk(b, t));

    if (!sameAmount.length) {
      const day = dayOf(t.date);
      if (lastDay[ch] && day > lastDay[ch]) {
        return {
          code: 'after_statement',
          text: `تاریخ این پرداخت (${shownDate(day)}) بعد از آخرین ردیف ${where} (${shownDate(lastDay[ch])}) است.`,
          hint: 'فایل جدیدتر هنوز وارد نشده؛ بعد از ورود، خودکار تطبیق می‌خورد.',
        };
      }
      if (firstDay[ch] && day < firstDay[ch]) {
        return {
          code: 'before_statement',
          text: `تاریخ این پرداخت (${shownDate(day)}) قبل از اولین ردیف ${where} (${shownDate(firstDay[ch])}) است.`,
          hint: 'برای این بازه فایل وارد نشده یا آن حساب/پایانه هنوز در برنامه نیست.',
        };
      }
      return {
        code: 'no_bank_amount',
        text: `هیچ ردیفی در ${where} با همین مبلغ نیست.`,
        hint:
          ch === 'pos'
            ? 'مبلغ ثبت‌شده را با رسید کارت‌خوان مقایسه کنید؛ ممکن است مبلغ اشتباه ثبت شده یا فایل پوز آن روز ناقص وارد شده باشد.'
            : 'مبلغ ثبت‌شده را با فیش مقایسه کنید؛ ممکن است مبلغ اشتباه ثبت شده، به حساب دیگری واریز شده یا هنوز واریز نشده باشد.',
      };
    }

    const near = sameAmount.filter((b) => safeDayDiff(b.date, t.date) <= REASON_NEAR_DAYS);
    if (!near.length) {
      const closest = sameAmount.reduce((best, b) => (safeDayDiff(b.date, t.date) < safeDayDiff(best.date, t.date) ? b : best));
      const gap = safeDayDiff(closest.date, t.date);
      return {
        code: 'date_too_far',
        text: `ردیف هم‌مبلغ هست ولی نزدیک‌ترین آن ${Number.isFinite(gap) ? fa(gap) : '؟'} روز فاصله دارد (${shownDate(closest.date)}).`,
        hint: 'تاریخ پرداخت را بررسی کنید. اگر همان واریز است، دستی وصل کنید.',
      };
    }

    const free = near.filter((b) => !bankIsTaken(b));
    if (!free.length) {
      return {
        code: 'all_taken',
        text: `ردیف‌های هم‌مبلغ ${ch === 'pos' ? 'کارت‌خوان' : 'بانک'} در همین بازه قبلاً به پرداخت‌های دیگر وصل شده‌اند.`,
        hint: 'ممکن است این پرداخت تکراری باشد یا واریز آن هنوز وارد نشده باشد.',
      };
    }

    const schoolIds = txSchoolIds(t);
    const sameSchool = schoolIds.length
      ? free.filter((b) => !Number(b.school_id || 0) || schoolIds.includes(Number(b.school_id)))
      : free;
    if (!sameSchool.length) {
      const exact = free.find((b) => sharesCode(b, t));
      return {
        code: 'other_school',
        text: exact
          ? `کد پیگیری با یک ردیف ${ch === 'pos' ? 'کارت‌خوان' : 'بانک'} یکی است، ولی آن ردیف مال مدرسه ${schoolLabel(Number(exact.school_id))} است و این پرداخت برای مدرسه ${schoolLabel(Number(t.school_id))} ثبت شده.`
          : `ردیف هم‌مبلغ ${ch === 'pos' ? 'کارت‌خوان' : 'بانک'} مال مدرسه ${schoolLabel(Number(free[0].school_id))} است، ولی این پرداخت برای مدرسه ${schoolLabel(Number(t.school_id))} ثبت شده.`,
        hint: exact
          ? 'مدرسه پرداخت را اصلاح کنید (یا اگر پایانه به مدرسه اشتباه نسبت داده شده، در تنظیمات پایانه‌ها درستش کنید).'
          : 'مدرسه پرداخت یا ردیف بانک/پایانه را اصلاح کنید، یا دستی وصل کنید.',
      };
    }

    const coded = sameSchool.filter((b) => !hasCodeConflict(b, t));
    if (!coded.length) {
      const typed = extractBankCodes(t.tracking_code).find((c) => c.length >= 4) || '';
      const seen = sameSchool.flatMap((b) => bankRowCodes(b)).find((c) => c.length >= 4) || '';
      return {
        code: 'code_mismatch',
        text: `مبلغ و تاریخ می‌خواند ولی کد ثبت‌شده${typed ? ` (${typed})` : ''} با کد ردیف‌های هم‌مبلغ${seen ? ` (مثلاً ${seen})` : ''} یکی نیست.`,
        hint:
          ch === 'pos'
            ? 'در رسید کارت‌خوان «شماره مرجع (RRN)» را بخوانید و اصلاح کنید؛ اگر مطمئنید همین ردیف است دستی وصل کنید.'
            : 'کد پیگیری فیش را دوباره چک کنید (شماره مرجع بانک، نه شماره ارجاع برنامه مبدأ). اگر مطمئنید دستی وصل کنید.',
      };
    }

    const rivals = (openTxMaps[ch].get(amount) || []).filter(
      (o) => Number(o.id) !== Number(t.id) && safeDayDiff(o.date, t.date) <= REASON_NEAR_DAYS * 2,
    );
    if (coded.length > 1 || rivals.length > 0) {
      return {
        code: 'ambiguous',
        text:
          rivals.length > 0
            ? `${fa(rivals.length + 1)} پرداخت هم‌مبلغ و ${fa(coded.length)} ردیف بانک هم‌مبلغ در همین چند روز هست و بدون کد پیگیری یکتا نمی‌شود تشخیص داد کدام مال کدام است.`
            : `${fa(coded.length)} ردیف بانک هم‌مبلغ در همین چند روز هست و کد پیگیری یکتایی برای انتخاب ندارد.`,
        hint: 'کد پیگیری را کامل ثبت کنید یا دستی وصل کنید.',
      };
    }

    return {
      code: 'needs_review',
      text: 'یک ردیف مناسب هست ولی برنامه برای وصل خودکار اطمینان کافی نداشت.',
      hint: 'ردیف پیشنهادی را بررسی و دستی تأیید کنید.',
    };
  };

  const forBankRow = (b: BankTransaction): UnmatchedReason | null => {
    if (bankReasonCache.has(b)) return bankReasonCache.get(b)!;
    const result = computeForBankRow(b);
    bankReasonCache.set(b, result);
    return result;
  };

  const computeForBankRow = (b: BankTransaction): UnmatchedReason | null => {
    if (bankIsTaken(b) || isShaparakAggregateRow(b) || !(Number(b.amount) > 0)) return null;
    const amount = Math.round(Number(b.amount));
    const ch = bankChannel(b);
    const sameAmount = (allTxMaps[ch].get(amount) || []).filter((t) => directionOk(b, t));

    if (!sameAmount.length) {
      return {
        code: 'no_payment_amount',
        text: ch === 'pos' ? 'هیچ پرداخت «کارت‌خوان» ثبت‌شده‌ای با همین مبلغ در برنامه نیست.' : 'هیچ پرداخت ثبت‌شده‌ای با همین مبلغ در برنامه نیست.',
        hint: 'این واریز هنوز ثبت نشده است. از مدیر مربوطه بخواهید پرداخت را ثبت کند.',
      };
    }

    const near = sameAmount.filter((t) => safeDayDiff(b.date, t.date) <= REASON_NEAR_DAYS);
    if (!near.length) {
      const closest = sameAmount.reduce((best, t) => (safeDayDiff(b.date, t.date) < safeDayDiff(b.date, best.date) ? t : best));
      const gap = safeDayDiff(b.date, closest.date);
      return {
        code: 'payment_too_far',
        text: `پرداخت هم‌مبلغ ثبت شده ولی نزدیک‌ترین آن ${Number.isFinite(gap) ? fa(gap) : '؟'} روز فاصله دارد (${shownDate(closest.date)}).`,
        hint: 'تاریخ ثبت‌شده برای پرداخت را بررسی کنید.',
      };
    }

    const free = near.filter((t) => !t.reconciled);
    if (!free.length) {
      return {
        code: 'payment_all_taken',
        text: 'پرداخت‌های هم‌مبلغ این بازه قبلاً به ردیف‌های دیگر بانک وصل شده‌اند.',
        hint: 'ممکن است پرداخت این واریز ثبت نشده یا واریز تکراری باشد.',
      };
    }

    const bankSchool = Number(b.school_id || 0);
    const sameSchool = bankSchool ? free.filter((t) => txSchoolIds(t).includes(bankSchool)) : free;
    if (!sameSchool.length) {
      const exact = free.find((t) => sharesCode(b, t));
      return {
        code: 'other_school',
        text: exact
          ? `کد پیگیری با یک پرداخت یکی است، ولی آن پرداخت برای مدرسه ${schoolLabel(Number(exact.school_id))} ثبت شده و این ردیف مال مدرسه ${schoolLabel(bankSchool)} است.`
          : `پرداخت هم‌مبلغ برای مدرسه ${schoolLabel(Number(free[0].school_id))} ثبت شده، ولی این ردیف مال مدرسه ${schoolLabel(bankSchool)} است.`,
        hint: 'مدرسه پرداخت یا ردیف بانک/پایانه را اصلاح کنید، یا دستی وصل کنید.',
      };
    }

    const coded = sameSchool.filter((t) => !hasCodeConflict(b, t));
    if (!coded.length) {
      return {
        code: 'code_mismatch',
        text: 'مبلغ و تاریخ می‌خواند ولی کد پیگیری پرداخت‌های هم‌مبلغ با کد این ردیف یکی نیست.',
        hint: 'کد پیگیری پرداخت را با فیش/رسید مقایسه کنید و در صورت اطمینان دستی وصل کنید.',
      };
    }

    const rivals = (bankMaps[ch].get(amount) || []).filter(
      (o) => Number(o.id) !== Number(b.id) && !bankIsTaken(o) && safeDayDiff(o.date, b.date) <= REASON_NEAR_DAYS * 2,
    );
    if (coded.length > 1 || rivals.length > 0) {
      return {
        code: 'ambiguous',
        text:
          rivals.length > 0
            ? `${fa(rivals.length + 1)} ردیف بانک و ${fa(coded.length)} پرداخت هم‌مبلغ در همین چند روز هست و بدون کد پیگیری یکتا نمی‌شود تشخیص داد کدام مال کدام است.`
            : `${fa(coded.length)} پرداخت هم‌مبلغ در همین چند روز هست و کد پیگیری یکتایی برای انتخاب ندارد.`,
        hint: 'کد پیگیری را در پرداخت کامل کنید یا دستی وصل کنید.',
      };
    }

    return {
      code: 'needs_review',
      text: 'یک پرداخت مناسب هست ولی برنامه برای وصل خودکار اطمینان کافی نداشت.',
      hint: 'پرداخت پیشنهادی را بررسی و دستی تأیید کنید.',
    };
  };

  return { forTransaction, forBankRow };
}
