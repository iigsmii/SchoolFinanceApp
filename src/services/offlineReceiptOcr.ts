import type { Worker } from 'tesseract.js';
import type { ReceiptScan } from '../utils/receiptScan';
import { readReceiptDigits } from './digitOcr/receiptFromDigits';
import { scanFromDigitRead } from './digitOcr/scanFromDigits';
import type { GrayImage } from './digitOcr/glyphs';

export interface OfflineOcrProgress {
  stage: 'loading' | 'initializing' | 'recognizing';
  label: string;
  progress: number; // 0..100
}

type ProgressListener = (p: OfflineOcrProgress) => void;

const INIT_TIMEOUT_MS = 25_000;
const RECOGNIZE_TIMEOUT_MS = 25_000;
const LABEL_TIMEOUT_MS = 6_000;
const WORK_WIDTH = 1200;
const MAX_WORK_HEIGHT = 3400;

/**
 * Checks whether the current browser / WebView supports WebAssembly SIMD.
 * Using the SIMD LSTM build cuts on-device receipt OCR time roughly in half.
 */
function supportsWasmSimd(): boolean {
  try {
    if (typeof WebAssembly === 'undefined' || typeof WebAssembly.validate !== 'function') return false;
    return WebAssembly.validate(
      new Uint8Array([
        0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0,
        10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11,
      ])
    );
  } catch {
    return false;
  }
}

function getOcrBaseUrl(): string {
  if (typeof window !== 'undefined' && window.location?.origin) {
    return `${window.location.origin}/ocr`;
  }
  return '/ocr';
}

let workerPromise: Promise<Worker> | null = null;
let activeWorker: Worker | null = null;
let activeProgressListener: ProgressListener | null = null;
let recognizeChain: Promise<unknown> = Promise.resolve();

function emitProgress(stage: OfflineOcrProgress['stage'], label: string, rawProgress: number) {
  if (!activeProgressListener) return;
  const clamped = Math.max(0, Math.min(100, Math.round(rawProgress * 100)));
  activeProgressListener({ stage, label, progress: clamped });
}

function mapTesseractLog(m: { status?: string; progress?: number }) {
  const status = String(m?.status || '');
  const progress = typeof m?.progress === 'number' ? m.progress : 0;
  if (status.includes('loading tesseract core')) {
    emitProgress('loading', 'در حال بارگذاری موتور آفلاین...', progress * 0.35);
  } else if (status.includes('initializing tesseract')) {
    emitProgress('loading', 'در حال آماده‌سازی هسته پردازش...', 0.35 + progress * 0.15);
  } else if (status.includes('loading language')) {
    emitProgress('loading', 'در حال بارگذاری مدل‌های فارسی و اعداد...', 0.5 + progress * 0.35);
  } else if (status.includes('initializing api')) {
    emitProgress('initializing', 'در حال راه‌اندازی خواننده...', 0.85 + progress * 0.15);
  } else if (status.includes('recognizing text')) {
    emitProgress('recognizing', 'در حال خواندن متن رسید...', progress);
  }
}

function withTimeout<T>(promise: Promise<T>, ms: number, message: string, onTimeout?: () => void): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  return new Promise<T>((resolve, reject) => {
    timer = setTimeout(() => {
      try { onTimeout?.(); } catch { /* ignore */ }
      reject(new Error(message));
    }, ms);
    promise.then(
      (v) => {
        if (timer) clearTimeout(timer);
        resolve(v);
      },
      (err) => {
        if (timer) clearTimeout(timer);
        reject(err);
      }
    );
  });
}

