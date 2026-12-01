// Page layouts (PowerPoint-style): placeholders for title / body / image etc. plus decorations.
// Applying a layout moves existing content into the matching placeholders instead of
// replacing it; empty slots get placeholder elements.
import type { Animation, DesignElement, Fill, Page, PlaceholderRole, TextStyle } from './types';
import { imageEl, placeholderImage, shapeEl, textEl, lineEl, cloneElement, DEFAULT_TEXT_STYLE } from './defaults';
import { fillColor } from './fill';
import { isDark, luminance } from './color';
import { scaleElementContent } from './geometry';
import { uid } from './util';

export interface LayoutCtx {
  W: number;
  H: number;
  ink: string;
  muted: string;
  accent: string;
  heading: string;
  body: string;
}

export interface BuiltinLayout {
  id: string;
  name: string;
  build: (c: LayoutCtx) => DesignElement[];
}

export interface SavedLayout {
  id: string;
  name: string;
  width: number;
  height: number;
  page: { background: Fill; elements: DesignElement[]; animations: Animation[] };
  createdAt: number;
}

function ph<T extends DesignElement>(role: PlaceholderRole, el: T): T {
  el.placeholder = role;
  el.name = `${role[0].toUpperCase()}${role.slice(1)} placeholder`;
  return el;
}
function deco<T extends DesignElement>(el: T): T {
  el.layoutDeco = true;
  el.name = el.name ?? 'Layout decoration';
  return el;
}

/** Common text styles scaled to the page size. */
function styles(c: LayoutCtx) {
  const u = Math.min(c.W, c.H) / 1080;
  const t = (size: number, extra: Partial<TextStyle> = {}): Partial<TextStyle> => ({ fontSize: Math.round(size * u), color: c.ink, ...extra });
  return {
    u,
    title: t(84, { fontFamily: c.heading, fontWeight: 800, lineHeight: 1.1 }),
    hero: t(120, { fontFamily: c.heading, fontWeight: 800, lineHeight: 1.05 }),
    subtitle: t(40, { fontFamily: c.body, color: c.muted, lineHeight: 1.3 }),
    body: t(36, { fontFamily: c.body, lineHeight: 1.45, list: 'bullet' }),
    plain: t(36, { fontFamily: c.body, lineHeight: 1.45 }),
    caption: t(28, { fontFamily: c.body, color: c.muted }),
    colHead: t(44, { fontFamily: c.heading, fontWeight: 700 }),
  };
}

const BODY = 'First key point\nSecond key point\nThird key point';

