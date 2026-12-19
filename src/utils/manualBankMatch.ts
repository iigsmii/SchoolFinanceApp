import type { BankTransaction, Transaction } from '../types';
import { bankMatchesTxCode, isOutgoingKind, isShaparakAggregateRow } from './bankReconcile';

/** Bank rows a manager can pick from when linking a payment by hand. Pure; nothing is changed here. */
export interface ManualMatchCandidate {
  row: BankTransaction;
  sameAmount: boolean;
  codeMatches: boolean;
}

const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})/;

export const isoDayOf = (value: unknown): string => {
  const m = String(value || '').match(ISO_DAY);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : '';
};

/** Moves an ISO day (yyyy-mm-dd) by whole days; returns '' when the input is not a valid day. */
export function shiftIsoDay(iso: string, delta: number): string {
  const m = isoDayOf(iso).match(ISO_DAY);
  if (!m) return '';
  const ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) + delta * 86400000;
  return new Date(ms).toISOString().slice(0, 10);
}

const timeKey = (row: BankTransaction): string => {
  const raw = String(row.transaction_time || '').trim();
  const m = raw.match(/(\d{1,2}):(\d{2})(?::(\d{2}))?/);
  return m ? `${m[1].padStart(2, '0')}:${m[2]}:${(m[3] || '00').padStart(2, '0')}` : '99:99:99';
};

/**
 * Open bank rows of one day, in the direction of this payment. Rows with the same amount come first (then
 * the ones whose code agrees), the rest follow by time so the manager can still choose when the amount was typed wrong.
 */
export function manualMatchCandidates(
  bankRows: readonly BankTransaction[],
  tx: Pick<Transaction, 'kind' | 'amount' | 'tracking_code'>,
  day: string,
): ManualMatchCandidate[] {
  const wanted = isoDayOf(day);
  const out: ManualMatchCandidate[] = [];
  for (const row of bankRows) {
    if (isoDayOf(row.date) !== wanted) continue;
    if (row.reconciled || isShaparakAggregateRow(row) || !(Number(row.amount) > 0)) continue;
    if (row.direction === 'withdrawal' ? !isOutgoingKind(tx.kind) : isOutgoingKind(tx.kind)) continue;
    out.push({
      row,
      sameAmount: Number(row.amount) === Number(tx.amount),
      codeMatches: Boolean(String(tx.tracking_code || '').trim()) && bankMatchesTxCode(row, tx.tracking_code),
    });
  }
  return out.sort((a, b) =>
    Number(b.sameAmount) - Number(a.sameAmount) ||
    Number(b.codeMatches) - Number(a.codeMatches) ||
    timeKey(a.row).localeCompare(timeKey(b.row)) ||
    Number(a.row.id) - Number(b.row.id));
}
