/**
 * Specialist reader for fixed-pitch dot-matrix slips (Bank Sepah transfer slips, ~90% of the school's bank slips).
 *
 * The printer puts every character in a cell of the same width, so instead of hunting for glyphs (whose dots fall
 * apart into pieces) the slip is read cell by cell on that grid. Every cell is compared with real digit shapes
 * (shift-tolerant correlation); 2 / 3 / 4 look alike at phone resolution and get a second, dedicated decision.
 *
 * Accuracy first: a digit that is not clearly recognised becomes "?" and a number containing "?" is never used.
 */
import { extractGlyphLines, type GrayImage } from './glyphs';
import {
  DM_LR_CLASSES,
  DM_LR_COEF_B64,
  DM_LR_INTERCEPT,
  DM_TEMPLATES_B64,
  DM_TEMPLATE_COLS,
  DM_TEMPLATE_COUNT,
  DM_TEMPLATE_LABELS,
  DM_TEMPLATE_ROWS,
} from './dotMatrixModel';

const MARG = 6;
const W0 = 28;
const HH = 54;
const PW = W0 + 2 * MARG; // 40
const PITCH_MIN = 24.5;
const PITCH_MAX = 29.5;

export interface DotMatrixRead {
  /** "1405/08/30" */
  date: string;
  /** "10:00" */
  time: string;
  /** the short follow-up code printed after "پ:" (6 digits) */
  tracking: string;
  /** the long retrieval reference (12-13 digits) */
  retrieval: string;
  amountRial: number;
  /** pitch concentration (0-1): how strictly the slip follows one character grid */
  gridQuality: number;
  /** all runs that were read, for diagnostics */
  runs: string[];
}

// ---------- model ----------

interface Model {
  labels: string;
  templates: Float32Array; // zero-mean, unit-norm rows
  lrCoef: Float32Array; // 3 x 1360
}
let model: Model | null = null;

function b64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function getModel(): Model {
  if (model) return model;
  const raw = b64ToBytes(DM_TEMPLATES_B64);
  const n = DM_TEMPLATE_COUNT;
  const len = DM_TEMPLATE_ROWS * DM_TEMPLATE_COLS;
  const t = new Float32Array(n * len);
  for (let i = 0; i < n; i++) {
    let mean = 0;
    for (let j = 0; j < len; j++) mean += raw[i * len + j];
    mean /= len;
    let norm = 0;
    for (let j = 0; j < len; j++) {
      const v = raw[i * len + j] - mean;
      t[i * len + j] = v;
      norm += v * v;
    }
    norm = Math.sqrt(norm) + 1e-6;
    for (let j = 0; j < len; j++) t[i * len + j] /= norm;
  }
  const coefBytes = b64ToBytes(DM_LR_COEF_B64);
  const coef = new Float32Array(coefBytes.buffer.slice(coefBytes.byteOffset, coefBytes.byteOffset + coefBytes.byteLength));
  model = { labels: DM_TEMPLATE_LABELS, templates: t, lrCoef: coef };
  return model;
}

// ---------- small image helpers ----------

/** Separable gaussian blur with scipy-style "reflect" borders. */
function gaussianBlur(src: Float32Array, w: number, h: number, sigma: number): Float32Array {
  const radius = Math.floor(4 * sigma + 0.5);
  const kernel: number[] = [];
  let sum = 0;
  for (let i = -radius; i <= radius; i++) {
    const v = Math.exp(-(i * i) / (2 * sigma * sigma));
    kernel.push(v);
    sum += v;
  }
  for (let i = 0; i < kernel.length; i++) kernel[i] /= sum;
  const reflect = (i: number, n: number) => {
    const period = 2 * n;
    let m = ((i % period) + period) % period;
    if (m >= n) m = period - 1 - m;
    return m;
  };
  const tmp = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let acc = 0;
      for (let k = -radius; k <= radius; k++) acc += kernel[k + radius] * src[y * w + reflect(x + k, w)];
      tmp[y * w + x] = acc;
    }
  }
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let acc = 0;
      for (let k = -radius; k <= radius; k++) acc += kernel[k + radius] * tmp[reflect(y + k, h) * w + x];
      out[y * w + x] = acc;
    }
  }
  return out;
}

