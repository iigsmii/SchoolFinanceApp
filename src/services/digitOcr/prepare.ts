/**
 * Photo clean-up before digits are read: find the paper on a busy background, turn a sideways slip upright and
 * straighten a slightly tilted one. Pure functions on grayscale bitmaps (no DOM), so they run in tests too.
 */
import { binarize, type GrayImage } from './glyphs';
import { readDigitLines } from './digitReader';

/** Box-average downscale to (at most) the given width. */
export function shrinkToWidth(img: GrayImage, maxWidth: number): GrayImage {
  if (img.width <= maxWidth) return img;
  const f = img.width / maxWidth;
  const w = Math.max(1, Math.floor(img.width / f));
  const h = Math.max(1, Math.floor(img.height / f));
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const ya = Math.floor(y * f);
    const yb = Math.max(ya + 1, Math.min(img.height, Math.floor((y + 1) * f)));
    for (let x = 0; x < w; x++) {
      const xa = Math.floor(x * f);
      const xb = Math.max(xa + 1, Math.min(img.width, Math.floor((x + 1) * f)));
      let s = 0;
      for (let yy = ya; yy < yb; yy++) for (let xx = xa; xx < xb; xx++) s += img.data[yy * img.width + xx];
      out[y * w + x] = Math.round(s / ((yb - ya) * (xb - xa)));
    }
  }
  return { data: out, width: w, height: h };
}

function otsu(hist: number[], total: number): number {
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * hist[i];
  let wB = 0;
  let sumB = 0;
  let best = 0;
  let thr = 128;
  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (!wB) continue;
    const wF = total - wB;
    if (!wF) break;
    sumB += t * hist[t];
    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) * (mB - mF);
    if (between > best) {
      best = between;
      thr = t;
    }
  }
  return thr;
}

export interface PaperBox {
  x0: number;
  y0: number;
  x1: number; // exclusive
  y1: number;
}

/**
 * A slip photographed on a table / folder: the biggest bright blob that does not cover the whole picture.
 * Returns the box in pixels of `img`, or null when the picture is already (almost) all paper or no blob stands out.
 */
export function findPaperBox(img: GrayImage): PaperBox | null {
  const small = shrinkToWidth(img, 220);
  const { width: w, height: h } = small;
  const hist = new Array(256).fill(0);
  for (let i = 0; i < small.data.length; i++) hist[small.data[i]]++;
  const thr = otsu(hist, small.data.length);
  const mask = new Uint8Array(w * h);
  let bright = 0;
  let dark = 0;
  let sumB = 0;
  let sumD = 0;
  for (let i = 0; i < mask.length; i++) {
    if (small.data[i] > thr) {
      mask[i] = 1;
      bright++;
      sumB += small.data[i];
    } else {
      dark++;
      sumD += small.data[i];
    }
  }
  if (!bright || !dark) return null;
  if (sumB / bright - sumD / dark < 45) return null; // no clear paper-vs-background step

  // largest 4-connected bright blob
  const seen = new Uint8Array(w * h);
  const stack: number[] = [];
  let best: { area: number; x0: number; y0: number; x1: number; y1: number } | null = null;
  for (let s = 0; s < mask.length; s++) {
    if (!mask[s] || seen[s]) continue;
    let area = 0;
    let x0 = w;
    let y0 = h;
    let x1 = 0;
    let y1 = 0;
    stack.push(s);
    seen[s] = 1;
    while (stack.length) {
      const p = stack.pop() as number;
      const x = p % w;
      const y = (p - x) / w;
      area++;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      if (x > 0 && mask[p - 1] && !seen[p - 1]) (seen[p - 1] = 1), stack.push(p - 1);
      if (x < w - 1 && mask[p + 1] && !seen[p + 1]) (seen[p + 1] = 1), stack.push(p + 1);
      if (y > 0 && mask[p - w] && !seen[p - w]) (seen[p - w] = 1), stack.push(p - w);
      if (y < h - 1 && mask[p + w] && !seen[p + w]) (seen[p + w] = 1), stack.push(p + w);
    }
    if (!best || area > best.area) best = { area, x0, y0, x1: x1 + 1, y1: y1 + 1 };
  }
  if (!best) return null;
  const boxArea = (best.x1 - best.x0) * (best.y1 - best.y0);
  const frac = boxArea / (w * h);
  const fill = best.area / boxArea;
  // the slip must be a solid rectangle-ish blob, clearly smaller than the picture but not a speck
  if (frac > 0.88 || frac < 0.08 || fill < 0.6) return null;
  const sx = img.width / w;
  const sy = img.height / h;
  const mx = Math.round(img.width * 0.012);
  const my = Math.round(img.height * 0.012);
  return {
    x0: Math.max(0, Math.round(best.x0 * sx) - mx),
    y0: Math.max(0, Math.round(best.y0 * sy) - my),
    x1: Math.min(img.width, Math.round(best.x1 * sx) + mx),
    y1: Math.min(img.height, Math.round(best.y1 * sy) + my),
  };
}

