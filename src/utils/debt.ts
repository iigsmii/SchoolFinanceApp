import { Student, Transaction } from '../types';
import { formatRial, jalaliFromGregorian, todayGregorian } from './jalali';

/** Only approved tuition ledger entries affect a student's tuition balance. */
const TUITION_LEDGER_KINDS = new Set(['شهریه_بدهی', 'شهریه', 'تخفیف_شهریه']);

export const parseTuitionAmount = (value: unknown): number | null => {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  const raw = String(value ?? '').trim();
  if (!raw) return null;
  const normalized = raw
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/ریال|تومان/g, '')
    .replace(/[٬,،\s\u00a0]/g, '')
    .replace(/٫/g, '.');
  if (!/^-?\d+(?:\.\d+)?$/.test(normalized)) return null;
  const amount = Number(normalized);
  return Number.isFinite(amount) ? amount : null;
};

/** Compatibility wrapper for ledger calculations that historically treat unusable amounts as zero. */
export const toTuitionAmount = (value: unknown): number => parseTuitionAmount(value) ?? 0;

/** Missing status is a legacy approved record; all explicit non-approved states stay out of reports. */
export const isFinancialReportApproved = (status?: string): boolean =>
  String(status || 'approved').toLowerCase() === 'approved';

const isTuitionLedgerEntry = (t: Transaction): boolean => {
  if (!TUITION_LEDGER_KINDS.has(String(t.kind || ''))) return false;
  const status = String(t.review_status || 'approved').toLowerCase();
  return status !== 'pending' && status !== 'rejected' && status !== 'delete_pending';
};

function summarizeTuitionLedger(ledgerTransactions: Transaction[]) {
  let totalDebit = 0;
  let totalCredit = 0;
  ledgerTransactions.forEach((t) => {
    const debit = t.debit == null
      ? (t.kind === 'شهریه_بدهی' ? toTuitionAmount(t.amount) : 0)
      : toTuitionAmount(t.debit);
    const credit = t.credit == null
      ? (t.kind === 'شهریه' || t.kind === 'تخفیف_شهریه' ? toTuitionAmount(t.amount) : 0)
      : toTuitionAmount(t.credit);
    totalDebit += debit;
    totalCredit += credit;
  });
  const balance = totalDebit - totalCredit;
  return {
    transactions: ledgerTransactions,
    totalDebit,
    totalCredit,
    balance,
    debt: Math.max(0, balance),
    credit: Math.max(0, -balance),
  };
}

export type TuitionBalance = ReturnType<typeof summarizeTuitionLedger>;

export function calculateStudentTuitionBalance(studentId: number, transactions: Transaction[]): TuitionBalance {
  return summarizeTuitionLedger(
    transactions.filter((t) => Number(t.student_id) === Number(studentId) && isTuitionLedgerEntry(t))
  );
}

/**
 * Same result as calculateStudentTuitionBalance, but the ledger is grouped by student once.
 * Looking one student up used to scan every transaction, so a list over all students cost
 * students x transactions on every render.
 */
export function buildTuitionBalanceIndex(transactions: Transaction[]): (studentId: number) => TuitionBalance {
  const byStudent = new Map<number, Transaction[]>();
  for (const t of transactions) {
    if (!isTuitionLedgerEntry(t)) continue;
    const id = Number(t.student_id);
    const list = byStudent.get(id);
    if (list) list.push(t);
    else byStudent.set(id, [t]);
  }
  const cache = new Map<number, TuitionBalance>();
  return (studentId: number) => {
    const id = Number(studentId);
    let hit = cache.get(id);
    if (!hit) {
      hit = summarizeTuitionLedger(byStudent.get(id) || []);
      cache.set(id, hit);
    }
    return hit;
  };
}

export interface OverdueStudentInfo {
  student: Student;
  balance: number;
  overdueAmount: number;
  overdueDays: number;
  oldestDebtDate: string; // ISO
  oldestDebtJalali: string;
  lastPaymentDate?: string; // ISO
  lastPaymentJalali?: string;
  usedLastPayment: boolean;
  isOverdue30Days: boolean;
  formattedMessage: string;
}

