import type { ShapeKind, ShapeElement, MaskKind } from './types';

type Pt = [number, number];

const f = (n: number) => Math.round(n * 100) / 100;

function polygon(pts: Pt[], r = 0): string {
  if (r <= 0) return 'M' + pts.map((p) => `${f(p[0])} ${f(p[1])}`).join(' L') + ' Z';
  const n = pts.length;
  let d = '';
  for (let i = 0; i < n; i++) {
    const p = pts[i];
    const a = pts[(i - 1 + n) % n];
    const b = pts[(i + 1) % n];
    const la = Math.hypot(a[0] - p[0], a[1] - p[1]) || 1;
    const lb = Math.hypot(b[0] - p[0], b[1] - p[1]) || 1;
    const ra = Math.min(r / la, 0.5);
    const rb = Math.min(r / lb, 0.5);
    const p1: Pt = [p[0] + (a[0] - p[0]) * ra, p[1] + (a[1] - p[1]) * ra];
    const p2: Pt = [p[0] + (b[0] - p[0]) * rb, p[1] + (b[1] - p[1]) * rb];
    d += `${i === 0 ? 'M' : 'L'}${f(p1[0])} ${f(p1[1])} Q${f(p[0])} ${f(p[1])} ${f(p2[0])} ${f(p2[1])} `;
  }
  return d + 'Z';
}

/** Regular polygon / star points normalised to fill the w×h box. */
function radial(count: number, w: number, h: number, inner?: number, rot = -90): Pt[] {
  const raw: Pt[] = [];
  const total = inner ? count * 2 : count;
  for (let i = 0; i < total; i++) {
    const ang = ((rot + (360 / total) * i) * Math.PI) / 180;
    const rr = inner && i % 2 === 1 ? inner : 1;
    raw.push([Math.cos(ang) * rr, Math.sin(ang) * rr]);
  }
  const xs = raw.map((p) => p[0]);
  const ys = raw.map((p) => p[1]);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  return raw.map(([x, y]) => [((x - minX) / (maxX - minX)) * w, ((y - minY) / (maxY - minY)) * h]);
}

function ellipse(w: number, h: number, cx = w / 2, cy = h / 2, rx = w / 2, ry = h / 2) {
  return `M${f(cx - rx)} ${f(cy)} A${f(rx)} ${f(ry)} 0 1 0 ${f(cx + rx)} ${f(cy)} A${f(rx)} ${f(ry)} 0 1 0 ${f(cx - rx)} ${f(cy)} Z`;
}

function rect(w: number, h: number, r = 0) {
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  if (!r) return `M0 0 H${f(w)} V${f(h)} H0 Z`;
  return `M${f(r)} 0 H${f(w - r)} A${f(r)} ${f(r)} 0 0 1 ${f(w)} ${f(r)} V${f(h - r)} A${f(r)} ${f(r)} 0 0 1 ${f(w - r)} ${f(h)} H${f(r)} A${f(r)} ${f(r)} 0 0 1 0 ${f(h - r)} V${f(r)} A${f(r)} ${f(r)} 0 0 1 ${f(r)} 0 Z`;
}

/** Scales a path written in a 100×100 box using only absolute M/L/C/Q/Z commands. */
function unit(d: string, w: number, h: number) {
  const sx = w / 100;
  const sy = h / 100;
  return d.replace(/([MLCQ])([^MLCQZ]*)/g, (_m, cmd: string, args: string) => {
    const nums = args.trim().split(/[\s,]+/).filter(Boolean).map(Number);
    const out: string[] = [];
    for (let i = 0; i < nums.length; i += 2) out.push(`${f(nums[i] * sx)} ${f(nums[i + 1] * sy)}`);
    return cmd + out.join(' ') + ' ';
  });
}

