import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import https from 'node:https';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';
const DEFAULT_SHEET_ID = '1bFTL1edC-btgjp2KvvkwIM5WaJnycVFylTmFQQFRixk';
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
let cachedApiKey = '';

function getAiClient(): GoogleGenAI | null {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) return null;
  if (!cachedAiClient || cachedApiKey !== apiKey) {
    cachedAiClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
    cachedApiKey = apiKey;
  }
  return cachedAiClient;
}

function normalizeAudioMimeType(raw?: string): string {
  const base = String(raw || 'audio/webm').split(';')[0].trim().toLowerCase();
  if (ALLOWED_AUDIO_MIMES.has(base)) return base;
  return 'audio/webm';
}

function sanitizeContextList<T>(items: unknown, limit: number): T[] {
  if (!Array.isArray(items)) return [];
  return items.slice(0, limit) as T[];
}

function createCorsHeaders(res: Response) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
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
      description: 'Resolved Jalali date in YYYY/MM/DD ASCII digits format, matching todayJalali when "امروز" or unspecified.',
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
      description: 'Digits-only bank/POS/receipt tracking code if spoken, otherwise empty string.',
    },
    description: {
      type: Type.STRING,
      description: 'Clean, concise formal Persian accounting description suitable for the voucher.',
    },
    confidence_note: {
      type: Type.STRING,
      description: 'Brief Persian note about any assumption or ambiguity (e.g. Toman-to-Rial conversion or missing student).',
    },
  },
  required: [
    'transcript',
    'kind',
    'amount_rial',
    'currency_spoken',
    'jalali_date',
    'payment_source',
    'payment_method',
    'tracking_code',
    'description',
  ],
};

async function startServer() {
  const app = express();

  app.use(express.json({ limit: '16mb' }));

  app.use('/api', (req: Request, res: Response, next: NextFunction) => {
    if (req.method === 'OPTIONS') {
      createCorsHeaders(res);
      res.status(204).end();
      return;
    }
    next();
  });

  app.get('/api/sync-sheet', (req: Request, res: Response) => {
    const sheetId = typeof req.query.id === 'string' ? req.query.id : DEFAULT_SHEET_ID;
    pipeGoogleSheetXlsx(sheetId, res);
  });

  app.post('/api/ai/parse-transaction', async (req: Request, res: Response) => {
    createCorsHeaders(res);

    const body = (req.body || {}) as ParseTransactionRequestBody;
    const text = typeof body.text === 'string' ? body.text.trim() : '';
    const rawAudio = typeof body.audioBase64 === 'string' ? body.audioBase64.trim() : '';
    const audioBase64 = rawAudio.replace(/^data:[^;]+;base64,/i, '');

    if (!text && !audioBase64) {
      res.status(400).json({ error: 'متن یا فایل صوتی برای تحلیل ارسال نشده است.' });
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

    const schools = sanitizeContextList<SchoolContextItem>(body.schools, 40);
    const categories = sanitizeContextList<CategoryContextItem>(body.categories, 80);
    const students = sanitizeContextList<StudentContextItem>(body.students, 250);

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
      `3. DATE RESOLUTION: Today in Jalali is ${todayJalali}. Resolve "امروز", "دیروز" (-1 day), "پریروز" (-2 days), "سه روز پیش", or named Jalali month+day (like "۱۵ آذر" using current Jalali year) to YYYY/MM/DD with ASCII digits. If no date is spoken, use ${todayJalali}.`,
      '4. SCHOOL MATCHING: Pick the best matching school_id from the provided schools JSON list, or defaultSchoolId if not mentioned.',
      '5. EXPENSE MATCHING: When kind="expense", choose the best category_id & category_name from the categories list, and payment_source from "petty_cash" (کارت تن‌خواه / تنخواه / پیش‌فرض هزینه‌های روزمره), "own" (از جیب خودم / شخصی / حساب خودم), or "bank" (حساب مدرسه / کارت مدرسه / واریز بانکی / کارمزد).',
      '6. TUITION MATCHING: When kind="tuition", match student_id and student_name from the students list if present (ignore honorifics like دانش‌آموز، آقا، خانم، پسر، دختر), and payment_method from "کارت خوان" (پوز/دستگاه کارتخوان), "کارت به کارت" (انتقال/واریز/شبا/کارت), "پول نقد" (نقد/نقدی), or "چک". Default tuition payment_method is "کارت خوان" if unspecified.',
      '7. TRACKING CODE: Extract only digits if a tracking/reference number (کد پیگیری / شماره پیگیری / ارجاع / فیش) is stated; otherwise empty string.',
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
      const message = err instanceof Error ? err.message : 'خطا در تحلیل تراکنش با هوش مصنوعی';
      console.error('[AI Parse Transaction Error]', status, message);
      res.status(status >= 400 && status < 600 ? status : 502).json({
        error: message,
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
