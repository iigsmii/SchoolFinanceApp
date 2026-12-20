import { extractGlyphLines, type GrayImage, type Glyph } from './glyphs';
import { classifyGlyph, OTHER_CLASS } from './digitNet';

export interface DigitToken {
  /** ASCII text: digits plus , / : - and single spaces between digit groups. */
  text: string;
  script: 'fa' | 'en';
  line: number;
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  /** Lowest per-glyph certainty (0..1). */
  minConf: number;
  digitCount: number;
}

export interface DigitLine {
  index: number;
  top: number;
  bottom: number;
  height: number;
  /** Horizontal extent covering all glyphs of the line (for label cropping). */
  x0: number;
  x1: number;
  tokens: DigitToken[];
}

const SEP_CHARS = [',', '/', ':', '-'];

interface Scored {
  g: Glyph;
  p: Float32Array;
  digitness: number; // 1 - P(other)
  merged?: boolean;
}

function sepChar(cls: number): string {
  return SEP_CHARS[cls - 20];
}

function makeToken(run: Scored[], lineIndex: number, H: number): DigitToken | null {
  let fa = 0;
  let en = 0;
  for (const s of run) {
    for (let c = 0; c < 10; c++) {
      fa += s.p[c];
      en += s.p[10 + c];
    }
  }
  const script: 'fa' | 'en' = fa >= en ? 'fa' : 'en';
  const digitBase = script === 'fa' ? 0 : 10;

  let text = '';
  let minConf = 1;
  let digitCount = 0;
  let prev: { g: Glyph; ch: string } | null = null;
  for (const s of run) {
    // best class restricted to this script's digits and the separators
    let best = -1;
    let bestP = -1;
    let total = 0;
    for (let c = 0; c < OTHER_CLASS; c++) {
      if (c >= 10 && c < 20 && script === 'fa') continue;
      if (c < 10 && script === 'en') continue;
      total += s.p[c];
      if (s.p[c] > bestP) {
        bestP = s.p[c];
        best = c;
      }
    }
    if (best < 0 || total <= 0) return null;
    const conf = bestP / total;
    const isDigit = (best >= digitBase && best < digitBase + 10) || (best < 20 && best >= 10 && script === 'en');
    let ch: string;
    if (isDigit) {
      ch = String(best - digitBase);
      digitCount++;
      minConf = Math.min(minConf, conf * Math.min(1, s.digitness * 1.25));
    } else {
      ch = sepChar(best);
      if (ch === ':' && prev && prev.ch === ':' && s.g.x0 - prev.g.x1 < H * 0.6) {
        prev = { g: s.g, ch };
        continue; // second dot of ':'
      }
      minConf = Math.min(minConf, conf * Math.min(1, s.digitness * 1.25) * 0.98);
    }
    if (prev && s.g.x0 - prev.g.x1 > H * 0.5) text += ' ';
    text += ch;
    prev = { g: s.g, ch };
  }
  if (digitCount < 1) return null;
  const x0 = run[0].g.x0;
  const x1 = Math.max(...run.map((r) => r.g.x1));
  return {
    text: text.trim(),
    script,
    line: lineIndex,
    x0,
    x1,
    y0: Math.min(...run.map((r) => r.g.y0)),
    y1: Math.max(...run.map((r) => r.g.y1)),
    minConf,
    digitCount,
  };
}

/** Reads every run of digits (and , / : -) in the image together with its position. */
export function readDigitLines(img: GrayImage, opts: { candidate?: number; inkOffset?: number } = {}): DigitLine[] {
  const candidateMin = opts.candidate ?? 0.5;
  const lines = extractGlyphLines(img, { inkOffset: opts.inkOffset });
  const out: DigitLine[] = [];
  for (const line of lines) {
    const scored: Scored[] = [];
    const base = line.glyphs.map((g) => {
      const p = classifyGlyph(g.features);
      return { g, p, digitness: 1 - p[OTHER_CLASS] };
    });
    // Reference digit width on this line: tall, confidently-read single digits (not the narrow "1").
    const refWidths = base
      .filter(({ g, p, digitness }) => {
        const gh = g.y1 - g.y0;
        const gw = g.x1 - g.x0;
        const narrow = p[0] + p[1] + p[10] + p[11] > 0.5; // dots and the narrow "1" say nothing about a normal digit width
        return digitness > 0.8 && !narrow && gh > g.refHeight * 0.8 && gw < g.refHeight * 1.2 && gw > g.refHeight * 0.25;
      })
      .map(({ g }) => g.x1 - g.x0)
      .sort((a, b) => a - b);
    const refW = refWidths.length >= 3 ? refWidths[Math.floor(refWidths.length / 2)] : 0;
    for (const { g, p, digitness } of base) {
      const gw = g.x1 - g.x0;
      const gh = g.y1 - g.y0;
      // Two or three touching digits come out as one wide glyph: cut it instead of reading it as a single digit.
      if (refW > 0 && digitness > 0.4 && gh > g.refHeight * 0.65 && gw > refW * 1.75 && gw > g.refHeight * 1.2) {
        const n = Math.max(2, Math.min(4, Math.round(gw / refW)));
        const parts = g.split(n);
        if (parts.length >= 2) {
          for (const part of parts) {
            const pp = classifyGlyph(part.features);
            scored.push({ g: part, p: pp, digitness: (1 - pp[OTHER_CLASS]) * 0.9, merged: true });
          }
          continue;
        }
      }
      scored.push({ g, p, digitness });
    }
    scored.sort((a, b) => a.g.x0 - b.g.x0);
        const tokens: DigitToken[] = [];
    let run: Scored[] = [];
    const flush = () => {
      if (run.length) {
        const t = makeToken(run, line.index, line.height);
        if (t) tokens.push(t);
      }
      run = [];
    };
    for (const s of scored) {
      if (s.digitness < candidateMin) {
        flush();
        continue;
      }
      const prev = run[run.length - 1];
      if (prev && s.g.x0 - prev.g.x1 > line.height * 1.1) flush();
      // size consistency against the run: tall glyph much shorter/taller than neighbours is not part of it
      const h = s.g.y1 - s.g.y0;
      const tallish = h > line.height * 0.55;
      if (tallish && h > line.height * 3) {
        flush();
        continue;
      }
      run.push(s);
    }
    flush();
    // "12:58" + ":15 1405/06/03" (a time split at a colon) → time token + the rest
    for (let i = tokens.length - 2; i >= 0; i--) {
      const a = tokens[i];
      const b = tokens[i + 1];
      if ((a.text.endsWith(':') || b.text.startsWith(':')) && b.x0 - a.x1 < line.height * 2.5) {
        const sp = b.text.indexOf(' ');
        const head = sp > 0 ? b.text.slice(0, sp) : b.text;
        const tail = sp > 0 ? b.text.slice(sp + 1) : '';
        const merged: DigitToken = {
          ...a,
          text: `${a.text}${head}`.replace(/::+/g, ':'),
          x1: tail ? a.x1 : Math.max(a.x1, b.x1),
          minConf: Math.min(a.minConf, b.minConf),
          digitCount: a.digitCount + head.replace(/\D/g, '').length,
        };
        const parts: DigitToken[] = [merged];
        if (tail) parts.push({ ...b, text: tail, digitCount: tail.replace(/\D/g, '').length });
        tokens.splice(i, 2, ...parts);
      }
    }
    if (tokens.length) {
      out.push({
        index: line.index,
        top: line.top,
        bottom: line.bottom,
        height: line.height,
        x0: Math.min(...line.glyphs.map((g) => g.x0)),
        x1: Math.max(...line.glyphs.map((g) => g.x1)),
        tokens,
      });
    }
  }
  return out;
}