/** Ink map (0..1) of a PW x HH window whose top-left is (x0, y0). */
function inkPatch(img: GrayImage, x0: number, y0: number): Float32Array {
  const vals = new Float32Array(PW * HH);
  let lo = 255;
  for (let y = 0; y < HH; y++) {
    for (let x = 0; x < PW; x++) {
      const xx = x0 + x;
      const yy = y0 + y;
      const v = xx >= 0 && xx < img.width && yy >= 0 && yy < img.height ? img.data[yy * img.width + xx] : 255;
      vals[y * PW + x] = v;
      if (v < lo) lo = v;
    }
  }
  const sorted = Array.from(vals).sort((a, b) => a - b);
  const pos = 0.8 * (sorted.length - 1);
  const i0 = Math.floor(pos);
  const bg = sorted[i0] + (sorted[Math.min(i0 + 1, sorted.length - 1)] - sorted[i0]) * (pos - i0);
  const span = Math.max(bg - lo, 30);
  const out = new Float32Array(PW * HH);
  for (let i = 0; i < out.length; i++) out[i] = Math.min(1, Math.max(0, (bg - vals[i]) / span));
  return out;
}

/** 2x2 mean down-sampling. */
function down2(a: Float32Array, w: number, h: number): { data: Float32Array; w: number; h: number } {
  const w2 = w >> 1;
  const h2 = h >> 1;
  const out = new Float32Array(w2 * h2);
  for (let y = 0; y < h2; y++) {
    for (let x = 0; x < w2; x++) {
      out[y * w2 + x] = (a[2 * y * w + 2 * x] + a[2 * y * w + 2 * x + 1] + a[(2 * y + 1) * w + 2 * x] + a[(2 * y + 1) * w + 2 * x + 1]) / 4;
    }
  }
  return { data: out, w: w2, h: h2 };
}

interface CellResult {
  ch: string; // ' ' empty, '#' other, or a digit / , / :
  score: number;
  margin: number;
}

function classifyCell(patch: Float32Array): CellResult {
  const m = getModel();
  // empty cell?
  let inkSum = 0;
  for (let y = 0; y < HH; y++) for (let x = MARG; x < MARG + W0; x++) inkSum += patch[y * PW + x];
  if (inkSum < 6) return { ch: ' ', score: 1, margin: 1 };

  const blurred = gaussianBlur(patch, PW, HH, 0.8);
  const small = down2(blurred, PW, HH); // 20 x 27
  const rows = small.h; // 27
  const cols = DM_TEMPLATE_COLS; // 14
  const len = rows * cols;
  const n = DM_TEMPLATE_COUNT;
  const best = new Float32Array(n).fill(-1);
  const q = new Float32Array(len);
  for (let sh = -2; sh <= 2; sh++) {
    for (let dy = -1; dy <= 1; dy++) {
      let mean = 0;
      for (let y = 0; y < rows; y++) {
        const sy = (((y - dy) % rows) + rows) % rows; // np.roll(axis 0, dy)
        for (let x = 0; x < cols; x++) {
          const v = small.data[sy * small.w + 3 + sh + x];
          q[y * cols + x] = v;
          mean += v;
        }
      }
      mean /= len;
      let norm = 0;
      for (let i = 0; i < len; i++) {
        q[i] -= mean;
        norm += q[i] * q[i];
      }
      norm = Math.sqrt(norm);
      if (norm < 1e-3) continue;
      for (let i = 0; i < len; i++) q[i] /= norm;
      for (let t = 0; t < n; t++) {
        let dot = 0;
        const base = t * len;
        for (let i = 0; i < len; i++) dot += m.templates[base + i] * q[i];
        if (dot > best[t]) best[t] = dot;
      }
    }
  }
  let bi = 0;
  for (let t = 1; t < n; t++) if (best[t] > best[bi]) bi = t;
  let top = m.labels[bi];
  const score = best[bi];
  let second = -1;
  for (let t = 0; t < n; t++) if (m.labels[t] !== top && best[t] > second) second = best[t];
  let margin = score - second;
  if (top === '2' || top === '3' || top === '4') {
    const probs = twoThreeFour(patch);
    if (probs) {
      let k = 0;
      for (let i = 1; i < 3; i++) if (probs[i] > probs[k]) k = i;
      top = DM_LR_CLASSES[k];
      const sorted = [...probs].sort((a, b) => b - a);
      margin = sorted[0] - sorted[1];
    }
  }
  return { ch: top, score, margin };
}