export const DEFAULT_SMS_TEMPLATE =
  'اولیا محترم دانش‌آموز {نام_دانش‌آموز}، با سلام. مانده شهریه معوقه به مبلغ {مبلغ} ریال بیش از {تعداد_روز} روز است که از سررسید گذشته است. خواهشمند است جهت تسویه حساب به امور مالی {نام_مدرسه} مراجعه فرمایید.';

/**
 * Robust SMS template placeholder formatter supporting all Persian & English placeholder variations
 */
export const formatSmsTemplate = (
  template: string,
  student: Student,
  debt: number,
  overdueDays: number = 0
): string => {
  if (!template) return '';
  let msg = template;
  const name = (student.name || 'دانش‌آموز').trim();
  const school = (student.school_name || 'مدرسة القرآن').trim();
  const grade = (student.grade || '').trim();
  const nid = (student.national_id || '').trim();
  const formattedDebt = formatRial(debt);
  const formattedTomans = formatRial(Math.round(debt / 10));

  // Student name: {نام دانش آموز}, {نام دانش‌آموز}, {نام}, [نام دانش آموز], %نام%, etc.
  msg = msg.replace(
    /(\{|\[|%)(نام[\s_‌]*دانش[\s_‌]*آموز|دانش[\s_‌]*آموز|نام[\s_‌]*خانوادگی|نام|name)(\}|\]|%)/gi,
    name
  );

  // Amount in Rials: {مبلغ}, {بدهی}, {مانده بدهی}, {مبلغ بدهی}, [مبلغ], %مبلغ%, etc.
  msg = msg.replace(
    /(\{|\[|%)(مبلغ[\s_‌]*بدهی|مانده[\s_‌]*بدهی|بدهی|مبلغ[\s_‌]*شهریه|شهریه|مبلغ|amount|debt)(\}|\]|%)/gi,
    formattedDebt
  );

  // Amount in Tomans: {مبلغ تومان}, {تومان}, [تومان], etc.
  msg = msg.replace(
    /(\{|\[|%)(مبلغ[\s_‌]*به[\s_‌]*تومان|مبلغ[\s_‌]*تومان|تومان|tomans?)(\}|\]|%)/gi,
    formattedTomans
  );

  // School name: {نام مدرسه}, {مدرسه}, [مدرسه], etc.
  msg = msg.replace(
    /(\{|\[|%)(نام[\s_‌]*مدرسه|نام[\s_‌]*واحد|مدرسه|واحد|آموزشگاه|school)(\}|\]|%)/gi,
    school
  );

  // Overdue days: {تعداد روز}, {روز معوق}, {روز}, etc.
  msg = msg.replace(
    /(\{|\[|%)(تعداد[\s_‌]*روز|روزهای[\s_‌]*معوق|روز[\s_‌]*معوق|روز|days?)(\}|\]|%)/gi,
    overdueDays.toLocaleString('fa-IR')
  );

  // Grade: {پایه}, {کلاس}, etc.
  msg = msg.replace(/(\{|\[|%)(پایه[\s_‌]*تحصیلی|پایه|کلاس|grade)(\}|\]|%)/gi, grade);

  // National ID: {کد ملی}, {کدملی}, etc.
  msg = msg.replace(/(\{|\[|%)(کد[\s_‌]*ملی|کدملی|شناسه[\s_‌]*ملی|national[\s_‌]*id)(\}|\]|%)/gi, nid);

  // Date / Today
  msg = msg.replace(/(\{|\[|%)(تاریخ|امروز|date|today)(\}|\]|%)/gi, jalaliFromGregorian(todayGregorian()));

  return msg;
};

const isoUtcMs = (iso: string): number => {
  const m = String(iso || '').trim().slice(0, 10).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return NaN;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const ms = Date.UTC(year, month - 1, day);
  const parsed = new Date(ms);
  return parsed.getUTCFullYear() === year && parsed.getUTCMonth() === month - 1 && parsed.getUTCDate() === day
    ? ms
    : NaN;
};

