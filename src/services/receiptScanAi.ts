import { normalizeReceiptScan, type ReceiptScan } from '../utils/receiptScan';
import { resolveAiEndpoint } from './voiceTransactionAi';
import { todayJalali } from '../utils/jalali';

export class ReceiptScanUnavailable extends Error {}

/** Sends a receipt photo (data URL) to the AI server and returns the cleaned fields. Throws a Persian message on failure. */
export async function scanReceiptImage(dataUrl: string): Promise<ReceiptScan> {
  if (!/^data:image\/(jpeg|png|webp);base64,/i.test(dataUrl)) {
    throw new ReceiptScanUnavailable('این تصویر قابل خواندن خودکار نیست.');
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new ReceiptScanUnavailable('برای خواندن خودکار رسید باید آنلاین باشید.');
  }
  const endpoint = resolveAiEndpoint('/api/ai/parse-receipt');
  if (!endpoint) {
    throw new ReceiptScanUnavailable('آدرس سرور هوش مصنوعی در این نسخه تنظیم نشده است؛ اطلاعات را دستی وارد کنید.');
  }
  let token = '';
  try { token = localStorage.getItem('school_finance_auth_token') || ''; } catch { /* unavailable */ }

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({ imageBase64: dataUrl, todayJalali: todayJalali() }),
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload?.success || !payload?.parsed) {
    throw new ReceiptScanUnavailable(
      payload?.code === 'MISSING_GEMINI_API_KEY'
        ? 'کلید هوش مصنوعی روی سرور تنظیم نشده است.'
        : payload?.error || `خواندن رسید ناموفق بود (کد ${response.status}).`,
    );
  }
  return normalizeReceiptScan(payload.parsed);
}
