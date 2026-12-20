import { normalizeReceiptScan, type ReceiptScan } from '../utils/receiptScan';
import { resolveAiEndpoint } from './voiceTransactionAi';
import { todayJalali } from '../utils/jalali';
import {
  prewarmOfflineReceiptOcr,
  resetOfflineReceiptOcr,
  scanReceiptImageOffline,
  type OfflineOcrProgress,
} from './offlineReceiptOcr';

export class ReceiptScanUnavailable extends Error {}

export interface ReceiptScanWithMeta {
  scan: ReceiptScan;
  source: 'local' | 'gemini';
  rawText?: string;
  durationMs?: number;
}

export type { OfflineOcrProgress };
export { prewarmOfflineReceiptOcr, resetOfflineReceiptOcr };

/**
 * Returns true only when a direct AI server endpoint (/api/ai/parse-receipt) is configured and the device is online.
 * Never routes through Google Apps Script so mobile builds never hang waiting for an unconfigured GEMINI_API_KEY.
 */
export function isOnlineReceiptAiAvailable(): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;
  return Boolean(resolveAiEndpoint('/api/ai/parse-receipt'));
}

/**
 * Offline-first receipt scanning: runs bundled on-device Persian LSTM OCR immediately
 * with zero internet dependency and zero API key requirement.
 */
export async function scanReceiptImageWithMeta(
  source: HTMLCanvasElement | string,
  opts: { alreadyEnhanced?: boolean; onProgress?: (p: OfflineOcrProgress) => void } = {}
): Promise<ReceiptScanWithMeta> {
  if (typeof source === 'string' && !/^data:image\/(jpeg|png|webp);base64,/i.test(source)) {
    throw new ReceiptScanUnavailable('این تصویر قابل خواندن خودکار نیست.');
  }

  const offlineResult = await scanReceiptImageOffline(source, opts);
  return {
    scan: offlineResult.scan,
    source: 'local',
    rawText: offlineResult.rawText,
    durationMs: offlineResult.durationMs,
  };
}

/** Optional cloud AI re-read (only called when explicitly requested by the user and a direct AI endpoint is configured). */
export async function scanReceiptImageOnline(dataUrl: string): Promise<ReceiptScanWithMeta> {
  if (!/^data:image\/(jpeg|png|webp);base64,/i.test(dataUrl)) {
    throw new ReceiptScanUnavailable('این تصویر قابل خواندن خودکار نیست.');
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new ReceiptScanUnavailable('برای خواندن آنلاین رسید باید اینترنت متصل باشد.');
  }

  const endpoint = resolveAiEndpoint('/api/ai/parse-receipt');
  if (!endpoint) {
    throw new ReceiptScanUnavailable('سرویس آنلاین در این نسخه فعال نیست؛ از خواندن آفلاین استفاده کنید.');
  }

  let token = '';
  try {
    token = localStorage.getItem('school_finance_auth_token') || '';
  } catch {
    /* unavailable */
  }

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ imageBase64: dataUrl, todayJalali: todayJalali() }),
  });

  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload?.success || !payload?.parsed) {
    throw new ReceiptScanUnavailable(
      payload?.code === 'MISSING_GEMINI_API_KEY'
        ? 'کلید هوش مصنوعی روی سرور تنظیم نشده است.'
        : payload?.error || `خواندن آنلاین رسید ناموفق بود (کد ${response.status}).`,
    );
  }

  return {
    scan: normalizeReceiptScan(payload.parsed),
    source: 'gemini',
  };
}

/** Backward-compatible offline-first receipt scanner returning ReceiptScan directly. */
export async function scanReceiptImage(dataUrl: string): Promise<ReceiptScan> {
  const result = await scanReceiptImageWithMeta(dataUrl);
  return result.scan;
}
