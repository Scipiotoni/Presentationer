import type { AnimKind, Direction, MotionPath, Animation } from '../types';

export interface AnimState {
  tx: number;
  ty: number;
  scale: number;
  sx: number;
  sy: number;
  rot: number;
  rotX: number;
  rotY: number;
  skewX: number;
  skewY: number;
  opacity: number;
  blur: number;
  brightness: number;
  hue: number;
  clip: string | null;
  originX: number;
  originY: number;
}

export const IDENTITY: AnimState = {
  tx: 0, ty: 0, scale: 1, sx: 1, sy: 1, rot: 0, rotX: 0, rotY: 0, skewX: 0, skewY: 0, opacity: 1, blur: 0,
  brightness: 1, hue: 0, clip: null, originX: 0.5, originY: 0.5,
};

export interface EffectCtx {
  dir: Direction;
  amount?: number;
  x: number;
  y: number;
  w: number;
  h: number;
  pageW: number;
  pageH: number;
  path?: MotionPath;
}

type EffectFn = (p: number, c: EffectCtx) => Partial<AnimState>;

export interface EffectDef {
  id: string;
  kinds: AnimKind[];
  fn: EffectFn;
  directions?: Direction[];
  amount?: { label: string; min: number; max: number; step: number; default: number };
  /** For emphasis effects: keep the end state after the animation finishes. */
  hold?: boolean;
  textOnly?: boolean;
}

const dirVec = (d: Direction): [number, number] => {
  switch (d) {
    case 'left': return [-1, 0];
    case 'right': return [1, 0];
    case 'up': return [0, -1];
    case 'down': return [0, 1];
    case 'upLeft': return [-0.707, -0.707];
    case 'upRight': return [0.707, -0.707];
    case 'downLeft': return [-0.707, 0.707];
    case 'downRight': return [0.707, 0.707];
    default: return [0, 1];
  }
};

/** Distance needed to move an element fully off the page in a direction. */
function offscreen(c: EffectCtx, d: Direction) {
  const [vx, vy] = dirVec(d);
  const dx = vx < 0 ? c.x + c.w : vx > 0 ? c.pageW - c.x : 0;
  const dy = vy < 0 ? c.y + c.h : vy > 0 ? c.pageH - c.y : 0;
  return { tx: vx * (dx + 40), ty: vy * (dy + 40) };
}

const inv = (p: number) => 1 - p;
const DIRS4: Direction[] = ['left', 'right', 'up', 'down'];
const DIRS8: Direction[] = ['left', 'right', 'up', 'down', 'upLeft', 'upRight', 'downLeft', 'downRight'];

function insetFrom(d: Direction, q: number) {
  // q: hidden fraction 0..1
  const v = `${(q * 100).toFixed(2)}%`;
  switch (d) {
    case 'left': return `inset(0 ${v} 0 0)`; // reveals from the left edge
    case 'right': return `inset(0 0 0 ${v})`;
    case 'up': return `inset(${v} 0 0 0)`;
    case 'down': return `inset(0 0 ${v} 0)`;
    default: return `inset(0 ${v} 0 0)`;
  }
}

/** Pieces of a bounce-scale curve. */
function bounceScale(p: number) {
  if (p < 0.4) return 0.3 + (1.1 - 0.3) * (p / 0.4);
  if (p < 0.6) return 1.1 - 0.2 * ((p - 0.4) / 0.2);
  if (p < 0.8) return 0.9 + 0.13 * ((p - 0.6) / 0.2);
  return 1.03 - 0.03 * ((p - 0.8) / 0.2);
}

