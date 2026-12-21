/**
 * Glyph extraction for the on-device digit reader.
 * Pure functions on a grayscale bitmap (no DOM), so the same code runs in the app and in the training pipeline.
 */

export interface GrayImage {
  data: Uint8Array | Uint8ClampedArray;
  width: number;
  height: number;
}

export interface Glyph {
  x0: number;
  y0: number;
  x1: number; // exclusive
  y1: number; // exclusive
  area: number;
  line: number;
  /** 16x16 normalized ink mask + 4 geometry features, ready for the classifier. */
  features: Float32Array;
  /** Typical glyph height around this glyph (used to judge merged / split glyphs). */
  refHeight: number;
  /** Cuts a glyph that is really k touching glyphs into k pieces (cut at the thinnest columns). */
  split: (k: number) => Glyph[];
}

export interface GlyphLine {
  index: number;
  top: number;
  bottom: number;
  height: number; // reference glyph height H
  baseline: number;
  glyphs: Glyph[]; // sorted left → right
}

export const GLYPH_SIZE = 16;
export const FEATURE_COUNT = GLYPH_SIZE * GLYPH_SIZE + 4;
const BOX = 12;

/** Dark-ink mask: pixel noticeably darker than its local neighbourhood. */
export function binarize(img: GrayImage, offset = 12): Uint8Array {
  const { width: w, height: h } = img;
  const src = img.data;

  const iw = w + 1;
  const integral = new Float64Array(iw * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) {
      row += src[y * w + x];
      integral[(y + 1) * iw + (x + 1)] = integral[y * iw + (x + 1)] + row;
    }
  }
  const r = 48;
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const ya = Math.max(0, y - r);
    const yb = Math.min(h, y + r + 1);
    for (let x = 0; x < w; x++) {
      const xa = Math.max(0, x - r);
      const xb = Math.min(w, x + r + 1);
      const area = (xb - xa) * (yb - ya);
      const s = integral[yb * iw + xb] - integral[ya * iw + xb] - integral[yb * iw + xa] + integral[ya * iw + xa];
      const mean = s / area;
      const v = src[y * w + x];
      // dark regions (night-mode cards) carry light ink, everything else dark ink
      if (mean < 105 ? v > mean + offset + 8 && v > 70 : v < mean - offset && v < 225) out[y * w + x] = 1;
    }
  }
  return out;
}

/** 3x3 dilation: joins dotted (thermal printer) strokes and hairline breaks. */
function dilate(mask: Uint8Array, w: number, h: number): Uint8Array {
  const tmp = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (mask[y * w + x] || (x > 0 && mask[y * w + x - 1]) || (x < w - 1 && mask[y * w + x + 1])) tmp[y * w + x] = 1;
    }
  }
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (tmp[y * w + x] || (y > 0 && tmp[(y - 1) * w + x]) || (y < h - 1 && tmp[(y + 1) * w + x])) out[y * w + x] = 1;
    }
  }
  return out;
}

/** Morphological closing with a (2r+1) square: joins the separate dots of dot-matrix / thermal print into strokes. */
export function closeMask(mask: Uint8Array, w: number, h: number, r: number): Uint8Array {
  if (r <= 0) return mask;
  const pass = (src: Uint8Array, horizontal: boolean, wantOne: boolean): Uint8Array => {
    const out = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let hit = wantOne ? 0 : 1;
        for (let d = -r; d <= r; d++) {
          const xx = horizontal ? x + d : x;
          const yy = horizontal ? y : y + d;
          const v = xx < 0 || yy < 0 || xx >= w || yy >= h ? 0 : src[yy * w + xx];
          if (wantOne) {
            if (v) {
              hit = 1;
              break;
            }
          } else if (!v) {
            hit = 0;
            break;
          }
        }
        out[y * w + x] = hit;
      }
    }
    return out;
  };
  const dil = pass(pass(mask, true, true), false, true);
  return pass(pass(dil, true, false), false, false);
}

interface Comp {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  area: number;
}

