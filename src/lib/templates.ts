// Built-in template library. Every template is generated in code (no external assets required),
// fully editable, and most ship with animations and transitions to show what's possible.
import type { Animation, Design, DesignElement, Page, TextStyle, Fill, ShapeKind, Transition } from './types';
import { chartEl, imageEl, lineEl, newAnimation, newDesign, newPage, shapeEl, tableEl, textEl, clonePage, iconEl } from './defaults';
import { linear, radial, BACKGROUND_PRESETS } from './fill';
import { makePathPreset } from './animation/presets';
import { useEditor } from '../store/editor';
import { scaleElementContent } from './geometry';
import { uid } from './util';

export interface Template {
  id: string;
  name: string;
  category: 'Presentation' | 'Social' | 'Video' | 'Print' | 'Business';
  tags: string;
  width: number;
  height: number;
  build: () => Design;
}

// ─────────── tiny DSL ───────────
type A = Partial<Animation>;
interface PB {
  els: DesignElement[];
  anims: Animation[];
}
function pb(): PB {
  return { els: [], anims: [] };
}
function add<T extends DesignElement>(p: PB, el: T, anim?: A | A[]): T {
  p.els.push(el);
  for (const a of anim ? (Array.isArray(anim) ? anim : [anim]) : []) p.anims.push(newAnimation(el.id, { start: p.anims.length ? 'withPrevious' : 'afterPrevious', ...a }));
  return el;
}
const tx = (text: string, x: number, y: number, w: number, s: Partial<TextStyle>) => textEl(text, x, y, w, s);
const sh = (k: ShapeKind, x: number, y: number, w: number, h: number, f: Fill | string, extra: Partial<Extract<DesignElement, { type: 'shape' }>> = {}) =>
  shapeEl(k, x, y, w, h, typeof f === 'string' ? { type: 'solid', color: f } : f, extra);
function mkPage(p: PB, bg: Fill | string, opts: Partial<Page> = {}): Page {
  return newPage({ background: typeof bg === 'string' ? { type: 'solid', color: bg } : bg, elements: p.els, animations: p.anims, ...opts });
}
const tr = (type: Transition['type'], duration = 800, direction: Transition['direction'] = 'left'): Transition => ({ type, duration, easing: 'easeInOutQuart', direction });
const rise = (delay = 0, extra: A = {}): A => ({ kind: 'entrance', effect: 'rise', easing: 'easeOutQuart', duration: 800, delay, ...extra });
const fade = (delay = 0, extra: A = {}): A => ({ kind: 'entrance', effect: 'fade', easing: 'easeOut', duration: 800, delay, ...extra });
const pop = (delay = 0, extra: A = {}): A => ({ kind: 'entrance', effect: 'pop', easing: 'easeOutBack', duration: 600, delay, ...extra });
const words = (delay = 0, extra: A = {}): A => ({ kind: 'entrance', effect: 'rise', easing: 'easeOutBack', duration: 600, delay, textMode: 'word', stagger: 90, amount: 50, ...extra });
const letters = (delay = 0, extra: A = {}): A => ({ kind: 'entrance', effect: 'rise', easing: 'easeOutBack', duration: 500, delay, textMode: 'letter', stagger: 35, amount: 60, ...extra });
const wipe = (delay = 0, extra: A = {}): A => ({ kind: 'entrance', effect: 'wipe', easing: 'easeInOutQuart', duration: 900, delay, direction: 'left', ...extra });
const float = (extra: A = {}): A => ({ kind: 'emphasis', effect: 'float', easing: 'linear', duration: 4000, repeat: 0, start: 'withPrevious', amount: 18, ...extra });
const spinLoop = (extra: A = {}): A => ({ kind: 'emphasis', effect: 'spinEmph', easing: 'linear', duration: 16000, repeat: 0, start: 'withPrevious', ...extra });

const ICON = {
  check: '<path fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5" d="M20 6L9 17l-5-5"/>',
  bolt: '<path fill="currentColor" d="M13 2L3 14h7l-1 8 10-12h-7l1-8z"/>',
  heart: '<path fill="currentColor" d="M12 21s-7.5-4.6-10-9.3C.4 8.5 2.2 4.5 6 4.1c2.2-.2 3.7 1 4.6 2.4h.8C12.3 5.1 13.8 3.9 16 4.1c3.8.4 5.6 4.4 4 7.6C19.5 16.4 12 21 12 21z"/>',
  star: '<path fill="currentColor" d="M12 2l3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21l1.2-6.8-5-4.9 6.9-1z"/>',
  rocket: '<path fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4.5 16.5c-1.5 1.3-2 5-2 5s3.7-.5 5-2c.7-.8.7-2.1-.1-2.9a2.2 2.2 0 0 0-2.9-.1zM12 15l-3-3a22 22 0 0 1 2-3.9A12.9 12.9 0 0 1 22 2c0 2.7-.8 7.5-6 11a22.4 22.4 0 0 1-4 2zM9 12H4s.6-3 2-4c1.6-1.1 5 0 5 0m1 7v5s3-.6 4-2c1.1-1.6 0-5 0-5"/>',
  users: '<path fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm13 10v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8"/>',
  chart: '<path fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M3 3v18h18M7 16l4-5 4 3 5-7"/>',
  mail: '<path fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zm18 2l-10 7L2 6"/>',
  play: '<path fill="currentColor" d="M8 5v14l11-7z"/>',
  sparkle: '<path fill="currentColor" d="M12 2l2.2 6.8L21 11l-6.8 2.2L12 20l-2.2-6.8L3 11l6.8-2.2z"/>',
  pin: '<path fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 22s-8-6.6-8-13a8 8 0 1 1 16 0c0 6.4-8 13-8 13zm0-10a3 3 0 1 0 0-6 3 3 0 0 0 0 6z"/>',
  calendar: '<path fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zm11-2v4M8 2v4M3 10h18"/>',
  phone: '<path fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z"/>',
  globe: '<path fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM2 12h20M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>',
};
const ic = (name: keyof typeof ICON, x: number, y: number, size: number, color: string) => iconEl(ICON[name], 24, 24, x, y, size, color, false, 'builtin:' + name);
const photo = (id: number, x: number, y: number, w: number, h: number) => imageEl(`https://picsum.photos/id/${id}/1600/1200`, x, y, w, h, 1600, 1200);
const mesh = (i: number) => BACKGROUND_PRESETS[i].fill;

