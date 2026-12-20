import type { CompressionResult } from './imageCompressor';

export interface DocPoint {
  x: number; // normalized 0..1
  y: number; // normalized 0..1
}

/** Ordered [topLeft, topRight, bottomRight, bottomLeft] in normalized 0..1 coordinates. */
export type DocQuad = [DocPoint, DocPoint, DocPoint, DocPoint];

export type DocumentFilter = 'magic' | 'bw' | 'gray' | 'original';

export function fullFrameQuad(): DocQuad {
  return [
    { x: 0, y: 0 },
    { x: 1, y: 0 },
    { x: 1, y: 1 },
    { x: 0, y: 1 },
  ];
}

export function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/** Orders 4 arbitrary corner points consistently as [topLeft, topRight, bottomRight, bottomLeft]. */
export function orderQuadPoints(points: DocPoint[]): DocQuad {
  if (points.length !== 4) return fullFrameQuad();
  const bySum = [...points].sort((a, b) => a.x + a.y - (b.x + b.y));
  const tl = bySum[0];
  const br = bySum[3];
  const rest = [bySum[1], bySum[2]].sort((a, b) => a.y - a.x - (b.y - b.x));
  // For TR, y - x is smallest (small y, large x). For BL, y - x is largest.
  const tr = rest[0];
  const bl = rest[1];
  return [
    { x: clamp01(tl.x), y: clamp01(tl.y) },
    { x: clamp01(tr.x), y: clamp01(tr.y) },
    { x: clamp01(br.x), y: clamp01(br.y) },
    { x: clamp01(bl.x), y: clamp01(bl.y) },
  ];
}

function quadArea(q: DocQuad): number {
  let sum = 0;
  for (let i = 0; i < 4; i++) {
    const a = q[i];
    const b = q[(i + 1) % 4];
    sum += a.x * b.y - b.x * a.y;
  }
  return Math.abs(sum) * 0.5;
}

function isConvexQuad(q: DocQuad): boolean {
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const a = q[i];
    const b = q[(i + 1) % 4];
    const c = q[(i + 2) % 4];
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (Math.abs(cross) < 1e-6) return false;
    const s = cross > 0 ? 1 : -1;
    if (sign === 0) sign = s;
    else if (sign !== s) return false;
  }
  return true;
}

function expandQuad(q: DocQuad, pad = 0.018): DocQuad {
  const cx = (q[0].x + q[1].x + q[2].x + q[3].x) * 0.25;
  const cy = (q[0].y + q[1].y + q[2].y + q[3].y) * 0.25;
  return q.map((p) => {
    const dx = p.x - cx;
    const dy = p.y - cy;
    const len = Math.hypot(dx, dy) || 1;
    return {
      x: clamp01(p.x + (dx / len) * pad),
      y: clamp01(p.y + (dy / len) * pad),
    };
  }) as DocQuad;
}

/** Checks if a quad is nearly identical to the whole image (e.g. a clean phone screenshot). */
export function isNearlyFullFrame(q: DocQuad): boolean {
  return quadArea(q) > 0.9;
}

function dist(a: DocPoint, b: DocPoint): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/**
 * Pure pixel-level automatic document corner detector (zero external libraries).
 * Detects bright, low-saturation paper receipts/invoices against desks, hands, or darker surfaces,
 * while leaving clean full-frame banking screenshots uncropped.
 */