/** 8-connected component labelling (two-pass union-find). */
function labelComponents(mask: Uint8Array, w: number, h: number): { labels: Int32Array; comps: Comp[] } {
  const labels = new Int32Array(w * h);
  const parent: number[] = [0];
  const find = (a: number): number => {
    while (parent[a] !== a) {
      parent[a] = parent[parent[a]];
      a = parent[a];
    }
    return a;
  };
  let next = 1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (!mask[i]) continue;
      const neigh: number[] = [];
      if (x > 0 && labels[i - 1]) neigh.push(labels[i - 1]);
      if (y > 0) {
        if (labels[i - w]) neigh.push(labels[i - w]);
        if (x > 0 && labels[i - w - 1]) neigh.push(labels[i - w - 1]);
        if (x < w - 1 && labels[i - w + 1]) neigh.push(labels[i - w + 1]);
      }
      if (!neigh.length) {
        parent.push(next);
        labels[i] = next++;
      } else {
        let m = neigh[0];
        for (const k of neigh) if (k < m) m = k;
        labels[i] = m;
        for (const k of neigh) {
          const a = find(k);
          const b = find(m);
          if (a !== b) parent[Math.max(a, b)] = Math.min(a, b);
        }
      }
    }
  }
  const remap = new Int32Array(next);
  const comps: Comp[] = [];
  for (let i = 0; i < labels.length; i++) {
    const l = labels[i];
    if (!l) continue;
    const root = find(l);
    let id = remap[root];
    if (!id) {
      comps.push({ x0: w, y0: h, x1: 0, y1: 0, area: 0 });
      id = comps.length;
      remap[root] = id;
    }
    labels[i] = id;
    const c = comps[id - 1];
    const x = i % w;
    const y = (i - x) / w;
    if (x < c.x0) c.x0 = x;
    if (y < c.y0) c.y0 = y;
    if (x + 1 > c.x1) c.x1 = x + 1;
    if (y + 1 > c.y1) c.y1 = y + 1;
    c.area++;
  }
  return { labels, comps };
}

