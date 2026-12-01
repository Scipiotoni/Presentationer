import type { DesignElement, GroupElement, Page } from './types';
import { deg2rad } from './util';

export interface Box {
  cx: number;
  cy: number;
  w: number;
  h: number;
  rot: number; // degrees
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const rotatePt = (x: number, y: number, deg: number) => {
  const a = deg2rad(deg);
  const c = Math.cos(a);
  const s = Math.sin(a);
  return { x: x * c - y * s, y: x * s + y * c };
};

/** Chain of elements from the top level down to the element with `id`. */
export function elementChain(els: DesignElement[], id: string): DesignElement[] | null {
  for (const el of els) {
    if (el.id === id) return [el];
    if (el.type === 'group') {
      const sub = elementChain(el.children, id);
      if (sub) return [el, ...sub];
    }
  }
  return null;
}

/** Absolute (page-space) box of an element, following parent group transforms. */
export function absBoxOfChain(chain: DesignElement[]): Box {
  let cx = 0;
  let cy = 0;
  let rot = 0;
  let parent: DesignElement | null = null;
  for (const el of chain) {
    const lcx = el.x + el.width / 2;
    const lcy = el.y + el.height / 2;
    if (!parent) {
      cx = lcx;
      cy = lcy;
      rot = el.rotation;
    } else {
      const v = rotatePt(lcx - parent.width / 2, lcy - parent.height / 2, rot);
      cx += v.x;
      cy += v.y;
      rot += el.rotation;
    }
    parent = el;
  }
  const last = chain[chain.length - 1];
  return { cx, cy, w: last.width, h: last.height, rot };
}

export function absBox(page: Page, id: string): Box | null {
  const chain = elementChain(page.elements, id);
  return chain ? absBoxOfChain(chain) : null;
}

/** Converts an absolute box into local x/y/rotation for an element whose parents are `parents`. */
export function localFromAbs(parents: DesignElement[], box: Box): { x: number; y: number; rotation: number; width: number; height: number } {
  if (!parents.length) return { x: box.cx - box.w / 2, y: box.cy - box.h / 2, rotation: box.rot, width: box.w, height: box.h };
  const pb = absBoxOfChain(parents);
  const p = parents[parents.length - 1];
  const v = rotatePt(box.cx - pb.cx, box.cy - pb.cy, -pb.rot);
  const lcx = v.x + p.width / 2;
  const lcy = v.y + p.height / 2;
  return { x: lcx - box.w / 2, y: lcy - box.h / 2, rotation: box.rot - pb.rot, width: box.w, height: box.h };
}

export function boxCorners(b: Box) {
  return [
    [-b.w / 2, -b.h / 2],
    [b.w / 2, -b.h / 2],
    [b.w / 2, b.h / 2],
    [-b.w / 2, b.h / 2],
  ].map(([x, y]) => {
    const p = rotatePt(x, y, b.rot);
    return { x: b.cx + p.x, y: b.cy + p.y };
  });
}

export function boxAabb(b: Box): Rect {
  const c = boxCorners(b);
  const xs = c.map((p) => p.x);
  const ys = c.map((p) => p.y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

export function unionRect(rs: Rect[]): Rect | null {
  if (!rs.length) return null;
  const x = Math.min(...rs.map((r) => r.x));
  const y = Math.min(...rs.map((r) => r.y));
  return { x, y, w: Math.max(...rs.map((r) => r.x + r.w)) - x, h: Math.max(...rs.map((r) => r.y + r.h)) - y };
}

export const rectIntersects = (a: Rect, b: Rect) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

/** Element AABB in its parent's local coordinates. */
export function localAabb(el: DesignElement): Rect {
  return boxAabb({ cx: el.x + el.width / 2, cy: el.y + el.height / 2, w: el.width, h: el.height, rot: el.rotation });
}

/** Re-fits a group's box around its children (children keep their visual position). */
export function fitGroup(g: GroupElement) {
  if (!g.children.length) return;
  const r = unionRect(g.children.map(localAabb))!;
  if (Math.abs(r.x) < 0.01 && Math.abs(r.y) < 0.01 && Math.abs(r.w - g.width) < 0.01 && Math.abs(r.h - g.height) < 0.01) return;
  const oldC = { x: g.x + g.width / 2, y: g.y + g.height / 2 };
  const d = rotatePt(r.x + r.w / 2 - g.width / 2, r.y + r.h / 2 - g.height / 2, g.rotation);
  for (const c of g.children) {
    c.x -= r.x;
    c.y -= r.y;
  }
  g.width = r.w;
  g.height = r.h;
  g.x = oldC.x + d.x - r.w / 2;
  g.y = oldC.y + d.y - r.h / 2;
}

/** Scales an element's size-dependent properties (used when resizing groups / multi-selections). */
export function scaleElementContent(el: DesignElement, sx: number, sy: number) {
  const s = Math.sqrt(Math.abs(sx * sy));
  switch (el.type) {
    case 'text':
      el.style.fontSize = Math.max(1, el.style.fontSize * s);
      if (el.style.strokeWidth) el.style.strokeWidth *= s;
      if (el.style.background) el.style.background.padding *= s;
      break;
    case 'shape':
      if (el.stroke) el.stroke.width *= s;
      if (el.params.radius) el.params.radius *= s;
      if (el.text) el.text.style.fontSize *= s;
      break;
    case 'line':
      el.stroke.width *= s;
      break;
    case 'chart':
      el.options.fontSize *= s;
      break;
    case 'table':
      el.style.fontSize *= s;
      el.style.padding *= s;
      break;
    case 'image':
    case 'video':
    case 'embed':
      if (el.radius) el.radius *= s;
      break;
    case 'group':
      for (const c of el.children) {
        c.x *= sx;
        c.y *= sy;
        c.width *= sx;
        c.height *= sy;
        scaleElementContent(c, sx, sy);
      }
      break;
  }
  if (el.shadow) {
    el.shadow.blur *= s;
    el.shadow.x *= s;
    el.shadow.y *= s;
  }
}