export function detectDocumentCornersFromImageData(
  imageData: ImageData
): { quad: DocQuad; confidence: number } {
  const { width: w, height: h, data } = imageData;
  if (w < 20 || h < 20) return { quad: fullFrameQuad(), confidence: 0 };

  const total = w * h;
  const lum = new Float32Array(total);
  const sat = new Float32Array(total);

  let borderLumSum = 0;
  let borderSatSum = 0;
  let borderCount = 0;
  let borderLumSq = 0;
  const marginX = Math.max(2, Math.floor(w * 0.04));
  const marginY = Math.max(2, Math.floor(h * 0.04));

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      const p = idx * 4;
      const r = data[p];
      const g = data[p + 1];
      const b = data[p + 2];
      const mx = r > g ? (r > b ? r : b) : g > b ? g : b;
      const mn = r < g ? (r < b ? r : b) : g < b ? g : b;
      const l = 0.299 * r + 0.587 * g + 0.114 * b;
      const s = mx > 0 ? (mx - mn) / mx : 0;
      lum[idx] = l;
      sat[idx] = s;

      if (x < marginX || x >= w - marginX || y < marginY || y >= h - marginY) {
        borderLumSum += l;
        borderLumSq += l * l;
        borderSatSum += s;
        borderCount++;
      }
    }
  }

  const borderMean = borderLumSum / Math.max(1, borderCount);
  const borderVar = Math.max(0, borderLumSq / Math.max(1, borderCount) - borderMean * borderMean);
  const borderStd = Math.sqrt(borderVar);
  const borderSatMean = borderSatSum / Math.max(1, borderCount);

  // If the border is already bright and uniform (white mobile screenshot or flat scan), keep the full frame.
  if (borderMean > 205 && borderStd < 22 && borderSatMean < 0.12) {
    return { quad: fullFrameQuad(), confidence: 0.9 };
  }
  // Dark uniform banking screenshot (e.g. dark theme app receipt).
  if (borderMean < 45 && borderStd < 18 && borderSatMean < 0.25) {
    return { quad: fullFrameQuad(), confidence: 0.85 };
  }

  // Otsu-inspired paper mask: receipt paper is brighter & less saturated than background border.
  let lumMin = 255;
  let lumMax = 0;
  for (let i = 0; i < total; i++) {
    if (lum[i] < lumMin) lumMin = lum[i];
    if (lum[i] > lumMax) lumMax = lum[i];
  }
  const lumThreshold = Math.min(205, Math.max(borderMean + Math.max(18, borderStd * 0.6), lumMin + (lumMax - lumMin) * 0.52));

  const mask = new Uint8Array(total);
  for (let i = 0; i < total; i++) {
    const brightEnough = lum[i] >= lumThreshold;
    const neutralEnough = sat[i] <= Math.max(0.28, borderSatMean + 0.08);
    if (brightEnough && neutralEnough) mask[i] = 1;
  }

  // Simple 1-pass erosion + dilation cleanup to drop isolated bright desk specks
  const cleaned = new Uint8Array(total);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      if (!mask[i]) continue;
      const n =
        mask[i - 1] +
        mask[i + 1] +
        mask[i - w] +
        mask[i + w] +
        mask[i - w - 1] +
        mask[i - w + 1] +
        mask[i + w - 1] +
        mask[i + w + 1];
      if (n >= 5) cleaned[i] = 1;
    }
  }

  // Find largest 4-connected component (the actual receipt sheet)
  const visited = new Uint8Array(total);
  let bestCount = 0;
  let bestComp: number[] = [];
  const queue = new Int32Array(total);

  for (let i = 0; i < total; i++) {
    if (!cleaned[i] || visited[i]) continue;
    let qHead = 0;
    let qTail = 0;
    queue[qTail++] = i;
    visited[i] = 1;
    const comp: number[] = [];
    while (qHead < qTail) {
      const cur = queue[qHead++];
      comp.push(cur);
      const x = cur % w;
      const y = (cur - x) / w;
      if (x > 0 && cleaned[cur - 1] && !visited[cur - 1]) {
        visited[cur - 1] = 1;
        queue[qTail++] = cur - 1;
      }
      if (x < w - 1 && cleaned[cur + 1] && !visited[cur + 1]) {
        visited[cur + 1] = 1;
        queue[qTail++] = cur + 1;
      }
      if (y > 0 && cleaned[cur - w] && !visited[cur - w]) {
        visited[cur - w] = 1;
        queue[qTail++] = cur - w;
      }
      if (y < h - 1 && cleaned[cur + w] && !visited[cur + w]) {
        visited[cur + w] = 1;
        queue[qTail++] = cur + w;
      }
    }
    if (comp.length > bestCount) {
      bestCount = comp.length;
      bestComp = comp;
    }
  }

  const coverage = bestCount / total;
  if (coverage < 0.14 || coverage > 0.94 || bestComp.length < 40) {
    return { quad: fullFrameQuad(), confidence: 0.2 };
  }

  // Extract extreme 4 corners from the largest paper component using diagonal projections
  let tlIdx = bestComp[0], brIdx = bestComp[0], trIdx = bestComp[0], blIdx = bestComp[0];
  let minSum = Infinity, maxSum = -Infinity, minDiff = Infinity, maxDiff = -Infinity;

  for (let k = 0; k < bestComp.length; k++) {
    const idx = bestComp[k];
    const x = idx % w;
    const y = (idx - x) / w;
    const sum = x + y;
    const diff = x - y;
    if (sum < minSum) { minSum = sum; tlIdx = idx; }
    if (sum > maxSum) { maxSum = sum; brIdx = idx; }
    if (diff > maxDiff) { maxDiff = diff; trIdx = idx; }
    if (diff < minDiff) { minDiff = diff; blIdx = idx; }
  }

  const pt = (idx: number): DocPoint => {
    const x = idx % w;
    const y = (idx - x) / w;
    return { x: x / (w - 1), y: y / (h - 1) };
  };

  let quad = orderQuadPoints([pt(tlIdx), pt(trIdx), pt(brIdx), pt(blIdx)]);
  if (!isConvexQuad(quad)) {
    return { quad: fullFrameQuad(), confidence: 0.2 };
  }

  const area = quadArea(quad);
  if (area < 0.16 || area > 0.94) {
    return { quad: fullFrameQuad(), confidence: 0.25 };
  }

  // Reject wildly skewed triangles/slivers
  const topW = dist(quad[0], quad[1]);
  const botW = dist(quad[3], quad[2]);
  const leftH = dist(quad[0], quad[3]);
  const rightH = dist(quad[1], quad[2]);
  if (Math.min(topW, botW, leftH, rightH) < 0.15) {
    return { quad: fullFrameQuad(), confidence: 0.2 };
  }

  quad = expandQuad(quad, 0.018);
  const fillRatio = coverage / Math.max(0.01, area);
  const confidence = Math.min(0.95, Math.max(0.45, fillRatio));
  return { quad, confidence };
}