/** Bar-aligned logistic regression for 2 / 3 / 4. */
function twoThreeFour(patch: Float32Array): number[] | null {
  const m = getModel();
  const c = gaussianBlur(patch, PW, HH, 0.7);
  let y0 = -1;
  for (let y = 0; y < HH && y0 < 0; y++) for (let x = 0; x < PW; x++) if (c[y * PW + x] > 0.3) { y0 = y; break; }
  if (y0 < 0) return null;
  let yb = y0;
  let bestSum = -1;
  for (let y = y0; y < Math.min(y0 + 16, HH); y++) {
    let s = 0;
    for (let x = 0; x < PW; x++) s += c[y * PW + x];
    if (s > bestSum) { bestSum = s; yb = y; }
  }
  let rowMax = 0;
  for (let x = 0; x < PW; x++) rowMax = Math.max(rowMax, c[yb * PW + x]);
  let xl = 0;
  for (let x = 0; x < PW; x++) if (c[yb * PW + x] > 0.35 * rowMax) { xl = x; break; }
  const OUT_H = 40;
  const OUT_W = 34;
  const feat = new Float32Array(OUT_H * OUT_W);
  const ya = yb - 6;
  const xa = xl - 2;
  const ys = Math.max(ya, 0);
  const xs = Math.max(xa, 0);
  for (let y = 0; y < OUT_H && ys + y < HH; y++) {
    for (let x = 0; x < OUT_W && xs + x < PW; x++) feat[y * OUT_W + x] = c[(ys + y) * PW + xs + x];
  }
  const logits: number[] = [];
  const f = OUT_H * OUT_W;
  for (let k = 0; k < 3; k++) {
    let acc = DM_LR_INTERCEPT[k];
    for (let i = 0; i < f; i++) acc += m.lrCoef[k * f + i] * feat[i];
    logits.push(acc);
  }
  const mx = Math.max(...logits);
  const ex = logits.map((v) => Math.exp(v - mx));
  const sum = ex.reduce((a, b) => a + b, 0);
  return ex.map((v) => v / sum);
}

// ---------- grid ----------

function estimatePitch(lines: Array<{ centers: number[] }>, widthScale: number): { pitch: number; quality: number } | null {
  const usable = lines.filter((l) => l.centers.length >= 8);
  if (!usable.length) return null;
  let totalGlyphs = 0;
  for (const l of usable) totalGlyphs += l.centers.length;
  let bestP = 0;
  let bestScore = -1;
  for (let p = PITCH_MIN * widthScale; p <= PITCH_MAX * widthScale; p += 0.01 * widthScale) {
    let tot = 0;
    for (const l of usable) {
      let re = 0;
      let im = 0;
      for (const c of l.centers) {
        const a = (2 * Math.PI * c) / p;
        re += Math.cos(a);
        im += Math.sin(a);
      }
      tot += Math.hypot(re, im); // = n * |mean|
    }
    if (tot > bestScore) { bestScore = tot; bestP = p; }
  }
  return { pitch: bestP, quality: bestScore / totalGlyphs };
}

function linePhase(centers: number[], pitch: number): number {
  let re = 0;
  let im = 0;
  for (const c of centers) {
    const a = (2 * Math.PI * c) / pitch;
    re += Math.cos(a);
    im += Math.sin(a);
  }
  const ph = Math.atan2(im, re) / (2 * Math.PI);
  return ((ph % 1) + 1) % 1;
}

// ---------- run building ----------

const MIN_HARD = 0.65;
const MIN_SCORE = 0.7;
const MIN_MARGIN = 0.04;

function buildRuns(cells: CellResult[]): string[] {
  const runs: string[] = [];
  let cur = '';
  for (const c of cells) {
    if (c.ch === ' ' || c.ch === '#' || c.score < MIN_HARD) {
      if (cur) runs.push(cur);
      cur = '';
    } else {
      const sure = c.score >= MIN_SCORE && (c.margin >= MIN_MARGIN || c.ch === ',' || c.ch === '/' || c.ch === ':');
      cur += sure ? c.ch : '?';
    }
  }
  if (cur) runs.push(cur);
  return runs;
}

function validDate(s: string): boolean {
  const m = /^(1[34]\d\d)\/(\d\d)\/(\d\d)$/.exec(s);
  if (!m) return false;
  const mo = Number(m[2]);
  const d = Number(m[3]);
  return mo >= 1 && mo <= 12 && d >= 1 && d <= 31;
}

function validTime(s: string): boolean {
  const m = /^(\d\d):(\d\d)$/.exec(s);
  return !!m && Number(m[1]) < 24 && Number(m[2]) < 60;
}

/**
 * Reads a Sepah-style fixed-pitch slip. Returns null when the slip does not follow one character grid or when
 * none of the fields could be read with confidence.
 */