// ─────────── presentations ───────────
function pitchDeck(): Design {
  const W = 1920, H = 1080;
  const bg = linear(150, '#0b1020', '#1a1040');
  const pages: Page[] = [];
  const accent = '#a78bfa', pink = '#f472b6';
  // 1. title
  {
    const p = pb();
    const b1 = add(p, sh('blob1', 1180, -160, 900, 900, radial('#7c3aed', '#7c3aed00'), { name: 'Glow A', opacity: 0.9 }), float({ amount: 30, duration: 6000 }));
    b1.morphKey = 'glowA';
    const b2 = add(p, sh('blob2', -260, 520, 760, 760, radial('#ec4899', '#ec489900'), { name: 'Glow B', opacity: 0.7 }), float({ amount: 24, duration: 7000 }));
    b2.morphKey = 'glowB';
    add(p, tx('SERIES A · 2026', 160, 300, 800, { fontFamily: 'Inter', fontSize: 28, fontWeight: 700, color: accent, letterSpacing: 30 }), fade(0));
    const t = add(p, tx('Northwind', 152, 350, 1300, { fontFamily: 'Plus Jakarta Sans', fontSize: 190, fontWeight: 800, color: '#ffffff', letterSpacing: -3 }), letters(150));
    t.name = 'Title';
    add(p, tx('Design tools for the next billion creators.', 160, 600, 1100, { fontFamily: 'Inter', fontSize: 48, color: '#cbd5e1' }), words(400));
    add(p, sh('roundRect', 160, 760, 300, 84, linear(90, '#7c3aed', '#ec4899'), { params: { radius: 42 }, text: { html: '<div>Let\'s talk →</div>', style: { ...txs, fontSize: 30, fontWeight: 700, color: '#fff', align: 'center', vAlign: 'middle' } } }), pop(900));
    pages.push(mkPage(p, bg, { notes: 'Welcome everyone. Today: the problem, our solution and why now.' }));
  }
  // 2. problem
  {
    const p = pb();
    add(p, sh('blob1', 1300, 400, 900, 900, radial('#7c3aed', '#7c3aed00'), { name: 'Glow A', morphKey: 'glowA', opacity: 0.9 }));
    add(p, sh('blob2', -400, -300, 760, 760, radial('#ec4899', '#ec489900'), { name: 'Glow B', morphKey: 'glowB', opacity: 0.7 }));
    add(p, tx('The problem', 160, 140, 900, { fontFamily: 'Plus Jakarta Sans', fontSize: 96, fontWeight: 800, color: '#fff' }), rise(0));
    const items = ['Pro design tools are expensive and hard to learn', 'Free tools lock the best assets behind paywalls', 'Animation needs a separate, complex video app'];
    items.forEach((s, i) => {
      add(p, sh('ellipse', 160, 360 + i * 170, 90, 90, i === 1 ? pink : accent, { text: { html: `<div>${i + 1}</div>`, style: { ...txs, fontSize: 40, fontWeight: 800, color: '#0b1020', align: 'center', vAlign: 'middle' } } }), pop(0, { start: 'onClick' }));
      add(p, tx(s, 290, 380 + i * 170, 1300, { fontFamily: 'Inter', fontSize: 44, color: '#e2e8f0' }), { kind: 'entrance', effect: 'slide', direction: 'left', duration: 600, easing: 'easeOutQuart', amount: 80, start: 'withPrevious', delay: 100 });
    });
    pages.push(mkPage(p, bg, { transition: tr('morph', 1100), notes: 'Each click reveals the next pain point.' }));
  }
  // 3. solution (3 columns)
  {
    const p = pb();
    add(p, sh('blob1', 600, 500, 1100, 1100, radial('#7c3aed', '#7c3aed00'), { name: 'Glow A', morphKey: 'glowA', opacity: 0.7 }));
    add(p, sh('blob2', 1500, -400, 760, 760, radial('#ec4899', '#ec489900'), { name: 'Glow B', morphKey: 'glowB', opacity: 0.6 }));
    add(p, tx('Our solution', 160, 120, 1600, { fontFamily: 'Plus Jakarta Sans', fontSize: 96, fontWeight: 800, color: '#fff', align: 'center' }), rise(0));
    const cols: [keyof typeof ICON, string, string][] = [['bolt', 'Fast', 'A canvas that keeps up with your ideas.'], ['sparkle', 'Animated', 'Keyframes, motion paths & morph built in.'], ['heart', 'Free forever', '50,000+ assets with no paywall.']];
    cols.forEach(([icn, h, b], i) => {
      const x = 160 + i * 540;
      add(p, sh('roundRect', x, 330, 500, 560, '#ffffff0f', { params: { radius: 36 }, stroke: { color: '#ffffff22', width: 2, style: 'solid' } }), rise(i * 150, { start: i ? 'withPrevious' : 'afterPrevious' }));
      add(p, ic(icn, x + 60, 390, 96, i === 2 ? pink : accent), pop(i * 150 + 200));
      add(p, tx(h, x + 60, 530, 400, { fontFamily: 'Plus Jakarta Sans', fontSize: 54, fontWeight: 800, color: '#fff' }), fade(i * 150 + 250));
      add(p, tx(b, x + 60, 620, 380, { fontFamily: 'Inter', fontSize: 34, color: '#cbd5e1', lineHeight: 1.4 }), fade(i * 150 + 300));
    });
    pages.push(mkPage(p, bg, { transition: tr('morph', 1100) }));
  }
  // 4. traction chart
  {
    const p = pb();
    add(p, sh('blob1', -300, 200, 900, 900, radial('#7c3aed', '#7c3aed00'), { name: 'Glow A', morphKey: 'glowA', opacity: 0.8 }));
    add(p, sh('blob2', 1400, 600, 760, 760, radial('#ec4899', '#ec489900'), { name: 'Glow B', morphKey: 'glowB', opacity: 0.6 }));
    add(p, tx('Traction', 160, 120, 800, { fontFamily: 'Plus Jakarta Sans', fontSize: 96, fontWeight: 800, color: '#fff' }), rise(0));
    add(p, tx('Monthly active creators (k)', 160, 250, 800, { fontFamily: 'Inter', fontSize: 34, color: '#94a3b8' }), fade(150));
    const c = chartEl('bar', 160, 330, 1050, 620);
    c.labels = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun'];
    c.series = [{ name: '2026', color: '#a78bfa', values: [12, 19, 28, 41, 60, 88] }];
    Object.assign(c.options, { textColor: '#cbd5e1', gridColor: '#ffffff1a', fontSize: 24, legend: false, values: true, barRadius: 14 });
    add(p, c, fade(200));
    add(p, tx('7.3×', 1340, 420, 460, { fontFamily: 'Plus Jakarta Sans', fontSize: 200, fontWeight: 800, color: '#fff', gradient: linear(90, '#a78bfa', '#f472b6') }), pop(600));
    add(p, tx('growth in six months with zero paid marketing.', 1350, 680, 420, { fontFamily: 'Inter', fontSize: 36, color: '#cbd5e1', lineHeight: 1.4 }), fade(800));
    pages.push(mkPage(p, bg, { transition: tr('morph', 1100) }));
  }
  // 5. contact
  {
    const p = pb();
    add(p, sh('blob1', 1100, -100, 900, 900, radial('#7c3aed', '#7c3aed00'), { name: 'Glow A', morphKey: 'glowA', opacity: 0.9 }));
    add(p, sh('blob2', -200, 600, 760, 760, radial('#ec4899', '#ec489900'), { name: 'Glow B', morphKey: 'glowB', opacity: 0.7 }));
    add(p, tx('Thank you.', 160, 340, 1600, { fontFamily: 'Plus Jakarta Sans', fontSize: 170, fontWeight: 800, color: '#fff' }), letters(0));
    add(p, ic('mail', 166, 610, 56, accent), fade(500));
    add(p, tx('hello@northwind.studio', 250, 612, 900, { fontFamily: 'Inter', fontSize: 44, color: '#e2e8f0' }), fade(550));
    add(p, ic('globe', 166, 700, 56, pink), fade(650));
    add(p, tx('northwind.studio', 250, 702, 900, { fontFamily: 'Inter', fontSize: 44, color: '#e2e8f0' }), fade(700));
    pages.push(mkPage(p, bg, { transition: tr('morph', 1100) }));
  }
  return newDesign(W, H, pages);
}