/** Detects document corners from an HTMLImageElement or HTMLCanvasElement quickly on a small buffer. */
export function detectDocumentCorners(
  source: HTMLImageElement | HTMLCanvasElement
): { quad: DocQuad; confidence: number } {
  const srcW = source instanceof HTMLImageElement ? source.naturalWidth || source.width : source.width;
  const srcH = source instanceof HTMLImageElement ? source.naturalHeight || source.height : source.height;
  if (!srcW || !srcH) return { quad: fullFrameQuad(), confidence: 0 };

  const targetMax = 220;
  const scale = Math.min(1, targetMax / Math.max(srcW, srcH));
  const w = Math.max(16, Math.round(srcW * scale));
  const h = Math.max(16, Math.round(srcH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return { quad: fullFrameQuad(), confidence: 0 };
  ctx.drawImage(source, 0, 0, w, h);
  return detectDocumentCornersFromImageData(ctx.getImageData(0, 0, w, h));
}

/** Solves an 8x8 linear system using Gaussian elimination with partial pivoting. */
function solveLinear8(A: number[][], b: number[]): number[] | null {
  const n = 8;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(M[r][col]) > Math.abs(M[pivot][col])) pivot = r;
    }
    if (Math.abs(M[pivot][col]) < 1e-10) return null;
    if (pivot !== col) {
      const tmp = M[col];
      M[col] = M[pivot];
      M[pivot] = tmp;
    }
    const div = M[col][col];
    for (let j = col; j <= n; j++) M[col][j] /= div;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = M[r][col];
      for (let j = col; j <= n; j++) M[r][j] -= factor * M[col][j];
    }
  }
  return M.map((row) => row[n]);
}

/**
 * Computes the inverse homography mapping destination rectangle (0..dstW, 0..dstH)
 * back onto source pixel coordinates defined by `quad`.
 */
