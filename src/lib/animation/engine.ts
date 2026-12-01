import type { Animation, AnimProp, DesignElement, Keyframe, Page } from '../types';
import { getEasing } from '../easing';
import { EFFECTS, IDENTITY, type AnimState, type EffectCtx } from './presets';
import { mixColors } from '../color';
import { clamp } from '../util';

export interface ScheduledAnim {
  anim: Animation;
  start: number;
  /** Duration of one iteration including text stagger. */
  iter: number;
  /** Total length (one iteration for infinite loops). */
  total: number;
  end: number;
  step: number;
  infinite: boolean;
  units: number;
  disabled?: boolean;
  /** Played backwards (toggled off by an interaction). */
  reverse?: boolean;
}

/** Runtime control of one animation by interactions (play / toggle buttons). */
export interface AnimControl {
  /** Page time the (re)play starts at. */
  start: number;
  /** Play backwards, ending in the state before the animation. */
  reverse?: boolean;
  /** Stopped: the element is shown as if the animation did not exist (looping animations). */
  off?: boolean;
}

export interface Schedule {
  items: ScheduledAnim[];
  byElement: Map<string, ScheduledAnim[]>;
  stepCount: number;
  /** Time everything (non-looping) has finished. */
  end: number;
  /** Auto-mode start time for each click step (index 0 = page start). */
  stepTimes: number[];
}

// ─────────── element lookup helpers ───────────
export function walkElements(els: DesignElement[], fn: (el: DesignElement, parent: DesignElement | null) => void, parent: DesignElement | null = null) {
  for (const el of els) {
    fn(el, parent);
    if (el.type === 'group') walkElements(el.children, fn, el);
  }
}

export function findElement(els: DesignElement[], id: string): DesignElement | null {
  for (const el of els) {
    if (el.id === id) return el;
    if (el.type === 'group') {
      const f = findElement(el.children, id);
      if (f) return f;
    }
  }
  return null;
}

const textCache = new Map<string, string>();
function plainText(html: string) {
  let t = textCache.get(html);
  if (t === undefined) {
    t = html.replace(/<(br|\/div|\/p|\/li)[^>]*>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&[a-z]+;/g, 'x');
    if (textCache.size > 500) textCache.clear();
    textCache.set(html, t);
  }
  return t;
}

export function elementHtml(el: DesignElement): string | null {
  if (el.type === 'text') return el.html;
  if (el.type === 'shape' && el.text) return el.text.html;
  return null;
}

export function unitCount(el: DesignElement, mode: Animation['textMode']): number {
  const html = elementHtml(el);
  if (!html || !mode || mode === 'whole') return 1;
  const text = plainText(html);
  if (mode === 'letter') return Math.max(1, text.replace(/\s/g, '').length);
  if (mode === 'word') return Math.max(1, text.split(/\s+/).filter(Boolean).length);
  return Math.max(1, text.split('\n').filter((l) => l.trim()).length);
}

export function animIteration(anim: Animation, el: DesignElement | null) {
  const units = el && anim.kind !== 'motion' ? unitCount(el, anim.textMode) : 1;
  return { units, iter: anim.duration + (units - 1) * (anim.stagger ?? 60) };
}

/**
 * Computes absolute start/end times for every animation on a page.
 * - auto mode (stepStarts = null): click steps run right after the previous step finishes.
 * - presentation mode: stepStarts[k] is the page time at which click step k was triggered (undefined = not yet).
 */