const txs: TextStyle = {
  fontFamily: 'Inter', fontSize: 40, fontWeight: 400, italic: false, underline: false, strike: false, color: '#111827', align: 'left',
  vAlign: 'top', lineHeight: 1.3, letterSpacing: 0, transform: 'none',
};

function minimalBusiness(): Design {
  const W = 1920, H = 1080;
  const ink = '#0f172a', accent = '#2563eb';
  const pages: Page[] = [];
  {
    const p = pb();
    add(p, sh('rect', 0, 0, 24, 1080, accent), { kind: 'entrance', effect: 'stretch', direction: 'up', duration: 900, easing: 'easeOutQuart' });
    add(p, tx('QUARTERLY REVIEW', 140, 360, 900, { fontFamily: 'Inter', fontSize: 28, fontWeight: 700, color: accent, letterSpacing: 25 }), fade(200));
    add(p, tx('Building momentum\nin 2026', 132, 410, 1400, { fontFamily: 'Fraunces', fontSize: 120, fontWeight: 600, color: ink, lineHeight: 1.05 }), { kind: 'entrance', effect: 'baseline', textMode: 'line', stagger: 200, duration: 800, easing: 'easeOutQuart', delay: 300 });
    add(p, lineEl(140, 720, 220, { stroke: { color: ink, width: 4, style: 'solid' }, lineCap: 'butt' }), wipe(700));
    add(p, tx('Prepared by the Strategy Team · December 2026', 140, 760, 1000, { fontFamily: 'Inter', fontSize: 30, color: '#64748b' }), fade(900));
    pages.push(mkPage(p, '#ffffff'));
  }
  {
    const p = pb();
    add(p, sh('rect', 0, 0, 24, 1080, accent));
    add(p, tx('Highlights', 140, 120, 1200, { fontFamily: 'Fraunces', fontSize: 84, fontWeight: 600, color: ink }), rise(0));
    const stats = [['$4.2M', 'Revenue'], ['38%', 'Growth YoY'], ['112', 'New clients']];
    stats.forEach(([n, l], i) => {
      add(p, tx(n, 140 + i * 560, 400, 500, { fontFamily: 'Fraunces', fontSize: 150, fontWeight: 700, color: i === 1 ? accent : ink }), rise(i * 180, { start: 'withPrevious' }));
      add(p, tx(l, 146 + i * 560, 600, 500, { fontFamily: 'Inter', fontSize: 34, color: '#64748b' }), fade(i * 180 + 150));
    });
    pages.push(mkPage(p, '#ffffff', { transition: tr('push', 700) }));
  }
  {
    const p = pb();
    add(p, sh('rect', 0, 0, 24, 1080, accent));
    add(p, tx('Roadmap', 140, 120, 1200, { fontFamily: 'Fraunces', fontSize: 84, fontWeight: 600, color: ink }), rise(0));
    const t = tableEl(4, 3, 140, 300, 1640, 560);
    t.cells = [['Initiative', 'Owner', 'Status'], ['Self-serve onboarding', 'Product', 'Shipped'], ['EU data region', 'Platform', 'In progress'], ['Partner marketplace', 'Growth', 'Planned']];
    Object.assign(t.style, { headerFill: ink, fontSize: 32, altFill: '#f1f5f9', borderColor: '#e2e8f0', padding: 24, radius: 16 });
    add(p, t, rise(200));
    pages.push(mkPage(p, '#ffffff', { transition: tr('push', 700) }));
  }
  {
    const p = pb();
    add(p, sh('rect', 0, 0, 1920, 1080, ink));
    add(p, tx('Questions?', 140, 420, 1600, { fontFamily: 'Fraunces', fontSize: 150, fontWeight: 600, color: '#fff' }), words(0));
    add(p, tx('strategy@company.com', 146, 640, 1000, { fontFamily: 'Inter', fontSize: 40, color: '#93c5fd' }), fade(500));
    pages.push(mkPage(p, ink, { transition: tr('fadeBlack', 900) }));
  }
  return newDesign(W, H, pages);
}

function gradientKeynote(): Design {
  const pages: Page[] = [];
  {
    const p = pb();
    add(p, tx('IDEAS\nIN MOTION', 140, 300, 1700, { fontFamily: 'Unbounded', fontSize: 170, fontWeight: 800, color: '#ffffff', lineHeight: 1 }), { kind: 'entrance', effect: 'blur', duration: 900, textMode: 'word', stagger: 140, easing: 'easeOut' });
    add(p, tx('A keynote template with mesh gradients & smooth morphs', 150, 720, 1200, { fontFamily: 'Inter', fontSize: 40, color: '#e9d5ff' }), fade(600));
    const c = add(p, sh('ring', 1500, 120, 260, 260, linear(135, '#fde68a', '#f472b6'), { params: { ratio: 0.62 }, name: 'Orb' }), [pop(300), spinLoop()]);
    c.morphKey = 'orb';
    pages.push(mkPage(p, mesh(0)));
  }
  {
    const p = pb();
    add(p, sh('ring', 120, 680, 520, 520, linear(135, '#fde68a', '#f472b6'), { params: { ratio: 0.62 }, name: 'Orb', morphKey: 'orb' }), spinLoop());
    add(p, tx('01', 760, 220, 400, { fontFamily: 'Unbounded', fontSize: 60, fontWeight: 700, color: '#fbcfe8' }), fade(0));
    add(p, tx('Start with a\nbold statement.', 750, 300, 1100, { fontFamily: 'Unbounded', fontSize: 110, fontWeight: 700, color: '#fff', lineHeight: 1.05 }), { kind: 'entrance', effect: 'baseline', textMode: 'line', stagger: 220, duration: 800, easing: 'easeOutQuart' });
    add(p, tx('Duplicate a page and move things around — Morph animates the change for you.', 760, 640, 1000, { fontFamily: 'Inter', fontSize: 38, color: '#f5d0fe', lineHeight: 1.4 }), fade(600));
    pages.push(mkPage(p, mesh(0), { transition: tr('morph', 1200) }));
  }
  {
    const p = pb();
    add(p, sh('ring', 1400, -120, 700, 700, linear(135, '#fde68a', '#f472b6'), { params: { ratio: 0.62 }, name: 'Orb', morphKey: 'orb' }), spinLoop());
    add(p, tx('Thank you', 140, 400, 1400, { fontFamily: 'Unbounded', fontSize: 180, fontWeight: 800, color: '#fff' }), letters(0));
    pages.push(mkPage(p, mesh(0), { transition: tr('morph', 1200) }));
  }
  return newDesign(1920, 1080, pages);
}

