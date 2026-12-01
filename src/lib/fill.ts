import type { Fill, GradientStop } from './types';

const stopsCss = (stops: GradientStop[]) =>
  [...stops].sort((a, b) => a.offset - b.offset).map((s) => `${s.color} ${Math.round(s.offset * 1000) / 10}%`).join(', ');

export function fillToCss(fill: Fill | undefined | null): string {
  if (!fill) return 'transparent';
  switch (fill.type) {
    case 'none': return 'transparent';
    case 'solid': return fill.color;
    case 'linear': return `linear-gradient(${fill.angle}deg, ${stopsCss(fill.stops)})`;
    case 'radial': return `radial-gradient(circle at ${fill.cx * 100}% ${fill.cy * 100}%, ${stopsCss(fill.stops)})`;
    case 'conic': return `conic-gradient(from ${fill.angle}deg at ${fill.cx * 100}% ${fill.cy * 100}%, ${stopsCss(fill.stops)})`;
    case 'image': return `url("${fill.src}")`;
  }
}

/** Full CSS background declaration (handles image fit). */
export function fillToStyle(fill: Fill | undefined | null): React.CSSProperties {
  if (!fill || fill.type === 'none') return { background: 'transparent' };
  if (fill.type === 'image') {
    return {
      backgroundImage: `url("${fill.src}")`,
      backgroundSize: fill.fit === 'tile' ? `${(fill.scale ?? 1) * 200}px` : fill.fit,
      backgroundRepeat: fill.fit === 'tile' ? 'repeat' : 'no-repeat',
      backgroundPosition: 'center',
    };
  }
  return { background: fillToCss(fill) };
}

/** Representative solid colour (used for swatches, morph colour blending, keyframes). */
export function fillColor(fill: Fill | undefined | null): string {
  if (!fill) return '#00000000';
  if (fill.type === 'solid') return fill.color;
  if (fill.type === 'linear' || fill.type === 'radial' || fill.type === 'conic') return fill.stops[0]?.color ?? '#000000';
  return '#00000000';
}

export interface SvgPaint {
  paint: string;
  defs: React.ReactNode;
}

/** Converts a fill into an SVG paint server (gradient defs) for shapes. */
export function svgPaint(fill: Fill | null | undefined, idBase: string): { paint: string; def: null | { kind: 'linear' | 'radial' | 'pattern'; id: string; fill: Fill } } {
  if (!fill || fill.type === 'none') return { paint: 'none', def: null };
  if (fill.type === 'solid') return { paint: fill.color, def: null };
  const id = `${idBase}-${fill.type}`;
  if (fill.type === 'linear') return { paint: `url(#${id})`, def: { kind: 'linear', id, fill } };
  if (fill.type === 'radial' || fill.type === 'conic') return { paint: `url(#${id})`, def: { kind: 'radial', id, fill } };
  return { paint: `url(#${id})`, def: { kind: 'pattern', id, fill } };
}

/** Converts a CSS angle (0deg = up, clockwise) to SVG gradient vector coordinates. */
export function angleToVector(angle: number) {
  const a = ((angle - 90) * Math.PI) / 180;
  const x = Math.cos(a) / 2;
  const y = Math.sin(a) / 2;
  return { x1: 0.5 - x, y1: 0.5 - y, x2: 0.5 + x, y2: 0.5 + y };
}

export const solid = (color: string): Fill => ({ type: 'solid', color });
export const linear = (angle: number, ...colors: string[]): Fill => ({
  type: 'linear',
  angle,
  stops: colors.map((c, i) => ({ offset: colors.length === 1 ? 0 : i / (colors.length - 1), color: c })),
});
export const radial = (...colors: string[]): Fill => ({
  type: 'radial',
  cx: 0.5,
  cy: 0.5,
  stops: colors.map((c, i) => ({ offset: colors.length === 1 ? 0 : i / (colors.length - 1), color: c })),
});