export function buildSchedule(
  page: Page,
  stepStarts: (number | undefined)[] | null = null,
  triggerStarts: Record<string, number> | null = null,
  opts: { includeDisabled?: boolean; control?: Record<string, AnimControl> } = {},
): Schedule {
  const items: ScheduledAnim[] = [];
  let step = 0;
  let stepStart = 0;
  let prevBase = 0;
  let maxEndInStep = 0;
  let maxEndAll = 0;
  let hasPrevInStep = false;
  const stepTimes = [0];
  // Interactions can replay, reverse or stop an animation without moving the rest of the sequence.
  const push = (it: ScheduledAnim) => {
    const c = opts.control?.[it.anim.id];
    if (!c) return items.push(it);
    if (c.off) return;
    items.push({ ...it, start: c.start, end: c.start + it.total, reverse: c.reverse });
  };
  for (const anim of page.animations) {
    if (anim.disabled && !opts.includeDisabled) continue;
    const el = findElement(page.elements, anim.elementId);
    if (!el) continue;
    if (anim.start === 'onTrigger') {
      // Interactive animations: only run when an interaction fires them.
      const { units, iter } = animIteration(anim, el);
      const infinite = anim.repeat === 0;
      const total = infinite ? iter : iter * Math.max(1, anim.repeat);
      const start = (triggerStarts?.[anim.id] ?? Infinity) + Math.max(0, anim.delay);
      push({ anim, start, iter, total, end: start + total, step: -1, infinite, units });
      continue;
    }
    let base: number;
    if (anim.start === 'onClick') {
      step++;
      stepStart = stepStarts ? stepStarts[step] ?? Infinity : maxEndAll;
      stepTimes[step] = stepStarts ? stepStart : maxEndAll;
      base = stepStart;
      maxEndInStep = stepStart;
      hasPrevInStep = false;
    } else if (anim.start === 'withPrevious') {
      base = hasPrevInStep ? prevBase : stepStart;
    } else {
      base = hasPrevInStep ? maxEndInStep : stepStart;
    }
    const { units, iter } = animIteration(anim, el);
    const infinite = anim.repeat === 0;
    const total = infinite ? iter : iter * Math.max(1, anim.repeat);
    const start = base + Math.max(0, anim.delay);
    const end = start + total;
    push({ anim, start, iter, total, end, step, infinite, units, disabled: anim.disabled });
    prevBase = base;
    hasPrevInStep = true;
    if (Number.isFinite(end)) {
      maxEndInStep = Math.max(maxEndInStep, end);
      maxEndAll = Math.max(maxEndAll, end);
    }
  }
  const byElement = new Map<string, ScheduledAnim[]>();
  for (const it of items) {
    const arr = byElement.get(it.anim.elementId) ?? [];
    arr.push(it);
    byElement.set(it.anim.elementId, arr);
  }
  for (const arr of byElement.values()) arr.sort((a, b) => a.start - b.start);
  return { items, byElement, stepCount: step, end: maxEndAll, stepTimes };
}

// ─────────── state composition ───────────
function combine(into: AnimState, s: Partial<AnimState>) {
  if (s.tx) into.tx += s.tx;
  if (s.ty) into.ty += s.ty;
  if (s.scale !== undefined) into.scale *= s.scale;
  if (s.sx !== undefined) into.sx *= s.sx;
  if (s.sy !== undefined) into.sy *= s.sy;
  if (s.rot) into.rot += s.rot;
  if (s.rotX) into.rotX += s.rotX;
  if (s.rotY) into.rotY += s.rotY;
  if (s.skewX) into.skewX += s.skewX;
  if (s.skewY) into.skewY += s.skewY;
  if (s.opacity !== undefined) into.opacity *= clamp(s.opacity, 0, 1);
  if (s.blur) into.blur = Math.max(into.blur, s.blur);
  if (s.brightness !== undefined) into.brightness *= s.brightness;
  if (s.hue) into.hue += s.hue;
  if (s.clip) into.clip = s.clip;
  if (s.originX !== undefined) into.originX = s.originX;
  if (s.originY !== undefined) into.originY = s.originY;
}

function iterProgress(it: ScheduledAnim, local: number) {
  const iterDur = Math.max(1, it.iter);
  let iter = Math.floor(local / iterDur);
  let r = (local - iter * iterDur) / iterDur;
  if (!it.infinite) {
    const reps = Math.max(1, it.anim.repeat);
    if (iter >= reps) {
      iter = reps - 1;
      r = 1;
    }
  }
  if (it.anim.yoyo && iter % 2 === 1) r = 1 - r;
  return { r, local: local - iter * iterDur };
}

