export type TransactionStatusFilter =
  | 'all'
  | 'needs_action'
  | 'pending'
  | 'approved'
  | 'rejected'
  | 'delete_pending'
  | 'bank_reconciled'
  | 'bank_pending';

/** Resolve dashboard navigation hints into the transaction screen's initial status filter. */
export function initialTransactionStatusFilter(hint: string | null): TransactionStatusFilter {
  if (hint === 'needs_action') return 'needs_action';
  if (hint === 'rejected') return 'rejected';
  return 'all';
}

/** Match review-state filters. Bank reconciliation filters are resolved by the screen separately. */
export function matchesTransactionStatus(
  reviewStatus: string | null | undefined,
  filter: TransactionStatusFilter,
): boolean {
  const status = reviewStatus || 'approved';
  if (filter === 'all') return true;
  if (filter === 'needs_action') return status === 'pending' || status === 'delete_pending';
  if (filter === 'bank_reconciled' || filter === 'bank_pending') return false;
  return status === filter;
}

/** Clamp a zero-based page to the currently available result range. */
export function safeTransactionPage(currentPage: number, itemCount: number, pageSize: number): number {
  if (!Number.isFinite(currentPage) || !Number.isFinite(itemCount) || !Number.isFinite(pageSize) || pageSize <= 0) return 0;
  const lastPage = Math.max(0, Math.ceil(Math.max(0, itemCount) / pageSize) - 1);
  return Math.min(Math.max(0, Math.floor(currentPage)), lastPage);
}