export const BUILTIN_LAYOUTS: BuiltinLayout[] = [
  {
    id: 'title', name: 'Title',
    build: (c) => {
      const s = styles(c);
      const w = c.W * 0.8;
      return [
        ph('title', textEl('Presentation title', (c.W - w) / 2, c.H * 0.34, w, { ...s.hero, align: 'center' })),
        deco(shapeEl('roundRect', c.W / 2 - 60 * s.u, c.H * 0.58, 120 * s.u, 10 * s.u, { type: 'solid', color: c.accent }, { params: { radius: 5 * s.u } })),
        ph('subtitle', textEl('Subtitle or presenter name', (c.W - w) / 2, c.H * 0.63, w, { ...s.subtitle, align: 'center' })),
      ];
    },
  },
  {
    id: 'titleContent', name: 'Title & content',
    build: (c) => {
      const s = styles(c);
      const m = c.W * 0.07;
      return [
        ph('title', textEl('Slide title', m, c.H * 0.1, c.W - m * 2, s.title)),
        deco(shapeEl('rect', m, c.H * 0.1 + 115 * s.u, 90 * s.u, 8 * s.u, { type: 'solid', color: c.accent })),
        ph('body', textEl(BODY, m, c.H * 0.32, c.W - m * 2, s.body)),
      ];
    },
  },
  {
    id: 'twoContent', name: 'Two columns',
    build: (c) => {
      const s = styles(c);
      const m = c.W * 0.07;
      const wide = c.W >= c.H;
      const gap = 60 * s.u;
      const cw = wide ? (c.W - m * 2 - gap) / 2 : c.W - m * 2;
      return [
        ph('title', textEl('Slide title', m, c.H * 0.1, c.W - m * 2, s.title)),
        ph('body', textEl(BODY, m, c.H * 0.32, cw, s.body)),
        ph('body', textEl(BODY, wide ? m + cw + gap : m, wide ? c.H * 0.32 : c.H * 0.62, cw, s.body)),
      ];
    },
  },
  {
    id: 'comparison', name: 'Comparison',
    build: (c) => {
      const s = styles(c);
      const m = c.W * 0.07;
      const wide = c.W >= c.H;
      const gap = 60 * s.u;
      const cw = wide ? (c.W - m * 2 - gap) / 2 : c.W - m * 2;
      const x2 = wide ? m + cw + gap : m;
      const y2 = wide ? 0 : c.H * 0.32;
      return [
        ph('title', textEl('Compare two options', m, c.H * 0.08, c.W - m * 2, s.title)),
        deco(shapeEl('roundRect', m, c.H * 0.28, cw, wide ? c.H * 0.6 : c.H * 0.28, { type: 'solid', color: c.accent + '14' }, { params: { radius: 24 * s.u } })),
        deco(shapeEl('roundRect', x2, c.H * 0.28 + y2, cw, wide ? c.H * 0.6 : c.H * 0.28, { type: 'solid', color: c.accent + '14' }, { params: { radius: 24 * s.u } })),
        ph('subtitle', textEl('Option A', m + 40 * s.u, c.H * 0.31, cw - 80 * s.u, s.colHead)),
        ph('body', textEl(BODY, m + 40 * s.u, c.H * 0.31 + 80 * s.u, cw - 80 * s.u, s.body)),
        ph('subtitle', textEl('Option B', x2 + 40 * s.u, c.H * 0.31 + y2, cw - 80 * s.u, s.colHead)),
        ph('body', textEl(BODY, x2 + 40 * s.u, c.H * 0.31 + y2 + 80 * s.u, cw - 80 * s.u, s.body)),
      ];
    },
  },
  {
    id: 'section', name: 'Section header',
    build: (c) => {
      const s = styles(c);
      const m = c.W * 0.1;
      return [
        deco(shapeEl('rect', 0, 0, c.W * 0.04, c.H, { type: 'solid', color: c.accent })),
        ph('number', textEl('01', m, c.H * 0.26, c.W * 0.4, { ...s.title, color: c.accent, fontSize: Math.round(110 * s.u) })),
        ph('title', textEl('Section title', m, c.H * 0.42, c.W * 0.8, s.hero)),
        ph('subtitle', textEl('A short description of this section', m, c.H * 0.62, c.W * 0.7, s.subtitle)),
      ];
    },
  },
  {
    id: 'imageLeft', name: 'Image left',
    build: (c) => {
      const s = styles(c);
      const wide = c.W >= c.H;
      if (!wide) {
        return [
          ph('image', imageEl(placeholderImage(), 0, 0, c.W, c.H * 0.5, 800, 800)),
          ph('title', textEl('Slide title', c.W * 0.08, c.H * 0.56, c.W * 0.84, s.title)),
          ph('body', textEl(BODY, c.W * 0.08, c.H * 0.7, c.W * 0.84, s.body)),
        ];
      }
      return [
        ph('image', imageEl(placeholderImage(), 0, 0, c.W * 0.46, c.H, 800, 800)),
        ph('title', textEl('Slide title', c.W * 0.52, c.H * 0.18, c.W * 0.42, s.title)),
        ph('body', textEl(BODY, c.W * 0.52, c.H * 0.42, c.W * 0.42, s.body)),
      ];
    },
  },
  {
    id: 'imageRight', name: 'Image right',
    build: (c) => {
      const s = styles(c);
      const wide = c.W >= c.H;
      if (!wide) {
        return [
          ph('title', textEl('Slide title', c.W * 0.08, c.H * 0.06, c.W * 0.84, s.title)),
          ph('body', textEl(BODY, c.W * 0.08, c.H * 0.2, c.W * 0.84, s.body)),
          ph('image', imageEl(placeholderImage(), 0, c.H * 0.5, c.W, c.H * 0.5, 800, 800)),
        ];
      }
      return [
        ph('title', textEl('Slide title', c.W * 0.06, c.H * 0.18, c.W * 0.42, s.title)),
        ph('body', textEl(BODY, c.W * 0.06, c.H * 0.42, c.W * 0.42, s.body)),
        ph('image', imageEl(placeholderImage(), c.W * 0.54, c.H * 0.08, c.W * 0.4, c.H * 0.84, 800, 800)),
      ];
    },
  },
  {
    id: 'fullImage', name: 'Full image',
    build: (c) => {
      const s = styles(c);
      const m = c.W * 0.07;
      return [
        ph('image', imageEl(placeholderImage(), 0, 0, c.W, c.H, 800, 800)),
        deco(shapeEl('rect', 0, c.H * 0.45, c.W, c.H * 0.55, { type: 'linear', angle: 180, stops: [{ offset: 0, color: '#00000000' }, { offset: 1, color: '#000000b3' }] })),
        ph('title', textEl('A bold statement', m, c.H * 0.66, c.W - m * 2, { ...s.hero, color: '#ffffff' })),
        ph('caption', textEl('Photo caption or source', m, c.H * 0.86, c.W - m * 2, { ...s.caption, color: '#e5e7eb' })),
      ];
    },
  },
  {
    id: 'quote', name: 'Quote',
    build: (c) => {
      const s = styles(c);
      const w = c.W * 0.76;
      return [
        deco(textEl('“', (c.W - w) / 2, c.H * 0.08, 300 * s.u, { fontFamily: 'DM Serif Display', fontSize: Math.round(300 * s.u), color: c.accent, lineHeight: 1 })),
        ph('body', textEl('A memorable quote that captures the idea of this slide.', (c.W - w) / 2, c.H * 0.34, w, { ...s.plain, fontFamily: 'DM Serif Display', fontSize: Math.round(70 * s.u), lineHeight: 1.2 })),
        ph('caption', textEl('— Author name', (c.W - w) / 2, c.H * 0.74, w, { ...s.caption, fontWeight: 600 })),
      ];
    },
  },
  {
    id: 'bigNumber', name: 'Big number',
    build: (c) => {
      const s = styles(c);
      const w = c.W * 0.84;
      return [
        ph('number', textEl('87%', (c.W - w) / 2, c.H * 0.2, w, { ...s.hero, fontSize: Math.round(280 * s.u), color: c.accent, align: 'center', lineHeight: 1 })),
        ph('title', textEl('of customers recommend us', (c.W - w) / 2, c.H * 0.56, w, { ...s.title, align: 'center' })),
        ph('caption', textEl('Source: 2026 customer survey', (c.W - w) / 2, c.H * 0.76, w, { ...s.caption, align: 'center' })),
      ];
    },
  },
  {
    id: 'threeColumns', name: 'Three points',
    build: (c) => {
      const s = styles(c);
      const m = c.W * 0.07;
      const wide = c.W >= c.H;
      const els: DesignElement[] = [ph('title', textEl('Three key ideas', m, c.H * 0.08, c.W - m * 2, s.title))];
      for (let i = 0; i < 3; i++) {
        const gap = 50 * s.u;
        const cw = wide ? (c.W - m * 2 - gap * 2) / 3 : c.W - m * 2;
        const x = wide ? m + i * (cw + gap) : m;
        const y = wide ? c.H * 0.32 : c.H * (0.24 + i * 0.25);
        els.push(deco(shapeEl('ellipse', x, y, 70 * s.u, 70 * s.u, { type: 'solid', color: c.accent }, { text: { html: `<div>${i + 1}</div>`, style: { ...DEFAULT_TEXT_STYLE, fontFamily: c.heading, fontSize: Math.round(34 * s.u), fontWeight: 800, color: '#ffffff', align: 'center', vAlign: 'middle' } } })));
        els.push(ph('subtitle', textEl(`Point ${i + 1}`, x, y + 95 * s.u, cw, s.colHead)));
        els.push(ph('body', textEl('A short explanation of this point.', x, y + 160 * s.u, cw, s.plain)));
      }
      return els;
    },
  },
  {
    id: 'agenda', name: 'Agenda',
    build: (c) => {
      const s = styles(c);
      const m = c.W * 0.07;
      return [
        ph('title', textEl('Agenda', m, c.H * 0.1, c.W * 0.4, s.title)),
        deco(lineEl(m, c.H * 0.1 + 120 * s.u, 120 * s.u, { stroke: { color: c.accent, width: 8 * s.u, style: 'solid' }, lineCap: 'butt' })),
        ph('body', textEl('Introduction\nWhere we are today\nThe plan\nNext steps\nQuestions', c.W >= c.H ? c.W * 0.45 : m, c.W >= c.H ? c.H * 0.12 : c.H * 0.3, c.W >= c.H ? c.W * 0.48 : c.W - m * 2, { ...s.body, list: 'number', fontSize: Math.round(44 * s.u), lineHeight: 1.8 })),
      ];
    },
  },
  {
    id: 'team', name: 'Team',
    build: (c) => {
      const s = styles(c);
      const m = c.W * 0.07;
      const els: DesignElement[] = [ph('title', textEl('Meet the team', m, c.H * 0.08, c.W - m * 2, { ...s.title, align: 'center' }))];
      const n = 3;
      const size = Math.min(c.W * 0.2, c.H * 0.34);
      const gap = (c.W - m * 2 - size * n) / (n - 1);
      for (let i = 0; i < n; i++) {
        const x = m + i * (size + gap);
        const img = ph('image', imageEl(placeholderImage(), x, c.H * 0.3, size, size, 800, 800));
        img.mask = 'circle';
        els.push(img);
        els.push(ph('subtitle', textEl('Name Surname', x - 40 * s.u, c.H * 0.3 + size + 30 * s.u, size + 80 * s.u, { ...s.colHead, fontSize: Math.round(36 * s.u), align: 'center' })));
        els.push(ph('caption', textEl('Role', x - 40 * s.u, c.H * 0.3 + size + 85 * s.u, size + 80 * s.u, { ...s.caption, align: 'center' })));
      }
      return els;
    },
  },
  {
    id: 'closing', name: 'Closing',
    build: (c) => {
      const s = styles(c);
      const w = c.W * 0.8;
      return [
        ph('title', textEl('Thank you', (c.W - w) / 2, c.H * 0.36, w, { ...s.hero, align: 'center' })),
        ph('subtitle', textEl('name@email.com · website.com', (c.W - w) / 2, c.H * 0.58, w, { ...s.subtitle, align: 'center' })),
      ];
    },
  },
  { id: 'blank', name: 'Blank', build: () => [] },
];