export function effectState(anim: Animation, p: number, ctx: EffectCtx): Partial<AnimState> {
  const def = EFFECTS[anim.effect] ?? EFFECTS.fade;
  const e = getEasing(anim.easing)(clamp(p, 0, 1));
  const c: EffectCtx = { ...ctx, dir: anim.direction ?? (def.directions?.[0] ?? 'left'), amount: anim.amount, path: anim.path };
  return def.fn(anim.kind === 'exit' ? 1 - e : e, c);
}

export interface UnitAnim {
  item: ScheduledAnim;
  local: number; // ms since this iteration started
}

export interface ElementAnimResult {
  state: AnimState;
  visible: boolean;
  units: UnitAnim[];
}

export function ctxFor(el: DesignElement, pageW: number, pageH: number): EffectCtx {
  return { dir: 'left', x: el.x, y: el.y, w: el.width, h: el.height, pageW, pageH };
}

export function evaluateElement(el: DesignElement, items: ScheduledAnim[] | undefined, t: number, pageW: number, pageH: number): ElementAnimResult {
  const state: AnimState = { ...IDENTITY };
  if (!items?.length) return { state, visible: true, units: [] };
  const ctx = ctxFor(el, pageW, pageH);
  const firstVis = items.find((i) => i.anim.kind === 'entrance' || i.anim.kind === 'exit');
  let visible = firstVis ? firstVis.anim.kind !== 'entrance' : true;
  const units: UnitAnim[] = [];
  const isText = elementHtml(el) !== null;
  for (const it of items) {
    if (!(t >= it.start)) continue; // pending (also handles Infinity)
    const a = it.anim;
    if (it.reverse) {
      // Played backwards: runs from the finished state back to the state before the animation.
      const raw = t - it.start;
      if (raw >= it.total) {
        if (a.kind === 'entrance') visible = false;
        else if (a.kind === 'exit') visible = true;
        continue; // motion and held emphasis are back at rest
      }
      if (a.kind === 'entrance' || a.kind === 'exit') visible = true;
      const back = it.total - raw;
      if (isText && it.units > 1 && (a.kind === 'entrance' || a.kind === 'exit' || a.kind === 'emphasis')) {
        units.push({ item: it, local: Math.min(back, it.iter) });
        continue;
      }
      combine(state, effectState(a, iterProgress(it, back).r, ctx));
      continue;
    }
    const local = t - it.start;
    const done = !it.infinite && local >= it.total;
    if (a.kind === 'entrance') visible = true;
    if (done) {
      if (a.kind === 'exit') visible = false;
      else if (a.kind === 'motion') combine(state, effectState(a, a.yoyo && Math.max(1, a.repeat) % 2 === 0 ? 0 : 1, ctx));
      else if (a.kind === 'emphasis' && EFFECTS[a.effect]?.hold) combine(state, effectState(a, a.yoyo && Math.max(1, a.repeat) % 2 === 0 ? 0 : 1, ctx));
      continue;
    }
    if (a.kind === 'exit') visible = true;
    if (isText && it.units > 1 && (a.kind === 'entrance' || a.kind === 'exit' || a.kind === 'emphasis')) {
      units.push({ item: it, local: Math.min(local, it.iter) });
      continue;
    }
    const { r } = iterProgress(it, local);
    combine(state, effectState(a, r, ctx));
  }
  return { state, visible, units };
}

/** Per text-unit state (letter / word / line) for a running unit animation. */
export function unitState(u: UnitAnim, index: number, el: DesignElement, pageW: number, pageH: number): Partial<AnimState> {
  const a = u.item.anim;
  const unitLocal = u.local - index * (a.stagger ?? 60);
  const p = clamp(unitLocal / Math.max(1, a.duration), 0, 1);
  if (a.kind === 'entrance' && unitLocal < 0) return { opacity: 0 };
  const ctx = ctxFor(el, pageW, pageH);
  // Units are small: scale offsets down so letters do not fly across the whole page.
  ctx.x = 0;
  ctx.y = 0;
  ctx.w = el.width / Math.max(1, u.item.units / 2);
  ctx.h = el.height;
  ctx.pageW = el.width;
  ctx.pageH = el.height;
  return effectState(a, p, ctx);
}