export const GRADIENT_PRESETS: Fill[] = [
  linear(135, '#667eea', '#764ba2'),
  linear(135, '#f093fb', '#f5576c'),
  linear(135, '#4facfe', '#00f2fe'),
  linear(135, '#43e97b', '#38f9d7'),
  linear(135, '#fa709a', '#fee140'),
  linear(135, '#30cfd0', '#330867'),
  linear(135, '#a8edea', '#fed6e3'),
  linear(135, '#ff9a9e', '#fecfef'),
  linear(120, '#f6d365', '#fda085'),
  linear(135, '#0f2027', '#203a43', '#2c5364'),
  linear(135, '#8e2de2', '#4a00e0'),
  linear(135, '#ee0979', '#ff6a00'),
  linear(160, '#141e30', '#243b55'),
  linear(135, '#00c6ff', '#0072ff'),
  linear(135, '#f7971e', '#ffd200'),
  linear(135, '#c33764', '#1d2671'),
  linear(180, '#fdfbfb', '#ebedee'),
  linear(135, '#d4fc79', '#96e6a1'),
  linear(135, '#7f00ff', '#e100ff'),
  linear(135, '#fc466b', '#3f5efb'),
  linear(200, '#0b0b2b', '#3a0ca3', '#f72585'),
  linear(45, '#ff9966', '#ff5e62'),
  linear(135, '#3a1c71', '#d76d77', '#ffaf7b'),
  linear(90, '#000000', '#434343'),
  radial('#fbc2eb', '#a6c1ee'),
  radial('#1e3c72', '#0b0f2a'),
  radial('#fdfcfb', '#e2d1c3'),
  radial('#f83600', '#2b0a3d'),
  { type: 'conic', angle: 0, cx: 0.5, cy: 0.5, stops: [{ offset: 0, color: '#ff0080' }, { offset: 0.33, color: '#7928ca' }, { offset: 0.66, color: '#2af598' }, { offset: 1, color: '#ff0080' }] },
  { type: 'conic', angle: 45, cx: 0.3, cy: 0.3, stops: [{ offset: 0, color: '#fceabb' }, { offset: 0.5, color: '#f8b500' }, { offset: 1, color: '#fceabb' }] },
];