// ─────────── Motion path helpers ───────────
function catmull(points: { x: number; y: number }[], closed: boolean, segs = 16) {
  if (points.length < 3) return points;
  const out: { x: number; y: number }[] = [];
  const n = points.length;
  const get = (i: number) => (closed ? points[(i + n) % n] : points[Math.max(0, Math.min(n - 1, i))]);
  const last = closed ? n : n - 1;
  for (let i = 0; i < last; i++) {
    const p0 = get(i - 1), p1 = get(i), p2 = get(i + 1), p3 = get(i + 2);
    for (let s = 0; s < segs; s++) {
      const t = s / segs;
      const t2 = t * t, t3 = t2 * t;
      out.push({
        x: 0.5 * (2 * p1.x + (-p0.x + p2.x) * t + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 + (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
        y: 0.5 * (2 * p1.y + (-p0.y + p2.y) * t + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 + (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3),
      });
    }
  }
  out.push(closed ? points[0] : points[n - 1]);
  return out;
}

const pathCache = new WeakMap<MotionPath, { pts: { x: number; y: number }[]; acc: number[]; total: number }>();
export function samplePath(path: MotionPath) {
  let c = pathCache.get(path);
  if (!c) {
    const base = path.closed && path.points.length > 2 ? [...path.points] : path.points;
    const pts = path.smooth ? catmull(base, !!path.closed) : path.closed ? [...base, base[0]] : base;
    const acc = [0];
    for (let i = 1; i < pts.length; i++) acc.push(acc[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
    c = { pts, acc, total: acc[acc.length - 1] || 1 };
    pathCache.set(path, c);
  }
  return c;
}

export function pointOnPath(path: MotionPath, p: number) {
  const { pts, acc, total } = samplePath(path);
  if (pts.length === 0) return { x: 0, y: 0, angle: 0 };
  if (pts.length === 1) return { ...pts[0], angle: 0 };
  const target = Math.max(0, Math.min(1, p)) * total;
  let i = 1;
  while (i < acc.length - 1 && acc[i] < target) i++;
  const seg = acc[i] - acc[i - 1] || 1;
  const t = (target - acc[i - 1]) / seg;
  const a = pts[i - 1], b = pts[i];
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, angle: (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI };
}

// ─────────── Effects ───────────
export const EFFECTS: Record<string, EffectDef> = {
  appear: { id: 'appear', kinds: ['entrance', 'exit'], fn: (p) => ({ opacity: p > 0.001 ? 1 : 0 }) },
  fade: { id: 'fade', kinds: ['entrance', 'exit'], fn: (p) => ({ opacity: p }) },
  fly: {
    id: 'fly', kinds: ['entrance', 'exit'], directions: DIRS8,
    fn: (p, c) => {
      const o = offscreen(c, c.dir);
      return { tx: o.tx * inv(p), ty: o.ty * inv(p) };
    },
  },
  slide: {
    id: 'slide', kinds: ['entrance', 'exit'], directions: DIRS8,
    amount: { label: 'Distance', min: 10, max: 1000, step: 10, default: 160 },
    fn: (p, c) => {
      const [vx, vy] = dirVec(c.dir);
      const a = c.amount ?? 160;
      return { tx: vx * a * inv(p), ty: vy * a * inv(p), opacity: Math.min(1, p * 1.4) };
    },
  },
  rise: {
    id: 'rise', kinds: ['entrance', 'exit'],
    amount: { label: 'Distance', min: 10, max: 400, step: 5, default: 70 },
    fn: (p, c) => ({ ty: (c.amount ?? 70) * inv(p), opacity: Math.min(1, p * 1.5), scale: 0.96 + 0.04 * p }),
  },
  pan: {
    id: 'pan', kinds: ['entrance', 'exit'], directions: DIRS4,
    amount: { label: 'Distance', min: 10, max: 1000, step: 10, default: 300 },
    fn: (p, c) => {
      const [vx, vy] = dirVec(c.dir);
      const a = c.amount ?? 300;
      return { tx: vx * a * inv(p), ty: vy * a * inv(p), opacity: Math.min(1, p * 3) };
    },
  },
  drop: {
    id: 'drop', kinds: ['entrance', 'exit'],
    amount: { label: 'Height', min: 50, max: 1500, step: 10, default: 400 },
    fn: (p, c) => ({ ty: -(c.amount ?? 400) * inv(p), opacity: Math.min(1, p * 4) }),
  },
  zoom: {
    id: 'zoom', kinds: ['entrance', 'exit'], directions: ['in', 'out'],
    amount: { label: 'Start scale', min: 0, max: 4, step: 0.05, default: 0.3 },
    fn: (p, c) => {
      const from = c.dir === 'out' ? Math.max(1.2, c.amount ?? 1.8) : Math.min(0.99, c.amount ?? 0.3);
      return { scale: from + (1 - from) * p, opacity: Math.min(1, p * 1.5) };
    },
  },
  pop: { id: 'pop', kinds: ['entrance', 'exit'], fn: (p) => ({ scale: Math.max(0, p), opacity: Math.min(1, p * 3) }) },
  bounce: { id: 'bounce', kinds: ['entrance', 'exit'], fn: (p) => ({ scale: bounceScale(p), opacity: Math.min(1, p * 2.5) }) },
  stretch: {
    id: 'stretch', kinds: ['entrance', 'exit'], directions: DIRS4,
    fn: (p, c) => {
      const horiz = c.dir === 'left' || c.dir === 'right';
      return {
        sx: horiz ? Math.max(0.001, p) : 1,
        sy: horiz ? 1 : Math.max(0.001, p),
        originX: c.dir === 'left' ? 0 : c.dir === 'right' ? 1 : 0.5,
        originY: c.dir === 'up' ? 0 : c.dir === 'down' ? 1 : 0.5,
      };
    },
  },
  spin: {
    id: 'spin', kinds: ['entrance', 'exit', 'emphasis'],
    amount: { label: 'Degrees', min: -1440, max: 1440, step: 15, default: 360 },
    fn: (p, c) => ({ rot: -(c.amount ?? 360) * inv(p), scale: 0.3 + 0.7 * p, opacity: Math.min(1, p * 2) }),
  },
  flip: {
    id: 'flip', kinds: ['entrance', 'exit'], directions: ['left', 'right', 'up', 'down'],
    fn: (p, c) => {
      const s = c.dir === 'right' || c.dir === 'down' ? -1 : 1;
      return c.dir === 'up' || c.dir === 'down'
        ? { rotX: 90 * s * inv(p), opacity: p > 0.02 ? 1 : 0 }
        : { rotY: 90 * s * inv(p), opacity: p > 0.02 ? 1 : 0 };
    },
  },
  swing: { id: 'swing', kinds: ['entrance', 'exit'], fn: (p) => ({ rotX: -90 * inv(p), originY: 0, opacity: Math.min(1, p * 3) }) },
  wipe: { id: 'wipe', kinds: ['entrance', 'exit'], directions: DIRS4, fn: (p, c) => ({ clip: insetFrom(c.dir, inv(p)) }) },
  split: {
    id: 'split', kinds: ['entrance', 'exit'], directions: ['left', 'up'],
    fn: (p, c) => {
      const q = `${(inv(p) * 50).toFixed(2)}%`;
      return { clip: c.dir === 'up' ? `inset(${q} 0 ${q} 0)` : `inset(0 ${q} 0 ${q})` };
    },
  },
  iris: { id: 'iris', kinds: ['entrance', 'exit'], fn: (p) => ({ clip: `circle(${(p * 72).toFixed(2)}% at 50% 50%)` }) },
  blur: {
    id: 'blur', kinds: ['entrance', 'exit'],
    amount: { label: 'Blur', min: 1, max: 80, step: 1, default: 24 },
    fn: (p, c) => ({ blur: (c.amount ?? 24) * inv(p), opacity: p, scale: 1.06 - 0.06 * p }),
  },
  stomp: { id: 'stomp', kinds: ['entrance', 'exit'], fn: (p) => ({ scale: 1 + 0.9 * inv(p), opacity: Math.min(1, p * 2) }) },
  tumble: { id: 'tumble', kinds: ['entrance', 'exit'], fn: (p) => ({ rot: 140 * inv(p), ty: -260 * inv(p), scale: 0.6 + 0.4 * p, opacity: Math.min(1, p * 2) }) },
  skew: {
    id: 'skew', kinds: ['entrance', 'exit'], directions: ['left', 'right'],
    fn: (p, c) => {
      const s = c.dir === 'right' ? 1 : -1;
      return { skewX: -30 * s * inv(p), tx: 220 * s * inv(p), opacity: Math.min(1, p * 1.5) };
    },
  },
  baseline: {
    id: 'baseline', kinds: ['entrance', 'exit'],
    fn: (p, c) => {
      const d = c.h * inv(p);
      return { ty: d, clip: `inset(0px 0px ${d.toFixed(2)}px 0px)` };
    },
  },
  flicker: { id: 'flicker', kinds: ['entrance', 'exit'], fn: (p) => ({ opacity: p >= 1 ? 1 : Math.sin(p * 47) > 0.1 ? Math.min(1, p * 1.3) : p * 0.15 }) },
  typewriter: { id: 'typewriter', kinds: ['entrance', 'exit'], fn: (p) => ({ opacity: p > 0.001 ? 1 : 0 }) },
  roll: {
    id: 'roll', kinds: ['entrance', 'exit'], directions: ['left', 'right'],
    fn: (p, c) => {
      const s = c.dir === 'right' ? 1 : -1;
      return { tx: s * 300 * inv(p), rot: s * 360 * inv(p), opacity: Math.min(1, p * 2) };
    },
  },
  // ─── Emphasis ───
  pulse: { id: 'pulse', kinds: ['emphasis'], amount: { label: 'Strength', min: 0.02, max: 1, step: 0.01, default: 0.12 }, fn: (p, c) => ({ scale: 1 + (c.amount ?? 0.12) * Math.sin(Math.PI * p) }) },
  heartbeat: { id: 'heartbeat', kinds: ['emphasis'], fn: (p) => ({ scale: 1 + 0.14 * Math.max(0, Math.sin(Math.PI * 4 * p)) * (p < 0.5 ? 1 : 0.7) }) },
  shake: { id: 'shake', kinds: ['emphasis'], amount: { label: 'Distance', min: 2, max: 80, step: 1, default: 14 }, fn: (p, c) => ({ tx: Math.sin(p * Math.PI * 10) * (c.amount ?? 14) * inv(p) }) },
  wobble: { id: 'wobble', kinds: ['emphasis'], fn: (p) => ({ rot: Math.sin(p * Math.PI * 6) * 9 * inv(p), tx: Math.sin(p * Math.PI * 6) * 22 * inv(p) }) },
  swingEmph: { id: 'swingEmph', kinds: ['emphasis'], fn: (p) => ({ rot: Math.sin(p * Math.PI * 4) * 15 * inv(p), originY: 0 }) },
  jello: { id: 'jello', kinds: ['emphasis'], fn: (p) => ({ skewX: Math.sin(p * Math.PI * 6) * 12 * inv(p), skewY: Math.sin(p * Math.PI * 6) * 12 * inv(p) }) },
  hop: { id: 'hop', kinds: ['emphasis'], amount: { label: 'Height', min: 5, max: 400, step: 5, default: 40 }, fn: (p, c) => ({ ty: -Math.abs(Math.sin(p * Math.PI * 2)) * (c.amount ?? 40) * (1 - p * 0.5) }) },
  flash: { id: 'flash', kinds: ['emphasis'], fn: (p) => ({ opacity: 0.55 + 0.45 * Math.cos(p * Math.PI * 4) }) },
  spinEmph: { id: 'spinEmph', kinds: ['emphasis'], amount: { label: 'Degrees', min: -1440, max: 1440, step: 15, default: 360 }, fn: (p, c) => ({ rot: (c.amount ?? 360) * p }) },
  grow: { id: 'grow', kinds: ['emphasis'], hold: true, amount: { label: 'Scale to', min: 0.1, max: 4, step: 0.05, default: 1.25 }, fn: (p, c) => ({ scale: 1 + ((c.amount ?? 1.25) - 1) * p }) },
  rubber: { id: 'rubber', kinds: ['emphasis'], fn: (p) => ({ sx: 1 + 0.25 * Math.sin(p * Math.PI * 3) * inv(p), sy: 1 - 0.2 * Math.sin(p * Math.PI * 3) * inv(p) }) },
  tada: { id: 'tada', kinds: ['emphasis'], fn: (p) => ({ scale: 1 + 0.1 * Math.sin(Math.PI * p), rot: Math.sin(p * Math.PI * 8) * 4 * inv(p) }) },
  float: { id: 'float', kinds: ['emphasis'], amount: { label: 'Distance', min: 2, max: 200, step: 1, default: 16 }, fn: (p, c) => ({ ty: -(c.amount ?? 16) * Math.sin(Math.PI * 2 * p) }) },
  breathe: { id: 'breathe', kinds: ['emphasis'], amount: { label: 'Strength', min: 0.01, max: 0.5, step: 0.01, default: 0.05 }, fn: (p, c) => ({ scale: 1 + (c.amount ?? 0.05) * Math.sin(Math.PI * 2 * p) }) },
  blink: { id: 'blink', kinds: ['emphasis'], fn: (p) => ({ opacity: Math.abs(1 - 2 * p) }) },
  glow: { id: 'glow', kinds: ['emphasis'], amount: { label: 'Brightness', min: 0.1, max: 2, step: 0.05, default: 0.5 }, fn: (p, c) => ({ brightness: 1 + (c.amount ?? 0.5) * Math.sin(Math.PI * p) }) },
  teeter: { id: 'teeter', kinds: ['emphasis'], amount: { label: 'Angle', min: 1, max: 45, step: 1, default: 6 }, fn: (p, c) => ({ rot: Math.sin(Math.PI * 2 * p) * (c.amount ?? 6) }) },
  fadeTo: { id: 'fadeTo', kinds: ['emphasis'], hold: true, amount: { label: 'Opacity', min: 0, max: 1, step: 0.05, default: 0.35 }, fn: (p, c) => ({ opacity: 1 - (1 - (c.amount ?? 0.35)) * p }) },
  hueShift: { id: 'hueShift', kinds: ['emphasis'], amount: { label: 'Degrees', min: -360, max: 360, step: 5, default: 360 }, fn: (p, c) => ({ hue: (c.amount ?? 360) * p }) },
  wiggle: { id: 'wiggle', kinds: ['emphasis'], fn: (p) => ({ rot: Math.sin(p * Math.PI * 10) * 5 }) },
  sway: { id: 'sway', kinds: ['emphasis'], amount: { label: 'Distance', min: 2, max: 300, step: 2, default: 20 }, fn: (p, c) => ({ tx: Math.sin(Math.PI * 2 * p) * (c.amount ?? 20) }) },
  // ─── Motion paths ───
  path: {
    id: 'path', kinds: ['motion'],
    fn: (p, c) => {
      if (!c.path || c.path.points.length < 2) return {};
      const pt = pointOnPath(c.path, p);
      const out: Partial<AnimState> = { tx: pt.x, ty: pt.y };
      if (c.path.orient) out.rot = pt.angle - pointOnPath(c.path, 0).angle;
      return out;
    },
  },
};

// ─────────── Gallery presets (what users pick) ───────────
export interface PresetItem {
  id: string;
  label: string;
  kind: AnimKind;
  effect: string;
  easing: string;
  duration: number;
  direction?: Direction;
  amount?: number;
  textMode?: Animation['textMode'];
  stagger?: number;
  repeat?: number;
  yoyo?: boolean;
  pathPreset?: string;
}

export const ENTRANCE_PRESETS: PresetItem[] = [
  { id: 'fade', label: 'Fade', kind: 'entrance', effect: 'fade', easing: 'easeOut', duration: 700 },
  { id: 'rise', label: 'Rise', kind: 'entrance', effect: 'rise', easing: 'easeOutQuart', duration: 800 },
  { id: 'pan', label: 'Pan', kind: 'entrance', effect: 'pan', easing: 'easeOutQuart', duration: 900, direction: 'left' },
  { id: 'slide', label: 'Slide', kind: 'entrance', effect: 'slide', easing: 'easeOutCirc', duration: 700, direction: 'left' },
  { id: 'fly', label: 'Fly in', kind: 'entrance', effect: 'fly', easing: 'easeOutExpo', duration: 1000, direction: 'left' },
  { id: 'pop', label: 'Pop', kind: 'entrance', effect: 'pop', easing: 'easeOutBack', duration: 600 },
  { id: 'zoom', label: 'Zoom in', kind: 'entrance', effect: 'zoom', easing: 'easeOutQuart', duration: 700, direction: 'in' },
  { id: 'zoomOut', label: 'Zoom out', kind: 'entrance', effect: 'zoom', easing: 'easeOutQuart', duration: 800, direction: 'out', amount: 1.8 },
  { id: 'bounce', label: 'Bounce', kind: 'entrance', effect: 'bounce', easing: 'linear', duration: 900 },
  { id: 'drop', label: 'Drop', kind: 'entrance', effect: 'drop', easing: 'easeOutBounce', duration: 1100 },
  { id: 'elastic', label: 'Elastic', kind: 'entrance', effect: 'pop', easing: 'easeOutElastic', duration: 1200 },
  { id: 'spring', label: 'Spring', kind: 'entrance', effect: 'rise', easing: 'springBouncy', duration: 1000, amount: 120 },
  { id: 'wipe', label: 'Wipe', kind: 'entrance', effect: 'wipe', easing: 'easeInOutQuart', duration: 800, direction: 'left' },
  { id: 'split', label: 'Split', kind: 'entrance', effect: 'split', easing: 'easeInOutQuart', duration: 800, direction: 'left' },
  { id: 'iris', label: 'Iris', kind: 'entrance', effect: 'iris', easing: 'easeInOutQuad', duration: 900 },
  { id: 'blur', label: 'Blur', kind: 'entrance', effect: 'blur', easing: 'easeOut', duration: 900 },
  { id: 'stretch', label: 'Grow', kind: 'entrance', effect: 'stretch', easing: 'easeOutQuart', duration: 800, direction: 'left' },
  { id: 'spin', label: 'Spin', kind: 'entrance', effect: 'spin', easing: 'easeOutBack', duration: 1000 },
  { id: 'flip', label: 'Flip', kind: 'entrance', effect: 'flip', easing: 'easeOutBack', duration: 900, direction: 'left' },
  { id: 'swing', label: 'Swing', kind: 'entrance', effect: 'swing', easing: 'easeOutBack', duration: 900 },
  { id: 'stomp', label: 'Stomp', kind: 'entrance', effect: 'stomp', easing: 'easeInQuad', duration: 450 },
  { id: 'tumble', label: 'Tumble', kind: 'entrance', effect: 'tumble', easing: 'easeOutBack', duration: 1000 },
  { id: 'roll', label: 'Roll', kind: 'entrance', effect: 'roll', easing: 'easeOutQuart', duration: 1000, direction: 'left' },
  { id: 'skew', label: 'Skate', kind: 'entrance', effect: 'skew', easing: 'easeOutQuart', duration: 800, direction: 'left' },
  { id: 'baseline', label: 'Baseline', kind: 'entrance', effect: 'baseline', easing: 'easeOutQuart', duration: 800 },
  { id: 'neon', label: 'Neon', kind: 'entrance', effect: 'flicker', easing: 'linear', duration: 1000 },
  { id: 'appear', label: 'Appear', kind: 'entrance', effect: 'appear', easing: 'linear', duration: 50 },
  { id: 'typewriter', label: 'Typewriter', kind: 'entrance', effect: 'typewriter', easing: 'linear', duration: 40, textMode: 'letter', stagger: 45 },
  { id: 'letters', label: 'Letter rise', kind: 'entrance', effect: 'rise', easing: 'easeOutBack', duration: 500, textMode: 'letter', stagger: 30, amount: 40 },
  { id: 'words', label: 'Word pop', kind: 'entrance', effect: 'pop', easing: 'easeOutBack', duration: 500, textMode: 'word', stagger: 90 },
  { id: 'wordsBlur', label: 'Word blur', kind: 'entrance', effect: 'blur', easing: 'easeOut', duration: 600, textMode: 'word', stagger: 110 },
  { id: 'lineSlide', label: 'Line by line', kind: 'entrance', effect: 'baseline', easing: 'easeOutQuart', duration: 700, textMode: 'line', stagger: 180 },
];

export const EMPHASIS_PRESETS: PresetItem[] = [
  { id: 'pulse', label: 'Pulse', kind: 'emphasis', effect: 'pulse', easing: 'easeInOut', duration: 700 },
  { id: 'heartbeat', label: 'Heartbeat', kind: 'emphasis', effect: 'heartbeat', easing: 'linear', duration: 1200 },
  { id: 'shake', label: 'Shake', kind: 'emphasis', effect: 'shake', easing: 'linear', duration: 700 },
  { id: 'wobble', label: 'Wobble', kind: 'emphasis', effect: 'wobble', easing: 'linear', duration: 1000 },
  { id: 'swing', label: 'Swing', kind: 'emphasis', effect: 'swingEmph', easing: 'linear', duration: 1000 },
  { id: 'jello', label: 'Jello', kind: 'emphasis', effect: 'jello', easing: 'linear', duration: 900 },
  { id: 'hop', label: 'Bounce', kind: 'emphasis', effect: 'hop', easing: 'linear', duration: 900 },
  { id: 'tada', label: 'Tada', kind: 'emphasis', effect: 'tada', easing: 'linear', duration: 1000 },
  { id: 'rubber', label: 'Rubber band', kind: 'emphasis', effect: 'rubber', easing: 'linear', duration: 900 },
  { id: 'flash', label: 'Flash', kind: 'emphasis', effect: 'flash', easing: 'linear', duration: 900 },
  { id: 'blink', label: 'Blink', kind: 'emphasis', effect: 'blink', easing: 'linear', duration: 600 },
  { id: 'glow', label: 'Glow', kind: 'emphasis', effect: 'glow', easing: 'easeInOut', duration: 900 },
  { id: 'spinEmph', label: 'Spin', kind: 'emphasis', effect: 'spinEmph', easing: 'easeInOut', duration: 1000 },
  { id: 'grow', label: 'Grow / shrink', kind: 'emphasis', effect: 'grow', easing: 'easeInOut', duration: 600 },
  { id: 'fadeTo', label: 'Transparency', kind: 'emphasis', effect: 'fadeTo', easing: 'easeInOut', duration: 600 },
  { id: 'hueShift', label: 'Color cycle', kind: 'emphasis', effect: 'hueShift', easing: 'linear', duration: 2000 },
  { id: 'float', label: 'Float (loop)', kind: 'emphasis', effect: 'float', easing: 'linear', duration: 3000, repeat: 0 },
  { id: 'breathe', label: 'Breathe (loop)', kind: 'emphasis', effect: 'breathe', easing: 'linear', duration: 3000, repeat: 0 },
  { id: 'teeter', label: 'Teeter (loop)', kind: 'emphasis', effect: 'teeter', easing: 'linear', duration: 2000, repeat: 0 },
  { id: 'sway', label: 'Sway (loop)', kind: 'emphasis', effect: 'sway', easing: 'linear', duration: 2400, repeat: 0 },
  { id: 'wiggle', label: 'Wiggle (loop)', kind: 'emphasis', effect: 'wiggle', easing: 'linear', duration: 1500, repeat: 0 },
  { id: 'spinLoop', label: 'Rotate (loop)', kind: 'emphasis', effect: 'spinEmph', easing: 'linear', duration: 6000, repeat: 0 },
];

export const EXIT_PRESETS: PresetItem[] = [
  { id: 'fade', label: 'Fade out', kind: 'exit', effect: 'fade', easing: 'easeIn', duration: 600 },
  { id: 'sink', label: 'Sink', kind: 'exit', effect: 'rise', easing: 'easeInQuart', duration: 700 },
  { id: 'pan', label: 'Pan out', kind: 'exit', effect: 'pan', easing: 'easeInQuart', duration: 800, direction: 'right' },
  { id: 'slide', label: 'Slide out', kind: 'exit', effect: 'slide', easing: 'easeInCirc', duration: 600, direction: 'right' },
  { id: 'fly', label: 'Fly out', kind: 'exit', effect: 'fly', easing: 'easeInExpo', duration: 900, direction: 'right' },
  { id: 'pop', label: 'Pop out', kind: 'exit', effect: 'pop', easing: 'easeInBack', duration: 500 },
  { id: 'zoom', label: 'Zoom out', kind: 'exit', effect: 'zoom', easing: 'easeInQuart', duration: 600, direction: 'in' },
  { id: 'zoomBig', label: 'Zoom past', kind: 'exit', effect: 'zoom', easing: 'easeInQuart', duration: 700, direction: 'out', amount: 2.2 },
  { id: 'wipe', label: 'Wipe', kind: 'exit', effect: 'wipe', easing: 'easeInOutQuart', duration: 700, direction: 'left' },
  { id: 'iris', label: 'Iris', kind: 'exit', effect: 'iris', easing: 'easeInOutQuad', duration: 800 },
  { id: 'blur', label: 'Blur out', kind: 'exit', effect: 'blur', easing: 'easeIn', duration: 700 },
  { id: 'spin', label: 'Spin out', kind: 'exit', effect: 'spin', easing: 'easeInBack', duration: 900 },
  { id: 'flip', label: 'Flip out', kind: 'exit', effect: 'flip', easing: 'easeInBack', duration: 800, direction: 'left' },
  { id: 'drop', label: 'Fall', kind: 'exit', effect: 'tumble', easing: 'easeInQuad', duration: 900 },
  { id: 'stretch', label: 'Shrink', kind: 'exit', effect: 'stretch', easing: 'easeInQuart', duration: 700, direction: 'left' },
  { id: 'neon', label: 'Flicker', kind: 'exit', effect: 'flicker', easing: 'linear', duration: 900 },
  { id: 'baseline', label: 'Baseline', kind: 'exit', effect: 'baseline', easing: 'easeInQuart', duration: 700 },
  { id: 'disappear', label: 'Disappear', kind: 'exit', effect: 'appear', easing: 'linear', duration: 50 },
  { id: 'wordsOut', label: 'Words out', kind: 'exit', effect: 'rise', easing: 'easeInBack', duration: 400, textMode: 'word', stagger: 70 },
];

export const MOTION_PRESETS: PresetItem[] = [
  { id: 'line', label: 'Line', kind: 'motion', effect: 'path', easing: 'easeInOut', duration: 1500, pathPreset: 'line', direction: 'right' },
  { id: 'arc', label: 'Arc', kind: 'motion', effect: 'path', easing: 'easeInOut', duration: 1500, pathPreset: 'arc' },
  { id: 'circle', label: 'Circle', kind: 'motion', effect: 'path', easing: 'linear', duration: 3000, pathPreset: 'circle' },
  { id: 'orbit', label: 'Orbit (loop)', kind: 'motion', effect: 'path', easing: 'linear', duration: 4000, pathPreset: 'circle', repeat: 0 },
  { id: 'wave', label: 'Wave', kind: 'motion', effect: 'path', easing: 'linear', duration: 2000, pathPreset: 'wave' },
  { id: 'zigzag', label: 'Zigzag', kind: 'motion', effect: 'path', easing: 'linear', duration: 1800, pathPreset: 'zigzag' },
  { id: 'bounce', label: 'Bounce', kind: 'motion', effect: 'path', easing: 'linear', duration: 2000, pathPreset: 'bounce' },
  { id: 'figure8', label: 'Figure 8', kind: 'motion', effect: 'path', easing: 'linear', duration: 4000, pathPreset: 'figure8' },
  { id: 'spiral', label: 'Spiral', kind: 'motion', effect: 'path', easing: 'easeInOut', duration: 2500, pathPreset: 'spiral' },
  { id: 'square', label: 'Square', kind: 'motion', effect: 'path', easing: 'linear', duration: 3000, pathPreset: 'square' },
  { id: 'heart', label: 'Heart', kind: 'motion', effect: 'path', easing: 'linear', duration: 3500, pathPreset: 'heart' },
  { id: 'floatPath', label: 'Drift (loop)', kind: 'motion', effect: 'path', easing: 'easeInOut', duration: 5000, pathPreset: 'drift', repeat: 0, yoyo: true },
  { id: 'custom', label: 'Draw custom', kind: 'motion', effect: 'path', easing: 'easeInOut', duration: 2000, pathPreset: 'custom' },
];

export function makePathPreset(name: string, dir: Direction = 'right', size = 300): MotionPath {
  const pts: { x: number; y: number }[] = [];
  const N = 48;
  switch (name) {
    case 'line': {
      const [vx, vy] = dirVec(dir);
      return { points: [{ x: 0, y: 0 }, { x: vx * size, y: vy * size }], smooth: false, orient: false };
    }
    case 'arc':
      return { points: [{ x: 0, y: 0 }, { x: size / 2, y: -size / 2.5 }, { x: size, y: 0 }], smooth: true, orient: false };
    case 'circle':
      for (let i = 0; i <= N; i++) {
        const a = (i / N) * Math.PI * 2;
        pts.push({ x: Math.sin(a) * (size / 2), y: (1 - Math.cos(a)) * (-size / 4) });
      }
      return { points: pts, smooth: false, orient: false };
    case 'wave':
      for (let i = 0; i <= N; i++) pts.push({ x: (i / N) * size * 1.5, y: Math.sin((i / N) * Math.PI * 4) * (size / 6) });
      return { points: pts, smooth: false, orient: false };
    case 'zigzag':
      for (let i = 0; i <= 6; i++) pts.push({ x: (i / 6) * size * 1.4, y: i % 2 ? -size / 5 : 0 });
      return { points: pts, smooth: false, orient: false };
    case 'bounce':
      for (let i = 0; i <= N; i++) {
        const t = i / N;
        pts.push({ x: t * size * 1.5, y: -Math.abs(Math.sin(t * Math.PI * 3)) * (size / 2.5) * (1 - t * 0.6) });
      }
      return { points: pts, smooth: false, orient: false };
    case 'figure8':
      for (let i = 0; i <= N * 2; i++) {
        const a = (i / (N * 2)) * Math.PI * 2;
        pts.push({ x: Math.sin(a) * (size / 2), y: Math.sin(a) * Math.cos(a) * (size / 3) });
      }
      return { points: pts, smooth: false, orient: false };
    case 'spiral':
      for (let i = 0; i <= N * 2; i++) {
        const t = i / (N * 2);
        const a = t * Math.PI * 6;
        const r = t * (size / 2);
        pts.push({ x: Math.cos(a) * r - 0, y: Math.sin(a) * r });
      }
      return { points: pts, smooth: false, orient: false };
    case 'square':
      return { points: [{ x: 0, y: 0 }, { x: size, y: 0 }, { x: size, y: size }, { x: 0, y: size }, { x: 0, y: 0 }], smooth: false, orient: false };
    case 'heart':
      for (let i = 0; i <= N * 2; i++) {
        const a = (i / (N * 2)) * Math.PI * 2;
        const x = 16 * Math.sin(a) ** 3;
        const y = -(13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a));
        pts.push({ x: (x * size) / 34, y: ((y + 5) * size) / 34 });
      }
      return { points: pts, smooth: false, orient: false };
    case 'drift':
      return { points: [{ x: 0, y: 0 }, { x: size / 6, y: -size / 10 }, { x: size / 3, y: 0 }], smooth: true, orient: false };
    default:
      return { points: [{ x: 0, y: 0 }, { x: size, y: 0 }], smooth: true, orient: false };
  }
}

export const ALL_PRESETS = { entrance: ENTRANCE_PRESETS, emphasis: EMPHASIS_PRESETS, exit: EXIT_PRESETS, motion: MOTION_PRESETS };

export function effectLabel(a: Pick<Animation, 'kind' | 'effect'>) {
  const list = ALL_PRESETS[a.kind];
  return list.find((p) => p.effect === a.effect)?.label ?? a.effect;
}

export const KIND_COLORS: Record<AnimKind, string> = {
  entrance: '#10b981',
  emphasis: '#f59e0b',
  exit: '#ef4444',
  motion: '#3b82f6',
};

// ─────────── "Magic animate": one click animates the whole page ───────────
export interface PageStyle {
  id: string;
  label: string;
  preset: PresetItem;
  stagger: number;
  textPreset?: PresetItem;
}

const find = (list: PresetItem[], id: string) => list.find((p) => p.id === id)!;
export const PAGE_STYLES: PageStyle[] = [
  { id: 'rise', label: 'Rise', preset: find(ENTRANCE_PRESETS, 'rise'), stagger: 140, textPreset: find(ENTRANCE_PRESETS, 'rise') },
  { id: 'fade', label: 'Fade', preset: find(ENTRANCE_PRESETS, 'fade'), stagger: 160 },
  { id: 'pan', label: 'Pan', preset: find(ENTRANCE_PRESETS, 'pan'), stagger: 120 },
  { id: 'pop', label: 'Pop', preset: find(ENTRANCE_PRESETS, 'pop'), stagger: 120, textPreset: find(ENTRANCE_PRESETS, 'words') },
  { id: 'blur', label: 'Dreamy', preset: find(ENTRANCE_PRESETS, 'blur'), stagger: 200, textPreset: find(ENTRANCE_PRESETS, 'wordsBlur') },
  { id: 'baseline', label: 'Editorial', preset: find(ENTRANCE_PRESETS, 'wipe'), stagger: 150, textPreset: find(ENTRANCE_PRESETS, 'lineSlide') },
  { id: 'stomp', label: 'Stomp', preset: find(ENTRANCE_PRESETS, 'stomp'), stagger: 220 },
  { id: 'bounce', label: 'Bouncy', preset: find(ENTRANCE_PRESETS, 'bounce'), stagger: 130, textPreset: find(ENTRANCE_PRESETS, 'letters') },
  { id: 'tumble', label: 'Tumble', preset: find(ENTRANCE_PRESETS, 'tumble'), stagger: 150 },
  { id: 'type', label: 'Typewriter', preset: find(ENTRANCE_PRESETS, 'fade'), stagger: 150, textPreset: find(ENTRANCE_PRESETS, 'typewriter') },
  { id: 'neon', label: 'Neon', preset: find(ENTRANCE_PRESETS, 'neon'), stagger: 180 },
  { id: 'spring', label: 'Spring', preset: find(ENTRANCE_PRESETS, 'spring'), stagger: 110 },
];
