export interface PageSlice<T> {
  /** Zero-based page index, clamped into [0, pageCount - 1]. */
  page: number;
  pageCount: number;
  /** Zero-based index of the first item on the page (0 when the list is empty). */
  startIndex: number;
  /** Exclusive end index of the page within the full list. */
  endIndex: number;
  total: number;
  items: T[];
}

/**
 * Slice a list into one page. The requested page is clamped so that a list that
 * shrinks (filters, deletions, sync) never leaves the UI on a page that no longer exists.
 */
export function paginate<T>(list: readonly T[], page: number, pageSize: number): PageSlice<T> {
  const size = Math.max(1, Math.floor(pageSize) || 1);
  const total = list.length;
  const pageCount = Math.max(1, Math.ceil(total / size));
  const requested = Number.isFinite(page) ? Math.floor(page) : 0;
  const safePage = Math.min(Math.max(0, requested), pageCount - 1);
  const startIndex = Math.min(safePage * size, total);
  const endIndex = Math.min(startIndex + size, total);
  return { page: safePage, pageCount, startIndex, endIndex, total, items: list.slice(startIndex, endIndex) };
}