/** Generated SVG backgrounds (patterns, meshes) encoded as data URIs: free and offline. */
function svgUri(svg: string) {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

function mesh(colors: string[], bg: string) {
  const blobs = colors
    .map((c, i) => {
      const cx = [20, 80, 30, 75, 50][i % 5];
      const cy = [25, 20, 80, 75, 50][i % 5];
      return `<circle cx="${cx}" cy="${cy}" r="${38 + (i % 3) * 6}" fill="${c}"/>`;
    })
    .join('');
  return svgUri(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" preserveAspectRatio="none"><defs><filter id="b" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="14"/></filter></defs><rect width="100" height="100" fill="${bg}"/><g filter="url(#b)">${blobs}</g></svg>`);
}

function pattern(kind: string, fg: string, bg: string) {
  const s = {
    dots: `<rect width="20" height="20" fill="${bg}"/><circle cx="10" cy="10" r="2.2" fill="${fg}"/>`,
    grid: `<rect width="20" height="20" fill="${bg}"/><path d="M20 0H0V20" fill="none" stroke="${fg}" stroke-width="0.8"/>`,
    stripes: `<rect width="20" height="20" fill="${bg}"/><path d="M-5 5L5 -5M0 20L20 0M15 25L25 15" stroke="${fg}" stroke-width="3"/>`,
    waves: `<rect width="20" height="20" fill="${bg}"/><path d="M0 10 Q5 5 10 10 T20 10" fill="none" stroke="${fg}" stroke-width="1.4"/>`,
    checks: `<rect width="20" height="20" fill="${bg}"/><rect width="10" height="10" fill="${fg}"/><rect x="10" y="10" width="10" height="10" fill="${fg}"/>`,
    triangles: `<rect width="20" height="20" fill="${bg}"/><path d="M0 20L10 0L20 20Z" fill="${fg}"/>`,
    plus: `<rect width="20" height="20" fill="${bg}"/><path d="M10 6V14M6 10H14" stroke="${fg}" stroke-width="1.6"/>`,
    zigzag: `<rect width="20" height="20" fill="${bg}"/><path d="M0 14L5 6L10 14L15 6L20 14" fill="none" stroke="${fg}" stroke-width="1.6"/>`,
  }[kind];
  return svgUri(`<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 20 20">${s}</svg>`);
}

export const BACKGROUND_PRESETS: { label: string; fill: Fill }[] = [
  { label: 'Aurora mesh', fill: { type: 'image', fit: 'cover', src: mesh(['#7c3aed', '#ec4899', '#06b6d4', '#f59e0b'], '#0f172a') } },
  { label: 'Peach mesh', fill: { type: 'image', fit: 'cover', src: mesh(['#fda4af', '#fcd34d', '#c4b5fd', '#fdba74'], '#fff7ed') } },
  { label: 'Ocean mesh', fill: { type: 'image', fit: 'cover', src: mesh(['#0ea5e9', '#22d3ee', '#1e3a8a', '#6366f1'], '#082f49') } },
  { label: 'Mint mesh', fill: { type: 'image', fit: 'cover', src: mesh(['#6ee7b7', '#a7f3d0', '#67e8f9', '#bef264'], '#ecfdf5') } },
  { label: 'Sunset mesh', fill: { type: 'image', fit: 'cover', src: mesh(['#f97316', '#e11d48', '#7c3aed', '#facc15'], '#1c1917') } },
  { label: 'Lavender mesh', fill: { type: 'image', fit: 'cover', src: mesh(['#c4b5fd', '#f0abfc', '#a5b4fc', '#fbcfe8'], '#faf5ff') } },
  { label: 'Night mesh', fill: { type: 'image', fit: 'cover', src: mesh(['#312e81', '#581c87', '#0f766e', '#1e1b4b'], '#020617') } },
  { label: 'Citrus mesh', fill: { type: 'image', fit: 'cover', src: mesh(['#fde047', '#84cc16', '#22c55e', '#fb923c'], '#fefce8') } },
  { label: 'Dots', fill: { type: 'image', fit: 'tile', scale: 0.15, src: pattern('dots', '#cbd5e1', '#f8fafc') } },
  { label: 'Dark dots', fill: { type: 'image', fit: 'tile', scale: 0.15, src: pattern('dots', '#334155', '#0f172a') } },
  { label: 'Grid', fill: { type: 'image', fit: 'tile', scale: 0.2, src: pattern('grid', '#e2e8f0', '#ffffff') } },
  { label: 'Blueprint', fill: { type: 'image', fit: 'tile', scale: 0.2, src: pattern('grid', '#3b82f6', '#1e3a8a') } },
  { label: 'Stripes', fill: { type: 'image', fit: 'tile', scale: 0.15, src: pattern('stripes', '#fde68a', '#fef3c7') } },
  { label: 'Waves', fill: { type: 'image', fit: 'tile', scale: 0.2, src: pattern('waves', '#a5b4fc', '#eef2ff') } },
  { label: 'Checks', fill: { type: 'image', fit: 'tile', scale: 0.25, src: pattern('checks', '#fce7f3', '#ffffff') } },
  { label: 'Triangles', fill: { type: 'image', fit: 'tile', scale: 0.2, src: pattern('triangles', '#ccfbf1', '#f0fdfa') } },
  { label: 'Plus', fill: { type: 'image', fit: 'tile', scale: 0.15, src: pattern('plus', '#fecaca', '#fff1f2') } },
  { label: 'Zigzag', fill: { type: 'image', fit: 'tile', scale: 0.2, src: pattern('zigzag', '#7dd3fc', '#f0f9ff') } },
];