function inkPoints(img: GrayImage): { xs: Int32Array; ys: Int32Array; n: number } {
  const small = shrinkToWidth(img, 600);
  const mask = binarize(small, 12);
  const xs: number[] = [];
  const ys: number[] = [];
  for (let y = 0; y < small.height; y++) {
    for (let x = 0; x < small.width; x++) {
      if (mask[y * small.width + x]) {
        xs.push(x);
        ys.push(y);
      }
    }
  }
  return { xs: Int32Array.from(xs), ys: Int32Array.from(ys), n: xs.length };
}

function rowScore(pts: { xs: Int32Array; ys: Int32Array; n: number }, angleDeg: number, height: number, width: number): number {
  const a = (angleDeg * Math.PI) / 180;
  const sin = Math.sin(a);
  const cos = Math.cos(a);
  const off = Math.ceil(width * Math.abs(sin)) + 2;
  const bins = new Float64Array(height + 2 * off + 2);
  for (let i = 0; i < pts.n; i++) {
    const yy = Math.round(pts.ys[i] * cos - pts.xs[i] * sin) + off;
    bins[yy]++;
  }
  let s = 0;
  for (let i = 0; i < bins.length; i++) s += bins[i] * bins[i];
  return s;
}

/**
 * Tilt of the text lines in degrees (positive = lines run downwards to the right … i.e. the picture must be rotated
 * by the same angle with `rotateGray` to straighten it). 0 when there is no clear tilt.
 */
export function estimateSkew(img: GrayImage, range = 7): number {
  const pts = inkPoints(img);
  if (pts.n < 300) return 0;
  const small = shrinkToWidth(img, 600);
  const base = rowScore(pts, 0, small.height, small.width);
  let bestA = 0;
  let bestS = base;
  for (let a = -range; a <= range; a += 0.5) {
    const s = rowScore(pts, a, small.height, small.width);
    if (s > bestS) {
      bestS = s;
      bestA = a;
    }
  }
  const coarse = bestA;
  for (let a = coarse - 0.5; a <= coarse + 0.5; a += 0.125) {
    const s = rowScore(pts, a, small.height, small.width);
    if (s > bestS) {
      bestS = s;
      bestA = a;
    }
  }
  if (Math.abs(bestA) < 0.4 || bestS < base * 1.004) return 0;
  return bestA;
}

/** True when the text runs top-to-bottom (picture is on its side): column ink profile is much "peakier" than the row one. */
export function looksSideways(img: GrayImage): boolean {
  const small = shrinkToWidth(img, 600);
  const mask = binarize(small, 12);
  const { width: w, height: h } = small;
  const rows = new Float64Array(h);
  const cols = new Float64Array(w);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (mask[y * w + x]) {
        rows[y]++;
        cols[x]++;
      }
    }
  }
  // normalised sum of squares: lines of text give strong periodic peaks along the axis that crosses the lines
  const peak = (a: Float64Array) => {
    let s = 0;
    let t = 0;
    for (let i = 1; i < a.length; i++) {
      const d = a[i] - a[i - 1];
      s += d * d;
      t += a[i];
    }
    return t > 0 ? s / (t * t) * a.length : 0;
  };
  const r = peak(rows);
  const c = peak(cols);
  return c > r * 1.6 && c > 0;
}

/** Rotates by a multiple of 90° clockwise. */
export function rotate90(img: GrayImage, quarterTurns: number): GrayImage {
  const k = ((quarterTurns % 4) + 4) % 4;
  if (k === 0) return img;
  const { width: w, height: h, data } = img;
  if (k === 2) {
    const out = new Uint8Array(w * h);
    for (let i = 0; i < out.length; i++) out[i] = data[out.length - 1 - i];
    return { data: out, width: w, height: h };
  }
  const out = new Uint8Array(w * h);
  const nw = h;
  const nh = w;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const v = data[y * w + x];
      if (k === 1) out[x * nw + (h - 1 - y)] = v; // clockwise
      else out[(w - 1 - x) * nw + y] = v; // counter-clockwise
    }
  }
  return { data: out, width: nw, height: nh };
}