async function createConfiguredWorker(
  langs: string,
  useSimd: boolean,
  workerBlobURL: boolean
): Promise<Worker> {
  const { createWorker, OEM, PSM } = await import('tesseract.js');
  const baseUrl = getOcrBaseUrl();
  const coreFile = useSimd
    ? `${baseUrl}/tesseract-core-simd-lstm.wasm.js`
    : `${baseUrl}/tesseract-core-lstm.wasm.js`;

  let rejectInit: ((err: Error) => void) | null = null;
  const workerHolder: { current: Worker | null } = { current: null };

  const initFailurePromise = new Promise<never>((_, reject) => {
    rejectInit = reject;
  });

  // Note: tesseract.js v7 swallows loadLanguage/initialize errors unless errorHandler rejects manually.
  const createPromise = createWorker(langs, OEM.LSTM_ONLY, {
    workerPath: `${baseUrl}/worker.min.js`,
    corePath: coreFile,
    langPath: baseUrl,
    gzip: false,
    cacheMethod: 'none',
    workerBlobURL,
    logger: mapTesseractLog,
    errorHandler: (err: unknown) => {
      const msg = err instanceof Error ? err.message : String(err || 'خطا در موتور آفلاین OCR');
      rejectInit?.(new Error(msg));
    },
  }).then((w) => {
    workerHolder.current = w;
    return w;
  });

  let worker: Worker;
  try {
    worker = await withTimeout(
      Promise.race([createPromise, initFailurePromise]),
      INIT_TIMEOUT_MS,
      'راه‌اندازی موتور آفلاین بیش از حد طول کشید.',
      () => {
        if (workerHolder.current) void workerHolder.current.terminate().catch(() => undefined);
      }
    );
  } catch (err) {
    if (workerHolder.current) void workerHolder.current.terminate().catch(() => undefined);
    throw err;
  }

  // Tesseract only reads the words next to the digits (one text line at a time).
  await worker.setParameters({
    tessedit_pageseg_mode: PSM.SINGLE_LINE,
    preserve_interword_spaces: '1',
  });

  activeWorker = worker;
  return worker;
}

async function initWorker(): Promise<Worker> {
  const hasSimd = supportsWasmSimd();
  // Use fas+eng together: fas alone severely garbles ASCII digits (0-9) on Iranian POS slips & bank receipts.
  const attempts: Array<{ langs: string; useSimd: boolean; workerBlobURL: boolean }> = hasSimd
    ? [
        { langs: 'fas+eng', useSimd: true, workerBlobURL: false },
        { langs: 'fas+eng', useSimd: false, workerBlobURL: false },
        { langs: 'fas+eng', useSimd: false, workerBlobURL: true },
        { langs: 'fas', useSimd: true, workerBlobURL: false },
      ]
    : [
        { langs: 'fas+eng', useSimd: false, workerBlobURL: false },
        { langs: 'fas+eng', useSimd: false, workerBlobURL: true },
        { langs: 'fas', useSimd: false, workerBlobURL: false },
      ];

  let lastError: unknown = null;
  for (const attempt of attempts) {
    try {
      return await createConfiguredWorker(attempt.langs, attempt.useSimd, attempt.workerBlobURL);
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError instanceof Error
    ? lastError
    : new Error('امکان راه‌اندازی موتور خواندن آفلاین روی این دستگاه وجود ندارد.');
}

function getWorker(): Promise<Worker> {
  if (!workerPromise) {
    workerPromise = initWorker().catch((err) => {
      workerPromise = null;
      activeWorker = null;
      throw err;
    });
  }
  return workerPromise;
}

/**
 * Terminates the active OCR worker (e.g. after timeout or user cancel) so future scans start clean.
 */
export function resetOfflineReceiptOcr(): void {
  const w = activeWorker;
  activeWorker = null;
  workerPromise = null;
  if (w) {
    void w.terminate().catch(() => undefined);
  }
}

/**
 * Starts loading the local offline OCR engine in the background (e.g. when the user taps Camera/Gallery
 * or while previewing in DocumentScannerModal). Safe to call multiple times; never throws.
 */
export function prewarmOfflineReceiptOcr(): void {
  if (typeof window === 'undefined') return;
  void getWorker().catch(() => {
    /* background prewarm only; real scan surfaces errors cleanly */
  });
}


function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('خواندن تصویر رسید در حافظه ممکن نشد.'));
    el.src = src;
  });
}

