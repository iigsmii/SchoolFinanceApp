import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import https from 'node:https';
import crypto from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI, Type } from '@google/genai';
import { createFixedWindowRateLimiter } from './src/utils/fixedWindowRateLimit';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';
const DEFAULT_SHEET_ID = '1bFTL1edC-btgjp2KvvkwIM5WaJnycVFylTmFQQFRixk';
const DEFAULT_WEBAPP_URL = 'https://script.google.com/macros/s/AKfycbznVf-LPQDWAbZyoenKD8B6UYLjmrjRIqWZPlVJnzwwF2yBpqbqR6HZeGsd-WcQWKJoWA/exec';
const WEBAPP_URL = process.env.SCHOOL_FINANCE_WEBAPP_URL || DEFAULT_WEBAPP_URL;
const ALLOWED_AUDIO_MIMES = new Set([
  'audio/webm',
  'audio/mp4',
  'audio/mpeg',
  'audio/ogg',
  'audio/wav',
  'audio/x-wav',
  'audio/aac',
  'audio/flac',
]);

interface SchoolContextItem {
  id: number;
  name: string;
  code?: string;
}

interface CategoryContextItem {
  id: string;
  name: string;
}

interface StudentContextItem {
  id: number;
  name: string;
  grade?: string;
  school_id?: number;
}

interface ParseTransactionRequestBody {
  text?: string;
  audioBase64?: string;
  audioMimeType?: string;
  todayJalali?: string;
  defaultSchoolId?: number;
  preferredKind?: 'expense' | 'tuition';
  schools?: SchoolContextItem[];
  categories?: CategoryContextItem[];
  students?: StudentContextItem[];
}

let cachedAiClient: GoogleGenAI | null = null;
let cachedAudioAiClient: GoogleGenAI | null = null;
let cachedApiKey = '';

const TTS_CACHE_DIR = '/tmp/school_finance_tutorial_tts';
const ttsMemoryCache = new Map<string, Buffer>();

function getAiClient(): GoogleGenAI | null {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) return null;
  if (!cachedAiClient || cachedApiKey !== apiKey) {
    cachedAiClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
    cachedAudioAiClient = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
    cachedApiKey = apiKey;
  }
  return cachedAiClient;
}

function getAudioAiClient(): GoogleGenAI | null {
  if (!getAiClient()) return null;
  return cachedAudioAiClient;
}

function normalizeAudioMimeType(raw?: string): string {
  const base = String(raw || 'audio/webm').split(';')[0].trim().toLowerCase();
  if (ALLOWED_AUDIO_MIMES.has(base)) return base;
  return 'audio/webm';
}

function sanitizeContextList<T>(
  items: unknown,
  limit: number,
  fields: Record<string, { type: 'string' | 'number'; max?: number }>
): T[] {
  if (!Array.isArray(items)) return [];
  return items.slice(0, limit).flatMap((item) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return [];
    const clean: Record<string, string | number> = {};
    for (const [key, rule] of Object.entries(fields)) {
      const value = (item as Record<string, unknown>)[key];
      if (rule.type === 'string' && typeof value === 'string') clean[key] = value.trim().slice(0, rule.max || 120);
      if (rule.type === 'number' && typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) clean[key] = value;
    }
    return Object.keys(clean).length ? [clean as T] : [];
  });
}

function isAllowedOrigin(req: Request): boolean {
  const origin = req.get('Origin');
  if (!origin) return true;
  const configured = (process.env.ALLOWED_ORIGINS || '').split(',').map((x) => x.trim()).filter(Boolean);
  const allowed = new Set([
    ...configured,
    'capacitor://localhost',
    'http://localhost',
    'https://localhost',
    'http://localhost:5173',
  ]);
  const host = req.get('host');
  if (host && (origin === `https://${host}` || origin === `http://${host}`)) return true;
  return allowed.has(origin);
}

function createCorsHeaders(req: Request, res: Response) {
  const origin = req.get('Origin');
  if (origin && isAllowedOrigin(req)) res.setHeader('Access-Control-Allow-Origin', origin);
  res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
}

