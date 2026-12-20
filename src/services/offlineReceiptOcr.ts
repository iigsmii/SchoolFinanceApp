import type { Worker } from 'tesseract.js';
import { parseReceiptOcrText } from '../utils/receiptOcrParser';
import type { ReceiptScan } from '../utils/receiptScan';

export interface OfflineOcrProgress {
  stage: 'loading' | 'initializing' | 'recognizing';
  label: string;
  progress: number; // 0..100
}

type ProgressListener = (p: OfflineOcrProgress) => void;

const INIT_TIMEOUT_MS = 18_000;
const RECOGNIZE_TIMEOUT_MS = 25_000;
const MAX_OCR_SIDE = 960;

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
    emitProgress('loading', 'در حال آماده‌سازی هسته پردازش...', 0.35 + progress * 0.2);
  } else if (status.includes('loading language')) {
    emitProgress('loading', 'در حال بارگذاری مدل فارسی...', 0.55 + progress * 0.3);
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
  const createPromise = createWorker('fas', OEM.LSTM_ONLY, {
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

  await worker.setParameters({
    tessedit_pageseg_mode: PSM.AUTO,
    preserve_interword_spaces: '1',
  });

  activeWorker = worker;
  return worker;
}

async function initWorker(): Promise<Worker> {
  const hasSimd = supportsWasmSimd();
  const attempts: Array<{ useSimd: boolean; workerBlobURL: boolean }> = hasSimd
    ? [
        { useSimd: true, workerBlobURL: false },
        { useSimd: false, workerBlobURL: false },
        { useSimd: false, workerBlobURL: true },
      ]
    : [
        { useSimd: false, workerBlobURL: false },
        { useSimd: false, workerBlobURL: true },
      ];

  let lastError: unknown = null;
  for (const attempt of attempts) {
    try {
      return await createConfiguredWorker(attempt.useSimd, attempt.workerBlobURL);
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

function canvasToPngBytes(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    if (typeof canvas.toBlob !== 'function') {
      reject(new Error('مرورگر امکان تبدیل تصویر به بایت را ندارد.'));
      return;
    }
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error('آماده‌سازی تصویر برای خواندن ناموفق بود.'));
          return;
        }
        blob
          .arrayBuffer()
          .then((buf) => resolve(new Uint8Array(buf)))
          .catch(() => reject(new Error('خواندن بایت‌های تصویر ناموفق بود.')));
      },
      'image/png'
    );
  });
}

function resizeCanvasIfNeeded(src: HTMLCanvasElement, maxSide: number): HTMLCanvasElement {
  const longest = Math.max(src.width, src.height);
  if (longest <= maxSide) return src;
  const scale = maxSide / longest;
  const out = document.createElement('canvas');
  out.width = Math.max(1, Math.round(src.width * scale));
  out.height = Math.max(1, Math.round(src.height * scale));
  const ctx = out.getContext('2d');
  if (!ctx) return src;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, 0, 0, out.width, out.height);
  return out;
}

/**
 * Fast Canvas preprocessing for raw (non-scanner-enhanced) images or dark-mode banking screenshots.
 * Returns raw PNG Uint8Array bytes so Tesseract skips slow JS base64 string splitting.
 */
export async function prepareReceiptBytesForOcr(
  source: HTMLCanvasElement | string,
  opts: { alreadyEnhanced?: boolean } = {}
): Promise<Uint8Array> {
  if (typeof source !== 'string') {
    const sized = resizeCanvasIfNeeded(source, MAX_OCR_SIDE);
    if (opts.alreadyEnhanced) {
      return canvasToPngBytes(sized);
    }
    const ctx = sized.getContext('2d', { willReadFrequently: true });
    if (!ctx) return canvasToPngBytes(sized);
    return enhanceCanvasForOcr(sized, ctx);
  }

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('خواندن تصویر رسید در حافظه ممکن نشد.'));
    el.src = source;
  });

  const srcW = img.naturalWidth || img.width;
  const srcH = img.naturalHeight || img.height;
  const scale = Math.min(1, MAX_OCR_SIDE / Math.max(srcW, srcH, 1));
  const width = Math.max(1, Math.round(srcW * scale));
  const height = Math.max(1, Math.round(srcH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('ایجاد بوم گرافیکی ممکن نشد.');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);

  if (opts.alreadyEnhanced) {
    return canvasToPngBytes(canvas);
  }
  return enhanceCanvasForOcr(canvas, ctx);
}

