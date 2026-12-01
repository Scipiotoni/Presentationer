// Easing functions: named presets, cubic-bezier(), steps() and a physical spring.
export type EaseFn = (t: number) => number;

const c1 = 1.70158;
const c2 = c1 * 1.525;
const c3 = c1 + 1;
const c4 = (2 * Math.PI) / 3;
const c5 = (2 * Math.PI) / 4.5;

function bounceOut(x: number) {
  const n1 = 7.5625;
  const d1 = 2.75;
  if (x < 1 / d1) return n1 * x * x;
  if (x < 2 / d1) return n1 * (x -= 1.5 / d1) * x + 0.75;
  if (x < 2.5 / d1) return n1 * (x -= 2.25 / d1) * x + 0.9375;
  return n1 * (x -= 2.625 / d1) * x + 0.984375;
}

export const EASINGS: Record<string, EaseFn> = {
  linear: (t) => t,
  ease: cubicBezier(0.25, 0.1, 0.25, 1),
  easeIn: (t) => t * t * t,
  easeOut: (t) => 1 - (1 - t) ** 3,
  easeInOut: (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2),
  easeInQuad: (t) => t * t,
  easeOutQuad: (t) => 1 - (1 - t) * (1 - t),
  easeInOutQuad: (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2),
  easeInQuart: (t) => t ** 4,
  easeOutQuart: (t) => 1 - (1 - t) ** 4,
  easeInOutQuart: (t) => (t < 0.5 ? 8 * t ** 4 : 1 - (-2 * t + 2) ** 4 / 2),
  easeInExpo: (t) => (t === 0 ? 0 : 2 ** (10 * t - 10)),
  easeOutExpo: (t) => (t === 1 ? 1 : 1 - 2 ** (-10 * t)),
  easeInOutExpo: (t) => (t === 0 ? 0 : t === 1 ? 1 : t < 0.5 ? 2 ** (20 * t - 10) / 2 : (2 - 2 ** (-20 * t + 10)) / 2),
  easeInCirc: (t) => 1 - Math.sqrt(1 - t * t),
  easeOutCirc: (t) => Math.sqrt(1 - (t - 1) ** 2),
  easeInOutCirc: (t) => (t < 0.5 ? (1 - Math.sqrt(1 - (2 * t) ** 2)) / 2 : (Math.sqrt(1 - (-2 * t + 2) ** 2) + 1) / 2),
  easeInBack: (t) => c3 * t ** 3 - c1 * t * t,
  easeOutBack: (t) => 1 + c3 * (t - 1) ** 3 + c1 * (t - 1) ** 2,
  easeInOutBack: (t) =>
    t < 0.5 ? ((2 * t) ** 2 * ((c2 + 1) * 2 * t - c2)) / 2 : ((2 * t - 2) ** 2 * ((c2 + 1) * (t * 2 - 2) + c2) + 2) / 2,
  easeInElastic: (t) => (t === 0 ? 0 : t === 1 ? 1 : -(2 ** (10 * t - 10)) * Math.sin((t * 10 - 10.75) * c4)),
  easeOutElastic: (t) => (t === 0 ? 0 : t === 1 ? 1 : 2 ** (-10 * t) * Math.sin((t * 10 - 0.75) * c4) + 1),
  easeInOutElastic: (t) =>
    t === 0 ? 0 : t === 1 ? 1 : t < 0.5
      ? -(2 ** (20 * t - 10) * Math.sin((20 * t - 11.125) * c5)) / 2
      : (2 ** (-20 * t + 10) * Math.sin((20 * t - 11.125) * c5)) / 2 + 1,
  easeInBounce: (t) => 1 - bounceOut(1 - t),
  easeOutBounce: bounceOut,
  easeInOutBounce: (t) => (t < 0.5 ? (1 - bounceOut(1 - 2 * t)) / 2 : (1 + bounceOut(2 * t - 1)) / 2),
  spring: spring(1, 100, 12),
  springBouncy: spring(1, 180, 8),
  springSoft: spring(1, 60, 14),
  hold: (t) => (t < 1 ? 0 : 1),
};