const consumeAiRateLimit = createFixedWindowRateLimiter({ maxRequests: 20, windowMs: 60_000, maxBuckets: 5000 });

async function validateAppSession(token: string): Promise<boolean> {
  let target: URL;
  try {
    target = new URL(WEBAPP_URL);
  } catch {
    return false;
  }
  if (target.protocol !== 'https:' || target.hostname !== 'script.google.com' || !/^\/macros\/s\/[^/]+\/exec\/?$/.test(target.pathname)) {
    return false;
  }
  try {
    const response = await fetch(target, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action: 'session_validate', token }),
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) return false;
    const result = await response.json() as { success?: boolean };
    return result.success === true;
  } catch {
    return false;
  }
}

function pipeGoogleSheetXlsx(sheetId: string, res: Response) {
  const cleanId = String(sheetId || DEFAULT_SHEET_ID).replace(/[^a-zA-Z0-9_-]/g, '') || DEFAULT_SHEET_ID;
  const targetUrl = `https://docs.google.com/spreadsheets/d/${cleanId}/export?format=xlsx`;

  const fetchFollow = (url: string, depth = 0) => {
    if (depth > 5) {
      if (!res.headersSent) {
        res.status(502).json({ error: 'تعداد ریدایرکت‌های گوگل‌شیت بیش از حد مجاز است.' });
      }
      return;
    }
    https
      .get(url, (googleRes) => {
        if (
          googleRes.statusCode &&
          googleRes.statusCode >= 300 &&
          googleRes.statusCode < 400 &&
          googleRes.headers.location
        ) {
          googleRes.resume();
          fetchFollow(googleRes.headers.location, depth + 1);
          return;
        }
        if (googleRes.statusCode !== 200) {
          googleRes.resume();
          res.status(googleRes.statusCode || 500).json({
            error: `Google Sheets returned status ${googleRes.statusCode}`,
          });
          return;
        }
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.setHeader('Access-Control-Allow-Origin', '*');
        googleRes.pipe(res);
      })
      .on('error', (err) => {
        if (!res.headersSent) {
          res.status(500).json({ error: err.message });
        }
      });
  };

  fetchFollow(targetUrl);
}


const TRANSACTION_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    transcript: {
      type: Type.STRING,
      description: 'Clean Persian transcription of what the user said or typed.',
    },
    kind: {
      type: Type.STRING,
      description: 'Transaction kind: "expense" for school expenses or "tuition" for student tuition payments.',
    },
    school_id: {
      type: Type.INTEGER,
      description: 'Matched school ID from the provided schools list, or null/0 if unspecified.',
    },
    category_id: {
      type: Type.STRING,
      description: 'Matched expense category ID when kind is "expense", or empty string.',
    },
    category_name: {
      type: Type.STRING,
      description: 'Matched expense category name in Persian, or empty string.',
    },
    student_id: {
      type: Type.INTEGER,
      description: 'Matched student ID when kind is "tuition", or 0 if not matched.',
    },
    student_name: {
      type: Type.STRING,
      description: 'Student full name mentioned if kind is "tuition", or empty string.',
    },
    amount_rial: {
      type: Type.NUMBER,
      description: 'Final amount strictly in RIAL. If user spoke Toman or did not specify unit, multiply Toman by 10.',
    },
    currency_spoken: {
      type: Type.STRING,
      description: 'One of "toman", "rial", or "assumed_toman".',
    },
    jalali_date: {
      type: Type.STRING,
      description: 'Resolved Jalali date in YYYY/MM/DD ASCII digits format ONLY if the speaker/text explicitly stated a date or relative day; empty string if no date was mentioned.',
    },
    date_explicit: {
      type: Type.BOOLEAN,
      description: 'True if the speaker/text explicitly mentioned a date or relative day (امروز، دیروز، پریروز، چهارشنبه، ۱۵ آذر، تاریخ ...); false if date was omitted.',
    },
    payment_source: {
      type: Type.STRING,
      description: 'For expenses only: one of "petty_cash", "own", or "bank".',
    },
    payment_method: {
      type: Type.STRING,
      description: 'For tuition payments only: one of "کارت خوان", "کارت به کارت", "پول نقد", or "چک".',
    },
    tracking_code: {
      type: Type.STRING,
      description: 'Full contiguous digits-only bank/POS/receipt tracking code (up to 24 digits, concatenating all spoken digit groups or digit words without dropping digits); empty string if not stated.',
    },
    description: {
      type: Type.STRING,
      description: 'Clean, concise formal Persian accounting description suitable for the voucher.',
    },
    confidence_note: {
      type: Type.STRING,
      description: 'Brief Persian note about any assumption or ambiguity (e.g. Toman-to-Rial conversion, missing student, or missing date/tracking code).',
    },
  },
  required: [
    'transcript',
    'kind',
    'amount_rial',
    'currency_spoken',
    'jalali_date',
    'date_explicit',
    'payment_source',
    'payment_method',
    'tracking_code',
    'description',
  ],
};

