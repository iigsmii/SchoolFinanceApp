export interface ThemePalette {
  accent: string;
  heading: string;
  muted: string;
  heroGradient: string;
  heroLabel: string;
  softBg: string;
  softHoverBg: string;
  softBorder: string;
  tabTrackBg: string;
  pageBg: string;
  borderSubtle: string;
  itemBg: string;
  itemHoverBg: string;
}

const parseHex = (hex: string): [number, number, number] => {
  const clean = String(hex || '').replace(/[^0-9a-f]/gi, '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((ch) => ch + ch)
          .join('')
      : clean.length >= 6
        ? clean.slice(0, 6)
        : '62205f';
  const n = parseInt(full, 16);
  if (!Number.isFinite(n)) return [98, 32, 95];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

const toHex = (r: number, g: number, b: number): string =>
  '#' +
  [r, g, b]
    .map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0'))
    .join('');

export const mixHex = (hexA: string, hexB: string, weightB: number): string => {
  const [r1, g1, b1] = parseHex(hexA);
  const [r2, g2, b2] = parseHex(hexB);
  const w = Math.max(0, Math.min(1, weightB));
  return toHex(r1 * (1 - w) + r2 * w, g1 * (1 - w) + g2 * w, b1 * (1 - w) + b2 * w);
};

export const hexToRgba = (hex: string, alpha: number): string => {
  const [r, g, b] = parseHex(hex);
  const a = Math.max(0, Math.min(1, alpha));
  return `rgba(${r}, ${g}, ${b}, ${a})`;
};

export function getThemePalette(accentColor: string): ThemePalette {
  const accent = accentColor || '#62205f';
  const heroStart = mixHex(accent, '#0a0812', 0.62);
  const heroMid = mixHex(accent, '#100d18', 0.22);
  const heroEnd = mixHex(accent, '#0c0a14', 0.44);

  return {
    accent,
    heading: mixHex(accent, '#14111a', 0.58),
    muted: mixHex(accent, '#4a4453', 0.55),
    heroGradient: `linear-gradient(135deg, ${heroStart} 0%, ${heroMid} 55%, ${heroEnd} 100%)`,
    heroLabel: 'rgba(255, 255, 255, 0.86)',
    softBg: hexToRgba(accent, 0.08),
    softHoverBg: hexToRgba(accent, 0.14),
    softBorder: hexToRgba(accent, 0.24),
    tabTrackBg: mixHex(accent, '#ffffff', 0.92),
    pageBg: mixHex(accent, '#ffffff', 0.965),
    borderSubtle: mixHex(accent, '#ffffff', 0.85),
    itemBg: mixHex(accent, '#ffffff', 0.98),
    itemHoverBg: mixHex(accent, '#ffffff', 0.935),
  };
}
