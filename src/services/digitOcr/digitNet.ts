import { FEATURE_COUNT } from './glyphs';
import { DIGIT_NET } from './digitNetWeights';

/**
 * Glyph classes:
 *  0-9   Persian digits ۰-۹
 *  10-19 Latin digits 0-9
 *  20 ','  21 '/'  22 ':'  23 '-'
 *  24    anything else (letters, dots of letters, icons, noise)
 */
export const CLASS_COUNT = 25;
export const OTHER_CLASS = 24;

interface Layer {
  w: Float32Array; // inputs * outputs, row-major [in][out]
  b: Float32Array;
  inputs: number;
  outputs: number;
}

let layers: Layer[] | null = null;

function decodeBase64(b64: string): Uint8Array {
  const bin = typeof atob === 'function' ? atob(b64) : (globalThis as unknown as { Buffer: { from(s: string, e: string): { toString(e: string): string } } }).Buffer.from(b64, 'base64').toString('binary');
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function load(): Layer[] {
  if (layers) return layers;
  const raw = decodeBase64(DIGIT_NET.data);
  const i8 = new Int8Array(raw.buffer, raw.byteOffset, raw.length);
  let off = 0;
  const out: Layer[] = [];
  for (const spec of DIGIT_NET.layers) {
    const wLen = spec.inputs * spec.outputs;
    const w = new Float32Array(wLen);
    for (let i = 0; i < wLen; i++) w[i] = i8[off + i] * spec.wScale;
    off += wLen;
    const b = new Float32Array(spec.outputs);
    for (let i = 0; i < spec.outputs; i++) b[i] = i8[off + i] * spec.bScale;
    off += spec.outputs;
    out.push({ w, b, inputs: spec.inputs, outputs: spec.outputs });
  }
  layers = out;
  return out;
}

/** Softmax probabilities for one glyph feature vector. */
export function classifyGlyph(features: Float32Array): Float32Array {
  if (features.length !== FEATURE_COUNT) throw new Error('bad feature length');
  const ls = load();
  let x: Float32Array = features;
  for (let li = 0; li < ls.length; li++) {
    const L = ls[li];
    const y = new Float32Array(L.outputs);
    y.set(L.b);
    for (let i = 0; i < L.inputs; i++) {
      const v = x[i];
      if (v === 0) continue;
      const base = i * L.outputs;
      for (let o = 0; o < L.outputs; o++) y[o] += v * L.w[base + o];
    }
    if (li < ls.length - 1) {
      for (let o = 0; o < L.outputs; o++) if (y[o] < 0) y[o] = 0;
    }
    x = y;
  }
  let max = -Infinity;
  for (let i = 0; i < x.length; i++) if (x[i] > max) max = x[i];
  let sum = 0;
  const p = new Float32Array(x.length);
  for (let i = 0; i < x.length; i++) {
    p[i] = Math.exp(x[i] - max);
    sum += p[i];
  }
  for (let i = 0; i < p.length; i++) p[i] /= sum;
  return p;
}
