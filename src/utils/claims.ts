import { ClaimSettlement, Transaction } from '../types';
import { toTuitionAmount } from './debt';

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
export const isOutsideMainBank = (tx: { kind?: string; payment_source?: string; payment_method?: string }) =>
  isOwnPocketSource(tx.payment_source) ||
  (tx.kind !== 'هزینه' && tx.payment_source === 'petty_cash') ||
  isNonBankPaymentSource(tx.payment_method) ||
  (tx.kind !== 'هزینه' && isNonBankPaymentSource(tx.payment_source));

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
  const settlementAmount = Math.max(0, toTuitionAmount(st.amount));
  let allocated = 0;
  st.expense_ids.forEach((eid) => {
    const tx = byServerId.get(String(eid));
    if (!tx || allocated >= settlementAmount) return;
    const amt = Math.max(0, toTuitionAmount(tx.debit ?? tx.amount));
    const share = Math.min(amt, settlementAmount - allocated);
    if (share <= 0) return;
    const schoolId = Number(tx.school_id) || 0;
    perSchool.set(schoolId, (perSchool.get(schoolId) || 0) + share);
    allocated += share;
  });
  const rest = settlementAmount - allocated;
  if (rest > 0) {
    const schoolIds = String(st.school_id ?? '')
      .split(',')
      .map((id) => Number(id.trim()))
      .filter((id) => Number.isFinite(id) && id > 0);
    // A single explicit school safely owns the residual; multi-school or missing ownership stays unassigned.
    const fallbackSchoolId = schoolIds.length === 1 ? schoolIds[0] : 0;
    perSchool.set(fallbackSchoolId, (perSchool.get(fallbackSchoolId) || 0) + rest);
  }
  return perSchool;
}