function education(): Design {
  const pages: Page[] = [];
  const bg = '#fff7ed';
  {
    const p = pb();
    add(p, sh('blob3', 1250, 80, 560, 560, '#fdba74'), [pop(0), float()]);
    add(p, sh('star', 1580, 640, 200, 200, '#fde047', { params: { points: 5, inner: 0.5, radius: 12 } }), [pop(200), { kind: 'emphasis', effect: 'teeter', duration: 2000, repeat: 0, easing: 'linear', start: 'withPrevious' }]);
    add(p, sh('ellipse', 1150, 700, 140, 140, '#86efac'), [pop(300), float({ duration: 3000 })]);
    add(p, tx('Science Week', 140, 320, 1100, { fontFamily: 'Fredoka', fontSize: 150, fontWeight: 700, color: '#7c2d12' }), { kind: 'entrance', effect: 'bounce', duration: 900, easing: 'linear', textMode: 'letter', stagger: 50 });
    add(p, tx('Lesson 3 · The water cycle', 150, 530, 1000, { fontFamily: 'Nunito', fontSize: 52, fontWeight: 700, color: '#ea580c' }), rise(500));
    pages.push(mkPage(p, bg));
  }
  {
    const p = pb();
    add(p, tx('How water travels', 140, 100, 1600, { fontFamily: 'Fredoka', fontSize: 90, fontWeight: 700, color: '#7c2d12' }), rise(0));
    const steps: [string, string][] = [['Evaporation', '#38bdf8'], ['Condensation', '#a78bfa'], ['Precipitation', '#34d399'], ['Collection', '#fb923c']];
    steps.forEach(([s, c], i) => {
      const x = 140 + i * 430;
      add(p, sh('roundRect', x, 330, 380, 380, c, { params: { radius: 60 }, text: { html: `<div>${i + 1}</div>`, style: { ...txs, fontFamily: 'Fredoka', fontSize: 160, fontWeight: 700, color: '#ffffff', align: 'center', vAlign: 'middle' } } }), pop(0, { start: 'onClick' }));
      add(p, tx(s, x, 740, 380, { fontFamily: 'Nunito', fontSize: 44, fontWeight: 800, color: '#431407', align: 'center' }), fade(150));
      if (i < 3) add(p, lineEl(x + 385, 520, 40, { stroke: { color: '#7c2d12', width: 6, style: 'solid' }, endCap: 'triangle' }), wipe(250));
    });
    pages.push(mkPage(p, bg, { transition: tr('slide', 700) }));
  }
  {
    const p = pb();
    add(p, tx('Quick quiz!', 140, 100, 1600, { fontFamily: 'Fredoka', fontSize: 90, fontWeight: 700, color: '#7c2d12' }), rise(0));
    add(p, tx('What turns water vapour back into liquid?', 140, 240, 1600, { fontFamily: 'Nunito', fontSize: 52, fontWeight: 700, color: '#431407' }), fade(200));
    const answers = ['Evaporation', 'Condensation', 'Collection'];
    const correct = sh('roundRect', 1340, 760, 440, 120, '#22c55e', { params: { radius: 60 }, hidden: true, name: 'Correct!', text: { html: '<div>Correct! 🎉</div>', style: { ...txs, fontFamily: 'Fredoka', fontSize: 52, fontWeight: 700, color: '#fff', align: 'center', vAlign: 'middle' } } });
    answers.forEach((a, i) => {
      const btn = sh('roundRect', 140, 400 + i * 160, 1000, 120, '#ffffff', {
        params: { radius: 60 }, stroke: { color: '#fdba74', width: 4, style: 'solid' }, hover: 'grow',
        text: { html: `<div>${String.fromCharCode(65 + i)}. ${a}</div>`, style: { ...txs, fontFamily: 'Nunito', fontSize: 48, fontWeight: 700, color: '#7c2d12', align: 'left', vAlign: 'middle' } },
      });
      if (i === 1) btn.interactions = [{ id: uid(), trigger: 'click', action: 'show', target: correct.id }];
      add(p, btn, rise(i * 120 + 300));
    });
    add(p, correct);
    add(p, tx('Click an answer in view or present mode', 1340, 900, 500, { fontFamily: 'Nunito', fontSize: 26, color: '#9a3412', align: 'center' }), fade(800));
    pages.push(mkPage(p, bg, { transition: tr('slide', 700) }));
  }
  return newDesign(1920, 1080, pages);
}

function projectUpdate(): Design {
  const pages: Page[] = [];
  const bg = '#f8fafc', ink = '#0f172a';
  {
    const p = pb();
    add(p, tx('Project Atlas — Status', 120, 90, 1500, { fontFamily: 'Manrope', fontSize: 72, fontWeight: 800, color: ink }), rise(0));
    add(p, tx('Week 48 · On track', 126, 190, 800, { fontFamily: 'Manrope', fontSize: 34, fontWeight: 600, color: '#16a34a' }), fade(150));
    const kpis: [string, number, string][] = [['Design', 92, '#7c3aed'], ['Build', 68, '#0ea5e9'], ['QA', 35, '#f59e0b']];
    kpis.forEach(([l, v, c], i) => {
      add(p, sh('roundRect', 120 + i * 380, 300, 340, 420, '#ffffff', { params: { radius: 28 }, shadow: { x: 0, y: 14, blur: 40, spread: 0, color: '#0f172a14' } }), rise(i * 120 + 200));
      const ch = chartEl('progress', 160 + i * 380, 340, 260, 260);
      ch.series = [{ name: l, color: c, values: [v] }];
      add(p, ch, fade(i * 120 + 300));
      add(p, tx(l, 120 + i * 380, 630, 340, { fontFamily: 'Manrope', fontSize: 40, fontWeight: 700, color: ink, align: 'center' }), fade(i * 120 + 350));
    });
    const c = chartEl('line', 1290, 300, 520, 420);
    c.labels = ['W44', 'W45', 'W46', 'W47', 'W48'];
    c.series = [{ name: 'Burndown', color: '#ef4444', values: [120, 96, 70, 51, 30] }, { name: 'Ideal', color: '#94a3b8', values: [120, 95, 70, 45, 20] }];
    c.options.fontSize = 20;
    add(p, sh('roundRect', 1270, 280, 560, 460, '#ffffff', { params: { radius: 28 }, shadow: { x: 0, y: 14, blur: 40, spread: 0, color: '#0f172a14' } }), rise(500));
    add(p, c, fade(600));
    add(p, tx('Next: finish payments integration, start load testing, prepare beta invite list.', 120, 820, 1700, { fontFamily: 'Manrope', fontSize: 36, color: '#334155' }), fade(800));
    pages.push(mkPage(p, bg));
  }
  return newDesign(1920, 1080, pages);
}