function computeInverseHomography(
  srcPx: [DocPoint, DocPoint, DocPoint, DocPoint],
  dstW: number,
  dstH: number
): number[] | null {
  const dst: [DocPoint, DocPoint, DocPoint, DocPoint] = [
    { x: 0, y: 0 },
    { x: dstW - 1, y: 0 },
    { x: dstW - 1, y: dstH - 1 },
    { x: 0, y: dstH - 1 },
  ];
  const A: number[][] = [];
  const b: number[] = [];
  for (let i = 0; i < 4; i++) {
    const u = dst[i].x;
    const v = dst[i].y;
    const x = srcPx[i].x;
    const y = srcPx[i].y;
    A.push([u, v, 1, 0, 0, 0, -u * x, -v * x]);
    b.push(x);
    A.push([0, 0, 0, u, v, 1, -u * y, -v * y]);
    b.push(y);
  }
  return solveLinear8(A, b);
}

/**
 * Perspective-warps a skewed receipt photo into a flat upright rectangle (just like CamScanner).
 * Preserves aspect ratio from the detected quad edges and caps the longest side at `maxDimension`.
 */
export function warpDocumentPerspective(
  source: HTMLImageElement | HTMLCanvasElement,
  quad: DocQuad,
  maxDimension = 1080
): HTMLCanvasElement {
  const srcW = source instanceof HTMLImageElement ? source.naturalWidth || source.width : source.width;
  const srcH = source instanceof HTMLImageElement ? source.naturalHeight || source.height : source.height;

  const p: [DocPoint, DocPoint, DocPoint, DocPoint] = quad.map((pt) => ({
    x: clamp01(pt.x) * (srcW - 1),
    y: clamp01(pt.y) * (srcH - 1),
  })) as [DocPoint, DocPoint, DocPoint, DocPoint];

  // Fast path: full-frame photo needs simple high-quality resize only.
  const fullDist =
    Math.hypot(quad[0].x, quad[0].y) +
    Math.hypot(quad[1].x - 1, quad[1].y) +
    Math.hypot(quad[2].x - 1, quad[2].y - 1) +
    Math.hypot(quad[3].x, quad[3].y - 1);

  const estW = Math.max(dist(p[0], p[1]), dist(p[3], p[2]));
  const estH = Math.max(dist(p[0], p[3]), dist(p[1], p[2]));
  const scale = Math.min(1, maxDimension / Math.max(estW, estH, 1));
  const dstW = Math.max(32, Math.round(estW * scale));
  const dstH = Math.max(32, Math.round(estH * scale));

  const outCanvas = document.createElement('canvas');
  outCanvas.width = dstW;
  outCanvas.height = dstH;
  const outCtx = outCanvas.getContext('2d', { willReadFrequently: true });
  if (!outCtx) return outCanvas;

  if (fullDist < 0.025) {
    outCtx.fillStyle = '#ffffff';
    outCtx.fillRect(0, 0, dstW, dstH);
    outCtx.imageSmoothingEnabled = true;
    outCtx.imageSmoothingQuality = 'high';
    outCtx.drawImage(source, 0, 0, dstW, dstH);
    return outCanvas;
  }

  // Read source pixels at a bounded working resolution for fast warping.
  const workMax = 1400;
  const workScale = Math.min(1, workMax / Math.max(srcW, srcH));
  const wW = Math.max(16, Math.round(srcW * workScale));
  const wH = Math.max(16, Math.round(srcH * workScale));
  const srcCanvas = document.createElement('canvas');
  srcCanvas.width = wW;
  srcCanvas.height = wH;
  const srcCtx = srcCanvas.getContext('2d', { willReadFrequently: true });
  if (!srcCtx) return outCanvas;
  srcCtx.drawImage(source, 0, 0, wW, wH);
  const srcData = srcCtx.getImageData(0, 0, wW, wH).data;

  const pWork: [DocPoint, DocPoint, DocPoint, DocPoint] = quad.map((pt) => ({
    x: clamp01(pt.x) * (wW - 1),
    y: clamp01(pt.y) * (wH - 1),
  })) as [DocPoint, DocPoint, DocPoint, DocPoint];

  const H = computeInverseHomography(pWork, dstW, dstH);
  if (!H) {
    outCtx.drawImage(srcCanvas, 0, 0, dstW, dstH);
    return outCanvas;
  }

  const outImg = outCtx.createImageData(dstW, dstH);
  const out = outImg.data;
  const [h0, h1, h2, h3, h4, h5, h6, h7] = H;
  const maxX = wW - 1.001;
  const maxY = wH - 1.001;

  for (let v = 0; v < dstH; v++) {
    const rowOff = v * dstW * 4;
    for (let u = 0; u < dstW; u++) {
      const denom = h6 * u + h7 * v + 1;
      const sx = (h0 * u + h1 * v + h2) / denom;
      const sy = (h3 * u + h4 * v + h5) / denom;
      const oi = rowOff + u * 4;

      if (sx < 0 || sy < 0 || sx >= maxX || sy >= maxY) {
        out[oi] = 255;
        out[oi + 1] = 255;
        out[oi + 2] = 255;
        out[oi + 3] = 255;
        continue;
      }

      const x0 = sx | 0;
      const y0 = sy | 0;
      const fx = sx - x0;
      const fy = sy - y0;
      const i00 = (y0 * wW + x0) * 4;
      const i10 = i00 + 4;
      const i01 = i00 + wW * 4;
      const i11 = i01 + 4;
      const w00 = (1 - fx) * (1 - fy);
      const w10 = fx * (1 - fy);
      const w01 = (1 - fx) * fy;
      const w11 = fx * fy;

      out[oi] = srcData[i00] * w00 + srcData[i10] * w10 + srcData[i01] * w01 + srcData[i11] * w11;
      out[oi + 1] = srcData[i00 + 1] * w00 + srcData[i10 + 1] * w10 + srcData[i01 + 1] * w01 + srcData[i11 + 1] * w11;
      out[oi + 2] = srcData[i00 + 2] * w00 + srcData[i10 + 2] * w10 + srcData[i01 + 2] * w01 + srcData[i11 + 2] * w11;
      out[oi + 3] = 255;
    }
  }

  outCtx.putImageData(outImg, 0, 0);
  return outCanvas;
}