export function stateTransform(s: AnimState) {
  const parts: string[] = [];
  if (s.tx || s.ty) parts.push(`translate(${s.tx.toFixed(2)}px, ${s.ty.toFixed(2)}px)`);
  if (s.rotX || s.rotY) parts.push('perspective(1200px)');
  if (s.rotX) parts.push(`rotateX(${s.rotX.toFixed(2)}deg)`);
  if (s.rotY) parts.push(`rotateY(${s.rotY.toFixed(2)}deg)`);
  if (s.rot) parts.push(`rotate(${s.rot.toFixed(2)}deg)`);
  const sx = s.scale * s.sx;
  const sy = s.scale * s.sy;
  if (sx !== 1 || sy !== 1) parts.push(`scale(${sx.toFixed(4)}, ${sy.toFixed(4)})`);
  if (s.skewX || s.skewY) parts.push(`skew(${s.skewX.toFixed(2)}deg, ${s.skewY.toFixed(2)}deg)`);
  return parts.join(' ');
}

// ─────────── keyframes ───────────
export const KEYFRAME_PROPS: { id: AnimProp; label: string; kind: 'number' | 'color'; unit?: string; step?: number }[] = [
  { id: 'x', label: 'X position', kind: 'number', unit: 'px' },
  { id: 'y', label: 'Y position', kind: 'number', unit: 'px' },
  { id: 'width', label: 'Width', kind: 'number', unit: 'px' },
  { id: 'height', label: 'Height', kind: 'number', unit: 'px' },
  { id: 'rotation', label: 'Rotation', kind: 'number', unit: '°' },
  { id: 'opacity', label: 'Opacity', kind: 'number', step: 0.05 },
  { id: 'scale', label: 'Scale', kind: 'number', step: 0.05 },
  { id: 'scaleX', label: 'Scale X', kind: 'number', step: 0.05 },
  { id: 'scaleY', label: 'Scale Y', kind: 'number', step: 0.05 },
  { id: 'skewX', label: 'Skew X', kind: 'number', unit: '°' },
  { id: 'skewY', label: 'Skew Y', kind: 'number', unit: '°' },
  { id: 'blur', label: 'Blur', kind: 'number', unit: 'px' },
  { id: 'brightness', label: 'Brightness', kind: 'number', step: 0.05 },
  { id: 'saturate', label: 'Saturation', kind: 'number', step: 0.05 },
  { id: 'hue', label: 'Hue shift', kind: 'number', unit: '°' },
  { id: 'fillColor', label: 'Fill color', kind: 'color' },
  { id: 'textColor', label: 'Text color', kind: 'color' },
  { id: 'radius', label: 'Corner radius', kind: 'number', unit: 'px' },
];

export function evalTrack(kfs: Keyframe[], t: number): number | string {
  if (kfs.length === 1 || t <= kfs[0].t) return kfs[0].v;
  const last = kfs[kfs.length - 1];
  if (t >= last.t) return last.v;
  let i = 0;
  while (i < kfs.length - 2 && kfs[i + 1].t <= t) i++;
  const a = kfs[i];
  const b = kfs[i + 1];
  const p = getEasing(a.ease)((t - a.t) / Math.max(1, b.t - a.t));
  if (typeof a.v === 'number' && typeof b.v === 'number') return a.v + (b.v - a.v) * p;
  return mixColors(String(a.v), String(b.v), clamp(p, 0, 1));
}

