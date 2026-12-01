import { clamp } from './util';

export interface RGBA {
  r: number;
  g: number;
  b: number;
  a: number;
}

const NAMED: Record<string, string> = { white: '#ffffff', black: '#000000', transparent: '#00000000', red: '#ff0000' };

export function parseColor(c: string | undefined | null): RGBA {
  if (!c) return { r: 0, g: 0, b: 0, a: 0 };
  c = c.trim().toLowerCase();
  if (NAMED[c]) c = NAMED[c];
  if (c[0] === '#') {
    let h = c.slice(1);
    if (h.length === 3 || h.length === 4) h = h.split('').map((x) => x + x).join('');
    const n = parseInt(h.slice(0, 6), 16);
    const a = h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1;
    return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255, a };
  }
  const m = /rgba?\(([^)]+)\)/.exec(c);
  if (m) {
    const p = m[1].split(/[\s,/]+/).filter(Boolean).map(Number);
    return { r: p[0] || 0, g: p[1] || 0, b: p[2] || 0, a: p[3] ?? 1 };
  }
  return { r: 0, g: 0, b: 0, a: 1 };
}

const hex2 = (n: number) => Math.round(clamp(n, 0, 255)).toString(16).padStart(2, '0');

export function toHex({ r, g, b, a }: RGBA, withAlpha = true) {
  const base = `#${hex2(r)}${hex2(g)}${hex2(b)}`;
  return withAlpha && a < 0.999 ? base + hex2(a * 255) : base;
}

export function withAlpha(c: string, a: number) {
  const p = parseColor(c);
  return toHex({ ...p, a: clamp(a, 0, 1) });
}

export function mixColors(a: string, b: string, t: number) {
  const x = parseColor(a);
  const y = parseColor(b);
  return toHex({ r: x.r + (y.r - x.r) * t, g: x.g + (y.g - x.g) * t, b: x.b + (y.b - x.b) * t, a: x.a + (y.a - x.a) * t });
}

export function rgbToHsv({ r, g, b }: RGBA) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  let h = 0;
  if (d) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return { h, s: max ? d / max : 0, v: max };
}

export function hsvToRgb(h: number, s: number, v: number): RGBA {
  const c = v * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = v - c;
  let [r, g, b] = [0, 0, 0];
  if (h < 60) [r, g, b] = [c, x, 0];
  else if (h < 120) [r, g, b] = [x, c, 0];
  else if (h < 180) [r, g, b] = [0, c, x];
  else if (h < 240) [r, g, b] = [0, x, c];
  else if (h < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return { r: (r + m) * 255, g: (g + m) * 255, b: (b + m) * 255, a: 1 };
}

export function luminance(c: string) {
  const { r, g, b } = parseColor(c);
  const f = (v: number) => {
    v /= 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

export const isDark = (c: string) => luminance(c) < 0.4;

export const PRESET_COLORS = [
  '#000000', '#545454', '#737373', '#a6a6a6', '#d9d9d9', '#ffffff',
  '#ff3131', '#ff5757', '#ff66c4', '#cb6ce6', '#8c52ff', '#5e17eb',
  '#0097b2', '#0cc0df', '#5ce1e6', '#38b6ff', '#5271ff', '#004aad',
  '#00bf63', '#7ed957', '#c1ff72', '#ffde59', '#ffbd59', '#ff914d',
];

export const PALETTES: { name: string; colors: string[] }[] = [
  { name: 'Aurora', colors: ['#0f172a', '#7c3aed', '#ec4899', '#f59e0b', '#f8fafc'] },
  { name: 'Ocean', colors: ['#03045e', '#0077b6', '#00b4d8', '#90e0ef', '#caf0f8'] },
  { name: 'Sunset', colors: ['#2b2d42', '#ef233c', '#ff8c42', '#ffd166', '#fff8f0'] },
  { name: 'Forest', colors: ['#1b4332', '#2d6a4f', '#52b788', '#b7e4c7', '#f1faee'] },
  { name: 'Mono', colors: ['#111111', '#444444', '#888888', '#dddddd', '#ffffff'] },
  { name: 'Pastel', colors: ['#ffadad', '#ffd6a5', '#fdffb6', '#caffbf', '#a0c4ff'] },
  { name: 'Neon', colors: ['#0b0b1a', '#39ff14', '#ff073a', '#00f0ff', '#f7ff00'] },
  { name: 'Earth', colors: ['#3d2c2e', '#8b5e3c', '#c9a227', '#e9d8a6', '#f6f1e9'] },
  { name: 'Corporate', colors: ['#0b1f3a', '#1d4ed8', '#60a5fa', '#e2e8f0', '#ffffff'] },
  { name: 'Candy', colors: ['#ff006e', '#fb5607', '#ffbe0b', '#3a86ff', '#8338ec'] },
];