/** Rotates a canvas 90 degrees clockwise. */
export function rotateCanvas90CW(src: HTMLCanvasElement): HTMLCanvasElement {
  const out = document.createElement('canvas');
  out.width = src.height;
  out.height = src.width;
  const ctx = out.getContext('2d');
  if (!ctx) return src;
  ctx.translate(out.width, 0);
  ctx.rotate(Math.PI / 2);
  ctx.drawImage(src, 0, 0);
  return out;
}

/**
 * Estimates local paper illumination using an O(N) integral image (fast shadow/lighting map).
 * Used to remove desk shadows, warm yellow lamp casts, and uneven thermal receipt lighting.
 */
function computeLocalBackground(gray: Uint8Array, w: number, h: number, radius: number): Float32Array {
  const stride = w + 1;
  const integral = new Float64Array(stride * (h + 1));
  for (let y = 0; y < h; y++) {
    let rowSum = 0;
    const rowOff = y * w;
    const iRow = (y + 1) * stride;
    const prevRow = y * stride;
    for (let x = 0; x < w; x++) {
      rowSum += gray[rowOff + x];
      integral[iRow + x + 1] = integral[prevRow + x + 1] + rowSum;
    }
  }

  const bg = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - radius);
    const y1 = Math.min(h - 1, y + radius);
    const r0 = y0 * stride;
    const r1 = (y1 + 1) * stride;
    const rowOff = y * w;
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - radius);
      const x1 = Math.min(w - 1, x + radius);
      const area = (x1 - x0 + 1) * (y1 - y0 + 1);
      const sum = integral[r1 + x1 + 1] - integral[r0 + x1 + 1] - integral[r1 + x0] + integral[r0 + x0];
      bg[rowOff + x] = sum / area;
    }
  }
  return bg;
}

/**
 * Applies CamScanner-style document enhancement filters to a warped canvas.
 * Returns a fresh canvas (leaving `sourceCanvas` untouched for instant filter switching).
 */