/** Base (non-keyframed) value of an animatable property. */
export function propValue(el: DesignElement, prop: AnimProp): number | string {
  switch (prop) {
    case 'x': case 'y': case 'width': case 'height': case 'rotation': case 'opacity': return el[prop];
    case 'radius': return 'radius' in el ? (el.radius as number) ?? 0 : el.type === 'shape' ? el.params.radius ?? 0 : 0;
    case 'fillColor':
      if (el.type === 'shape' || el.type === 'path') return el.fill.type === 'solid' ? el.fill.color : '#000000';
      if (el.type === 'icon') return el.color;
      if (el.type === 'text') return el.style.color;
      return '#000000';
    case 'textColor':
      if (el.type === 'text') return el.style.color;
      if (el.type === 'shape' && el.text) return el.text.style.color;
      return '#000000';
    case 'scale': case 'scaleX': case 'scaleY': case 'brightness': case 'saturate': return 1;
    default: return 0;
  }
}

export function hasKeyframes(el: DesignElement) {
  return !!el.keyframes && Object.values(el.keyframes).some((k) => k && k.length);
}

export interface KeyframeExtra {
  scale: number;
  scaleX: number;
  scaleY: number;
  skewX: number;
  skewY: number;
  blur: number;
  brightness: number;
  saturate: number;
  hue: number;
}

/** Returns the element with keyframed properties resolved at time t, plus extra transform values. */
export function applyKeyframes<T extends DesignElement>(el: T, t: number): { el: T; extra: KeyframeExtra | null } {
  if (!el.keyframes) return { el, extra: null };
  let out: T = el;
  let extra: KeyframeExtra | null = null;
  const touch = () => {
    if (out === el) out = { ...el };
    return out as DesignElement;
  };
  for (const [prop, kfs] of Object.entries(el.keyframes) as [AnimProp, Keyframe[]][]) {
    if (!kfs || !kfs.length) continue;
    const v = evalTrack(kfs, t);
    switch (prop) {
      case 'x': case 'y': case 'width': case 'height': case 'rotation': case 'opacity':
        (touch() as unknown as Record<string, number>)[prop] = Number(v);
        break;
      case 'radius': {
        const o = touch();
        if (o.type === 'shape') o.params = { ...o.params, radius: Number(v) };
        else if ('radius' in o || o.type === 'image' || o.type === 'video') (o as { radius?: number }).radius = Number(v);
        break;
      }
      case 'fillColor': {
        const o = touch();
        if (o.type === 'shape' || o.type === 'path') o.fill = { type: 'solid', color: String(v) };
        else if (o.type === 'icon') o.color = String(v);
        break;
      }
      case 'textColor': {
        const o = touch();
        if (o.type === 'text') o.style = { ...o.style, color: String(v) };
        else if (o.type === 'shape' && o.text) o.text = { ...o.text, style: { ...o.text.style, color: String(v) } };
        break;
      }
      default:
        extra ??= { scale: 1, scaleX: 1, scaleY: 1, skewX: 0, skewY: 0, blur: 0, brightness: 1, saturate: 1, hue: 0 };
        extra[prop as keyof KeyframeExtra] = Number(v);
    }
  }
  return { el: out, extra };
}

export function mergeExtra(state: AnimState, extra: KeyframeExtra | null): { state: AnimState; saturate: number } {
  if (!extra) return { state, saturate: 1 };
  return {
    state: {
      ...state,
      scale: state.scale * extra.scale,
      sx: state.sx * extra.scaleX,
      sy: state.sy * extra.scaleY,
      skewX: state.skewX + extra.skewX,
      skewY: state.skewY + extra.skewY,
      blur: Math.max(state.blur, extra.blur),
      brightness: state.brightness * extra.brightness,
      hue: state.hue + extra.hue,
    },
    saturate: extra.saturate,
  };
}

export function timingVisible(el: DesignElement, t: number) {
  if (!el.timing) return true;
  if (t < el.timing.start) return false;
  if (el.timing.end !== null && t >= el.timing.end) return false;
  return true;
}

/** Natural length of a page: max of its duration setting and everything that happens on it. */
export function pageContentEnd(page: Page) {
  const s = buildSchedule(page);
  let end = s.end;
  walkElements(page.elements, (el) => {
    if (el.keyframes) for (const k of Object.values(el.keyframes)) if (k?.length) end = Math.max(end, k[k.length - 1].t);
    if (el.timing?.end) end = Math.max(end, el.timing.end);
  });
  return end;
}