/** Receipt photo / screenshot → 8-bit grayscale at a fixed working width. */
async function toGrayImage(source: HTMLCanvasElement | string): Promise<GrayImage> {
  let el: CanvasImageSource;
  let srcW: number;
  let srcH: number;
  if (typeof source === 'string') {
    const img = await loadImage(source);
    el = img;
    srcW = img.naturalWidth || img.width;
    srcH = img.naturalHeight || img.height;
  } else {
    el = source;
    srcW = source.width;
    srcH = source.height;
  }
  if (!srcW || !srcH) throw new Error('تصویر رسید خالی است.');
  let scale = WORK_WIDTH / srcW;
  if (srcH * scale > MAX_WORK_HEIGHT) scale = MAX_WORK_HEIGHT / srcH;
  const width = Math.max(64, Math.round(srcW * scale));
  const height = Math.max(64, Math.round(srcH * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('ایجاد بوم گرافیکی ممکن نشد.');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(el, 0, 0, width, height);
  const rgba = ctx.getImageData(0, 0, width, height).data;
  const gray = new Uint8Array(width * height);
  for (let i = 0, p = 0; i < gray.length; i++, p += 4) gray[i] = (rgba[p] * 77 + rgba[p + 1] * 150 + rgba[p + 2] * 29) >> 8;
  return { data: gray, width, height };
}

function grayToCanvas(img: GrayImage): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = img.width;
  canvas.height = img.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('ایجاد بوم گرافیکی ممکن نشد.');
  const out = ctx.createImageData(img.width, img.height);
  for (let i = 0, p = 0; i < img.data.length; i++, p += 4) {
    out.data[p] = out.data[p + 1] = out.data[p + 2] = img.data[i];
    out.data[p + 3] = 255;
  }
  ctx.putImageData(out, 0, 0);
  return canvas;
}

export interface OfflineReceiptOcrResult {
  scan: ReceiptScan;
  /** Digits found (with the words next to them), one row per line. */
  rawText: string;
  durationMs: number;
}

export interface ScanReceiptOfflineOptions {
  /** Kept for callers of the old API; the digit reader does its own contrast handling. */
  alreadyEnhanced?: boolean;
  onProgress?: ProgressListener;
}

/**
 * 100% on-device receipt reading.
 * Digits (amount, date, time, tracking code) are read by a small bundled neural net trained on Persian and
 * Latin number fonts; three independent readings must agree on a number before it is trusted.
 * Tesseract is used only for the few words around the digits (مبلغ / پیگیری / ریال ...).
 */
export async function scanReceiptImageOffline(
  source: HTMLCanvasElement | string,
  opts: ScanReceiptOfflineOptions = {}
): Promise<OfflineReceiptOcrResult> {
  const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
  opts.onProgress?.({ stage: 'loading', label: 'در حال آماده‌سازی تصویر...', progress: 8 });
  const gray = await toGrayImage(source);

  const runJob = async (): Promise<OfflineReceiptOcrResult> => {
    activeProgressListener = opts.onProgress || null;
    try {
      // let the UI paint before the CPU-heavy digit pass
      await new Promise((r) => setTimeout(r, 0));
      emitProgress('recognizing', 'در حال خواندن ارقام رسید...', 0.25);

      let labelsDisabled = false;
      let labelsDone = 0;
      const readLabel = async (crop: GrayImage): Promise<string> => {
        if (labelsDisabled) return '';
        try {
          const worker = await getWorker();
          emitProgress('recognizing', 'در حال خواندن عنوان‌ها...', Math.min(0.9, 0.5 + labelsDone++ * 0.05));
          const res = await withTimeout(worker.recognize(grayToCanvas(crop)), LABEL_TIMEOUT_MS, 'label timeout', () => {
            labelsDisabled = true;
            resetOfflineReceiptOcr();
          });
          return String(res.data?.text || '');
        } catch {
          labelsDisabled = true;
          return '';
        }
      };

      const read = await readReceiptDigits(gray, readLabel);
      const scan = scanFromDigitRead(read);
      const endedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
      return { scan, rawText: read.text.trim(), durationMs: Math.max(1, Math.round(endedAt - startedAt)) };
    } finally {
      activeProgressListener = null;
    }
  };

  const next = recognizeChain.then(runJob, runJob);
  recognizeChain = next.catch(() => undefined);
  return next;
}
