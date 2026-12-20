import type { GrayImage } from './glyphs';
import { readDigitLinesConsensus, type DigitLine, type DigitToken } from './digitReader';

export type LabelReader = (crop: GrayImage) => Promise<string>;

export interface DigitReceiptRead {
  /** Text in the shape the receipt parser expects: one line per row, "label: digits". */
  text: string;
  lines: Array<{ label: string; tokens: string[] }>;
  durationMs: number;
}

const MIN_TOKEN_CONF = 0.7;

const trimSeps = (s: string) => s.replace(/^[\s,/:\-]+|[\s,/:\-]+$/g, '').replace(/,{2,}/g, ',');

/** Two-digit-year slips ("05/6/6-9:50:39") → full Jalali date + time. */
function normalizeDateToken(text: string): string {
  const m = text.match(/^(\d{2})\/(\d{1,2})\/(\d{1,2})(?:\s*-\s*|\s+)(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if (m && Number(m[1]) >= 0 && Number(m[1]) <= 99) {
    const mo = Number(m[2]);
    const d = Number(m[3]);
    if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31) {
      return `14${m[1]}/${String(mo).padStart(2, '0')}/${String(d).padStart(2, '0')} ${m[4].padStart(2, '0')}:${m[5]}:${m[6] || '00'}`;
    }
  }
  return text;
}

function cleanToken(t: DigitToken): string | null {
  if (t.minConf < MIN_TOKEN_CONF) return null;
  let text = trimSeps(t.text);
  if (!text) return null;
  const digits = text.replace(/\D/g, '');
  if (digits.length < 2) return null;
  // "1405/08/1315:11" → date and time touching each other
  text = text.replace(/^(1[34]\d{2}[/-]\d{1,2}[/-]\d{2})(\d{2}:\d{2}(?::\d{2})?)$/, '$1 $2');
  // long codes are printed without spaces; a gap inside one is only a wide gap between glyphs
  if (/^[\d ]+$/.test(text) && digits.length >= 8) text = digits;
  // slashes lost between touching glyphs: "1405/081816:30:52"
  text = text.replace(/^(1[34]\d{2})\/(\d{2})(\d{2})(\d{2}:\d{2}(?::\d{2})?)$/, '$1/$2/$3 $4');
  text = normalizeDateToken(text);
  return text;
}

function crop(img: GrayImage, x0: number, y0: number, x1: number, y1: number, blank: Array<[number, number]>): GrayImage {
  const w = Math.max(1, x1 - x0);
  const h = Math.max(1, y1 - y0);
  const data = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const srcRow = (y0 + y) * img.width + x0;
    for (let x = 0; x < w; x++) data[y * w + x] = img.data[srcRow + x];
  }
  // paper colour = brightest 30 % of the crop
  const sample = Array.from(data).sort((a, b) => a - b);
  const paper = sample[Math.floor(sample.length * 0.85)] ?? 255;
  for (const [bx0, bx1] of blank) {
    const a = Math.max(0, bx0 - x0);
    const b = Math.min(w, bx1 - x0);
    for (let y = 0; y < h; y++) for (let x = a; x < b; x++) data[y * w + x] = paper;
  }
  return { data, width: w, height: h };
}

const isInteresting = (text: string): boolean => {
  const digits = text.replace(/\D/g, '');
  if (/^\d{4}-\d{4}-\d{4}-\d{4}$/.test(text)) return false; // plain card number
  return digits.length >= 5 || /\d,\d{3}/.test(text);
};

/**
 * Reads all digit runs with the on-device digit network, then reads only the words around them
 * (labels such as مبلغ / پیگیری / ریال) with the injected label reader.
 */
export async function readReceiptDigits(
  img: GrayImage,
  readLabel?: LabelReader,
  opts: { maxLabelLines?: number } = {}
): Promise<DigitReceiptRead> {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const digitLines: DigitLine[] = readDigitLinesConsensus(img);
  const lines: Array<{ label: string; tokens: string[] }> = [];
  let labelBudget = opts.maxLabelLines ?? 12;

  for (const dl of digitLines) {
    const kept: Array<{ token: DigitToken; text: string }> = [];
    for (const t of dl.tokens) {
      const text = cleanToken(t);
      if (text) kept.push({ token: t, text });
    }
    if (!kept.length) continue;
    let label = '';
    if (readLabel && labelBudget > 0 && kept.some((k) => isInteresting(k.text))) {
      labelBudget--;
      const pad = Math.round(dl.height * 0.35);
      const y0 = Math.max(0, dl.top - pad);
      const y1 = Math.min(img.height, dl.bottom + pad);
      const blank: Array<[number, number]> = kept.map(({ token }) => [token.x0 - 4, token.x1 + 4]);
      try {
        label = (await readLabel(crop(img, 0, y0, img.width, y1, blank))).replace(/\s+/g, ' ').trim();
      } catch {
        label = '';
      }
    }
    lines.push({ label, tokens: kept.map((k) => k.text) });
  }

  const text = lines.map((l) => `${l.label ? `${l.label}: ` : ''}${l.tokens.join(' ')}`).join('\n');
  const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  return { text, lines, durationMs: Math.round(t1 - t0) };
}