const U = {
  heart: 'M50 92 C20 70 0 52 0 30 C0 13 13 2 27 2 C38 2 46 8 50 16 C54 8 62 2 73 2 C87 2 100 13 100 30 C100 52 80 70 50 92 Z',
  cloud: 'M25 85 C10 85 0 74 0 61 C0 49 9 39 21 38 C22 22 35 10 51 10 C64 10 75 18 79 30 C91 31 100 41 100 54 C100 71 88 85 72 85 Z',
  moon: 'M60 2 C35 6 18 27 18 50 C18 75 38 96 64 98 C50 90 40 72 40 50 C40 28 50 10 60 2 Z',
  blob1: 'M78 15 C92 27 100 47 95 65 C90 84 72 98 51 99 C30 100 10 89 4 70 C-2 51 4 29 18 16 C32 3 64 3 78 15 Z',
  blob2: 'M70 6 C88 12 99 31 98 50 C97 70 86 90 66 97 C46 104 22 96 10 79 C-2 62 -1 37 12 21 C25 5 52 0 70 6 Z',
  blob3: 'M55 3 C74 1 93 14 98 34 C103 54 88 66 84 81 C80 96 62 101 45 97 C28 93 8 86 3 66 C-2 46 10 33 19 21 C28 9 36 5 55 3 Z',
  drop: 'M50 0 C50 0 88 42 88 64 C88 85 71 100 50 100 C29 100 12 85 12 64 C12 42 50 0 50 0 Z',
  teardrop: 'M50 100 C22 100 0 78 0 50 C0 22 22 0 50 0 L100 0 L100 50 C100 78 78 100 50 100 Z',
  leaf: 'M0 100 C0 40 40 0 100 0 C100 60 60 100 0 100 Z',
  wave: 'M0 20 C17 0 33 0 50 20 C67 40 83 40 100 20 L100 100 L0 100 Z',
  shield: 'M50 0 L100 15 L100 45 C100 75 78 92 50 100 C22 92 0 75 0 45 L0 15 Z',
  speechRound: 'M50 0 C78 0 100 17 100 40 C100 63 78 80 50 80 C44 80 39 79 34 78 L12 96 L18 72 C7 65 0 53 0 40 C0 17 22 0 50 0 Z',
  plaque: 'M12 0 L88 0 Q88 12 100 12 L100 88 Q88 88 88 100 L12 100 Q12 88 0 88 L0 12 Q12 12 12 0 Z',
  squircle: 'M50 0 C90 0 100 10 100 50 C100 90 90 100 50 100 C10 100 0 90 0 50 C0 10 10 0 50 0 Z',
  check: 'M8 52 L22 38 L40 56 L80 14 L94 28 L40 84 Z',
  xmark: 'M18 4 L50 36 L82 4 L96 18 L64 50 L96 82 L82 96 L50 64 L18 96 L4 82 L36 50 L4 18 Z',
  lightning: 'M58 0 L14 58 L46 58 L38 100 L86 38 L54 38 L62 0 Z',
  arch: 'M0 100 L0 50 C0 22 22 0 50 0 C78 0 100 22 100 50 L100 100 Z',
  ribbon: 'M0 20 L80 20 L100 50 L80 80 L0 80 L18 50 Z',
  banner: 'M0 0 L100 0 L100 100 L50 78 L0 100 Z',
  tag: 'M0 0 L72 0 L100 50 L72 100 L0 100 Z',
};

function flower(w: number, h: number, petals = 6) {
  // Petals as arcs around the centre.
  const cx = 50, cy = 50, R = 30, pr = 22;
  let d = '';
  for (let i = 0; i < petals; i++) {
    const a = (i / petals) * Math.PI * 2 - Math.PI / 2;
    const px = cx + Math.cos(a) * R;
    const py = cy + Math.sin(a) * R;
    d += ellipseUnit(px, py, pr, pr);
  }
  d += ellipseUnit(cx, cy, 30, 30);
  return unit(d, w, h);
}
function ellipseUnit(cx: number, cy: number, rx: number, ry: number) {
  const k = 0.5523;
  return `M${cx - rx} ${cy} C${cx - rx} ${cy - ry * k} ${cx - rx * k} ${cy - ry} ${cx} ${cy - ry} C${cx + rx * k} ${cy - ry} ${cx + rx} ${cy - ry * k} ${cx + rx} ${cy} C${cx + rx} ${cy + ry * k} ${cx + rx * k} ${cy + ry} ${cx} ${cy + ry} C${cx - rx * k} ${cy + ry} ${cx - rx} ${cy + ry * k} ${cx - rx} ${cy} Z `;
}

function gear(w: number, h: number, teeth = 10) {
  const pts: Pt[] = [];
  const steps = teeth * 4;
  for (let i = 0; i < steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    const r = i % 4 < 2 ? 50 : 40;
    pts.push([50 + Math.cos(a) * r, 50 + Math.sin(a) * r]);
  }
  return polygon(pts.map(([x, y]) => [(x * w) / 100, (y * h) / 100]));
}

export interface ShapeGeometry {
  d: string;
  evenOdd?: boolean;
  /** Inner content box for text inside the shape (fractions of w/h). */
  textBox?: [number, number, number, number];
}