function portfolio(): Design {
  const pages: Page[] = [];
  {
    const p = pb();
    add(p, photo(1015, 960, 0, 960, 1080), { kind: 'entrance', effect: 'wipe', direction: 'up', duration: 1100, easing: 'easeInOutQuart' });
    add(p, tx('Lina Ortega', 120, 380, 800, { fontFamily: 'DM Serif Display', fontSize: 120, color: '#1c1917' }), words(300));
    add(p, tx('Photography & visual stories', 126, 540, 760, { fontFamily: 'Inter', fontSize: 36, color: '#78716c' }), fade(700));
    pages.push(mkPage(p, '#fafaf9'));
  }
  {
    const p = pb();
    add(p, tx('Selected work', 120, 90, 1000, { fontFamily: 'DM Serif Display', fontSize: 80, color: '#1c1917' }), rise(0));
    [[1016, 120, 230, 820, 560], [1018, 980, 230, 820, 260], [1019, 980, 530, 400, 260], [1020, 1400, 530, 400, 260]].forEach(([id, x, y, w, h], i) => {
      const im = photo(id, x, y, w, h);
      im.radius = 18;
      im.hover = 'lift';
      add(p, im, { kind: 'entrance', effect: 'zoom', direction: 'out', amount: 1.25, duration: 900, easing: 'easeOutQuart', delay: i * 120, start: i ? 'withPrevious' : 'afterPrevious' });
    });
    add(p, tx('Mountains, coastlines and quiet cities — 2023-2026', 120, 830, 1200, { fontFamily: 'Inter', fontSize: 34, color: '#57534e' }), fade(500));
    pages.push(mkPage(p, '#fafaf9', { transition: tr('fade', 800) }));
  }
  return newDesign(1920, 1080, pages);
}

// ─────────── social ───────────
function quotePost(): Design {
  const p = pb();
  add(p, sh('ellipse', -200, -200, 700, 700, '#ffffff22'), float({ duration: 6000 }));
  add(p, tx('“', 90, 120, 300, { fontFamily: 'DM Serif Display', fontSize: 300, color: '#ffffff', lineHeight: 1 }), pop(0));
  add(p, tx('Creativity is intelligence having fun.', 120, 380, 840, { fontFamily: 'DM Serif Display', fontSize: 92, color: '#ffffff', lineHeight: 1.12 }), words(200));
  add(p, tx('— Albert Einstein', 126, 800, 700, { fontFamily: 'Inter', fontSize: 36, fontWeight: 600, color: '#fde68a' }), fade(900));
  return newDesign(1080, 1080, [mkPage(p, linear(150, '#4f46e5', '#9333ea', '#db2777'), { duration: 5000 })]);
}

function salePost(): Design {
  const p = pb();
  add(p, sh('burst', 140, 140, 800, 800, '#fde047', { params: { points: 24, inner: 0.86 } }), [pop(0), spinLoop({ duration: 30000 })]);
  add(p, tx('MEGA', 140, 300, 800, { fontFamily: 'Anton', fontSize: 120, color: '#111827', align: 'center' }), { kind: 'entrance', effect: 'stomp', duration: 450, easing: 'easeInQuad', delay: 300 });
  add(p, tx('50% OFF', 140, 420, 800, { fontFamily: 'Anton', fontSize: 220, color: '#dc2626', align: 'center', lineHeight: 1 }), [{ kind: 'entrance', effect: 'stomp', duration: 450, easing: 'easeInQuad', delay: 600 }, { kind: 'emphasis', effect: 'pulse', duration: 900, repeat: 0, easing: 'easeInOut', start: 'afterPrevious' }]);
  add(p, tx('THIS WEEKEND ONLY', 140, 700, 800, { fontFamily: 'Poppins', fontSize: 44, fontWeight: 800, color: '#111827', align: 'center', letterSpacing: 15 }), fade(1000));
  return newDesign(1080, 1080, [mkPage(p, '#111827')]);
}

function eventStory(): Design {
  const p = pb();
  add(p, sh('rect', 0, 0, 1080, 1920, mesh(4)));
  add(p, tx('LIVE', 90, 220, 900, { fontFamily: 'Inter', fontSize: 40, fontWeight: 800, color: '#fde047', letterSpacing: 40 }), fade(0));
  add(p, tx('SUMMER\nSOUND\nFEST', 80, 290, 920, { fontFamily: 'Bebas Neue', fontSize: 260, color: '#ffffff', lineHeight: 0.9 }), { kind: 'entrance', effect: 'baseline', textMode: 'line', stagger: 220, duration: 800, easing: 'easeOutQuart', delay: 200 });
  add(p, sh('roundRect', 90, 1120, 900, 260, '#00000055', { params: { radius: 40 } }), rise(900));
  add(p, ic('calendar', 140, 1170, 64, '#fde047'), fade(1100));
  add(p, tx('Aug 14–16, 2026', 230, 1172, 700, { fontFamily: 'Inter', fontSize: 48, fontWeight: 700, color: '#fff' }), fade(1150));
  add(p, ic('pin', 140, 1270, 64, '#fde047'), fade(1200));
  add(p, tx('Riverside Park', 230, 1272, 700, { fontFamily: 'Inter', fontSize: 48, fontWeight: 700, color: '#fff' }), fade(1250));
  add(p, sh('roundRect', 90, 1560, 900, 150, '#fde047', { params: { radius: 75 }, text: { html: '<div>Get tickets →</div>', style: { ...txs, fontFamily: 'Poppins', fontSize: 56, fontWeight: 800, color: '#111827', align: 'center', vAlign: 'middle' } } }), [pop(1500), { kind: 'emphasis', effect: 'pulse', amount: 0.05, duration: 1400, repeat: 0, easing: 'easeInOut', start: 'afterPrevious' }]);
  return newDesign(1080, 1920, [mkPage(p, '#111827', { duration: 6000 })]);
}

function productReel(): Design {
  const pages: Page[] = [];
  {
    const p = pb();
    const phone = add(p, sh('roundRect', 290, 1950, 500, 1000, linear(160, '#1e293b', '#0f172a'), { params: { radius: 80 }, stroke: { color: '#334155', width: 10, style: 'solid' }, name: 'Phone' }));
    phone.keyframes = {
      y: [{ id: uid(), t: 0, v: 1950, ease: 'easeOutBack' }, { id: uid(), t: 1200, v: 620, ease: 'easeInOut' }],
      rotation: [{ id: uid(), t: 0, v: -14, ease: 'easeOutBack' }, { id: uid(), t: 1200, v: 0, ease: 'linear' }],
    };
    const screen = add(p, sh('roundRect', 320, 1980, 440, 940, linear(180, '#7c3aed', '#ec4899'), { params: { radius: 60 }, name: 'Screen' }));
    screen.keyframes = {
      y: [{ id: uid(), t: 0, v: 1980, ease: 'easeOutBack' }, { id: uid(), t: 1200, v: 650, ease: 'easeInOut' }],
      rotation: [{ id: uid(), t: 0, v: -14, ease: 'easeOutBack' }, { id: uid(), t: 1200, v: 0, ease: 'linear' }],
      hue: [{ id: uid(), t: 1500, v: 0, ease: 'linear' }, { id: uid(), t: 5500, v: 120, ease: 'linear' }],
    };
    add(p, tx('Meet Pulse', 80, 200, 920, { fontFamily: 'Outfit', fontSize: 130, fontWeight: 800, color: '#ffffff', align: 'center' }), letters(1300));
    add(p, tx('Your day, beautifully organised.', 80, 370, 920, { fontFamily: 'Outfit', fontSize: 52, color: '#cbd5e1', align: 'center' }), words(1800));
    const badge = add(p, ic('sparkle', 820, 560, 120, '#fde047'), [pop(2300), spinLoop({ duration: 8000 })]);
    badge.name = 'Sparkle';
    const heartIc = add(p, ic('heart', 140, 900, 100, '#f472b6'), pop(2600));
    p.anims.push(newAnimation(heartIc.id, { kind: 'motion', effect: 'path', easing: 'easeInOut', duration: 3000, repeat: 0, yoyo: true, start: 'withPrevious', path: makePathPreset('arc', 'right', 220) }));
    add(p, tx('Download free', 80, 1720, 920, { fontFamily: 'Outfit', fontSize: 56, fontWeight: 700, color: '#ffffff', align: 'center' }), rise(3000));
    pages.push(mkPage(p, linear(180, '#020617', '#1e1b4b'), { duration: 7000, advance: 'auto' }));
  }
  return newDesign(1080, 1920, pages);
}