/** Area-average downscale (factor < 1). */
export function scaleGray(img: GrayImage, factor: number): GrayImage {
  const w = Math.max(8, Math.round(img.width * factor));
  const h = Math.max(8, Math.round(img.height * factor));
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const sy0 = Math.floor((y * img.height) / h);
    const sy1 = Math.max(sy0 + 1, Math.floor(((y + 1) * img.height) / h));
    for (let x = 0; x < w; x++) {
      const sx0 = Math.floor((x * img.width) / w);
      const sx1 = Math.max(sx0 + 1, Math.floor(((x + 1) * img.width) / w));
      let sum = 0;
      let n = 0;
      for (let yy = sy0; yy < sy1; yy++) for (let xx = sx0; xx < sx1; xx++) {
        sum += img.data[yy * img.width + xx];
        n++;
      }
      out[y * w + x] = Math.round(sum / n);
    }
  }
  return { data: out, width: w, height: h };
}

const digitsOf = (s: string) => s.replace(/\D/g, '');

/** Digit string a pass read inside a region (tokens whose centre falls in it, left to right). */
function regionDigits(lines: DigitLine[], x0: number, x1: number, y0: number, y1: number, scale: number): { digits: string; token: DigitToken | null; text: string } {
  const hits: DigitToken[] = [];
  for (const l of lines) {
    for (const t of l.tokens) {
      const cx = (t.x0 + t.x1) / 2 / scale;
      const cy = (t.y0 + t.y1) / 2 / scale;
      if (cx >= x0 - 6 && cx <= x1 + 6 && cy >= y0 - 4 && cy <= y1 + 4) hits.push(t);
    }
  }
  hits.sort((a, b) => a.x0 - b.x0);
  return { digits: hits.map((t) => digitsOf(t.text)).join(''), token: hits[0] ?? null, text: hits.map((t) => t.text).join(' ') };
}

/**
 * Reads the image three ways (normal ink, thin ink, smaller scale) and keeps only runs of digits on which
 * at least two readings agree. A digit that was dropped or misread by one reading is therefore not trusted.
 */
export function readDigitLinesConsensus(img: GrayImage): DigitLine[] {
  const a = readDigitLines(img);
  const b = readDigitLines(img, { inkOffset: 40 });
  const small = scaleGray(img, 0.78);
  const c = readDigitLines(small);
  const cScale = small.width / img.width;

  const out: DigitLine[] = [];
  for (const line of a) {
    const tokens: DigitToken[] = [];
    for (const t of line.tokens) {
      const da = digitsOf(t.text);
      if (da.length < 2) continue;
      // compare against everything the other readings found on the same text row (their cuts may differ)
      const rb = regionDigits(b, 0, 1e9, t.y0, t.y1, 1);
      const rc = regionDigits(c, 0, 1e9, t.y0, t.y1, cScale);
      const agreeB = da.length >= 3 && rb.digits.includes(da);
      const agreeC = da.length >= 3 && rc.digits.includes(da);
      const structured = /^\d{1,3}(,\d{3})+$/.test(t.text.replace(/\s+/g, '')) || /1[34]\d{2}[/-]\d{1,2}[/-]\d{1,2}/.test(t.text) || /(^|\s)\d{1,2}:\d{2}(:\d{2})?(\s|$)/.test(t.text);
      if (agreeB || agreeC) {
        tokens.push({ ...t, minConf: agreeB && agreeC ? t.minConf : t.minConf * 0.97 });
      } else if (structured && t.minConf >= 0.9 && digitsOf(t.text).length <= 14) {
        // amounts, dates and times carry their own format check, so one confident reading is enough
        tokens.push({ ...t, minConf: t.minConf * 0.9 });
      }
    }
    if (tokens.length) out.push({ ...line, tokens });
  }
  return out;
}
