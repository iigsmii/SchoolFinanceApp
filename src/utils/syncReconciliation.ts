export type ReviewStatus = 'approved' | 'pending' | 'rejected' | 'delete_pending';

/** A table is authoritative only when the successful full response explicitly contains it. */
export function hasCompleteSyncArray(response: any, key: string, failedParts: Set<string> = new Set()): boolean {
  return response?.success === true
    && Object.prototype.hasOwnProperty.call(response, key)
    && Array.isArray(response[key])
    && !failedParts.has(key);
}

/** Update nested entity metadata that must follow a remapped foreign key. */
export function remapPairReferences(pairs: any, field: string, from: unknown, to: unknown): any {
  if (!Array.isArray(pairs)) return pairs;
  return pairs.map((pair) => pair && String(pair[field]) === String(from) ? { ...pair, [field]: to } : pair);
}

/** Keep the ledger's debit/credit columns consistent with the edited amount. */
export function withTransactionAmount<T extends { amount?: number; debit?: number; credit?: number; kind?: string }>(tx: T, amount: number): T {
  const debit = Number(tx.debit) || 0;
  const credit = Number(tx.credit) || 0;
  const debitSide = debit > 0 || (credit === 0 && (tx.kind === 'شهریه_بدهی' || tx.kind === 'هزینه'));
  return {
    ...tx,
    amount,
    debit: debitSide ? amount : 0,
    credit: debitSide ? 0 : amount,
  };
}

export function isReviewStatus(value: unknown): value is ReviewStatus {
  return value === 'approved' || value === 'pending' || value === 'rejected' || value === 'delete_pending';
}
