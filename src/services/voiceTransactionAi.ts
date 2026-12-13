import {
  normalizeParsedVoiceTransaction,
  parsePersianTransactionLocally,
  type ParsedVoiceTransaction,
  type VoiceTransactionContext,
} from '../utils/voiceTransactionParser';

export interface AnalyzeVoiceTransactionInput {
  text?: string;
  audioBase64?: string;
  audioMimeType?: string;
  context: VoiceTransactionContext;
}

export interface AnalyzeVoiceTransactionResult {
  parsed: ParsedVoiceTransaction;
  source: 'gemini' | 'local';
  notice?: string;
}

function resolveAiEndpoint(): string | null {
  const configuredBase = String(import.meta.env.VITE_AI_API_URL || '').trim().replace(/\/+$/, '');
  if (configuredBase) {
    return `${configuredBase}/api/ai/parse-transaction`;
  }

  if (typeof window !== 'undefined') {
    const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
    const isNativeCapacitor =
      Boolean(cap?.isNativePlatform?.()) ||
      (window.location.protocol === 'https:' && window.location.hostname === 'localhost') ||
      window.location.protocol === 'capacitor:';
    if (isNativeCapacitor) {
      return null;
    }
  }

  return '/api/ai/parse-transaction';
}

export async function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const base64 = result.includes(',') ? result.split(',')[1] || '' : result;
      if (!base64) {
        reject(new Error('تبدیل فایل صوتی به باینری ناموفق بود.'));
        return;
      }
      resolve(base64);
    };
    reader.onerror = () => reject(new Error('خواندن فایل صوتی ناموفق بود.'));
    reader.readAsDataURL(blob);
  });
}

export async function analyzeVoiceTransaction(
  input: AnalyzeVoiceTransactionInput
): Promise<AnalyzeVoiceTransactionResult> {
  const text = String(input.text || '').trim();
  const audioBase64 = String(input.audioBase64 || '').trim();

  if (!text && !audioBase64) {
    throw new Error('ابتدا صدای خود را ضبط کنید یا شرح تراکنش را بنویسید.');
  }

  const endpoint = resolveAiEndpoint();
  const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;

  // In native Capacitor builds without an external AI server or when completely offline,
  // use the on-device Persian NLP parser for text transcripts instead of failing offline.
  if (isOffline || !endpoint) {
    if (!text) {
      throw new Error(
        isOffline
          ? 'در حالت آفلاین، تحلیل مستقیم فایل صوتی در دسترس نیست؛ لطفاً متن تراکنش را تایپ یا با تایپ صوتی گوشی وارد کنید.'
          : 'آدرس سرور هوش مصنوعی برای نسخه موبایل تنظیم نشده است؛ از متن فارسی یا تایپ صوتی کیبورد استفاده کنید.'
      );
    }
    return {
      parsed: parsePersianTransactionLocally(text, input.context),
      source: 'local',
      notice: isOffline
        ? 'به دلیل آفلاین بودن دستگاه، تراکنش با پردازشگر فارسی درون‌دستگاه تحلیل شد.'
        : 'تراکنش با پردازشگر فارسی درون‌دستگاه تحلیل شد.',
    };
  }

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      text,
      audioBase64: audioBase64 || undefined,
      audioMimeType: input.audioMimeType || undefined,
      todayJalali: input.context.todayJalali,
      defaultSchoolId: input.context.defaultSchoolId,
      preferredKind: input.context.preferredKind,
      schools: input.context.schools,
      categories: input.context.categories,
      students: input.context.students,
    }),
  });

  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload?.success || !payload?.parsed) {
    const serverMessage =
      payload?.error || `خطای سرور هوش مصنوعی (کد ${response.status})`;
    throw new Error(serverMessage);
  }

  const normalized = normalizeParsedVoiceTransaction(payload.parsed, input.context);
  return {
    parsed: normalized,
    source: 'gemini',
  };
}