export function shapeGeometry(kind: ShapeKind | MaskKind, w: number, h: number, params: ShapeElement['params'] = {}): ShapeGeometry {
  const r = params.radius ?? 0;
  const ratio = params.ratio ?? 0.5;
  switch (kind) {
    case 'rect': return { d: rect(w, h, r) };
    case 'roundRect': case 'rounded': return { d: rect(w, h, params.radius ?? Math.min(w, h) * 0.18) };
    case 'ellipse': case 'circle': return { d: ellipse(w, h), textBox: [0.15, 0.15, 0.7, 0.7] };
    case 'triangle': return { d: polygon([[w / 2, 0], [w, h], [0, h]], r), textBox: [0.25, 0.45, 0.5, 0.5] };
    case 'rightTriangle': return { d: polygon([[0, 0], [w, h], [0, h]], r), textBox: [0.05, 0.45, 0.5, 0.5] };
    case 'diamond': return { d: polygon([[w / 2, 0], [w, h / 2], [w / 2, h], [0, h / 2]], r), textBox: [0.25, 0.25, 0.5, 0.5] };
    case 'pentagon': return { d: polygon(radial(5, w, h), r), textBox: [0.2, 0.25, 0.6, 0.6] };
    case 'hexagon': return { d: polygon(radial(6, w, h, undefined, 0), r), textBox: [0.2, 0.15, 0.6, 0.7] };
    case 'octagon': return { d: polygon(radial(8, w, h, undefined, -67.5), r), textBox: [0.15, 0.15, 0.7, 0.7] };
    case 'polygon': return { d: polygon(radial(Math.max(3, params.sides ?? 7), w, h), r), textBox: [0.2, 0.2, 0.6, 0.6] };
    case 'star': return { d: polygon(radial(Math.max(3, params.points ?? 5), w, h, params.inner ?? 0.45), r), textBox: [0.3, 0.35, 0.4, 0.4] };
    case 'star4': return { d: polygon(radial(4, w, h, params.inner ?? 0.35), r), textBox: [0.3, 0.3, 0.4, 0.4] };
    case 'star6': return { d: polygon(radial(6, w, h, params.inner ?? 0.55), r), textBox: [0.25, 0.25, 0.5, 0.5] };
    case 'burst': return { d: polygon(radial(params.points ?? 16, w, h, params.inner ?? 0.78), r), textBox: [0.18, 0.18, 0.64, 0.64] };
    case 'heart': return { d: unit(U.heart, w, h), textBox: [0.2, 0.15, 0.6, 0.5] };
    case 'arrowRight': {
      const t = (1 - ratio) / 2;
      const head = Math.min(w * 0.45, h * 0.9);
      return { d: polygon([[0, h * t], [w - head, h * t], [w - head, 0], [w, h / 2], [w - head, h], [w - head, h * (1 - t)], [0, h * (1 - t)]], r), textBox: [0.03, t, 0.6, 1 - 2 * t] };
    }
    case 'arrowLeft': {
      const t = (1 - ratio) / 2;
      const head = Math.min(w * 0.45, h * 0.9);
      return { d: polygon([[w, h * t], [head, h * t], [head, 0], [0, h / 2], [head, h], [head, h * (1 - t)], [w, h * (1 - t)]], r), textBox: [0.37, t, 0.6, 1 - 2 * t] };
    }
    case 'arrowUp': {
      const t = (1 - ratio) / 2;
      const head = Math.min(h * 0.45, w * 0.9);
      return { d: polygon([[w * t, h], [w * t, head], [0, head], [w / 2, 0], [w, head], [w * (1 - t), head], [w * (1 - t), h]], r) };
    }
    case 'arrowDown': {
      const t = (1 - ratio) / 2;
      const head = Math.min(h * 0.45, w * 0.9);
      return { d: polygon([[w * t, 0], [w * t, h - head], [0, h - head], [w / 2, h], [w, h - head], [w * (1 - t), h - head], [w * (1 - t), 0]], r) };
    }
    case 'arrowDouble': {
      const t = (1 - ratio) / 2;
      const head = Math.min(w * 0.3, h * 0.9);
      return { d: polygon([[0, h / 2], [head, 0], [head, h * t], [w - head, h * t], [w - head, 0], [w, h / 2], [w - head, h], [w - head, h * (1 - t)], [head, h * (1 - t)], [head, h]], r), textBox: [0.25, t, 0.5, 1 - 2 * t] };
    }
    case 'chevron': {
      const k = Math.min(w * 0.35, h * 0.6);
      return { d: polygon([[0, 0], [w - k, 0], [w, h / 2], [w - k, h], [0, h], [k, h / 2]], r), textBox: [0.25, 0.1, 0.5, 0.8] };
    }
    case 'parallelogram': {
      const k = w * 0.22;
      return { d: polygon([[k, 0], [w, 0], [w - k, h], [0, h]], r), textBox: [0.22, 0.1, 0.56, 0.8] };
    }
    case 'trapezoid': {
      const k = w * 0.2;
      return { d: polygon([[k, 0], [w - k, 0], [w, h], [0, h]], r), textBox: [0.2, 0.1, 0.6, 0.8] };
    }
    case 'cross': {
      const t = (1 - (params.ratio ?? 0.34)) / 2;
      return { d: polygon([[w * t, 0], [w * (1 - t), 0], [w * (1 - t), h * t], [w, h * t], [w, h * (1 - t)], [w * (1 - t), h * (1 - t)], [w * (1 - t), h], [w * t, h], [w * t, h * (1 - t)], [0, h * (1 - t)], [0, h * t], [w * t, h * t]], r) };
    }
    case 'ring': {
      const k = params.ratio ?? 0.6;
      return { d: ellipse(w, h) + ' ' + ellipse(w, h, w / 2, h / 2, (w / 2) * k, (h / 2) * k), evenOdd: true };
    }
    case 'frame': {
      const t = Math.min(w, h) * (params.ratio ?? 0.08);
      return { d: rect(w, h, r) + ` M${f(t)} ${f(t)} H${f(w - t)} V${f(h - t)} H${f(t)} Z`, evenOdd: true, textBox: [0.1, 0.1, 0.8, 0.8] };
    }
    case 'speech': {
      const bh = h * 0.78;
      const rr = Math.min(r || Math.min(w, h) * 0.12, w / 2, bh / 2);
      return {
        d: `M${f(rr)} 0 H${f(w - rr)} Q${f(w)} 0 ${f(w)} ${f(rr)} V${f(bh - rr)} Q${f(w)} ${f(bh)} ${f(w - rr)} ${f(bh)} H${f(w * 0.42)} L${f(w * 0.2)} ${f(h)} L${f(w * 0.24)} ${f(bh)} H${f(rr)} Q0 ${f(bh)} 0 ${f(bh - rr)} V${f(rr)} Q0 0 ${f(rr)} 0 Z`,
        textBox: [0.06, 0.06, 0.88, 0.66],
      };
    }
    case 'speechRound': return { d: unit(U.speechRound, w, h), textBox: [0.12, 0.12, 0.76, 0.56] };
    case 'cloud': return { d: unit(U.cloud, w, h), textBox: [0.18, 0.3, 0.64, 0.5] };
    case 'moon': return { d: unit(U.moon, w, h) };
    case 'lightning': return { d: polygon(unitPts(U.lightning, w, h), r) };
    case 'blob1': return { d: unit(U.blob1, w, h), textBox: [0.15, 0.15, 0.7, 0.7] };
    case 'blob2': return { d: unit(U.blob2, w, h), textBox: [0.15, 0.15, 0.7, 0.7] };
    case 'blob3': return { d: unit(U.blob3, w, h), textBox: [0.15, 0.15, 0.7, 0.7] };
    case 'semicircle': return { d: `M0 ${f(h)} A${f(w / 2)} ${f(h)} 0 0 1 ${f(w)} ${f(h)} Z`, textBox: [0.2, 0.4, 0.6, 0.55] };
    case 'quarter': return { d: `M0 ${f(h)} L0 0 A${f(w)} ${f(h)} 0 0 1 ${f(w)} ${f(h)} Z` };
    case 'pie': return { d: `M${f(w / 2)} ${f(h / 2)} L${f(w / 2)} 0 A${f(w / 2)} ${f(h / 2)} 0 1 1 0 ${f(h / 2)} Z` };
    case 'arch': return { d: unit(U.arch, w, h), textBox: [0.12, 0.35, 0.76, 0.6] };
    case 'cylinder': {
      const e = Math.min(h * 0.12, w * 0.3);
      return {
        d: `M0 ${f(e)} A${f(w / 2)} ${f(e)} 0 0 1 ${f(w)} ${f(e)} V${f(h - e)} A${f(w / 2)} ${f(e)} 0 0 1 0 ${f(h - e)} Z M0 ${f(e)} A${f(w / 2)} ${f(e)} 0 0 0 ${f(w)} ${f(e)}`,
        textBox: [0.1, 0.3, 0.8, 0.6],
      };
    }
    case 'cube': {
      const k = Math.min(w, h) * 0.25;
      return {
        d: `M0 ${f(k)} L${f(k)} 0 H${f(w)} V${f(h - k)} L${f(w - k)} ${f(h)} H0 Z M0 ${f(k)} H${f(w - k)} V${f(h)} M${f(w - k)} ${f(k)} L${f(w)} 0`,
        textBox: [0.05, 0.3, 0.65, 0.65],
      };
    }
    case 'tag': return { d: polygon(unitPts(U.tag, w, h), r), textBox: [0.08, 0.15, 0.6, 0.7] };
    case 'banner': return { d: polygon(unitPts(U.banner, w, h), r), textBox: [0.1, 0.1, 0.8, 0.55] };
    case 'ribbon': return { d: polygon(unitPts(U.ribbon, w, h), r), textBox: [0.2, 0.22, 0.6, 0.56] };
    case 'plaque': return { d: unit(U.plaque, w, h), textBox: [0.15, 0.15, 0.7, 0.7] };
    case 'shield': return { d: unit(U.shield, w, h), textBox: [0.15, 0.15, 0.7, 0.6] };
    case 'drop': return { d: unit(U.drop, w, h), textBox: [0.2, 0.45, 0.6, 0.45] };
    case 'teardrop': return { d: unit(U.teardrop, w, h), textBox: [0.15, 0.15, 0.7, 0.7] };
    case 'leaf': return { d: unit(U.leaf, w, h) };
    case 'wave': return { d: unit(U.wave, w, h), textBox: [0.05, 0.35, 0.9, 0.6] };
    case 'squircle': return { d: unit(U.squircle, w, h), textBox: [0.1, 0.1, 0.8, 0.8] };
    case 'check': return { d: polygon(unitPts(U.check, w, h), r) };
    case 'xmark': return { d: polygon(unitPts(U.xmark, w, h), r) };
    case 'flower': return { d: flower(w, h, params.points ?? 6), textBox: [0.25, 0.25, 0.5, 0.5] };
    case 'gear': return { d: gear(w, h, params.points ?? 10) };
    case 'bracket': {
      const t = Math.min(w, h) * 0.12;
      return { d: polygon([[0, 0], [w, 0], [w, t], [t, t], [t, h - t], [w, h - t], [w, h], [0, h]], r) };
    }
    default: return { d: rect(w, h, r) };
  }
}