export function applyDocumentFilter(
  sourceCanvas: HTMLCanvasElement,
  filter: DocumentFilter
): HTMLCanvasElement {
  const w = sourceCanvas.width;
  const h = sourceCanvas.height;
  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  const ctx = out.getContext('2d', { willReadFrequently: true });
  if (!ctx) return sourceCanvas;
  ctx.drawImage(sourceCanvas, 0, 0);

  if (filter === 'original') return out;

  const imgData = ctx.getImageData(0, 0, w, h);
  const data = imgData.data;
  const total = w * h;
  const gray = new Uint8Array(total);
  let sumLum = 0;

  for (let i = 0, p = 0; i < total; i++, p += 4) {
    const g = (data[p] * 77 + data[p + 1] * 150 + data[p + 2] * 29) >> 8;
    gray[i] = g;
    sumLum += g;
  }

  const meanLum = sumLum / Math.max(1, total);
  const isDarkThemeScreenshot = meanLum < 95;

  // Radius ~ 5% of shorter side for smooth shadow removal without erasing wide headers.
  const radius = Math.max(14, Math.min(48, Math.round(Math.min(w, h) * 0.055)));

  if (isDarkThemeScreenshot && filter !== 'bw') {
    // Preserve crisp legibility on dark banking app screenshots (no washed-out background division).
    if (filter === 'gray') {
      for (let i = 0, p = 0; i < total; i++, p += 4) {
        const v = gray[i];
        data[p] = v;
        data[p + 1] = v;
        data[p + 2] = v;
        data[p + 3] = 255;
      }
      ctx.putImageData(imgData, 0, 0);
    }
    return out;
  }

  const bg = computeLocalBackground(gray, w, h, radius);

  if (filter === 'magic') {
    // CamScanner "Magic Color": remove shadows & tint, whiten paper, deepen ink & preserve stamps.
    for (let i = 0, p = 0; i < total; i++, p += 4) {
      const localBg = Math.max(45, bg[i]);
      const ratio = 248 / localBg;
      // Blend toward pure white background for pixels close to local paper brightness
      let r = data[p] * ratio;
      let g = data[p + 1] * ratio;
      let b = data[p + 2] * ratio;
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;

      // Boost contrast cleanly: push near-white paper to 255, deepen dark ink/text.
      if (lum > 205) {
        const t = Math.min(1, (lum - 205) / 38);
        r = r + (255 - r) * t;
        g = g + (255 - g) * t;
        b = b + (255 - b) * t;
      } else {
        const gain = lum < 130 ? 0.78 : 0.92;
        r *= gain;
        g *= gain;
        b *= gain;
      }

      data[p] = r < 0 ? 0 : r > 255 ? 255 : r;
      data[p + 1] = g < 0 ? 0 : g > 255 ? 255 : g;
      data[p + 2] = b < 0 ? 0 : b > 255 ? 255 : b;
      data[p + 3] = 255;
    }
  } else if (filter === 'gray') {
    for (let i = 0, p = 0; i < total; i++, p += 4) {
      const localBg = Math.max(45, bg[i]);
      let v = (gray[i] / localBg) * 245;
      // S-curve contrast stretch for sharp readable receipt digits
      v = (v - 128) * 1.35 + 145;
      if (v > 228) v = 255;
      else if (v < 28) v = 0;
      const c = v < 0 ? 0 : v > 255 ? 255 : v | 0;
      data[p] = c;
      data[p + 1] = c;
      data[p + 2] = c;
      data[p + 3] = 255;
    }
  } else {
    // 'bw': crisp adaptive black-on-white (tiny file size, ideal for archival & OCR!)
    for (let i = 0, p = 0; i < total; i++, p += 4) {
      const g = isDarkThemeScreenshot ? 255 - gray[i] : gray[i];
      const localBg = isDarkThemeScreenshot ? Math.max(45, 255 - bg[i]) : Math.max(45, bg[i]);
      const ratio = g / localBg;
      // Soft knee around threshold prevents jagged letter breaks on thin Persian strokes.
      let v: number;
      if (ratio >= 0.89) v = 255;
      else if (ratio <= 0.72) v = 0;
      else v = ((ratio - 0.72) / 0.17) * 255;
      const c = v | 0;
      data[p] = c;
      data[p + 1] = c;
      data[p + 2] = c;
      data[p + 3] = 255;
    }
  }

  ctx.putImageData(imgData, 0, 0);
  return out;
}

