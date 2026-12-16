export type ReviewStatus = 'approved' | 'pending' | 'rejected' | 'delete_pending';

/** Preserve an explicit server state before applying legacy auto-approval defaults. */
export function resolveReviewStatus(row: any, forceApproved = false): ReviewStatus {
  const status = String(row?.review_status || row?.status || '').toLowerCase();
  if (status === 'delete_pending' || status === 'rejected' || status === 'pending' || status === 'approved') {
    return status;
  }
  const approved = row?.approved === true || String(row?.approved).toLowerCase() === 'true';
  if (forceApproved || approved) return 'approved';
  return 'pending';
}

/** The senior queue excludes ordinary tuition-debt entries but includes every deletion request. */
export function isManagerReviewQueueItem(reviewStatus: unknown, kind: unknown): boolean {
  const status = String(reviewStatus || '').toLowerCase();
  return status === 'delete_pending' || (status === 'pending' && kind !== 'شهریه_بدهی');
}