export const EASING_GROUPS: { label: string; items: { id: string; label: string }[] }[] = [
  { label: 'Basic', items: [{ id: 'linear', label: 'Linear' }, { id: 'ease', label: 'Ease' }, { id: 'easeIn', label: 'Ease in' }, { id: 'easeOut', label: 'Ease out' }, { id: 'easeInOut', label: 'Ease in-out' }] },
  { label: 'Smooth', items: [{ id: 'easeOutQuad', label: 'Gentle out' }, { id: 'easeInOutQuad', label: 'Gentle in-out' }, { id: 'easeOutQuart', label: 'Strong out' }, { id: 'easeInOutQuart', label: 'Strong in-out' }, { id: 'easeOutExpo', label: 'Expo out' }, { id: 'easeInOutExpo', label: 'Expo in-out' }, { id: 'easeOutCirc', label: 'Circ out' }] },
  { label: 'Playful', items: [{ id: 'easeOutBack', label: 'Overshoot' }, { id: 'easeInBack', label: 'Anticipate' }, { id: 'easeInOutBack', label: 'Back in-out' }, { id: 'easeOutBounce', label: 'Bounce' }, { id: 'easeOutElastic', label: 'Elastic' }, { id: 'easeInOutElastic', label: 'Elastic in-out' }] },
  { label: 'Physics', items: [{ id: 'spring', label: 'Spring' }, { id: 'springBouncy', label: 'Bouncy spring' }, { id: 'springSoft', label: 'Soft spring' }] },
  { label: 'Other', items: [{ id: 'hold', label: 'Hold (jump)' }, { id: 'steps(5)', label: 'Steps (5)' }, { id: 'cubic-bezier(0.7,0,0.2,1)', label: 'Custom bezier' }] },
];

/** Cubic bezier solver (same as CSS cubic-bezier). */
export function cubicBezier(x1: number, y1: number, x2: number, y2: number): EaseFn {
  const cx = 3 * x1;
  const bx = 3 * (x2 - x1) - cx;
  const ax = 1 - cx - bx;
  const cy = 3 * y1;
  const by = 3 * (y2 - y1) - cy;
  const ay = 1 - cy - by;
  const sx = (t: number) => ((ax * t + bx) * t + cx) * t;
  const sy = (t: number) => ((ay * t + by) * t + cy) * t;
  const dx = (t: number) => (3 * ax * t + 2 * bx) * t + cx;
  return (x) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let t = x;
    for (let i = 0; i < 8; i++) {
      const e = sx(t) - x;
      if (Math.abs(e) < 1e-5) break;
      const d = dx(t);
      if (Math.abs(d) < 1e-6) break;
      t -= e / d;
    }
    t = Math.min(1, Math.max(0, t));
    return sy(t);
  };
}

/** Damped spring normalised to settle at t = 1. */
export function spring(mass: number, stiffness: number, damping: number): EaseFn {
  const w0 = Math.sqrt(stiffness / mass);
  const zeta = damping / (2 * Math.sqrt(stiffness * mass));
  const wd = w0 * Math.sqrt(Math.max(0, 1 - zeta * zeta));
  // Map t = 0..1 onto the time the spring needs to settle within ~1%.
  const settle = 4.6 / (Math.min(zeta, 1) * w0);
  return (t) => {
    if (t >= 1) return 1;
    const s = t * settle;
    if (zeta < 1) return 1 - Math.exp(-zeta * w0 * s) * (Math.cos(wd * s) + ((zeta * w0) / wd) * Math.sin(wd * s));
    return 1 - Math.exp(-w0 * s) * (1 + w0 * s);
  };
}

const cache = new Map<string, EaseFn>();
export function getEasing(name: string | undefined): EaseFn {
  if (!name) return EASINGS.easeOut;
  const named = EASINGS[name];
  if (named) return named;
  const hit = cache.get(name);
  if (hit) return hit;
  let fn: EaseFn = EASINGS.easeOut;
  const cb = /^cubic-bezier\(([^)]+)\)$/.exec(name);
  if (cb) {
    const [a, b, c, d] = cb[1].split(',').map(Number);
    if ([a, b, c, d].every(Number.isFinite)) fn = cubicBezier(a, b, c, d);
  }
  const st = /^steps\((\d+)\)$/.exec(name);
  if (st) {
    const n = Math.max(1, Number(st[1]));
    fn = (t) => (t >= 1 ? 1 : Math.floor(t * n) / n);
  }
  cache.set(name, fn);
  return fn;
}

export function easingLabel(name: string) {
  for (const g of EASING_GROUPS) for (const i of g.items) if (i.id === name) return i.label;
  if (name.startsWith('cubic-bezier')) return 'Custom bezier';
  if (name.startsWith('steps')) return name;
  return name;
}
