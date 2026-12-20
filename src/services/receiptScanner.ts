import type { ReceiptScan } from '../utils/receiptScan';
import {
  prewarmOfflineReceiptOcr,
  resetOfflineReceiptOcr,
  scanReceiptImageOffline,
  type OfflineOcrProgress,
} from './offlineReceiptOcr';

export { prewarmOfflineReceiptOcr, resetOfflineReceiptOcr };
export type { OfflineOcrProgress };

export class ReceiptScanUnavailable extends Error {}

export interface ReceiptScanWithMeta {
  scan: ReceiptScan;
  /** Digits (and the words beside them) the reader found, one line per row. */
  rawText?: string;
  durationMs?: number;
}

/**
 * Reads a receipt photo or screenshot entirely on the device (no network, no account, no API key).
 * Numbers that could not be read with certainty are left empty rather than guessed.
 */
export async function scanReceiptImageWithMeta(
  source: HTMLCanvasElement | string,
  opts: { alreadyEnhanced?: boolean; onProgress?: (p: OfflineOcrProgress) => void } = {}
): Promise<ReceiptScanWithMeta> {
  if (typeof source === 'string' && !/^data:image\/(jpeg|png|webp);base64,/i.test(source)) {
    throw new ReceiptScanUnavailable('این تصویر قابل خواندن خودکار نیست.');
  }
  const result = await scanReceiptImageOffline(source, opts);
  return { scan: result.scan, rawText: result.rawText, durationMs: result.durationMs };
}

export async function scanReceiptImage(source: HTMLCanvasElement | string): Promise<ReceiptScan> {
  return (await scanReceiptImageWithMeta(source)).scan;
}