/** Accurate byte length of a base64 data URL. */
export function estimateDataUrlBytes(dataUrl: string): number {
  const comma = dataUrl.indexOf(',');
  if (comma === -1) return dataUrl.length;
  const b64 = dataUrl.slice(comma + 1);
  const padding = b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0;
  return Math.max(1, Math.floor((b64.length * 3) / 4) - padding);
}

function resizeCanvas(src: HTMLCanvasElement, maxSide: number): HTMLCanvasElement {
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
 * Aggressively compresses an enhanced document canvas to the smallest readable JPEG
 * (typically 18–45 KB for B&W, 35–75 KB for Magic/Gray).
 */
export function compressDocumentCanvas(
  canvas: HTMLCanvasElement,
  filter: DocumentFilter,
  originalSizeBytes: number
): CompressionResult {
  const presets: Record<DocumentFilter, { targetKB: number; qualities: number[]; sizes: number[] }> = {
    bw: { targetKB: 42, qualities: [0.62, 0.50, 0.40, 0.34], sizes: [1080, 960, 840] },
    gray: { targetKB: 58, qualities: [0.66, 0.54, 0.44, 0.38], sizes: [1080, 960, 840] },
    magic: { targetKB: 72, qualities: [0.68, 0.56, 0.46, 0.40], sizes: [1080, 960, 840] },
    original: { targetKB: 90, qualities: [0.72, 0.60, 0.50, 0.42], sizes: [1120, 980, 860] },
  };

  const preset = presets[filter];
  let bestUrl = '';
  let bestBytes = Infinity;
  let bestW = canvas.width;
  let bestH = canvas.height;

  for (const maxSide of preset.sizes) {
    const sized = resizeCanvas(canvas, maxSide);
    for (const q of preset.qualities) {
      const url = sized.toDataURL('image/jpeg', q);
      const bytes = estimateDataUrlBytes(url);
      if (bytes < bestBytes) {
        bestUrl = url;
        bestBytes = bytes;
        bestW = sized.width;
        bestH = sized.height;
      }
      if (bytes / 1024 <= preset.targetKB) {
        const originalSizeKB = Math.max(1, Math.round(originalSizeBytes / 1024));
        const compressedSizeKB = Math.max(1, Math.round(bytes / 1024));
        const savingsPercent =
          originalSizeKB > 0
            ? Math.max(0, Math.round(((originalSizeKB - compressedSizeKB) / originalSizeKB) * 100))
            : 0;
        return {
          dataUrl: url,
          originalSizeKB,
          compressedSizeKB,
          savingsPercent,
          width: sized.width,
          height: sized.height,
        };
      }
    }
  }

  const originalSizeKB = Math.max(1, Math.round(originalSizeBytes / 1024));
  const compressedSizeKB = Math.max(1, Math.round(bestBytes / 1024));
  const savingsPercent =
    originalSizeKB > 0
      ? Math.max(0, Math.round(((originalSizeKB - compressedSizeKB) / originalSizeKB) * 100))
      : 0;
  return {
    dataUrl: bestUrl,
    originalSizeKB,
    compressedSizeKB,
    savingsPercent,
    width: bestW,
    height: bestH,
  };
}

export async function loadImageFromFile(file: File): Promise<HTMLImageElement> {
  if (!file.type.startsWith('image/')) {
    throw new Error('فایل انتخاب شده تصویر معتبر نیست.');
  }
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('خطا در خواندن تصویر'));
      el.src = objectUrl;
    });
    return img;
  } finally {
    // Keep decoding safe: after load, draw immediately to canvas before revoking in caller.
    setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
  }
}

export function imageToWorkingCanvas(source: HTMLImageElement, maxSide = 1440): HTMLCanvasElement {
  const srcW = source.naturalWidth || source.width;
  const srcH = source.naturalHeight || source.height;
  const scale = Math.min(1, maxSide / Math.max(srcW, srcH, 1));
  const w = Math.max(1, Math.round(srcW * scale));
  const h = Math.max(1, Math.round(srcH * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(source, 0, 0, w, h);
  }
  return canvas;
}