function median(values: number[]): number {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

function glyphPixels(labels: Int32Array, w: number, id: number, c: Comp): Float32Array {
  const bw = c.x1 - c.x0;
  const bh = c.y1 - c.y0;
  const scale = Math.min(BOX / bw, BOX / bh);
  const tw = Math.max(1, Math.min(BOX, Math.round(bw * scale)));
  const th = Math.max(1, Math.min(BOX, Math.round(bh * scale)));
  const acc = new Float32Array(tw * th);
  const cnt = new Float32Array(tw * th);
  for (let y = 0; y < bh; y++) {
    const ty = Math.min(th - 1, Math.floor((y * th) / bh));
    for (let x = 0; x < bw; x++) {
      const tx = Math.min(tw - 1, Math.floor((x * tw) / bw));
      cnt[ty * tw + tx]++;
      if (labels[(c.y0 + y) * w + c.x0 + x] === id) acc[ty * tw + tx]++;
    }
  }
  const out = new Float32Array(GLYPH_SIZE * GLYPH_SIZE);
  const ox = (GLYPH_SIZE - tw) >> 1;
  const oy = (GLYPH_SIZE - th) >> 1;
  for (let y = 0; y < th; y++) {
    for (let x = 0; x < tw; x++) {
      const k = y * tw + x;
      out[(oy + y) * GLYPH_SIZE + ox + x] = cnt[k] ? Math.min(1, (acc[k] / cnt[k]) * 1.4) : 0;
    }
  }
  return out;
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** Finds text lines and the glyph-like components inside them. */
export function extractGlyphLines(img: GrayImage, opts: { inkOffset?: number; close?: number } = {}): GlyphLine[] {
  const { width: w, height: h } = img;
  const mask = closeMask(binarize(img, opts.inkOffset ?? 12), w, h, opts.close ?? 0);
  const { labels, comps } = labelComponents(mask, w, h);

  const usable: number[] = [];
  for (let i = 0; i < comps.length; i++) {
    const c = comps[i];
    const cw = c.x1 - c.x0;
    const ch = c.y1 - c.y0;
    if (c.area < 5) continue;
    if (ch < 4 && cw < 4) continue;
    if (ch > Math.max(h * 0.12, 110) || cw > Math.max(w * 0.7, 300)) continue; // frames, photos, big logos
    if (ch <= 3 && cw > 40) continue; // rules
    if (cw > ch * 8) continue;
    usable.push(i);
  }

  // line bands from the vertical extent histogram
  const hist = new Int32Array(h + 1);
  for (const i of usable) {
    const c = comps[i];
    if (c.y1 - c.y0 < 6 && c.area < 12) continue;
    for (let y = c.y0; y < c.y1; y++) hist[y]++;
  }
  const bands: Array<[number, number]> = [];
  let start = -1;
  let gap = 0;
  for (let y = 0; y <= h; y++) {
    if (hist[y] > 0) {
      if (start < 0) start = y;
      gap = 0;
    } else if (start >= 0) {
      gap++;
      if (gap > 2) {
        bands.push([start, y - gap + 1]);
        start = -1;
        gap = 0;
      }
    }
  }
  if (start >= 0) bands.push([start, h]);

  const lines: GlyphLine[] = [];
  for (const [top, bottom] of bands) {
    const members = usable.filter((i) => {
      const cy = (comps[i].y0 + comps[i].y1) / 2;
      return cy >= top && cy < bottom;
    });
    if (members.length < 1) continue;
    const heights = members.map((i) => comps[i].y1 - comps[i].y0).sort((a, b) => a - b);
    const p90 = heights[Math.min(heights.length - 1, Math.floor(heights.length * 0.9))];
    const tall = members.filter((i) => comps[i].y1 - comps[i].y0 >= p90 * 0.5);
    const H = Math.max(6, median(tall.map((i) => comps[i].y1 - comps[i].y0)));
    const baseline = median(tall.filter((i) => comps[i].y1 - comps[i].y0 >= H * 0.7).map((i) => comps[i].y1)) || bottom;
    const sorted = [...members].sort((p, q) => comps[p].x0 - comps[q].x0);
    const glyphs: Glyph[] = sorted.map((i, k) => {
      // Reference size from the glyph's own neighbourhood, so a word of a different size in the same band
      // does not distort the digits next to it.
      const win = sorted.slice(Math.max(0, k - 3), Math.min(sorted.length, k + 4));
      const hs = win.map((j) => comps[j].y1 - comps[j].y0);
      const maxH = Math.max(...hs);
      const tallWin = win.filter((j) => comps[j].y1 - comps[j].y0 >= maxH * 0.5);
      const lh = Math.max(6, median(tallWin.map((j) => comps[j].y1 - comps[j].y0)));
      const lb = median(tallWin.filter((j) => comps[j].y1 - comps[j].y0 >= lh * 0.7).map((j) => comps[j].y1)) || baseline;
      const lmid = lb - lh / 2;
      const build = (id: number, bx0: number, by0: number, bx1: number, by1: number, area: number): Glyph => {
        const box: Comp = { x0: bx0, y0: by0, x1: bx1, y1: by1, area };
        const f = new Float32Array(FEATURE_COUNT);
        f.set(glyphPixels(labels, w, id, box));
        const bw = bx1 - bx0;
        const bh = by1 - by0;
        const o = GLYPH_SIZE * GLYPH_SIZE;
        f[o] = clamp(bw / lh, 0, 3) / 1.5 - 0.5;
        f[o + 1] = clamp(bh / lh, 0, 3) / 1.5 - 0.5;
        f[o + 2] = clamp(((by0 + by1) / 2 - lmid) / lh, -2, 2);
        f[o + 3] = clamp((by1 - lb) / lh, -2, 2);
        return {
          x0: bx0,
          y0: by0,
          x1: bx1,
          y1: by1,
          area,
          line: lines.length,
          features: f,
          refHeight: lh,
          split: (n: number) => {
            if (n < 2) return [];
            // column ink profile of this component only
            const cols = new Int32Array(bw);
            for (let y = by0; y < by1; y++) for (let x = bx0; x < bx1; x++) if (labels[y * w + x] === id) cols[x - bx0]++;
            const cuts: number[] = [0];
            for (let q = 1; q < n; q++) {
              const centre = Math.round((q * bw) / n);
              const span = Math.max(2, Math.round(bw / n / 3));
              let best = centre;
              let bestV = Infinity;
              for (let x = Math.max(cuts[cuts.length - 1] + 2, centre - span); x <= Math.min(bw - 2, centre + span); x++) {
                if (cols[x] < bestV) {
                  bestV = cols[x];
                  best = x;
                }
              }
              cuts.push(best);
            }
            cuts.push(bw);
            const parts: Glyph[] = [];
            for (let q = 0; q < n; q++) {
              const ax = bx0 + cuts[q];
              const bx = bx0 + cuts[q + 1];
              let ty0 = by1;
              let ty1 = by0;
              let ar = 0;
              for (let y = by0; y < by1; y++) {
                for (let x = ax; x < bx; x++) {
                  if (labels[y * w + x] === id) {
                    ar++;
                    if (y < ty0) ty0 = y;
                    if (y + 1 > ty1) ty1 = y + 1;
                  }
                }
              }
              if (ar < 5 || bx - ax < 3) continue;
              parts.push(build(id, ax, ty0, bx, ty1, ar));
            }
            return parts;
          },
        };
      };
      return build(i + 1, comps[i].x0, comps[i].y0, comps[i].x1, comps[i].y1, comps[i].area);
    });
    lines.push({ index: lines.length, top, bottom, height: H, baseline, glyphs });
  }
  return lines;
}