/** Rotates by a small angle around the centre (bilinear); the new corners are filled with paper colour. */
export function rotateGray(img: GrayImage, angleDeg: number): GrayImage {
  if (!angleDeg) return img;
  const { width: w, height: h, data } = img;
  const sorted = Array.from(data.length > 60000 ? data.filter((_, i) => i % 7 === 0) : data).sort((a, b) => a - b);
  const fill = sorted[Math.floor(sorted.length * 0.85)] ?? 255;
  const a = (angleDeg * Math.PI) / 180;
  const sin = Math.sin(a);
  const cos = Math.cos(a);
  const cx = (w - 1) / 2;
  const cy = (h - 1) / 2;
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      // inverse mapping: output (x, y) ← source rotated by +angle
      const dx = x - cx;
      const dy = y - cy;
      const sx = cx + dx * cos - dy * sin;
      const sy = cy + dx * sin + dy * cos;
      if (sx < 0 || sy < 0 || sx > w - 1 || sy > h - 1) {
        out[y * w + x] = fill;
        continue;
      }
      const x0 = Math.floor(sx);
      const y0 = Math.floor(sy);
      const x1 = Math.min(w - 1, x0 + 1);
      const y1 = Math.min(h - 1, y0 + 1);
      const fx = sx - x0;
      const fy = sy - y0;
      const v =
        data[y0 * w + x0] * (1 - fx) * (1 - fy) +
        data[y0 * w + x1] * fx * (1 - fy) +
        data[y1 * w + x0] * (1 - fx) * fy +
        data[y1 * w + x1] * fx * fy;
      out[y * w + x] = Math.round(v);
    }
  }
  return { data: out, width: w, height: h };
}

/**
 * Light-on-dark label bands (e.g. the black "مبلغ ... ریال" strip of POS slips) are turned into dark-on-light, so
 * the digit reader sees them like any other line. A dark picture as a whole (night mode) is left alone.
 */
export function invertDarkBands(img: GrayImage): GrayImage {
  const small = shrinkToWidth(img, 400);
  const { width: w, height: h } = small;
  const mask = new Uint8Array(w * h);
  let darkCount = 0;
  for (let i = 0; i < mask.length; i++) {
    if (small.data[i] < 85) {
      mask[i] = 1;
      darkCount++;
    }
  }
  if (!darkCount || darkCount > mask.length * 0.35) return img;
  const seen = new Uint8Array(w * h);
  const stack: number[] = [];
  const boxes: Array<{ x0: number; y0: number; x1: number; y1: number }> = [];
  for (let s = 0; s < mask.length; s++) {
    if (!mask[s] || seen[s]) continue;
    let area = 0;
    let x0 = w;
    let y0 = h;
    let x1 = 0;
    let y1 = 0;
    stack.push(s);
    seen[s] = 1;
    while (stack.length) {
      const p = stack.pop() as number;
      const x = p % w;
      const y = (p - x) / w;
      area++;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      if (x > 0 && mask[p - 1] && !seen[p - 1]) (seen[p - 1] = 1), stack.push(p - 1);
      if (x < w - 1 && mask[p + 1] && !seen[p + 1]) (seen[p + 1] = 1), stack.push(p + 1);
      if (y > 0 && mask[p - w] && !seen[p - w]) (seen[p - w] = 1), stack.push(p - w);
      if (y < h - 1 && mask[p + w] && !seen[p + w]) (seen[p + w] = 1), stack.push(p + w);
    }
    const bw = x1 - x0 + 1;
    const bh = y1 - y0 + 1;
    const fill = area / (bw * bh);
    if (bw >= w * 0.3 && bh >= 6 && bh <= h * 0.3 && bw >= bh * 2.2 && fill >= 0.5 && bw * bh < w * h * 0.5) {
      boxes.push({ x0, y0, x1: x1 + 1, y1: y1 + 1 });
    }
  }
  if (!boxes.length) return img;
  const out = new Uint8Array(img.data);
  const sx = img.width / w;
  const sy = img.height / h;
  for (const b of boxes) {
    const xa = Math.round(b.x0 * sx) + 2;
    const xb = Math.round(b.x1 * sx) - 2;
    const ya = Math.round(b.y0 * sy) + 2;
    const yb = Math.round(b.y1 * sy) - 2;
    for (let y = ya; y < yb; y++) for (let x = xa; x < xb; x++) out[y * img.width + x] = 255 - out[y * img.width + x];
  }
  return { data: out, width: img.width, height: img.height };
}

/** How well the digit reader makes sense of an image: sum of digits in confident runs of 4+ digits. */
export function readableDigitScore(img: GrayImage): number {
  const small = shrinkToWidth(img, 900);
  let score = 0;
  for (const line of readDigitLines(small)) {
    for (const t of line.tokens) {
      if (t.digitCount >= 4 && t.minConf >= 0.6) score += t.digitCount * t.minConf;
    }
  }
  return score;
}

/**
 * Quarter turns (clockwise) that make the text upright: 0 for ordinary photos; 1 or 3 when the slip was photographed
 * on its side. Only checked when the ink profile says the lines run vertically.
 */
export function chooseQuarterTurns(img: GrayImage): number {
  if (!looksSideways(img)) return 0;
  const options = [0, 1, 3];
  let best = 0;
  let bestScore = -1;
  for (const k of options) {
    const s = readableDigitScore(rotate90(img, k));
    // a sideways page must clearly win over leaving it as it is
    const eff = k === 0 ? s * 1.5 : s;
    if (eff > bestScore) {
      bestScore = eff;
      best = k;
    }
  }
  return best;
}