/** Colours and fonts for built-in layouts, derived from the page background and brand kit. */
export function layoutCtx(W: number, H: number, background: Fill, brand?: { colors?: string[]; fonts?: { heading: string; body: string } } | null): LayoutCtx {
  const bg = background.type === 'image' ? '#ffffff' : fillColor(background);
  const dark = isDark(bg.slice(0, 7));
  // First brand colour that stands out on this background.
  const accent = (brand?.colors ?? []).find((col) => /^#[0-9a-f]{6}/i.test(col) && (dark ? !isDark(col) : luminance(col) < 0.7)) ?? (dark ? '#a78bfa' : '#7c3aed');
  return {
    W,
    H,
    ink: dark ? '#ffffff' : '#111827',
    muted: dark ? '#cbd5e1' : '#64748b',
    accent: accent.slice(0, 7),
    heading: brand?.fonts?.heading || 'Poppins',
    body: brand?.fonts?.body || 'Inter',
  };
}

/** Uniformly scales layout elements made for another page size and centres them. */
export function fitElements(els: DesignElement[], fromW: number, fromH: number, toW: number, toH: number): DesignElement[] {
  if (fromW === toW && fromH === toH) return els;
  const s = Math.min(toW / fromW, toH / fromH);
  const ox = (toW - fromW * s) / 2;
  const oy = (toH - fromH * s) / 2;
  return els.map((e) => {
    const c = structuredClone(e);
    c.x = c.x * s + ox;
    c.y = c.y * s + oy;
    c.width *= s;
    c.height *= s;
    scaleElementContent(c, s, s);
    return c;
  });
}

const isTextual = (e: DesignElement) => e.type === 'text' || (e.type === 'shape' && !!e.text?.html);
const isVisual = (e: DesignElement) => e.type === 'image' || e.type === 'video';
const textSize = (e: DesignElement) => (e.type === 'text' ? e.style.fontSize : e.type === 'shape' && e.text ? e.text.style.fontSize : 0);
const ROLE_ORDER: PlaceholderRole[] = ['title', 'number', 'subtitle', 'body', 'caption'];

/**
 * Applies a layout to a page. Existing content is moved into matching placeholders
 * (keeping its text, images and animations); empty slots get the layout's placeholder.
 */
export function applyLayout(page: Page, layoutEls: DesignElement[], layoutAnims: Animation[] = [], background?: Fill): Page {
  const kept = page.elements.filter((e) => !e.layoutDeco);
  const removedIds = new Set(page.elements.filter((e) => e.layoutDeco).map((e) => e.id));
  // Slots in layout order.
  const slots = layoutEls.filter((e) => e.placeholder);
  // Assign existing elements to slots: explicit roles first, then by text size / type.
  const assign = new Map<DesignElement, DesignElement>(); // slot -> existing
  const used = new Set<string>();
  for (const slot of slots) {
    const match = kept.find((e) => !used.has(e.id) && e.placeholder === slot.placeholder && (slot.placeholder === 'image' ? isVisual(e) : isTextual(e)));
    if (match) { assign.set(slot, match); used.add(match.id); }
  }
  const freeTexts = kept.filter((e) => !used.has(e.id) && !e.placeholder && isTextual(e)).sort((a, b) => textSize(b) - textSize(a));
  for (const role of ROLE_ORDER) {
    for (const slot of slots.filter((s) => s.placeholder === role && !assign.has(s))) {
      const e = freeTexts.shift();
      if (!e) break;
      assign.set(slot, e);
      used.add(e.id);
    }
  }
  const freeImages = kept.filter((e) => !used.has(e.id) && !e.placeholder && isVisual(e));
  for (const slot of slots.filter((s) => s.placeholder === 'image' && !assign.has(s))) {
    const e = freeImages.shift();
    if (!e) break;
    assign.set(slot, e);
    used.add(e.id);
  }

  const idMap = new Map<string, string>();
  const out: DesignElement[] = [];
  for (const le of layoutEls) {
    const existing = le.placeholder ? assign.get(le) : undefined;
    if (existing) {
      const moved = { ...existing, x: le.x, y: le.y, width: le.width, height: le.height, rotation: le.rotation, placeholder: le.placeholder } as DesignElement;
      if (moved.type === 'text' && le.type === 'text') moved.style = { ...le.style };
      if (moved.type === 'shape' && moved.text && le.type === 'text') moved.text = { ...moved.text, style: { ...le.style, align: moved.text.style.align } };
      if ((moved.type === 'image' || moved.type === 'video') && le.type === 'image') {
        moved.mask = le.mask;
        moved.radius = le.radius;
        moved.crop = { ...moved.crop, x: 0.5, y: 0.5 };
      }
      delete moved.keyframes; // old keyframed positions would fight the new layout
      out.push(moved);
    } else {
      const c = cloneElement(le, idMap);
      delete c.morphKey;
      out.push(c);
    }
  }
  // Content the layout has no slot for stays where it was, on top.
  const leftovers = kept.filter((e) => !used.has(e.id));
  const animations = [
    ...page.animations.filter((a) => !removedIds.has(a.elementId)),
    ...layoutAnims.filter((a) => idMap.has(a.elementId)).map((a) => ({ ...structuredClone(a), id: uid(), elementId: idMap.get(a.elementId)! })),
  ];
  return { ...page, elements: [...out, ...leftovers], animations, background: background ?? page.background };
}

/** Prepares the current page to be saved as a reusable layout (auto-detects placeholders). */
export function layoutFromPage(page: Page): SavedLayout['page'] {
  const els = structuredClone(page.elements) as DesignElement[];
  const anyMarked = els.some((e) => e.placeholder);
  if (!anyMarked) {
    const texts = els.filter(isTextual).sort((a, b) => textSize(b) - textSize(a));
    texts.forEach((e, i) => (e.placeholder = i === 0 ? 'title' : i === 1 && texts.length > 2 ? 'subtitle' : 'body'));
    els.filter(isVisual).forEach((e) => (e.placeholder = 'image'));
  }
  for (const e of els) {
    if (!e.placeholder) e.layoutDeco = true;
    delete e.morphKey;
  }
  return { background: page.background, elements: els, animations: structuredClone(page.animations) };
}

export function layoutRoleLabel(r: PlaceholderRole) {
  return { title: 'Title', subtitle: 'Subtitle', body: 'Body text', image: 'Image', caption: 'Caption', number: 'Number' }[r];
}