async function startServer() {
  const app = express();

  app.use('/api', (req: Request, res: Response, next: NextFunction) => {
    if (!isAllowedOrigin(req)) {
      res.status(403).json({ error: 'این مبدأ برای API مجاز نیست.' });
      return;
    }
    createCorsHeaders(req, res);
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.get('/api/sync-sheet', (req: Request, res: Response) => {
    const sheetId = typeof req.query.id === 'string' ? req.query.id : DEFAULT_SHEET_ID;
    pipeGoogleSheetXlsx(sheetId, res);
  });

  app.post('/api/ai/parse-transaction', (req: Request, res: Response, next: NextFunction) => {
    if (!consumeAiRateLimit(req.ip || 'unknown')) {
      res.status(429).json({ error: 'تعداد درخواست‌ها بیش از حد مجاز است؛ یک دقیقه بعد دوباره تلاش کنید.' });
      return;
    }
    next();
  }, express.json({ limit: '9mb' }), async (req: Request, res: Response) => {
    const body = (req.body || {}) as ParseTransactionRequestBody;
    const text = typeof body.text === 'string' ? body.text.trim() : '';
    const rawAudio = typeof body.audioBase64 === 'string' ? body.audioBase64.trim() : '';
    const audioBase64 = rawAudio.replace(/^data:[^;]+;base64,/i, '');

    const bearer = req.get('Authorization') || '';
    const token = /^Bearer\s+(.+)$/i.exec(bearer)?.[1]?.trim() || '';
    if (!token || token.length > 4096) {
      res.status(401).json({ error: 'برای تحلیل تراکنش باید ابتدا آنلاین وارد سامانه شوید.' });
      return;
    }
    if (!(await validateAppSession(token))) {
      res.status(401).json({ error: 'نشست ورود معتبر نیست یا منقضی شده است؛ دوباره آنلاین وارد شوید.' });
      return;
    }

    if (!text && !audioBase64) {
      res.status(400).json({ error: 'متن یا فایل صوتی برای تحلیل ارسال نشده است.' });
      return;
    }
    if (text.length > 4000) {
      res.status(413).json({ error: 'متن تراکنش بیش از حد طولانی است.' });
      return;
    }
    if (audioBase64 && (audioBase64.length > 8_000_000 || !/^[A-Za-z0-9+/]*={0,2}$/.test(audioBase64))) {
      res.status(413).json({ error: 'فایل صوتی نامعتبر است یا از اندازهٔ مجاز بیشتر است.' });
      return;
    }

    const ai = getAiClient();
    if (!ai) {
      res.status(503).json({
        error: 'کلید سرور هوش مصنوعی (GEMINI_API_KEY) روی سرور تنظیم نشده است.',
        code: 'MISSING_GEMINI_API_KEY',
      });
      return;
    }

    const todayJalali = typeof body.todayJalali === 'string' && body.todayJalali.trim()
      ? body.todayJalali.trim()
      : '1405/01/01';
    const defaultSchoolId = Number(body.defaultSchoolId || 0) || undefined;
    const preferredKind = body.preferredKind === 'expense' || body.preferredKind === 'tuition'
      ? body.preferredKind
      : undefined;

    const schools = sanitizeContextList<SchoolContextItem>(body.schools, 40, {
      id: { type: 'number' }, name: { type: 'string', max: 120 }, code: { type: 'string', max: 32 },
    });
    const categories = sanitizeContextList<CategoryContextItem>(body.categories, 80, {
      id: { type: 'string', max: 32 }, name: { type: 'string', max: 120 },
    });
    const students = sanitizeContextList<StudentContextItem>(body.students, 1000, {
      id: { type: 'number' }, name: { type: 'string', max: 120 }, grade: { type: 'string', max: 32 },
      school_id: { type: 'number' },
    });

    const systemInstruction = [
      'You are an expert Iranian school financial accounting assistant for "مدرسة القرآن الکریم شهرضا" (similar to Hesabgo voice bookkeeping).',
      'Your task is to listen to Persian speech audio and/or read a Persian sentence describing a financial transaction, and extract exact structured accounting fields.',
      'Rules:',
      '1. Classify kind strictly as "expense" (هزینه مدرسه: خرید، تعمیرات، قبوض، اجاره، ملزومات، پذیرایی، کارمزد و...) or "tuition" (دریافت شهریه/قسط/واریزی دانش‌آموز یا ولی). Use preferredKind hint only when genuinely ambiguous.',
      '2. CURRENCY CONVERSION (CRITICAL): In Iran, speakers almost always say amounts in Toman (تومان/تومن) or omit the unit. All accounting records in this app are stored in RIAL (ریال).',
      '   - If speaker explicitly says "ریال", set currency_spoken="rial" and keep amount_rial unchanged.',
      '   - If speaker explicitly says "تومان" or "تومن", set currency_spoken="toman" and multiply by 10 for amount_rial.',
      '   - If speaker omits the currency unit (e.g. "دویست هزار بابت خرید ماژیک" or "سه میلیون و پانصد شهریه علی"), assume colloquial Toman: set currency_spoken="assumed_toman" and multiply by 10 for amount_rial.',
      '   - Handle Persian colloquial numbers: "تومن/تومان", "میلیون", "هزار", "پانصد تومن", "یک و نیم میلیون" (= 1,500,000 Toman = 15,000,000 Rial).',
      `3. DATE RESOLUTION: Today in Jalali is ${todayJalali}. Resolve "امروز", "دیروز"/"دیشب" (-1 day), "پریروز" (-2 days), "سه روز پیش", or Jalali month+day whether numeric or spoken Persian ordinal/cardinal (e.g. "۱۵ آذر", "پانزدهم آذر", "بیست و پنجم دی ماه", "اول بهمن", "1405 09 25", "25/9") using the current Jalali year when omitted, formatted strictly as YYYY/MM/DD ASCII digits, and set date_explicit=true. CRITICAL: If NO date is spoken in the input, set jalali_date="" and date_explicit=false — do NOT invent today's date!`,
      '4. SCHOOL MATCHING: Pick the best matching school_id from the provided schools JSON list, or defaultSchoolId if not mentioned.',
      '5. EXPENSE MATCHING: When kind="expense", choose the best category_id & category_name from the categories list, and payment_source from "petty_cash" (کارت تن‌خواه / تنخواه / پیش‌فرض هزینه‌های روزمره), "own" (از جیب خودم / شخصی / حساب خودم), or "bank" (حساب مدرسه / کارت مدرسه / واریز بانکی / کارمزد).',
      '6. TUITION MATCHING (CRITICAL): When kind="tuition", match student_id and student_name ONLY when the full name (both first name and surname, ignoring honorifics like دانش‌آموز، آقا، خانم، پسر، دختر and ignoring month names like دی/آذر/مهر) accurately matches an entry in the provided students array. Never substitute a different student ID who only shares a surname or partial syllable; if uncertain, set student_id to null and put the spoken name in student_name. Choose payment_method from "کارت خوان", "کارت به کارت", "پول نقد", or "چک" (default "کارت خوان").',
      '7. TRACKING CODE (CRITICAL): If a tracking/reference number (کد پیگیری / شماره پیگیری / ارجاع / مرجع / فیش / رسید) is spoken—even long 10 to 24 digit numbers, spaced groups like "1234 5678 9012", or Persian digit/number words spoken one-by-one—concatenate ALL digits in order verbatim using ASCII digits (0-9) without truncating or rounding! Otherwise empty string.',
      '8. DESCRIPTION: Write a clean, concise Persian accounting description excluding filler words ("ثبت کن"، "بزن"، "لطفا"، تاریخ و عدد تکراری).',
    ].join('\n');

    const contextPayload = {
      todayJalali,
      defaultSchoolId: defaultSchoolId || null,
      preferredKind: preferredKind || null,
      schools,
      categories,
      students,
      spokenOrTypedText: text || null,
    };

    const contentsParts: Array<{ text: string } | { inlineData: { data: string; mimeType: string } }> = [];
    if (audioBase64) {
      contentsParts.push({
        inlineData: {
          data: audioBase64,
          mimeType: normalizeAudioMimeType(body.audioMimeType),
        },
      });
    }
    contentsParts.push({
      text: `اطلاعات پایه نرم‌افزار و متن گفتار:\n${JSON.stringify(contextPayload)}`,
    });

    try {
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: contentsParts,
        config: {
          systemInstruction,
          responseMimeType: 'application/json',
          responseSchema: TRANSACTION_RESPONSE_SCHEMA,
        },
      });

      const rawJson = (response.text || '').trim();
      if (!rawJson) {
        res.status(502).json({ error: 'پاسخ خالی از سرویس هوش مصنوعی دریافت شد.' });
        return;
      }

      const parsed = JSON.parse(rawJson);
      res.json({
        success: true,
        source: 'gemini',
        parsed,
      });
    } catch (err: unknown) {
      const status =
        typeof (err as { status?: number })?.status === 'number'
          ? (err as { status: number }).status
          : 502;
      const errorName = err instanceof Error ? err.name : 'UnknownError';
      console.error('[AI Parse Transaction Error]', status, errorName);
      res.status(status >= 400 && status < 600 ? status : 502).json({
        error: 'سرویس هوش مصنوعی نتوانست درخواست را پردازش کند.',
      });
    }
  });

  const INSURANCE_PDF_RESPONSE_SCHEMA = {
    type: Type.OBJECT,
    properties: {
      period_text: {
        type: Type.STRING,
        description: 'Persian Jalali month and year of the list from Page 1 (e.g. "مهر ۱۴۰۵").',
      },
      tracking_code: {
        type: Type.STRING,
        description: 'Tracking code from "کد پیگیری لیست" on Page 1 (ASCII digits only).',
      },
      receipt_date_jalali: {
        type: Type.STRING,
        description: 'Receipt date from "تاریخ" on Page 1 formatted as YYYY/MM/DD ASCII digits.',
      },
      expected_count: {
        type: Type.NUMBER,
        description: 'Total headcount from "تعداد نفرات" on Page 1.',
      },
      summary_employee_7_pct: {
        type: Type.NUMBER,
        description: 'Employee share total from "حق بیمه سهم بیمه شده (7%)" at bottom of Page 1 in RIAL.',
      },
      summary_employer_20_pct: {
        type: Type.NUMBER,
        description: 'Employer share total from "حق بیمه سهم کارفرما (20%)" at bottom of Page 1 in RIAL.',
      },
      summary_unemployment_3_pct: {
        type: Type.NUMBER,
        description: 'Unemployment share total from "حق بیمه بیکاری (3%)" at bottom of Page 1 in RIAL.',
      },
      total_paid_rial: {
        type: Type.NUMBER,
        description: 'Total payable lump-sum insurance amount from "جمع (30%)" at bottom of Page 1 strictly in RIAL.',
      },
      rows: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            row_number: { type: Type.NUMBER, description: 'Exact row index from the rightmost "ردیف" column (1, 2, 3, ...).' },
            full_name: { type: Type.STRING, description: 'Employee full name in clean Persian.' },
            national_id: { type: Type.STRING, description: '10-digit national ID (ASCII digits, preserve leading zeros).' },
            insurance_code: { type: Type.STRING, description: 'Insurance number (ASCII digits, preserve leading zeros).' },
            days_worked: { type: Type.NUMBER, description: 'Days worked ("کارکرد", 1-31).' },
            wage_rial: { type: Type.NUMBER, description: 'Total wage + included benefits ("جمع کل دستمزد و مزایا") in RIAL.' },
            employee_share_rial: { type: Type.NUMBER, description: 'Employee share (7%, exact value of the "حق بیمه" column) in RIAL.' },
            employer_share_rial: { type: Type.NUMBER, description: 'Employer share (20% of wage_rial) in RIAL.' },
            unemployment_rial: { type: Type.NUMBER, description: 'Unemployment insurance (total_rial - employee_share_rial - employer_share_rial, ~3% of wage_rial) in RIAL.' },
            total_rial: { type: Type.NUMBER, description: 'Total 30% insurance for this employee (Math.round(wage_rial * 0.30)) in RIAL.' },
          },
          required: ['row_number', 'full_name', 'wage_rial', 'total_rial'],
        },
      },
    },
    required: ['rows', 'total_paid_rial'],
  };

  app.post('/api/ai/parse-insurance-pdf', (req: Request, res: Response, next: NextFunction) => {
    if (!consumeAiRateLimit(req.ip || 'unknown')) {
      res.status(429).json({ error: 'تعداد درخواست‌ها بیش از حد مجاز است؛ یک دقیقه بعد دوباره تلاش کنید.' });
      return;
    }
    next();
  }, express.json({ limit: '16mb' }), async (req: Request, res: Response) => {
    const bearer = req.get('Authorization') || '';
    const token = /^Bearer\s+(.+)$/i.exec(bearer)?.[1]?.trim() || '';
    if (!token || token.length > 4096) {
      res.status(401).json({ error: 'برای تحلیل فایل PDF باید ابتدا آنلاین وارد سامانه شوید.' });
      return;
    }
    if (!(await validateAppSession(token))) {
      res.status(401).json({ error: 'نشست ورود معتبر نیست یا منقضی شده است؛ دوباره آنلاین وارد شوید.' });
      return;
    }

    const body = (req.body || {}) as { pdfBase64?: string; fileName?: string; staff?: unknown };
    const rawPdf = typeof body.pdfBase64 === 'string' ? body.pdfBase64.trim() : '';
    const pdfBase64 = rawPdf.replace(/^data:[^;]+;base64,/i, '');
    if (!pdfBase64) {
      res.status(400).json({ error: 'فایل PDF ارسال نشده است.' });
      return;
    }
    if (pdfBase64.length > 15_000_000 || !/^[A-Za-z0-9+/]*={0,2}$/.test(pdfBase64)) {
      res.status(413).json({ error: 'حجم یا قالب فایل PDF نامعتبر است.' });
      return;
    }

    const ai = getAiClient();
    if (!ai) {
      res.status(503).json({
        error: 'کلید سرور هوش مصنوعی تنظیم نشده است؛ از تحلیل آفلاین فایل یا ورود دستی استفاده کنید.',
        code: 'MISSING_GEMINI_API_KEY',
      });
      return;
    }

    const staffList = sanitizeContextList<{ id: number; name: string; national_id?: string; insurance_code?: string }>(
      body.staff,
      300,
      {
        id: { type: 'number' },
        name: { type: 'string', max: 120 },
        national_id: { type: 'string', max: 16 },
        insurance_code: { type: 'string', max: 20 },
      }
    );

    const systemInstruction = [
      'You are an expert Iranian payroll accountant reading official Social Security Organization (سازمان تأمین اجتماعی - "رسید بیمه شدگان لیست اینترنتی") PDFs.',
      'Extract Page 1 header metadata and EVERY SINGLE employee row across ALL subsequent pages (Pages 2, 3, ..., N — do not skip any row on the first or last table page!).',
      'Rules (CRITICAL):',
      '1. All monetary amounts are strictly in RIAL (ریال). Never multiply or divide by 10.',
      '2. PAGE 1 IS ONLY A COVER/SUMMARY RECEIPT: NEVER include Page 1 text (such as "کاربر ارسال کننده" / submitter name or "نام کارگاه") as an employee row!',
      '   - From Page 1 extract ONLY: period_text ("ماه" + "سال", e.g. "مهر ۱۴۰۵"), tracking_code ("کد پیگیری لیست"), receipt_date_jalali ("تاریخ"), expected_count ("تعداد نفرات"), summary_employee_7_pct ("حق بیمه سهم بیمه شده (7%)"), summary_employer_20_pct ("حق بیمه سهم کارفرما (20%)"), summary_unemployment_3_pct ("حق بیمه بیکاری (3%)"), and total_paid_rial ("جمع (30%)").',
      '   - Note that the 4 summary numbers at the bottom of Page 1 sit directly BELOW their labels (no commas). Verify that 3% + 7% + 20% === 30%!',
      '3. ROW 1 ("ردیف 1") IS ALWAYS THE VERY FIRST ROW AT THE TOP OF PAGE 2! Continue consecutively through the last row on the last page so rows.length === expected_count.',
      '4. On employee table pages (columns RTL: ردیف | کد ملی | نام و نام خانوادگی | شماره بیمه | شغل | کارکرد | دستمزد روزانه | دستمزد ماهانه | حق بیمه | مزایای ماهانه مشمول | جمع کل دستمزد و مزایا):',
      '   - VERY IMPORTANT: The "حق بیمه" column is ONLY the 7% employee share (سهم بیمه شده)!',
      '   - Set row_number = exact integer from the rightmost "ردیف" column (1, 2, 3, ...).',
      '   - Set wage_rial = "جمع کل دستمزد و مزایا" (leftmost column). Verify monthly_wage + benefits === wage_rial.',
      '   - Set employee_share_rial = "حق بیمه" column (7%).',
      '   - Set total_rial = Math.round(wage_rial * 0.30).',
      '   - Set employer_share_rial = Math.round(wage_rial * 0.20).',
      '   - Set unemployment_rial = total_rial - employee_share_rial - employer_share_rial.',
      '   - Cross-check: sum of all employees\' wage_rial matches Page 1 "جمع دستمزد و مزایای ماهانه مشمول" and sum of all total_rial matches Page 1 "جمع (30%)"!',
      '5. Preserve leading zeros on national_id (10 ASCII digits) and insurance_code (10 ASCII digits). Never confuse insurance_code with a wage!',
      '6. Use the provided staff list only to correct minor Persian spelling/OCR typos when clearly the same person.',
    ].join('\n');

    try {
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: [
          { inlineData: { data: pdfBase64, mimeType: 'application/pdf' } },
          { text: `فهرست پرسنل فعلی جهت تطبیق املای نام و کد ملی:\n${JSON.stringify(staffList)}` },
        ],
        config: {
          systemInstruction,
          responseMimeType: 'application/json',
          responseSchema: INSURANCE_PDF_RESPONSE_SCHEMA,
        },
      });

      const rawJson = (response.text || '').trim();
      if (!rawJson) {
        res.status(502).json({ error: 'پاسخ خالی از سرویس تحلیل PDF دریافت شد.' });
        return;
      }

      const parsed = JSON.parse(rawJson);
      res.json({ success: true, source: 'gemini', parsed });
    } catch (err: unknown) {
      const status = typeof (err as { status?: number })?.status === 'number' ? (err as { status: number }).status : 502;
      console.error('[AI Parse Insurance PDF Error]', status, err instanceof Error ? err.name : 'UnknownError');
      res.status(status >= 400 && status < 600 ? status : 502).json({
        error: 'تحلیل فایل PDF بیمه ناموفق بود.',
      });
    }
  });

  app.post('/api/ai/tutorial-tts', (req: Request, res: Response, next: NextFunction) => {
    if (!consumeAiRateLimit(req.ip || 'unknown')) {
      res.status(429).json({ error: 'تعداد درخواست‌های صداگذاری بیش از حد مجاز است؛ کمی صبر کنید.' });
      return;
    }
    next();
  }, express.json({ limit: '64kb' }), async (req: Request, res: Response) => {
    const bearer = req.get('Authorization') || '';
    const token = /^Bearer\s+(.+)$/i.exec(bearer)?.[1]?.trim() || '';
    if (!token || token.length > 4096) {
      res.status(401).json({ error: 'برای دریافت صداگذاری باید ابتدا وارد سامانه شوید.' });
      return;
    }
    if (!(await validateAppSession(token))) {
      res.status(401).json({ error: 'نشست ورود معتبر نیست؛ دوباره وارد شوید.' });
      return;
    }

    const body = (req.body || {}) as { chapterId?: string; text?: string; voice?: string };
    const text = typeof body.text === 'string' ? body.text.trim() : '';
    const chapterId = typeof body.chapterId === 'string' ? body.chapterId.replace(/[^a-z0-9_-]/gi, '').slice(0, 48) : 'clip';
    const voice = typeof body.voice === 'string' && ['Charon', 'Kore', 'Puck', 'Fenrir', 'Zephyr'].includes(body.voice)
      ? body.voice
      : 'Charon';

    if (!text || text.length > 1800) {
      res.status(400).json({ error: 'متن گویندگی نامعتبر است.' });
      return;
    }

    const hash = crypto.createHash('sha256').update(`${voice}|${text}`).digest('hex').slice(0, 20);
    const cacheKey = `${chapterId}_${hash}`;
    const cacheFile = path.join(TTS_CACHE_DIR, `${cacheKey}.wav`);

    const memHit = ttsMemoryCache.get(cacheKey);
    if (memHit) {
      res.setHeader('Content-Type', 'audio/wav');
      res.setHeader('Cache-Control', 'private, max-age=86400');
      res.send(memHit);
      return;
    }

    try {
      if (fs.existsSync(cacheFile)) {
        const diskBuf = fs.readFileSync(cacheFile);
        if (diskBuf.length > 100) {
          ttsMemoryCache.set(cacheKey, diskBuf);
          res.setHeader('Content-Type', 'audio/wav');
          res.setHeader('Cache-Control', 'private, max-age=86400');
          res.send(diskBuf);
          return;
        }
      }
    } catch {
      // Ignore disk cache read errors
    }

    const audioAi = getAudioAiClient();
    if (!audioAi) {
      res.status(503).json({
        error: 'کلید سرویس صداگذاری روی سرور تنظیم نشده است.',
        code: 'MISSING_GEMINI_API_KEY',
      });
      return;
    }

    try {
      const interaction = await audioAi.interactions.create({
        model: 'gemini-3.8-flash-lite-tts',
        input: [
          {
            type: 'text',
            text,
            annotations: [
              {
                type: 'speech_metadata',
                style: 'Warm, articulate, calm Iranian Persian narrator guiding school principals through a mobile accounting app step by step, natural pacing, clear pronunciation of Persian financial terms.',
              },
            ],
          },
        ],
        response_format: { type: 'audio' },
        generation_config: {
          speech_config: [
            {
              language: 'fa-IR',
              voice,
            },
          ],
        },
        store: false,
      });

      const audio = interaction.output_audio;
      if (!audio?.data) {
        res.status(502).json({ error: 'پاسخ صوتی خالی از سرویس صداگذاری دریافت شد.' });
        return;
      }

      const wavBuffer = Buffer.from(audio.data, 'base64');
      ttsMemoryCache.set(cacheKey, wavBuffer);
      try {
        fs.mkdirSync(TTS_CACHE_DIR, { recursive: true });
        fs.writeFileSync(cacheFile, wavBuffer);
      } catch {
        // Ignore cache write errors
      }

      res.setHeader('Content-Type', audio.mime_type || 'audio/wav');
      res.setHeader('Cache-Control', 'private, max-age=86400');
      res.send(wavBuffer);
    } catch (err: unknown) {
      const status = typeof (err as { status?: number })?.status === 'number' ? (err as { status: number }).status : 502;
      console.error('[AI Tutorial TTS Error]', status, err instanceof Error ? err.name : 'UnknownError');
      res.status(status >= 400 && status < 600 ? status : 502).json({
        error: 'تولید صداگذاری فارسی ناموفق بود.',
      });
    }
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.join(__dirname, 'dist');
    app.use(express.static(distDir));
    app.use((req: Request, res: Response, next: NextFunction) => {
      if (req.method !== 'GET') {
        next();
        return;
      }
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[Server] Listening on http://0.0.0.0:${PORT} (${IS_PROD ? 'production' : 'development'})`);
  });
}

void startServer();