function attempt(img: GrayImage): { read: DotMatrixRead | null; gridOk: boolean } {
  const glyphLines = extractGlyphLines(img);
  const lines = glyphLines.map((l) => ({
    top: l.top,
    glyphs: l.glyphs,
    centers: l.glyphs.filter((g) => g.x1 - g.x0 > 5).map((g) => (g.x0 + g.x1) / 2),
  }));
  const widthScale = img.width / 1200;
  const est = estimatePitch(lines, widthScale);
  if (!est || est.quality < 0.35) return { read: null, gridOk: false };
  const pitch = est.pitch;

  const runs: string[] = [];
  for (const line of lines) {
    if (line.centers.length < 4) continue;
    const phase = linePhase(line.centers, pitch);
    let kMin = Infinity;
    let kMax = -Infinity;
    for (const g of line.glyphs) {
      const k = Math.round((g.x0 + g.x1) / 2 / pitch - phase);
      kMin = Math.min(kMin, k);
      kMax = Math.max(kMax, k);
    }
    if (!isFinite(kMin) || kMax - kMin > 60) continue;
    const y0 = Math.trunc(line.top - 5);
    const cells: CellResult[] = [];
    for (let k = kMin; k <= kMax; k++) {
      const c = (k + phase) * pitch;
      const x0 = Math.round(c - W0 / 2) - MARG;
      cells.push(classifyCell(inkPatch(img, x0, y0)));
    }
    for (const r of buildRuns(cells)) if (r.length >= 4) runs.push(r);
  }

  const read: DotMatrixRead = { date: '', time: '', tracking: '', retrieval: '', amountRial: 0, gridQuality: est.quality, runs };
  const dates = runs.filter(validDate);
  if (dates.length === 1) read.date = dates[0];
  const times = runs.filter(validTime);
  if (times.length === 1) read.time = times[0];
  const amounts = runs.filter((r) => /^\d{1,3}(,\d{3})+$/.test(r));
  if (amounts.length === 1) {
    const v = Number(amounts[0].replace(/,/g, ''));
    if (v >= 1000 && v <= 99_999_999_999) read.amountRial = v;
  }
  // the 12-13 digit reference and the 6 digit follow-up code (the same digits as the tail of the reference)
  const longRuns = runs.filter((r) => /^[\d?]{12,13}$/.test(r));
  const shortRuns = runs.filter((r) => /^\d{6}$/.test(r));
  let retrieval = '';
  if (longRuns.length === 1 && !longRuns[0].includes('?')) retrieval = longRuns[0];
  const tailOf = (r: string) => r.slice(-6);
  for (const lr of longRuns) {
    const tail = tailOf(lr);
    const match = shortRuns.filter((s) => s === tail);
    if (match.length >= 1 && /^\d{6}$/.test(tail)) {
      read.tracking = tail; // two independent readings agree
      if (!lr.includes('?')) retrieval = lr;
      break;
    }
  }
  if (!read.tracking && longRuns.length === 1) {
    // no agreeing pair: accept the one short code that is compatible with the long reference ("?" may stand for anything)
    const tail = tailOf(longRuns[0]);
    const compatible = shortRuns.filter((s) => [...s].every((ch, i) => tail[i] === '?' || tail[i] === ch));
    if (tail.includes('?') && compatible.length === 1) read.tracking = compatible[0];
  }
  read.retrieval = retrieval;
  // a real slip of this kind has a date, a time, its codes and an amount: demand most of them so another kind of slip
  // (or a photo of something else) is never "read" by accident
  const fields = [read.date, read.time, read.tracking || read.retrieval, read.amountRial ? 'x' : ''].filter(Boolean).length;
  if (fields < 3 || (!read.amountRial && !read.tracking)) return { read: null, gridOk: true };
  return { read, gridOk: true };
}

function rotate180(img: GrayImage): GrayImage {
  const n = img.width * img.height;
  const data = new Uint8Array(n);
  for (let i = 0; i < n; i++) data[i] = img.data[n - 1 - i];
  return { data, width: img.width, height: img.height };
}

/**
 * Reads a Sepah-style fixed-pitch slip. Returns null when the slip does not follow one character grid or when
 * too few fields could be read with confidence. A slip photographed upside down is turned and tried again.
 */
export function readDotMatrixSlip(img: GrayImage): DotMatrixRead | null {
  const first = attempt(img);
  if (first.read || !first.gridOk) return first.read;
  return attempt(rotate180(img)).read;
}