function enhanceCanvasForOcr(
  canvas: HTMLCanvasElement,
  ctx: CanvasRenderingContext2D
): Promise<Uint8Array> {
  const { width, height } = canvas;
  const imageData = ctx.getImageData(0, 0, width, height);
  const data = imageData.data;
  const pixelCount = width * height;
  const hist = new Uint32Array(256);
  const gray = new Uint8Array(pixelCount);

  let sum = 0;
  for (let i = 0, p = 0; i < pixelCount; i++, p += 4) {
    const g = (data[p] * 77 + data[p + 1] * 150 + data[p + 2] * 29) >> 8;
    gray[i] = g;
    hist[g]++;
    sum += g;
  }

  const mean = sum / Math.max(1, pixelCount);
  const invert = mean < 110;

  const lowTarget = Math.floor(pixelCount * 0.02);
  const highTarget = Math.floor(pixelCount * 0.98);
  let acc = 0;
  let low = 0;
  for (let v = 0; v < 256; v++) {
    acc += hist[v];
    if (acc >= lowTarget) { low = v; break; }
  }
  acc = 0;
  let high = 255;
  for (let v = 255; v >= 0; v--) {
    acc += hist[v];
    if (pixelCount - acc <= highTarget) { high = v; break; }
  }
  const range = Math.max(30, high - low);

  for (let i = 0, p = 0; i < pixelCount; i++, p += 4) {
    let norm = ((gray[i] - low) * 255) / range;
    if (norm < 0) norm = 0;
    else if (norm > 255) norm = 255;
    if (invert) norm = 255 - norm;
    if (norm > 220) norm = 255;
    else if (norm < 35) norm = 0;
    const out = norm | 0;
    data[p] = out;
    data[p + 1] = out;
    data[p + 2] = out;
    data[p + 3] = 255;
  }

  ctx.putImageData(imageData, 0, 0);
  return canvasToPngBytes(canvas);
}

export interface OfflineReceiptOcrResult {
  scan: ReceiptScan;
  rawText: string;
  durationMs: number;
}

export interface ScanReceiptOfflineOptions {
  /** Skip redundant grayscale/contrast pass when canvas already came from DocumentScannerModal (magic/bw/gray). */
  alreadyEnhanced?: boolean;
  onProgress?: ProgressListener;
}

/**
 * Runs fast, 100% offline on-device OCR using bundled uncompressed Persian LSTM model (549 KB,
 * includes Persian & ASCII digits + all Iranian receipt keywords) with hard timeout protection.
 */
export async function scanReceiptImageOffline(
  source: HTMLCanvasElement | string,
  opts: ScanReceiptOfflineOptions = {}
): Promise<OfflineReceiptOcrResult> {
  const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
  opts.onProgress?.({ stage: 'loading', label: 'در حال آماده‌سازی تصویر...', progress: 5 });

  const pngBytes = await prepareReceiptBytesForOcr(source, { alreadyEnhanced: opts.alreadyEnhanced });

  const runJob = async (): Promise<OfflineReceiptOcrResult> => {
    activeProgressListener = opts.onProgress || null;
    try {
      const worker = await getWorker();
      emitProgress('recognizing', 'در حال خواندن متن رسید...', 0.05);
      const { data } = await withTimeout(
        worker.recognize(pngBytes),
        RECOGNIZE_TIMEOUT_MS,
        'خواندن رسید بیش از حد طول کشید؛ لطفاً دوباره تلاش کنید یا اطلاعات را دستی وارد کنید.',
        () => resetOfflineReceiptOcr()
      );
      const rawText = String(data?.text || '');
      const scan = parseReceiptOcrText(rawText);
      const endedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
      return {
        scan,
        rawText,
        durationMs: Math.max(1, Math.round(endedAt - startedAt)),
      };
    } finally {
      activeProgressListener = null;
    }
  };

  const next = recognizeChain.then(runJob, runJob);
  recognizeChain = next.catch(() => undefined);
  return next;
}
