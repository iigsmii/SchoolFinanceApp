import type { Transaction } from '../types';
import { latinDigits } from './jalali';

/** Receipt numbers this long (or longer) are unique on their own; shorter slip numbers also need the same amount and day. */
export const UNIQUE_REFERENCE_MIN_LEN = 6;

/** Words typed instead of a real receipt number (bank-linked entries, "none"); they never count as a code. */
const PLACEHOLDERS = new Set(['بانکی', 'ندارد', 'نامشخص', 'نیست', 'none', 'null', 'undefined', 'nan']);

/** Digits in any script, no spaces/dashes/punctuation, lower-case letters. '' when nothing usable was typed. */
export const normalizeReference = (raw: unknown): string => {
  const text = latinDigits(String(raw ?? '')).trim();
  if (!text || PLACEHOLDERS.has(text.toLowerCase())) return '';
  return text.toLowerCase().replace(/[^0-9a-z\u0600-\u06ff]/g, '');
};

type Entry = Pick<Transaction, 'kind' | 'amount' | 'date' | 'tracking_code'>;
type Existing = Entry & Pick<Transaction, 'id' | 'review_status' | 'student_id' | 'reconciled' | 'school_id'>;

const COMPARED_KINDS = new Set<string>(['شهریه', 'هزینه']);
const isLive = (t: Pick<Transaction, 'review_status'>) => t.review_status !== 'rejected' && t.review_status !== 'delete_pending';
const dayOf = (v: unknown) => String(v || '').slice(0, 10);

/**
 * The already-saved record that this new entry would repeat, or null. A payment is only compared with payments and an
 * expense with expenses. Rejected and awaiting-delete records do not block. `excludeId` is the record being edited.
 */
export function findDuplicateReference(
  existing: readonly Existing[],
  entry: Entry,
  excludeId?: number,
): Existing | null {
  const code = normalizeReference(entry.tracking_code);
  if (!code || !COMPARED_KINDS.has(entry.kind)) return null;
  const strong = code.length >= UNIQUE_REFERENCE_MIN_LEN;
  for (const t of existing) {
    if (excludeId !== undefined && Number(t.id) === Number(excludeId)) continue;
    if (t.kind !== entry.kind || !isLive(t)) continue;
    if (normalizeReference(t.tracking_code) !== code) continue;
    if (strong || (Number(t.amount) === Number(entry.amount) && dayOf(t.date) === dayOf(entry.date))) return t;
  }
  return null;
}

export const duplicateReferenceMessage = (dup: Pick<Transaction, 'id' | 'student_name' | 'amount' | 'date' | 'school_name'> & { student_name?: string }): string =>
  `این کد پیگیری/مرجع قبلاً ثبت شده است (سند #${dup.id}${dup.student_name ? ` · ${dup.student_name}` : ''}). یک پرداخت را نباید دوبار ثبت کرد؛ اگر اشتباه ثبت شده، همان سند را ویرایش کنید.`;

export interface DuplicatePaymentGroup {
  keep: Transaction;
  remove: Transaction[];
}

/**
 * Tuition payments entered twice: same student, same amount and the same receipt number. The reconciled copy is kept
 * (otherwise the oldest); a reconciled copy is never offered for removal. A group with two reconciled copies is left
 * alone because the right one cannot be chosen automatically.
 */
export function duplicatePaymentGroups(transactions: readonly Transaction[]): DuplicatePaymentGroup[] {
  const groups = new Map<string, Transaction[]>();
  transactions.forEach((t) => {
    if (t.kind !== 'شهریه' || !isLive(t)) return;
    const code = normalizeReference(t.tracking_code);
    if (!code || !Number(t.amount) || !Number(t.student_id)) return;
    if (code.length < UNIQUE_REFERENCE_MIN_LEN && !dayOf(t.date)) return;
    const key = [t.student_id, t.amount, code, code.length >= UNIQUE_REFERENCE_MIN_LEN ? '' : dayOf(t.date)].join('|');
    const list = groups.get(key) || [];
    list.push(t);
    groups.set(key, list);
  });
  const out: DuplicatePaymentGroup[] = [];
  groups.forEach((list) => {
    if (list.length < 2) return;
    const reconciled = list.filter((t) => t.reconciled);
    if (reconciled.length > 1) return;
    const sorted = [...list].sort((a, b) => Number(a.id) - Number(b.id));
    const keep = reconciled[0] || sorted[0];
    out.push({ keep, remove: sorted.filter((t) => t !== keep) });
  });
  return out.sort((a, b) => String(b.keep.date).localeCompare(String(a.keep.date)));
}