function youtubeThumb(): Design {
  const p = pb();
  add(p, photo(1043, 0, 0, 1280, 720));
  add(p, sh('rect', 0, 0, 1280, 720, linear(90, '#000000dd', '#00000000')));
  add(p, tx('I TRIED\nTHIS FOR\n30 DAYS', 60, 90, 760, { fontFamily: 'Anton', fontSize: 150, color: '#ffffff', lineHeight: 0.95, strokeWidth: 0, textShadow: { x: 6, y: 6, blur: 0, spread: 0, color: '#000000' } }));
  add(p, sh('burst', 900, 380, 300, 300, '#facc15', { params: { points: 18, inner: 0.8 }, rotation: 12, text: { html: '<div>WOW!</div>', style: { ...txs, fontFamily: 'Anton', fontSize: 80, color: '#111', align: 'center', vAlign: 'middle' } } }));
  return newDesign(1280, 720, [mkPage(p, '#000000')]);
}

function linkedinBanner(): Design {
  const p = pb();
  add(p, sh('rect', 0, 0, 1584, 396, linear(100, '#0f172a', '#1e3a8a')));
  add(p, sh('ring', 1250, -150, 500, 500, '#3b82f633', { params: { ratio: 0.7 } }));
  add(p, sh('ring', 1380, 150, 300, 300, '#60a5fa33', { params: { ratio: 0.6 } }));
  add(p, tx('Product Designer · Speaker · Mentor', 560, 130, 900, { fontFamily: 'Manrope', fontSize: 44, fontWeight: 800, color: '#fff' }));
  add(p, tx('Helping teams ship delightful, accessible products.', 562, 200, 900, { fontFamily: 'Manrope', fontSize: 28, color: '#bfdbfe' }));
  return newDesign(1584, 396, [mkPage(p, '#0f172a')]);
}

// ─────────── print ───────────
function poster(): Design {
  const p = pb();
  add(p, sh('rect', 0, 0, 1800, 2400, '#f5f0e6'));
  ['#ef4444', '#f59e0b', '#2563eb', '#111827'].forEach((c, i) => add(p, sh(i % 2 ? 'ellipse' : 'semicircle', 150 + i * 390, 300 + (i % 2) * 260, 360, i % 2 ? 360 : 180, c), pop(i * 150)));
  add(p, tx('BAUHAUS', 120, 1050, 1560, { fontFamily: 'Archivo Black', fontSize: 280, color: '#111827', letterSpacing: -5 }), letters(500));
  add(p, tx('JAZZ NIGHT', 128, 1380, 1560, { fontFamily: 'Archivo Black', fontSize: 160, color: '#ef4444' }), wipe(900));
  add(p, lineEl(128, 1640, 1540, { stroke: { color: '#111827', width: 10, style: 'solid' }, lineCap: 'butt' }), wipe(1100));
  add(p, tx('FRIDAY 18 DECEMBER · 9PM\nTHE ROUND HOUSE · FREE ENTRY', 128, 1700, 1540, { fontFamily: 'Space Grotesk', fontSize: 64, fontWeight: 700, color: '#111827', lineHeight: 1.3 }), fade(1300));
  return newDesign(1800, 2400, [mkPage(p, '#f5f0e6')]);
}

function businessCard(): Design {
  const pages: Page[] = [];
  {
    const p = pb();
    add(p, sh('rect', 0, 0, 380, 600, linear(160, '#7c3aed', '#db2777')));
    add(p, tx('N', 100, 170, 180, { fontFamily: 'Unbounded', fontSize: 200, fontWeight: 800, color: '#fff', align: 'center' }));
    add(p, tx('Nora Kim', 450, 150, 560, { fontFamily: 'Plus Jakarta Sans', fontSize: 64, fontWeight: 800, color: '#111827' }));
    add(p, tx('Creative Director', 452, 240, 560, { fontFamily: 'Inter', fontSize: 30, color: '#7c3aed', fontWeight: 600 }));
    add(p, ic('phone', 452, 340, 30, '#6b7280'));
    add(p, tx('+1 555 0142', 500, 338, 500, { fontFamily: 'Inter', fontSize: 26, color: '#374151' }));
    add(p, ic('mail', 452, 395, 30, '#6b7280'));
    add(p, tx('nora@studio.co', 500, 393, 500, { fontFamily: 'Inter', fontSize: 26, color: '#374151' }));
    add(p, ic('globe', 452, 450, 30, '#6b7280'));
    add(p, tx('studio.co', 500, 448, 500, { fontFamily: 'Inter', fontSize: 26, color: '#374151' }));
    pages.push(mkPage(p, '#ffffff'));
  }
  {
    const p = pb();
    add(p, tx('studio.co', 0, 260, 1050, { fontFamily: 'Unbounded', fontSize: 70, fontWeight: 800, color: '#ffffff', align: 'center' }));
    pages.push(mkPage(p, linear(135, '#7c3aed', '#db2777')));
  }
  return newDesign(1050, 600, pages);
}

