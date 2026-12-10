import { ClaimSettlement, Transaction } from '../types';

export const normalizeSourceText = (val?: string): string =>
  String(val ?? '')
    .replace(/[يى]/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[\u200c\u200f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

/** هزینه‌ای که مدیر از جیب خودش پرداخت کرده (چه تسویه‌نشده، چه تسویه‌شده) — پولش مستقیم از بانک مدرسه خارج نشده است. */
export const isOwnPocketSource = (source?: string): boolean => {
  const n = normalizeSourceText(source);
  if (!n) return false;
  return (
    n === 'own' ||
    n === 'own_settled' ||
    n === 'personal' ||
    n.includes('از حساب خودم') ||
    n.includes('حساب شخصی') ||
    n.includes('از حساب مدیر') ||
    n.includes('حساب مدیر')
  );
};

/** هزینه شخصی مدیر که هنوز تسویه نشده است */
export const isUnsettledOwnPocketSource = (source?: string): boolean => {
  const n = normalizeSourceText(source);
  if (!n) return false;
  if (n === 'own_settled' || n.includes('تسویه شده')) return false;
  return n === 'own' || n === 'personal' || n.includes('از حساب خودم') || n.includes('حساب شخصی');
};

const NON_BANK_EXACT = new Set([
  'پول نقد',
  'نقدی',
  'نقد',
  'تخفیف / بورسیه',
  'تخفیف',
  'بورسیه',
  'cash',
  'personal',
  'own',
  'own_settled',
  'discount',
]);

/** روش‌ها/منابع پرداختی که از مسیر بانک انجام نمی‌شوند و نباید وارد صف تطبیق بانکی شوند */
export const isNonBankPaymentSource = (source?: string): boolean => {
  const n = normalizeSourceText(source);
  if (!n) return false;
  if (NON_BANK_EXACT.has(n)) return true;
  return isOwnPocketSource(n);
};

/**
 * آیا این تراکنش روی موجودی حساب بانک اصلی اثر ندارد؟
 * - هزینه‌ی «از حساب خودم»: پولی از بانک خارج نشده؛ برداشت واقعی هنگام تسویه ثبت می‌شود.
 * - واریز به کارت تن‌خواه: همه‌ی کارت‌های تن‌خواه به همان حساب بانک وصل‌اند، پس جابه‌جایی داخلی است.
 * هزینه‌ی کارت تن‌خواه برداشت واقعی از همان حساب است و حساب می‌شود.
 */
export const isOutsideMainBank = (tx: { kind?: string; payment_source?: string }) =>
  isOwnPocketSource(tx.payment_source) || (tx.kind !== 'هزینه' && tx.payment_source === 'petty_cash');

/**
 * مبلغ هر تسویه را به تفکیک مدرسه برمی‌گرداند (بر اساس هزینه‌های انتخاب‌شده در تسویه).
 * شناسه‌ی تراکنش هزینه در برنامه = ۱۰۰٬۰۰۰ + شناسه در سرور.
 */
export function splitSettlementBySchool(st: ClaimSettlement, transactions: Transaction[]): Map<number, number> {
  const byServerId = new Map<string, Transaction>();
  transactions.forEach((t) => {
    if (t.kind === 'هزینه' && t.id >= 100000 && t.id < 200000000) byServerId.set(String(t.id - 100000), t);
  });
  const perSchool = new Map<number, number>();
  let known = 0;
  st.expense_ids.forEach((eid) => {
    const tx = byServerId.get(String(eid));
    if (!tx) return;
    const amt = tx.debit || tx.amount || 0;
    perSchool.set(tx.school_id, (perSchool.get(tx.school_id) || 0) + amt);
    known += amt;
  });
  const rest = (Number(st.amount) || 0) - known;
  if (perSchool.size === 0 && rest > 0 && st.school_id !== undefined && st.school_id !== '') {
    const firstSchool = Number(String(st.school_id).split(',')[0].trim());
    if (Number.isFinite(firstSchool) && firstSchool > 0) perSchool.set(firstSchool, rest);
  }
  return perSchool;
}

