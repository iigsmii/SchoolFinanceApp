import fs from 'node:fs';
import { extractGlyphLines, FEATURE_COUNT } from '/home/claude/schoolfinanceapp/src/services/digitOcr/glyphs';
const dir = process.argv[2];
const out = process.argv[3];
const meta = JSON.parse(fs.readFileSync(`${dir}/meta.json`, 'utf8'));
const feats: number[] = [];
const labels: number[] = [];
let kept = 0, other = 0, skipped = 0;
for (const m of meta) {
  const buf = fs.readFileSync(`${dir}/${m.id}.gray`);
  const lines = extractGlyphLines({ data: new Uint8Array(buf), width: m.w, height: m.h });
  for (const line of lines) {
    for (const g of line.glyphs) {
      const cx = (g.x0 + g.x1) / 2, cy = (g.y0 + g.y1) / 2;
      let best = -1, bd = 1e9;
      for (let i = 0; i < m.boxes.length; i++) {
        const [, bx, by, hw] = m.boxes[i];
        const d = Math.hypot(cx - bx, (cy - by) * 0.5);
        if (d < bd && Math.abs(cx - bx) <= hw * 1.1 + 3) { bd = d; best = i; }
      }
      let label: number;
      if (best >= 0) { label = m.boxes[best][0]; }
      else {
        label = 24;
        if (m.boxes.length) {
          const xs = m.boxes.map((b: number[]) => b[1]);
          const hws = m.boxes.map((b: number[]) => b[3]);
          const lo = Math.min(...xs) - Math.max(...hws), hi = Math.max(...xs) + Math.max(...hws);
          if (cx > lo && cx < hi) { skipped++; continue; }
        }
      }
      // ':' has two dots; label both as ':' (22) already because both are near the char centre
      feats.push(...g.features);
      labels.push(label);
      if (label === 24) other++; else kept++;
    }
  }
}
fs.writeFileSync(out + '.f32', Buffer.from(new Float32Array(feats).buffer));
fs.writeFileSync(out + '.lab', Buffer.from(new Uint8Array(labels)));
console.log(JSON.stringify({ samples: labels.length, FEATURE_COUNT, kept, other, skipped }));
