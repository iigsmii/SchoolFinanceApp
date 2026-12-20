import { normalizeReceiptScan, type ReceiptScan } from '../utils/receiptScan';
import { resolveAiEndpoint } from './voiceTransactionAi';
import { DEFAULT_WEBAPP_URL, postToAppsScript } from './googleSheets';
import { todayJalali } from '../utils/jalali';

export class ReceiptScanUnavailable extends Error {}

/** Sends a receipt photo (data URL) to the AI server (or Apps Script proxy in mobile APK builds) and returns cleaned fields. */
export async function scanReceiptImage(dataUrl: string, webAppUrl: string = DEFAULT_WEBAPP_URL): Promise<ReceiptScan> {
  if (!/^data:image\/(jpeg|png|webp);base64,/i.test(dataUrl)) {
    throw new ReceiptScanUnavailable('این تصویر قابل خواندن خودکار نیست.');
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new ReceiptScanUnavailable('برای خواندن خودکار رسید باید آنلاین باشید.');
  }

  const today = todayJalali();
  const endpoint = resolveAiEndpoint('/api/ai/parse-receipt');

  if (endpoint) {
    let token = '';
    try { token = localStorage.getItem('school_finance_auth_token') || ''; } catch { /* unavailable */ }

    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ imageBase64: dataUrl, todayJalali: today }),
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

  // Capacitor / APK without VITE_AI_API_URL: route receipt OCR through Google Apps Script server-side proxy.
  const gasResult = await postToAppsScript(
    { action: 'ai_parse_receipt', imageBase64: dataUrl, todayJalali: today },
    webAppUrl || DEFAULT_WEBAPP_URL,
  );
  if (gasResult?.success && gasResult?.parsed) {
    return normalizeReceiptScan(gasResult.parsed);
  }
  if (gasResult?.code === 'MISSING_GEMINI_API_KEY') {
    throw new ReceiptScanUnavailable('کلید هوش مصنوعی (GEMINI_API_KEY) روی سرور Google Apps Script تنظیم نشده است.');
  }
  const rawErr = String(gasResult?.error || gasResult?.message || '').trim();
  if (/unknown action/i.test(rawErr)) {
    throw new ReceiptScanUnavailable('نسخه جدید اسکریپت Google Apps Script هنوز دیپلوی نشده است.');
  }
  throw new ReceiptScanUnavailable(rawErr || 'سرویس خواندن خودکار رسید در دسترس نبود.');
}
