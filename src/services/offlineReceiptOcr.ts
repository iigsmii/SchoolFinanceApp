import type { Worker } from 'tesseract.js';
import { parseReceiptOcrText } from '../utils/receiptOcrParser';
import type { ReceiptScan } from '../utils/receiptScan';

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
let recognizeChain: Promise<unknown> = Promise.resolve();

async function initWorker(): Promise<Worker> {
  const { createWorker, OEM, PSM } = await import('tesseract.js');
  const baseUrl = getOcrBaseUrl();
  const coreFile = supportsWasmSimd()
    ? `${baseUrl}/tesseract-core-simd-lstm.wasm.js`
    : `${baseUrl}/tesseract-core-lstm.wasm.js`;

  const worker = await createWorker(['fas', 'eng'], OEM.LSTM_ONLY, {
    workerPath: `${baseUrl}/worker.min.js`,
    corePath: coreFile,
    langPath: baseUrl,
    gzip: true,
    workerBlobURL: false,
    // Keep default IndexedDB caching so subsequent app opens skip gunzipping models.
    logger: () => {
      /* silent for fast UI */
    },
  });

  await worker.setParameters({
    tessedit_pageseg_mode: PSM.AUTO,
    preserve_interword_spaces: '1',
  });

  return worker;
}

function getWorker(): Promise<Worker> {
  if (!workerPromise) {
    workerPromise = initWorker().catch((err) => {
      workerPromise = null;
      throw err;
    });
  }
  return workerPromise;
}

/**
 * Starts loading the local offline OCR engine in the background (e.g. when the user taps Camera/Gallery).
 * Safe to call multiple times; never throws.
 */
export function prewarmOfflineReceiptOcr(): void {
  if (typeof window === 'undefined') return;
  void getWorker().catch(() => {
    /* ignore background prewarm errors; real scan will surface if needed */
  });
}

/**
 * Fast Canvas preprocessing tuned for Iranian thermal POS slips and mobile banking screenshots:
 * 1. Resizes longest side to <= 1024px (2-3x faster OCR while keeping small digits legible).
 * 2. Converts to grayscale.
 * 3. Auto-inverts dark-mode bank screenshots (white text on dark background -> dark text on white).
 * 4. Applies gentle 2%-98% percentile contrast stretching so faded thermal prints turn crisp.
 * 5. Exports lossless PNG so digits don't suffer JPEG ringing.
 */
export async function preprocessReceiptForOcr(dataUrl: string, maxSide = 1024): Promise<string> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('خواندن تصویر رسید در حافظه ممکن نشد.'));
    el.src = dataUrl;
  });

  const srcW = img.naturalWidth || img.width;
  const srcH = img.naturalHeight || img.height;
  if (!srcW || !srcH) return dataUrl;

  const scale = Math.min(1, maxSide / Math.max(srcW, srcH));
  const width = Math.max(1, Math.round(srcW * scale));
  const height = Math.max(1, Math.round(srcH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return dataUrl;

  // Fill white behind transparent PNGs
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);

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

  // Percentile stretch (clip bottom 2% and top 2% for crisp text without blowing out faint digits)
  const lowTarget = Math.floor(pixelCount * 0.02);
  const highTarget = Math.floor(pixelCount * 0.98);
  let acc = 0;
  let low = 0;
  for (let v = 0; v < 256; v++) {
    acc += hist[v];
    if (acc >= lowTarget) {
      low = v;
      break;
    }
  }
  acc = 0;
  let high = 255;
  for (let v = 255; v >= 0; v--) {
    acc += hist[v];
    if (pixelCount - acc <= highTarget) {
      high = v;
      break;
    }
  }
  const range = Math.max(30, high - low);

  for (let i = 0, p = 0; i < pixelCount; i++, p += 4) {
    let norm = ((gray[i] - low) * 255) / range;
    if (norm < 0) norm = 0;
    else if (norm > 255) norm = 255;
    if (invert) norm = 255 - norm;
    // Slight clean-background curve for light gray paper noise
    if (norm > 220) norm = 255;
    else if (norm < 35) norm = 0;
    const out = norm | 0;
    data[p] = out;
    data[p + 1] = out;
    data[p + 2] = out;
    data[p + 3] = 255;
  }

  ctx.putImageData(imageData, 0, 0);
  return canvas.toDataURL('image/png');
}

export interface OfflineReceiptOcrResult {
  scan: ReceiptScan;
  rawText: string;
  durationMs: number;
}

/**
 * Runs 100% offline on-device OCR using bundled Persian + English LSTM models and parses the receipt fields.
 */
export async function scanReceiptImageOffline(dataUrl: string): Promise<OfflineReceiptOcrResult> {
  const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const processedDataUrl = await preprocessReceiptForOcr(dataUrl, 1024);

  const runJob = async (): Promise<OfflineReceiptOcrResult> => {
    const worker = await getWorker();
    const { data } = await worker.recognize(processedDataUrl);
    const rawText = String(data?.text || '');
    const scan = parseReceiptOcrText(rawText);
    const endedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
    return {
      scan,
      rawText,
      durationMs: Math.max(1, Math.round(endedAt - startedAt)),
    };
  };

  const next = recognizeChain.then(runJob, runJob);
  recognizeChain = next.catch(() => undefined);
  return next;
}