function resume(): Design {
  const p = pb();
  const W = 2480;
  add(p, sh('rect', 0, 0, 800, 3508, '#0f172a'));
  add(p, sh('ellipse', 200, 220, 400, 400, linear(135, '#7c3aed', '#ec4899')));
  add(p, tx('AK', 200, 330, 400, { fontFamily: 'Unbounded', fontSize: 130, fontWeight: 800, color: '#fff', align: 'center' }));
  const side = (y: number, h: string, body: string) => {
    add(p, tx(h, 120, y, 580, { fontFamily: 'Inter', fontSize: 44, fontWeight: 800, color: '#a78bfa', letterSpacing: 15 }));
    add(p, tx(body, 120, y + 80, 580, { fontFamily: 'Inter', fontSize: 38, color: '#e2e8f0', lineHeight: 1.6 }));
  };
  side(780, 'CONTACT', 'alex@kim.dev\n+1 555 0199\nPortland, OR\nkim.dev');
  side(1250, 'SKILLS', 'Product strategy\nInteraction design\nPrototyping\nDesign systems\nMotion design');
  side(1880, 'LANGUAGES', 'English · Spanish\nJapanese (basic)');
  add(p, tx('Alex Kim', 940, 220, W - 1100, { fontFamily: 'Plus Jakarta Sans', fontSize: 150, fontWeight: 800, color: '#0f172a' }));
  add(p, tx('Senior Product Designer', 946, 420, W - 1100, { fontFamily: 'Inter', fontSize: 60, color: '#7c3aed', fontWeight: 600 }));
  add(p, tx('Designer with 9 years of experience turning complex problems into simple, delightful products used by millions.', 946, 560, W - 1180, { fontFamily: 'Inter', fontSize: 44, color: '#475569', lineHeight: 1.5 }));
  const job = (y: number, title: string, meta: string, body: string) => {
    add(p, tx(title, 946, y, W - 1180, { fontFamily: 'Plus Jakarta Sans', fontSize: 56, fontWeight: 800, color: '#0f172a' }));
    add(p, tx(meta, 946, y + 80, W - 1180, { fontFamily: 'Inter', fontSize: 38, color: '#7c3aed', fontWeight: 600 }));
    add(p, tx(body, 946, y + 150, W - 1180, { fontFamily: 'Inter', fontSize: 40, color: '#334155', lineHeight: 1.55, list: 'bullet' }));
  };
  add(p, tx('EXPERIENCE', 946, 840, 800, { fontFamily: 'Inter', fontSize: 44, fontWeight: 800, color: '#94a3b8', letterSpacing: 15 }));
  job(940, 'Lead Designer — Brightwave', '2022 – Present', 'Led redesign that lifted activation by 34%\nBuilt the design system used by 60 engineers\nMentored a team of 6 designers');
  job(1500, 'Product Designer — Flowbase', '2018 – 2022', 'Shipped collaborative editing to 2M users\nRan research program with 300+ interviews');
  add(p, tx('EDUCATION', 946, 2050, 800, { fontFamily: 'Inter', fontSize: 44, fontWeight: 800, color: '#94a3b8', letterSpacing: 15 }));
  job(2150, 'BFA Interaction Design', 'California College of the Arts · 2017', 'Graduated with honours');
  return newDesign(2480, 3508, [mkPage(p, '#ffffff')]);
}

function certificate(): Design {
  const p = pb();
  add(p, sh('frame', 60, 60, 3388, 2360, linear(135, '#b8860b', '#f3d27a', '#b8860b'), { params: { ratio: 0.012 } }));
  add(p, sh('frame', 120, 120, 3268, 2240, '#1e3a8a', { params: { ratio: 0.004 } }));
  add(p, tx('CERTIFICATE', 0, 420, 3508, { fontFamily: 'Cinzel', fontSize: 210, fontWeight: 700, color: '#1e3a8a', align: 'center', letterSpacing: 20 }));
  add(p, tx('OF ACHIEVEMENT', 0, 680, 3508, { fontFamily: 'Cinzel', fontSize: 90, color: '#b8860b', align: 'center', letterSpacing: 40 }));
  add(p, tx('This certificate is proudly presented to', 0, 950, 3508, { fontFamily: 'Cormorant Garamond', fontSize: 90, italic: true, color: '#334155', align: 'center' }));
  add(p, tx('Jordan Rivera', 0, 1120, 3508, { fontFamily: 'Great Vibes', fontSize: 300, color: '#1e3a8a', align: 'center' }));
  add(p, lineEl(1054, 1500, 1400, { stroke: { color: '#b8860b', width: 6, style: 'solid' }, lineCap: 'butt' }));
  add(p, tx('for outstanding leadership and dedication in 2026', 0, 1560, 3508, { fontFamily: 'Cormorant Garamond', fontSize: 80, color: '#334155', align: 'center' }));
  add(p, sh('burst', 1554, 1820, 400, 400, linear(135, '#b8860b', '#f3d27a'), { params: { points: 28, inner: 0.9 }, text: { html: '<div>2026</div>', style: { ...txs, fontFamily: 'Cinzel', fontSize: 80, fontWeight: 700, color: '#1e3a8a', align: 'center', vAlign: 'middle' } } }));
  return newDesign(3508, 2480, [mkPage(p, '#fffdf7')]);
}

function invitation(): Design {
  const p = pb();
  add(p, sh('arch', 140, 160, 800, 1030, '#fdf2f8', { stroke: { color: '#f9a8d4', width: 6, style: 'solid' } }), fade(0));
  add(p, ic('heart', 480, 300, 120, '#ec4899'), [pop(300), { kind: 'emphasis', effect: 'heartbeat', duration: 1400, repeat: 0, easing: 'linear', start: 'afterPrevious' }]);
  add(p, tx('Save the date', 140, 470, 800, { fontFamily: 'Great Vibes', fontSize: 130, color: '#9d174d', align: 'center' }), letters(500, { effect: 'fade', duration: 300, stagger: 60 }));
  add(p, tx('EMMA & LUCAS', 140, 680, 800, { fontFamily: 'Cormorant Garamond', fontSize: 64, fontWeight: 600, color: '#831843', align: 'center', letterSpacing: 20 }), fade(1600));
  add(p, tx('June 20, 2027 · Lisbon', 140, 800, 800, { fontFamily: 'Cormorant Garamond', fontSize: 48, italic: true, color: '#9d174d', align: 'center' }), fade(1900));
  return newDesign(1080, 1350, [mkPage(p, '#fff1f2', { duration: 5000 })]);
}

// ─────────── video / motion ───────────
function animatedIntro(): Design {
  const p = pb();
  const ball = add(p, sh('ellipse', 860, 440, 200, 200, linear(135, '#22d3ee', '#a855f7'), { name: 'Ball' }));
  ball.keyframes = {
    scale: [{ id: uid(), t: 0, v: 0, ease: 'springBouncy' }, { id: uid(), t: 900, v: 1, ease: 'easeInOut' }, { id: uid(), t: 2200, v: 1, ease: 'easeInBack' }, { id: uid(), t: 2800, v: 14, ease: 'linear' }],
  };
  const title = add(p, tx('HELLO\nWORLD', 0, 330, 1920, { fontFamily: 'Unbounded', fontSize: 190, fontWeight: 800, color: '#ffffff', align: 'center', lineHeight: 1 }));
  title.timing = { start: 2600, end: null };
  p.anims.push(newAnimation(title.id, { kind: 'entrance', effect: 'blur', duration: 800, easing: 'easeOut', textMode: 'letter', stagger: 40, delay: 2700, start: 'afterPrevious' }));
  const sub = add(p, tx('Made with Presentationer', 0, 790, 1920, { fontFamily: 'Inter', fontSize: 44, color: '#e0f2fe', align: 'center', letterSpacing: 10 }));
  p.anims.push(newAnimation(sub.id, { kind: 'entrance', effect: 'rise', duration: 800, easing: 'easeOutQuart', delay: 3500, start: 'withPrevious' }));
  const orbit = add(p, ic('star', 900, 160, 80, '#fde047'));
  orbit.timing = { start: 3000, end: null };
  p.anims.push(newAnimation(orbit.id, { kind: 'motion', effect: 'path', duration: 5000, repeat: 0, easing: 'linear', start: 'withPrevious', delay: 3000, path: makePathPreset('circle', 'right', 700) }));
  return newDesign(1920, 1080, [mkPage(p, '#0b1020', { duration: 7000, advance: 'auto' })]);
}