export function calculateStudentOverdue(
  student: Student,
  transactions: Transaction[],
  template?: string,
  referenceTodayIso?: string
): OverdueStudentInfo {
  const ledger = calculateStudentTuitionBalance(student.id, transactions);
  const studentTxs = ledger.transactions;
  const totalCredit = ledger.totalCredit;
  const balance = ledger.balance;
  const todayIso = (referenceTodayIso || todayGregorian()).slice(0, 10);

  if (balance <= 0) {
    return {
      student,
      balance: 0,
      overdueAmount: 0,
      overdueDays: 0,
      oldestDebtDate: todayIso,
      oldestDebtJalali: jalaliFromGregorian(todayIso),
      usedLastPayment: false,
      isOverdue30Days: false,
      formattedMessage: '',
    };
  }

  // Allocate approved credits oldest-first, then calculate outstanding amounts by each installment's own due date.
  const debtTxs = studentTxs
    .filter((t) => t.kind === 'شهریه_بدهی' && toTuitionAmount(t.debit ?? t.amount) > 0)
    .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));

  let remainingCredit = totalCredit;
  let oldestUnpaidDate = todayIso;
  let foundUnpaid = false;
  let oldestOverdueDate: string | undefined;
  let overdueAmount = 0;
  const todayMs = isoUtcMs(todayIso);
  for (const dt of debtTxs) {
    const debtAmount = toTuitionAmount(dt.debit ?? dt.amount);
    const creditUsed = Math.min(remainingCredit, debtAmount);
    const unpaid = Math.max(0, debtAmount - creditUsed);
    remainingCredit = Math.max(0, remainingCredit - creditUsed);
    if (unpaid > 0) {
      const dueDate = String(dt.date || todayIso).slice(0, 10);
      const dueMs = isoUtcMs(dueDate);
      if (!foundUnpaid) {
        oldestUnpaidDate = dueDate;
        foundUnpaid = true;
      }
      if (Number.isFinite(todayMs) && Number.isFinite(dueMs) && dueMs <= todayMs) {
        overdueAmount += unpaid;
        if (!oldestOverdueDate) oldestOverdueDate = dueDate;
      }
    }
  }

  // Measure overdue age from the last approved payment date when present; otherwise fall back to the oldest unpaid debt date.
  const paymentTxs = studentTxs
    .filter((t) => t.kind === 'شهریه' && toTuitionAmount(t.credit ?? t.amount) > 0 && !!String(t.date || '').trim())
    .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));

  const lastPaymentDate = paymentTxs.length > 0
    ? String(paymentTxs[paymentTxs.length - 1].date).slice(0, 10)
    : undefined;
  const usedLastPayment = Boolean(lastPaymentDate);
  const baseDate = lastPaymentDate || oldestOverdueDate || oldestUnpaidDate;
  const baseMs = isoUtcMs(baseDate);
  const diffDays = overdueAmount > 0 && Number.isFinite(todayMs) && Number.isFinite(baseMs)
    ? Math.max(0, Math.floor((todayMs - baseMs) / 86400000))
    : 0;
  const overdueDays = diffDays;
  const isOverdue30Days = overdueDays >= 30;

  const tmpl = template || DEFAULT_SMS_TEMPLATE;
  const formattedMessage = overdueAmount > 0 ? formatSmsTemplate(tmpl, student, overdueAmount, overdueDays) : '';

  return {
    student,
    balance,
    overdueAmount,
    overdueDays,
    oldestDebtDate: oldestOverdueDate || oldestUnpaidDate,
    oldestDebtJalali: jalaliFromGregorian(oldestOverdueDate || oldestUnpaidDate),
    lastPaymentDate,
    lastPaymentJalali: lastPaymentDate ? jalaliFromGregorian(lastPaymentDate) : undefined,
    usedLastPayment,
    isOverdue30Days,
    formattedMessage,
  };
}
