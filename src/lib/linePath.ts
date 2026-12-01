// Geometry of multi-point lines: sharp corners, rounded corners and smooth curves through the points.
import type { LineElement, LinePoint, LinePointType } from './types';
import { rotatePt } from './geometry';

interface Pt { x: number; y: number }
interface APt extends Pt { type: LinePointType; amount: number }

const sub = (a: Pt, b: Pt): Pt => ({ x: a.x - b.x, y: a.y - b.y });
const add = (a: Pt, b: Pt): Pt => ({ x: a.x + b.x, y: a.y + b.y });
const mul = (a: Pt, k: number): Pt => ({ x: a.x * k, y: a.y * k });
const len = (a: Pt) => Math.hypot(a.x, a.y);
const norm = (a: Pt): Pt => { const l = len(a) || 1; return { x: a.x / l, y: a.y / l }; };
const same = (a: Pt, b: Pt) => Math.abs(a.x - b.x) < 1e-6 && Math.abs(a.y - b.y) < 1e-6;
const f = (n: number) => Math.round(n * 100) / 100;

export const DEFAULT_AMOUNT = 0.6;

/** Points of a line in its own pixel space (legacy two-point / curved lines included). */
export function linePoints(el: LineElement): LinePoint[] {
  if (el.points && el.points.length >= 2) return el.points;
  const h = 0.5;
  if (!el.curve) return [{ x: 0, y: h, type: 'sharp' }, { x: 1, y: h, type: 'sharp' }];
  // The old single-bend curve: its quadratic midpoint becomes a smooth point.
  const cy = (el.height / 2 - el.curve * el.width * 0.5) / el.height;
  return [{ x: 0, y: h, type: 'sharp' }, { x: 0.5, y: (h + cy) / 2, type: 'smooth', amount: 1 }, { x: 1, y: h, type: 'sharp' }];
}

/**
 * SVG path through the points. Smooth points get Catmull-Rom style tangents scaled by their amount;
 * round points get a corner arc whose size scales with their amount; sharp points are corners.
 * `inset0` / `inset1` pull the ends back (so open arrowheads don't show the line through them).
 */
export function buildLinePath(pts: APt[], inset0 = 0, inset1 = 0) {
  const n = pts.length;
  const tan = pts.map((p, i) => {
    const a = pts[Math.max(0, i - 1)];
    const b = pts[Math.min(n - 1, i + 1)];
    return mul(sub(b, a), 0.5);
  });
  // Corner points for rounded corners.
  const corner = pts.map((p, i) => {
    if (p.type !== 'round' || i === 0 || i === n - 1) return null;
    const dIn = sub(p, pts[i - 1]);
    const dOut = sub(pts[i + 1], p);
    const r = Math.min(len(dIn), len(dOut)) * 0.5 * Math.max(0, Math.min(1, p.amount));
    return { in: sub(p, mul(norm(dIn), r)), out: add(p, mul(norm(dOut), r)) };
  });
  const ctrlOut = (i: number) => (pts[i].type === 'smooth' ? add(pts[i], mul(tan[i], pts[i].amount * 0.5)) : pts[i]);
  const ctrlIn = (i: number) => (pts[i].type === 'smooth' ? sub(pts[i], mul(tan[i], pts[i].amount * 0.5)) : pts[i]);

  const segs: { from: Pt; c1: Pt; c2: Pt; to: Pt }[] = [];
  for (let i = 0; i < n - 1; i++) {
    const from = corner[i]?.out ?? pts[i];
    const to = corner[i + 1]?.in ?? pts[i + 1];
    segs.push({ from, c1: corner[i] ? from : ctrlOut(i), c2: corner[i + 1] ? to : ctrlIn(i + 1), to });
  }
  // Direction at each end (used for arrowheads), from the curve's tangent.
  const startDir = norm(sub(!same(segs[0].c1, segs[0].from) ? segs[0].c1 : !same(segs[0].c2, segs[0].from) ? segs[0].c2 : segs[0].to, segs[0].from));
  const last = segs[segs.length - 1];
  const endDir = norm(sub(last.to, !same(last.c2, last.to) ? last.c2 : !same(last.c1, last.to) ? last.c1 : last.from));
  // Pull the ends back.
  if (inset0) segs[0].from = add(segs[0].from, mul(startDir, Math.min(inset0, len(sub(segs[0].to, segs[0].from)) * 0.9)));
  if (inset1) last.to = sub(last.to, mul(endDir, Math.min(inset1, len(sub(last.to, last.from)) * 0.9)));

  let d = `M${f(segs[0].from.x)} ${f(segs[0].from.y)}`;
  segs.forEach((s, i) => {
    const straight = same(s.c1, s.from) && same(s.c2, s.to);
    d += straight ? ` L${f(s.to.x)} ${f(s.to.y)}` : ` C${f(s.c1.x)} ${f(s.c1.y)} ${f(s.c2.x)} ${f(s.c2.y)} ${f(s.to.x)} ${f(s.to.y)}`;
    const c = corner[i + 1];
    if (c) d += ` Q${f(pts[i + 1].x)} ${f(pts[i + 1].y)} ${f(c.out.x)} ${f(c.out.y)}`;
  });
  const deg = (v: Pt) => (Math.atan2(v.y, v.x) * 180) / Math.PI;
  return { d, start: pts[0] as Pt, end: pts[n - 1] as Pt, a0: deg(startDir), a1: deg(endDir) };
}

/** Points in the line's pixel space, with defaults filled in. */
export function absPoints(el: LineElement): APt[] {
  return linePoints(el).map((p) => ({ x: p.x * el.width, y: p.y * el.height, type: p.type, amount: p.amount ?? DEFAULT_AMOUNT }));
}

/**
 * Resizes the line's box to fit its points (plus room for the stroke and ends), keeping the
 * points where they are on the page. Works in the parent's frame, so rotation and groups are fine.
 */
export function refitLine(el: LineElement) {
  if (!el.points || el.points.length < 2) return;
  const pts = el.points.map((p) => ({ x: p.x * el.width, y: p.y * el.height }));
  const pad = Math.max(12, el.stroke.width * 3);
  const minX = Math.min(...pts.map((p) => p.x)) - pad;
  const maxX = Math.max(...pts.map((p) => p.x)) + pad;
  const minY = Math.min(...pts.map((p) => p.y)) - pad;
  const maxY = Math.max(...pts.map((p) => p.y)) + pad;
  const w = Math.max(1, maxX - minX);
  const h = Math.max(1, maxY - minY);
  // Shift of the box centre, in the line's own frame, rotated into the parent's frame.
  const d = rotatePt(minX + w / 2 - el.width / 2, minY + h / 2 - el.height / 2, el.rotation);
  const cx = el.x + el.width / 2 + d.x;
  const cy = el.y + el.height / 2 + d.y;
  el.points = el.points.map((p, i) => ({ ...p, x: (pts[i].x - minX) / w, y: (pts[i].y - minY) / h }));
  el.width = w;
  el.height = h;
  el.x = cx - w / 2;
  el.y = cy - h / 2;
  el.curve = 0;
}

/** Gives a line explicit points (converting a two-point or single-curve line). */
export function ensurePoints(el: LineElement) {
  if (!el.points || el.points.length < 2) {
    el.points = linePoints(el).map((p) => ({ ...p }));
    el.curve = 0;
  }
}
