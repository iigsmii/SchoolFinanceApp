import {
  normalizeParsedVoiceTransaction,
  normalizePersianVoiceText,
  parsePersianTransactionLocally,
  type ParsedVoiceTransaction,
  type VoiceTransactionContext,
} from '../utils/voiceTransactionParser';

export interface AnalyzeVoiceTransactionInput {
  text?: string;
  audioBase64?: string;
  audioMimeType?: string;
  authToken?: string;
  context: VoiceTransactionContext;
}

export interface AnalyzeVoiceTransactionResult {
  parsed: ParsedVoiceTransaction;
  source: 'gemini' | 'local';
  notice?: string;
}

function selectStudentsForAiPrompt(
  students: VoiceTransactionContext['students'],
  text: string,
  defaultSchoolId?: number
) {
  if (students.length <= 950) return students;
  const normText = normalizePersianVoiceText(text);
  const tokens = normText.split(' ').filter((t) => t.length >= 2);
  const scored = students.map((st, idx) => {
    let rank = 0;
    const stNorm = normalizePersianVoiceText(st.name);
    if (tokens.some((tok) => stNorm.includes(tok))) rank += 10;
    if (defaultSchoolId && Number(st.school_id) === Number(defaultSchoolId)) rank += 2;
    return { st, rank, idx };
  });
  scored.sort((a, b) => b.rank - a.rank || a.idx - b.idx);
  return scored.slice(0, 950).map((item) => item.st);
}

export function resolveAiEndpoint(path = '/api/ai/parse-transaction'): string | null {
  const configuredBase = String(import.meta.env.VITE_AI_API_URL || '').trim().replace(/\/+$/, '');
  if (configuredBase) {
    return `${configuredBase}${path}`;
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

  return path;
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
  let authToken = String(input.authToken || '').trim();
  if (!authToken && typeof localStorage !== 'undefined') {
    try { authToken = localStorage.getItem('school_finance_auth_token') || ''; } catch { /* unavailable */ }
  }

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

  try {
    const studentsForAi = selectStudentsForAiPrompt(
      input.context.students || [],
      text,
      input.context.defaultSchoolId
    );
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
      },
      body: JSON.stringify({
        text,
        audioBase64: audioBase64 || undefined,
        audioMimeType: input.audioMimeType || undefined,
        todayJalali: input.context.todayJalali,
        defaultSchoolId: input.context.defaultSchoolId,
        preferredKind: input.context.preferredKind,
        schools: input.context.schools,
        categories: input.context.categories,
        students: studentsForAi,
      }),
    });

    const payload = await response.json().catch(() => null);
    if (!response.ok || !payload?.success || !payload?.parsed) {
      if (text) {
        return {
          parsed: parsePersianTransactionLocally(text, input.context),
          source: 'local',
          notice:
            payload?.code === 'MISSING_GEMINI_API_KEY'
              ? 'کلید هوش مصنوعی سرور تنظیم نشده است؛ تراکنش با پردازشگر هوشمند فارسی داخلی تحلیل شد.'
              : 'سرویس هوش مصنوعی در دسترس نبود؛ تراکنش با پردازشگر هوشمند فارسی داخلی تحلیل شد.',
        };
      }
      const serverMessage =
        payload?.error || `خطای سرور هوش مصنوعی (کد ${response.status})`;
      throw new Error(serverMessage);
    }

    const normalized = normalizeParsedVoiceTransaction(payload.parsed, input.context);
    return {
      parsed: normalized,
      source: 'gemini',
    };
  } catch (err: unknown) {
    if (text) {
      return {
        parsed: parsePersianTransactionLocally(text, input.context),
        source: 'local',
        notice: 'ارتباط با سرور هوش مصنوعی برقرار نشد؛ تراکنش با پردازشگر فارسی داخلی تحلیل شد.',
      };
    }
    throw err instanceof Error ? err : new Error('خطا در تحلیل تراکنش با هوش مصنوعی');
  }
}
