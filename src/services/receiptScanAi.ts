import { normalizeReceiptScan, type ReceiptScan } from '../utils/receiptScan';
import { resolveAiEndpoint } from './voiceTransactionAi';
import { todayJalali } from '../utils/jalali';
import { postToAppsScript } from './googleSheets';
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
  /** Why the online AI read was skipped/failed before falling back to the on-device OCR. */
  notice?: string;
}

/** Set when the server answered that no AI key is configured, so later scans do not wait for it again. */
let aiKeyMissing = false;

export type { OfflineOcrProgress };
export { prewarmOfflineReceiptOcr, resetOfflineReceiptOcr };

/**
 * True when the device is online and the cloud AI read is worth trying: either a direct AI server
 * (VITE_AI_API_URL) or the Apps Script action `ai_parse_receipt` (needs GEMINI_API_KEY in Script Properties).
 */
export function isOnlineReceiptAiAvailable(): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;
  if (resolveAiEndpoint('/api/ai/parse-receipt')) return true;
  return !aiKeyMissing;
}

function canvasToDataUrl(canvas: HTMLCanvasElement, maxSide = 1600): string {
  const scale = Math.min(1, maxSide / Math.max(canvas.width, canvas.height));
  let target = canvas;
  if (scale < 1) {
    target = document.createElement('canvas');
    target.width = Math.round(canvas.width * scale);
    target.height = Math.round(canvas.height * scale);
    target.getContext('2d')?.drawImage(canvas, 0, 0, target.width, target.height);
  }
  return target.toDataURL('image/jpeg', 0.88);
}

/**
 * Receipt scanning: the cloud AI (vision model) reads first because the small on-device Persian OCR
 * cannot read thermal / dot-matrix bank slips reliably; if the AI is unavailable or fails,
 * the bundled offline OCR runs as a fallback.
 */
export async function scanReceiptImageWithMeta(
  source: HTMLCanvasElement | string,
  opts: { alreadyEnhanced?: boolean; preferOnline?: boolean; onProgress?: (p: OfflineOcrProgress) => void } = {}
): Promise<ReceiptScanWithMeta> {
  if (typeof source === 'string' && !/^data:image\/(jpeg|png|webp);base64,/i.test(source)) {
    throw new ReceiptScanUnavailable('این تصویر قابل خواندن خودکار نیست.');
  }

  let notice: string | undefined;
  if (opts.preferOnline !== false && isOnlineReceiptAiAvailable()) {
    try {
      opts.onProgress?.({ stage: 'recognizing', label: 'خواندن رسید با هوش مصنوعی...', progress: 30 });
      const dataUrl = typeof source === 'string' ? source : canvasToDataUrl(source);
      const online = await scanReceiptImageOnline(dataUrl);
      if (online.scan.amountRial > 0 || online.scan.trackingCode) return online;
      notice = 'هوش مصنوعی مبلغ یا کد پیگیری را پیدا نکرد؛ خواندن آفلاین هم انجام شد.';
    } catch (err) {
      notice = err instanceof Error ? err.message : 'خواندن آنلاین ناموفق بود.';
    }
  } else if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    notice = 'اینترنت متصل نیست؛ فقط خواندن آفلاین (کم‌دقت‌تر) انجام شد.';
  }

  const offlineResult = await scanReceiptImageOffline(source, opts);
  return {
    scan: offlineResult.scan,
    source: 'local',
    rawText: offlineResult.rawText,
    durationMs: offlineResult.durationMs,
    notice,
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
    const res = await postToAppsScript({ action: 'ai_parse_receipt', imageBase64: dataUrl, todayJalali: todayJalali() });
    if (!res.success || !res.parsed) {
      if (res.code === 'MISSING_GEMINI_API_KEY') {
        aiKeyMissing = true;
        throw new ReceiptScanUnavailable('کلید هوش مصنوعی (GEMINI_API_KEY) در تنظیمات اسکریپت گوگل ثبت نشده است.');
      }
      throw new ReceiptScanUnavailable(res.error || 'خواندن آنلاین رسید ناموفق بود.');
    }
    return { scan: normalizeReceiptScan(res.parsed), source: 'gemini' };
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