function unitPts(d: string, w: number, h: number): Pt[] {
  const nums = d.replace(/[MLZ]/g, ' ').trim().split(/\s+/).map(Number);
  const pts: Pt[] = [];
  for (let i = 0; i < nums.length; i += 2) pts.push([(nums[i] * w) / 100, (nums[i + 1] * h) / 100]);
  return pts;
}

export function maskClipPath(mask: MaskKind, w: number, h: number, radius = 0): string | undefined {
  if (mask === 'none') return radius > 0 ? `inset(0 round ${radius}px)` : undefined;
  if (mask === 'circle') return 'ellipse(50% 50% at 50% 50%)';
  if (mask === 'rounded') return `inset(0 round ${Math.min(w, h) * 0.12}px)`;
  const kind = mask === 'star' ? 'star' : mask;
  return `path("${shapeGeometry(kind as ShapeKind, w, h).d}")`;
}

export interface ShapeCatalogItem {
  kind: ShapeKind;
  label: string;
  params?: ShapeElement['params'];
  ratio?: number; // default width / height
}

export const SHAPE_CATALOG: { group: string; items: ShapeCatalogItem[] }[] = [
  {
    group: 'Basic',
    items: [
      { kind: 'rect', label: 'Square' },
      { kind: 'roundRect', label: 'Rounded square', params: { radius: 40 } },
      { kind: 'ellipse', label: 'Circle' },
      { kind: 'triangle', label: 'Triangle' },
      { kind: 'rightTriangle', label: 'Right triangle' },
      { kind: 'diamond', label: 'Diamond' },
      { kind: 'pentagon', label: 'Pentagon' },
      { kind: 'hexagon', label: 'Hexagon' },
      { kind: 'octagon', label: 'Octagon' },
      { kind: 'polygon', label: 'Polygon', params: { sides: 7 } },
      { kind: 'parallelogram', label: 'Parallelogram', ratio: 1.5 },
      { kind: 'trapezoid', label: 'Trapezoid', ratio: 1.4 },
      { kind: 'semicircle', label: 'Semicircle', ratio: 2 },
      { kind: 'quarter', label: 'Quarter circle' },
      { kind: 'pie', label: 'Pie' },
      { kind: 'arch', label: 'Arch', ratio: 0.8 },
      { kind: 'ring', label: 'Ring', params: { ratio: 0.6 } },
      { kind: 'frame', label: 'Frame', params: { ratio: 0.08 } },
      { kind: 'squircle', label: 'Squircle' },
      { kind: 'cross', label: 'Plus' },
    ],
  },
  {
    group: 'Stars & badges',
    items: [
      { kind: 'star', label: 'Star', params: { points: 5, inner: 0.45 } },
      { kind: 'star4', label: '4-point star' },
      { kind: 'star6', label: '6-point star' },
      { kind: 'burst', label: 'Burst', params: { points: 16, inner: 0.78 } },
      { kind: 'burst', label: 'Seal', params: { points: 28, inner: 0.88 } },
      { kind: 'flower', label: 'Flower', params: { points: 6 } },
      { kind: 'gear', label: 'Gear', params: { points: 10 } },
      { kind: 'shield', label: 'Shield', ratio: 0.85 },
      { kind: 'plaque', label: 'Plaque' },
      { kind: 'heart', label: 'Heart', ratio: 1.08 },
      { kind: 'check', label: 'Check' },
      { kind: 'xmark', label: 'Cross mark' },
    ],
  },
  {
    group: 'Arrows & banners',
    items: [
      { kind: 'arrowRight', label: 'Arrow right', ratio: 1.6, params: { ratio: 0.5 } },
      { kind: 'arrowLeft', label: 'Arrow left', ratio: 1.6, params: { ratio: 0.5 } },
      { kind: 'arrowUp', label: 'Arrow up', ratio: 0.62, params: { ratio: 0.5 } },
      { kind: 'arrowDown', label: 'Arrow down', ratio: 0.62, params: { ratio: 0.5 } },
      { kind: 'arrowDouble', label: 'Double arrow', ratio: 2, params: { ratio: 0.5 } },
      { kind: 'chevron', label: 'Chevron', ratio: 1.4 },
      { kind: 'tag', label: 'Tag', ratio: 1.7 },
      { kind: 'ribbon', label: 'Ribbon', ratio: 2.4 },
      { kind: 'banner', label: 'Banner', ratio: 0.7 },
      { kind: 'bracket', label: 'Bracket', ratio: 0.4 },
    ],
  },
  {
    group: 'Organic',
    items: [
      { kind: 'blob1', label: 'Blob' },
      { kind: 'blob2', label: 'Blob 2' },
      { kind: 'blob3', label: 'Blob 3' },
      { kind: 'cloud', label: 'Cloud', ratio: 1.4 },
      { kind: 'moon', label: 'Moon', ratio: 0.7 },
      { kind: 'lightning', label: 'Lightning', ratio: 0.7 },
      { kind: 'drop', label: 'Drop', ratio: 0.8 },
      { kind: 'teardrop', label: 'Teardrop' },
      { kind: 'leaf', label: 'Leaf' },
      { kind: 'wave', label: 'Wave', ratio: 2 },
      { kind: 'speech', label: 'Speech bubble', ratio: 1.3 },
      { kind: 'speechRound', label: 'Round bubble', ratio: 1.25 },
      { kind: 'cylinder', label: 'Cylinder', ratio: 0.7 },
      { kind: 'cube', label: 'Cube' },
    ],
  },
];

export const MASKS: { kind: MaskKind; label: string }[] = [
  { kind: 'none', label: 'None' },
  { kind: 'circle', label: 'Circle' },
  { kind: 'rounded', label: 'Rounded' },
  { kind: 'squircle', label: 'Squircle' },
  { kind: 'arch', label: 'Arch' },
  { kind: 'triangle', label: 'Triangle' },
  { kind: 'diamond', label: 'Diamond' },
  { kind: 'pentagon', label: 'Pentagon' },
  { kind: 'hexagon', label: 'Hexagon' },
  { kind: 'star', label: 'Star' },
  { kind: 'heart', label: 'Heart' },
  { kind: 'blob1', label: 'Blob' },
  { kind: 'blob2', label: 'Blob 2' },
  { kind: 'drop', label: 'Drop' },
  { kind: 'flower', label: 'Flower' },
];