function kineticType(): Design {
  const pages: Page[] = [];
  const words1 = ['THINK', 'BIG.', 'MOVE', 'FAST.'];
  const colors = ['#f43f5e', '#f59e0b', '#22c55e', '#3b82f6'];
  words1.forEach((w, i) => {
    const p = pb();
    add(p, tx(w, 0, 360, 1080, { fontFamily: 'Anton', fontSize: 280, color: '#fff', align: 'center' }), { kind: 'entrance', effect: ['stomp', 'skew', 'drop', 'zoom'][i], direction: i === 1 ? 'left' : 'in', duration: 600, easing: i === 2 ? 'easeOutBounce' : 'easeOutQuart', amount: i === 3 ? 0.2 : undefined, start: 'afterPrevious' });
    pages.push(mkPage(p, colors[i], { duration: 1500, advance: 'auto', transition: i ? tr(['push', 'cube', 'iris', 'flip'][i] as Transition['type'], 500, i % 2 ? 'up' : 'left') : tr('none') }));
  });
  return newDesign(1080, 1080, pages);
}

function logoReveal(): Design {
  const p = pb();
  add(p, sh('hexagon', 350, 250, 300, 300, linear(135, '#7c3aed', '#ec4899'), { params: { radius: 24 } }), [{ kind: 'entrance', effect: 'spin', duration: 1200, easing: 'easeOutBack', amount: 540 }]);
  add(p, ic('bolt', 430, 330, 140, '#ffffff'), pop(900));
  add(p, tx('VOLTA', 0, 610, 1000, { fontFamily: 'Unbounded', fontSize: 110, fontWeight: 800, color: '#ffffff', align: 'center', letterSpacing: 10 }), letters(1200, { effect: 'baseline', duration: 600, stagger: 60 }));
  add(p, tx('energy for everyone', 0, 770, 1000, { fontFamily: 'Inter', fontSize: 36, color: '#c4b5fd', align: 'center', letterSpacing: 20 }), fade(1900));
  return newDesign(1000, 1000, [mkPage(p, radial('#1e1b4b', '#020617'), { duration: 4000 })]);
}

export const TEMPLATES: Template[] = [
  { id: 'pitch', name: 'Pitch deck', category: 'Presentation', tags: 'startup investor dark morph', width: 1920, height: 1080, build: pitchDeck },
  { id: 'keynote', name: 'Gradient keynote', category: 'Presentation', tags: 'mesh modern morph', width: 1920, height: 1080, build: gradientKeynote },
  { id: 'business', name: 'Quarterly review', category: 'Business', tags: 'minimal report corporate table', width: 1920, height: 1080, build: minimalBusiness },
  { id: 'edu', name: 'Lesson & quiz', category: 'Presentation', tags: 'education school interactive quiz kids', width: 1920, height: 1080, build: education },
  { id: 'status', name: 'Project status', category: 'Business', tags: 'dashboard kpi chart report', width: 1920, height: 1080, build: projectUpdate },
  { id: 'portfolio', name: 'Photo portfolio', category: 'Presentation', tags: 'photography gallery images', width: 1920, height: 1080, build: portfolio },
  { id: 'intro', name: 'Animated intro', category: 'Video', tags: 'motion keyframes intro youtube', width: 1920, height: 1080, build: animatedIntro },
  { id: 'kinetic', name: 'Kinetic type', category: 'Video', tags: 'typography motion reel', width: 1080, height: 1080, build: kineticType },
  { id: 'reel', name: 'App launch reel', category: 'Video', tags: 'story tiktok reel product launch phone', width: 1080, height: 1920, build: productReel },
  { id: 'logo', name: 'Logo reveal', category: 'Video', tags: 'brand logo animation', width: 1000, height: 1000, build: logoReveal },
  { id: 'quote', name: 'Quote post', category: 'Social', tags: 'instagram quote inspiration', width: 1080, height: 1080, build: quotePost },
  { id: 'sale', name: 'Sale post', category: 'Social', tags: 'instagram promo discount shop', width: 1080, height: 1080, build: salePost },
  { id: 'story', name: 'Event story', category: 'Social', tags: 'instagram story festival music', width: 1080, height: 1920, build: eventStory },
  { id: 'yt', name: 'YouTube thumbnail', category: 'Social', tags: 'youtube video thumbnail', width: 1280, height: 720, build: youtubeThumb },
  { id: 'linkedin', name: 'LinkedIn banner', category: 'Social', tags: 'profile cover banner', width: 1584, height: 396, build: linkedinBanner },
  { id: 'poster', name: 'Bauhaus poster', category: 'Print', tags: 'poster event jazz', width: 1800, height: 2400, build: poster },
  { id: 'invite', name: 'Wedding invite', category: 'Print', tags: 'wedding save the date invitation', width: 1080, height: 1350, build: invitation },
  { id: 'card', name: 'Business card', category: 'Print', tags: 'card contact', width: 1050, height: 600, build: businessCard },
  { id: 'resume', name: 'Resume', category: 'Print', tags: 'cv job a4 document', width: 2480, height: 3508, build: resume },
  { id: 'cert', name: 'Certificate', category: 'Print', tags: 'award diploma a4 landscape', width: 3508, height: 2480, build: certificate },
];

/** Inserts a template's pages after the current page, scaled to the open design's size. */
export function applyTemplate(t: Template) {
  const st = useEditor.getState();
  const tpl = t.build();
  const d = st.design;
  const s = Math.min(d.width / tpl.width, d.height / tpl.height);
  const ox = (d.width - tpl.width * s) / 2;
  const oy = (d.height - tpl.height * s) / 2;
  const pages = tpl.pages.map((pg) => {
    const np = clonePage(pg);
    if (s !== 1 || ox || oy) {
      for (const el of np.elements) {
        el.x = el.x * s + ox;
        el.y = el.y * s + oy;
        el.width *= s;
        el.height *= s;
        scaleElementContent(el, s, s);
        if (el.keyframes) for (const [k, kfs] of Object.entries(el.keyframes)) {
          if (!kfs) continue;
          if (k === 'x') kfs.forEach((kf) => (kf.v = Number(kf.v) * s + ox));
          if (k === 'y') kfs.forEach((kf) => (kf.v = Number(kf.v) * s + oy));
          if (k === 'width' || k === 'height') kfs.forEach((kf) => (kf.v = Number(kf.v) * s));
        }
      }
      for (const a of np.animations) {
        if (a.path) a.path = { ...a.path, points: a.path.points.map((pt) => ({ x: pt.x * s, y: pt.y * s })) };
        if (a.amount && ['slide', 'rise', 'pan', 'drop', 'float', 'hop', 'shake', 'sway'].includes(a.effect)) a.amount *= s;
      }
      if (ox || oy) {
        // Letterbox area keeps the template's background colour.
        np.elements.unshift(shapeEl('rect', ox, oy, tpl.width * s, tpl.height * s, pg.background, { name: 'Template background', locked: true }));
        np.background = pg.background.type === 'solid' ? pg.background : { type: 'solid', color: '#ffffff' };
      }
    }
    return np;
  });
  const cur = st.page();
  const empty = cur.elements.length === 0;
  st.commit((dd) => {
    const idx = dd.pages.findIndex((p) => p.id === cur.id);
    // An empty current page is replaced by the template.
    dd.pages.splice(empty ? idx : idx + 1, empty ? 1 : 0, ...(pages as never[]));
  });
  st.setPage(pages[0].id);
}

