// Design assistant: Claude creates and edits the design through tools.
// The loop runs here in the browser: each step asks the server for Claude's next message
// (/api/ai/agent holds the API key), then carries out the tool calls on the live design so the
// user sees the changes as they happen. A whole run is one undo step.
import type Anthropic from '@anthropic-ai/sdk';
import { create } from 'zustand';
import { AI, ApiError, searchPhotos } from '../api';
import { useEditor } from '../store/editor';
import type { Animation, AnimKind, DesignElement, Design, Fill, Page, TextStyle, TransitionType, ShapeKind } from '../lib/types';
import { BUILTIN_LAYOUTS, applyLayout, layoutCtx } from '../lib/layouts';
import { newPage, clonePage, textEl, shapeEl, imageEl, lineEl, placeholderImage, newAnimation, DEFAULT_TEXT_STYLE } from '../lib/defaults';
import { ALL_PRESETS, PAGE_STYLES, effectLabel } from '../lib/animation/presets';
import { walkElements } from '../lib/animation/engine';
import { textToHtml, uid } from '../lib/util';
import { loadGoogleFont } from '../lib/fonts';
import { fillColor } from '../lib/fill';
import { persistRemote } from './insert';
import { isUnavailable } from './aiRoute';
import { getLocalLLM, localModelLabel, parseJsonLoose } from '../lib/localAI';

type Msg = Anthropic.Beta.BetaMessageParam;
type ToolUse = Anthropic.Beta.BetaToolUseBlock;
type ToolResult = Anthropic.Beta.BetaToolResultBlockParam;

const MAX_STEPS = 24;

// ─────────── describing the design for Claude ───────────
function plain(html: string) {
  const d = document.createElement('div');
  d.innerHTML = html.replace(/<br\s*\/?>/gi, '\n').replace(/<\/(div|p|li|h\d)>/gi, '\n');
  return (d.textContent ?? '').replace(/\n+$/, '');
}
const r0 = (n: number) => Math.round(n);
const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n) + '…' : s);

function fillText(f: Fill) {
  if (f.type === 'solid') return f.color;
  if (f.type === 'image') return 'photo';
  if (f.type === 'none') return 'none';
  return `gradient ${f.stops.map((s) => s.color).join('→')}`;
}

function describeElement(e: DesignElement, indent: string): string[] {
  const geo = `(${r0(e.x)},${r0(e.y)} ${r0(e.width)}×${r0(e.height)}${e.rotation ? ` ${r0(e.rotation)}°` : ''})`;
  const tags = [e.placeholder ? `slot:${e.placeholder}` : '', e.layoutDeco ? 'decoration' : '', e.hidden ? 'hidden' : '', e.locked ? 'locked' : '', e.opacity < 1 ? `opacity ${Math.round(e.opacity * 100)}%` : ''].filter(Boolean).join(' ');
  const style = (s: TextStyle) => `${s.fontFamily} ${r0(s.fontSize)}${s.fontWeight >= 700 ? ' bold' : ''}${s.italic ? ' italic' : ''} ${s.color} ${s.align}${s.list && s.list !== 'none' ? ` ${s.list}-list` : ''}`;
  let what = '';
  switch (e.type) {
    case 'text': what = `${style(e.style)} · "${clip(plain(e.html).replace(/\n/g, ' / '), 300)}"`; break;
    case 'shape': what = `${e.shape} fill ${fillText(e.fill)}${e.text?.html ? ` · ${style(e.text.style)} · "${clip(plain(e.text.html).replace(/\n/g, ' / '), 200)}"` : ''}`; break;
    case 'image': what = `photo${e.credit ? ` (${clip(e.credit, 40)})` : ''}${e.src.startsWith('data:') ? ' placeholder' : ''}`; break;
    case 'line': what = `${e.stroke.color} ${e.stroke.width}px${e.points?.length ? ` ${e.points.length} points` : ''}`; break;
    case 'icon': what = `icon${e.multicolor ? '' : ` ${e.color}`}`; break;
    case 'chart': what = `${e.chartType} chart`; break;
    case 'table': what = `table ${e.cells.length}×${e.cells[0]?.length ?? 0}`; break;
    case 'embed': what = `${e.provider} embed "${clip(e.title ?? e.sourceUrl, 60)}"`; break;
    case 'group': what = `${e.children.length} items`; break;
    default: what = '';
  }
  const lines = [`${indent}[${e.id}] ${e.type}${tags ? ` · ${tags}` : ''} ${geo} · ${what}`];
  if (e.type === 'group') for (const c of e.children) lines.push(...describeElement(c, indent + '    '));
  return lines;
}

export function describeDesign(d: Design, currentPageId: string) {
  const cur = d.pages.findIndex((p) => p.id === currentPageId) + 1;
  const out = [`Size ${d.width}×${d.height} px (${d.width >= d.height ? 'landscape' : 'portrait'}), ${d.pages.length} page${d.pages.length === 1 ? '' : 's'}, the user is on page ${cur || 1}.`];
  d.pages.forEach((p, i) => {
    out.push('');
    out.push(`Page ${i + 1}${p.name ? ` "${p.name}"` : ''} · background ${fillText(p.background)} · ${(p.duration / 1000).toFixed(1)}s · transition ${p.transition.type}${p.hidden ? ' · hidden' : ''}`);
    if (!p.elements.length) out.push('  (empty)');
    for (const e of p.elements) out.push(...describeElement(e, '  '));
    const anims = p.animations.filter((a) => !a.disabled);
    if (anims.length) out.push(`  animations: ${anims.slice(0, 20).map((a) => `${a.elementId} ${effectLabel(a)}`).join(', ')}${anims.length > 20 ? ', …' : ''}`);
    if (p.notes?.trim()) out.push(`  notes: "${clip(p.notes.trim().replace(/\n/g, ' '), 160)}"`);
  });
  return out.join('\n');
}

// ─────────── helpers ───────────
const isHex = (s: unknown): s is string => typeof s === 'string' && /^#[0-9a-f]{3,8}$/i.test(s.trim());
class ToolError extends Error {}
const need = (cond: unknown, msg: string) => { if (!cond) throw new ToolError(msg); };

function bgFill(c1?: string, c2?: string): Fill | null {
  if (!isHex(c1)) return null;
  if (isHex(c2)) return { type: 'linear', angle: 135, stops: [{ offset: 0, color: c1 }, { offset: 1, color: c2 }] };
  return { type: 'solid', color: c1 };
}

/** Text for a text slot; bullet symbols are dropped when the slot is a list. */
function cleanText(text: string, list?: string) {
  const lines = text.replace(/\r/g, '').split('\n').map((l) => l.trimEnd());
  return (list && list !== 'none' ? lines.map((l) => l.replace(/^\s*([-•*–·]|\d+[.)])\s+/, '')) : lines).join('\n').trim();
}

/** Rough height of wrapped text, so boxes fit their new text before they are measured on screen. */
function textHeight(text: string, width: number, s: TextStyle) {
  const charsPerLine = Math.max(4, width / (s.fontSize * 0.52));
  const lines = text.split('\n').reduce((a, l) => a + Math.max(1, Math.ceil(l.length / charsPerLine)), 0);
  return Math.ceil(lines * s.fontSize * s.lineHeight + 4);
}

function setElementText(el: DesignElement, text: string) {
  if (el.type === 'text') {
    const t = cleanText(text, el.style.list);
    el.html = textToHtml(t);
    el.height = Math.max(el.height * 0.4, textHeight(t, el.width, el.style));
    return true;
  }
  if (el.type === 'shape') {
    const style = el.text?.style ?? { ...DEFAULT_TEXT_STYLE, color: '#ffffff', align: 'center' as const, vAlign: 'middle' as const, fontSize: Math.max(18, Math.round(Math.min(el.height / 3, el.width / 6))) };
    el.text = { html: textToHtml(cleanText(text, style.list)), style };
    return true;
  }
  return false;
}

function locate(d: Design, id: string): { page: Page; list: DesignElement[]; index: number } | null {
  for (const page of d.pages) {
    const walk = (list: DesignElement[]): { list: DesignElement[]; index: number } | null => {
      for (let i = 0; i < list.length; i++) {
        if (list[i].id === id) return { list, index: i };
        const c = list[i];
        if (c.type === 'group') { const r = walk(c.children); if (r) return r; }
      }
      return null;
    };
    const r = walk(page.elements);
    if (r) return { page, ...r };
  }
  return null;
}

const pageIdsFor = (d: Design, nums: unknown): string[] => {
  if (!Array.isArray(nums) || !nums.length) return d.pages.map((p) => p.id);
  return nums.map((n) => {
    const p = d.pages[Number(n) - 1];
    need(p, `There is no page ${n} (the design has ${d.pages.length} pages).`);
    return p.id;
  });
};

const findPreset = (kind: AnimKind, id: string) => ALL_PRESETS[kind]?.find((p) => p.id === id);

/** Finds a stock photo; returns null when nothing usable is found in time. */
async function findPhoto(query: string) {
  try {
    const r = await Promise.race([searchPhotos(query), new Promise<null>((res) => setTimeout(() => res(null), 12000))]);
    const items = r?.items.filter((p) => p.width >= 600) ?? [];
    const p = items[0] ?? r?.items[0];
    if (!p) return null;
    return { url: p.url, width: p.width, height: p.height, credit: [p.creator, p.license].filter(Boolean).join(' · ') };
  } catch {
    return null;
  }
}

/** Puts stock photos into image elements (in parallel). Returns how many were found. */
async function fillPhotos(jobs: { elId: string; query: string }[]) {
  const found = await Promise.all(jobs.map(async (j) => ({ j, p: await findPhoto(j.query) })));
  const ok = found.filter((f) => f.p);
  if (ok.length) {
    useEditor.getState().commit((d) => {
      for (const { j, p } of ok) {
        const loc = locate(d as Design, j.elId);
        const el = loc?.list[loc.index];
        if (el?.type === 'image' && p) {
          el.src = p.url; el.naturalWidth = p.width; el.naturalHeight = p.height; el.crop = { zoom: 1, x: 0.5, y: 0.5 }; el.credit = p.credit;
        }
      }
    });
    for (const { j, p } of ok) persistRemote(j.elId, p!.url);
  }
  return ok.length;
}

// ─────────── tools ───────────
interface SlideIn { layout: string; title: string; subtitle?: string; body?: string; columns?: { heading: string; text?: string; image_query?: string }[]; number?: string; caption?: string; image_query?: string; notes?: string }

async function createSlides(input: { position?: string; theme?: Record<string, string>; slides?: SlideIn[] }) {
  const st = useEditor.getState();
  const d = st.design;
  need(Array.isArray(input.slides) && input.slides.length, 'Give at least one slide.');
  need(input.slides!.length <= 40, 'At most 40 slides per call.');
  const pos = input.position ?? 'end';
  const t = input.theme ?? {};
  const ref = (pos === 'replace_all' ? d.pages[0] : st.page()) ?? d.pages[0];
  const bg = bgFill(t.background, t.background2) ?? ref.background;
  const fonts = t.heading_font || t.body_font ? { heading: t.heading_font || t.body_font, body: t.body_font || t.heading_font } : undefined;
  if (fonts) { loadGoogleFont(fonts.heading); loadGoogleFont(fonts.body); }
  const ctx = layoutCtx(d.width, d.height, bg, { colors: isHex(t.accent) ? [t.accent] : undefined, fonts });
  const photos: { elId: string; query: string }[] = [];
  const report: string[] = [];
  const pages: Page[] = input.slides!.map((s, i) => {
    const layout = BUILTIN_LAYOUTS.find((l) => l.id === s.layout) ?? BUILTIN_LAYOUTS.find((l) => l.id === 'titleContent')!;
    const els = layout.build(ctx);
    const slots = (role: string) => els.filter((e) => e.placeholder === role);
    const drop = new Set<string>();
    const put = (el: DesignElement | undefined, text?: string) => {
      if (!el) return;
      if (!text?.trim()) { drop.add(el.id); return; }
      setElementText(el, text);
    };
    const cols = s.columns ?? [];
    const colLayout = ['twoContent', 'comparison', 'threeColumns', 'team'].includes(layout.id) && cols.length > 0;
    slots('title').forEach((el, k) => put(el, k === 0 ? s.title : ''));
    slots('number').forEach((el, k) => put(el, k === 0 ? s.number : ''));
    const subs = slots('subtitle');
    const bodies = slots('body');
    const caps = slots('caption');
    const imgs = slots('image');
    if (colLayout) {
      subs.forEach((el, k) => put(el, cols[k]?.heading));
      if (layout.id === 'team') caps.forEach((el, k) => put(el, cols[k]?.text));
      else {
        bodies.forEach((el, k) => put(el, layout.id === 'twoContent' && !subs.length ? [cols[k]?.heading, cols[k]?.text].filter(Boolean).join('\n') : cols[k]?.text));
        caps.forEach((el, k) => put(el, k === 0 ? s.caption : ''));
      }
    } else {
      subs.forEach((el, k) => put(el, k === 0 ? s.subtitle : ''));
      bodies.forEach((el, k) => put(el, k === 0 ? s.body : ''));
      caps.forEach((el, k) => put(el, k === 0 ? s.caption : ''));
    }
    imgs.forEach((el, k) => {
      const q = (colLayout && layout.id === 'team' ? cols[k]?.image_query : undefined) ?? (k === 0 ? s.image_query : undefined) ?? (k === 0 ? s.title : undefined);
      if (!q?.trim() || (layout.id === 'team' && !cols[k])) { drop.add(el.id); return; }
      photos.push({ elId: el.id, query: q.trim() });
    });
    const page = newPage({ background: structuredClone(bg), elements: els.filter((e) => !drop.has(e.id)), notes: s.notes ?? '' });
    const ids = page.elements.filter((e) => e.placeholder).map((e) => `${e.placeholder}:${e.id}`).join(' ');
    report.push(`#${i + 1} ${layout.id} "${clip(s.title, 40)}" [${ids}]`);
    return page;
  });
  let firstNum = 1;
  st.commit((doc) => {
    if (pos === 'replace_all') { doc.pages = pages as never; firstNum = 1; }
    else if (pos === 'after_current') {
      const i = doc.pages.findIndex((p) => p.id === st.pageId);
      doc.pages.splice(i + 1, 0, ...(pages as never[]));
      firstNum = i + 2;
    } else { firstNum = doc.pages.length + 1; doc.pages.push(...(pages as never[])); }
  });
  st.setPage(pages[0].id);
  const got = photos.length ? await fillPhotos(photos) : 0;
  return `Created ${pages.length} slide${pages.length === 1 ? '' : 's'} as pages ${firstNum}-${firstNum + pages.length - 1} (the design now has ${useEditor.getState().design.pages.length} pages).\n${report.map((r, k) => r.replace(/^#\d+/, `page ${firstNum + k}`)).join('\n')}${photos.length ? `\nPhotos: found ${got} of ${photos.length}.` : ''}`;
}

interface EditIn { id: string; delete?: boolean; text?: string; font?: string; font_size?: number; bold?: boolean; italic?: boolean; color?: string; align?: TextStyle['align']; list?: TextStyle['list']; fill?: string; x?: number; y?: number; width?: number; height?: number; rotation?: number; opacity?: number; image_query?: string }

async function editElements(input: { edits?: EditIn[] }) {
  need(Array.isArray(input.edits) && input.edits.length, 'Give at least one edit.');
  const st = useEditor.getState();
  const done: string[] = [];
  const problems: string[] = [];
  const photos: { elId: string; query: string }[] = [];
  st.commit((doc) => {
    const d = doc as Design;
    for (const e of input.edits!) {
      const loc = locate(d, e.id);
      if (!loc) { problems.push(`${e.id}: no element with this id`); continue; }
      const el = loc.list[loc.index];
      if (e.delete) {
        loc.list.splice(loc.index, 1);
        const gone = new Set<string>();
        walkElements([el], (x) => gone.add(x.id));
        loc.page.animations = loc.page.animations.filter((a) => !gone.has(a.elementId));
        done.push(`${e.id} deleted`);
        continue;
      }
      if (e.text !== undefined && !setElementText(el, e.text)) problems.push(`${e.id}: a ${el.type} has no text`);
      const ts: TextStyle | undefined = el.type === 'text' ? el.style : el.type === 'shape' ? el.text?.style : undefined;
      if (ts) {
        if (e.font) { ts.fontFamily = e.font; loadGoogleFont(e.font); }
        if (e.font_size) ts.fontSize = Math.max(4, e.font_size);
        if (e.bold !== undefined) ts.fontWeight = e.bold ? 700 : 400;
        if (e.italic !== undefined) ts.italic = e.italic;
        if (isHex(e.color)) { ts.color = e.color; ts.gradient = null; }
        if (e.align) ts.align = e.align;
        if (e.list) ts.list = e.list;
      } else {
        if (isHex(e.color) && el.type === 'line') el.stroke.color = e.color;
        else if (isHex(e.color) && el.type === 'icon') el.color = e.color;
        else if (e.color !== undefined || e.font || e.font_size) problems.push(`${e.id}: a ${el.type} has no text style`);
      }
      if (isHex(e.fill)) {
        if (el.type === 'shape') el.fill = { type: 'solid', color: e.fill };
        else problems.push(`${e.id}: only shapes have a fill`);
      }
      for (const k of ['x', 'y', 'width', 'height', 'rotation'] as const) if (typeof e[k] === 'number' && Number.isFinite(e[k])) el[k] = k === 'width' || k === 'height' ? Math.max(1, e[k]!) : e[k]!;
      if (typeof e.opacity === 'number') el.opacity = Math.min(1, Math.max(0, e.opacity));
      if (e.image_query) {
        if (el.type === 'image') photos.push({ elId: el.id, query: e.image_query });
        else problems.push(`${e.id}: only images can get a photo`);
      }
      done.push(e.id);
    }
  });
  const got = photos.length ? await fillPhotos(photos) : 0;
  return [`Updated ${done.length}: ${done.join(', ')}`, photos.length ? `Photos: found ${got} of ${photos.length}.` : '', problems.length ? `Problems: ${problems.join('; ')}` : ''].filter(Boolean).join('\n');
}

interface AddIn { type: 'text' | 'shape' | 'image' | 'line'; x: number; y: number; width: number; height?: number; rotation?: number; text?: string; font?: string; font_size?: number; bold?: boolean; color?: string; align?: TextStyle['align']; list?: TextStyle['list']; shape?: string; fill?: string; image_query?: string; arrow?: boolean }

async function addElements(input: { page?: number; elements?: AddIn[] }) {
  const st = useEditor.getState();
  const page = st.design.pages[(input.page ?? 0) - 1];
  need(page, `There is no page ${input.page} (the design has ${st.design.pages.length} pages).`);
  need(Array.isArray(input.elements) && input.elements.length, 'Give at least one element.');
  const made: DesignElement[] = [];
  const photos: { elId: string; query: string }[] = [];
  for (const a of input.elements!) {
    need(['text', 'shape', 'image', 'line'].includes(a.type), `Unknown element type "${a.type}".`);
    need([a.x, a.y, a.width].every((n) => typeof n === 'number' && Number.isFinite(n)), 'x, y and width must be numbers.');
    const w = Math.max(1, a.width);
    let el: DesignElement;
    if (a.type === 'text') {
      const style: Partial<TextStyle> = { fontSize: a.font_size ?? 40, fontWeight: a.bold ? 700 : 400, align: a.align ?? 'left', list: a.list ?? 'none' };
      if (a.font) { style.fontFamily = a.font; loadGoogleFont(a.font); }
      if (isHex(a.color)) style.color = a.color;
      el = textEl(cleanText(a.text ?? 'Text', a.list), a.x, a.y, w, style);
      if (el.type === 'text') el.height = Math.max(a.height ?? 0, textHeight(cleanText(a.text ?? 'Text', a.list), w, el.style));
    } else if (a.type === 'shape') {
      const kind = (a.shape || 'rect') as ShapeKind;
      el = shapeEl(kind, a.x, a.y, w, a.height ?? w, { type: 'solid', color: isHex(a.fill) ? a.fill : '#7c3aed' }, kind === 'roundRect' ? { params: { radius: Math.min(w, a.height ?? w) * 0.15 } } : {});
      if (a.text) {
        setElementText(el, a.text);
        if (el.type === 'shape' && el.text) {
          if (isHex(a.color)) el.text.style.color = a.color;
          if (a.font_size) el.text.style.fontSize = a.font_size;
          if (a.font) { el.text.style.fontFamily = a.font; loadGoogleFont(a.font); }
          if (a.bold) el.text.style.fontWeight = 700;
        }
      }
    } else if (a.type === 'image') {
      const h = a.height ?? w * 0.66;
      el = imageEl(placeholderImage(), a.x, a.y, w, h, 800, 800);
      if (a.image_query) photos.push({ elId: el.id, query: a.image_query });
    } else {
      el = lineEl(a.x, a.y, w, { stroke: { color: isHex(a.color) ? a.color : '#111827', width: 6, style: 'solid' }, endCap: a.arrow ? 'triangle' : 'none' });
    }
    if (typeof a.rotation === 'number') el.rotation = a.rotation;
    made.push(el);
  }
  st.commit((doc) => {
    const p = doc.pages.find((x) => x.id === page.id);
    if (p) p.elements.push(...(made as never[]));
  });
  if (st.pageId !== page.id) st.setPage(page.id);
  const got = photos.length ? await fillPhotos(photos) : 0;
  return `Added to page ${input.page}: ${made.map((e) => `${e.type}:${e.id}`).join(', ')}${photos.length ? `\nPhotos: found ${got} of ${photos.length}.` : ''}`;
}

interface PageAct { action: string; page: number; to?: number; color?: string; color2?: string; image_query?: string; notes?: string; transition?: TransitionType; layout?: string; seconds?: number; name?: string }

async function editPages(input: { actions?: PageAct[] }) {
  need(Array.isArray(input.actions) && input.actions.length, 'Give at least one action.');
  const st = useEditor.getState();
  const d0 = st.design;
  // Page numbers refer to the order before this call.
  const ids = input.actions!.map((a) => {
    const p = d0.pages[Number(a.page) - 1];
    need(p, `There is no page ${a.page} (the design has ${d0.pages.length} pages).`);
    return p.id;
  });
  const done: string[] = [];
  const bgPhotos: { pageId: string; query: string }[] = [];
  st.commit((doc) => {
    input.actions!.forEach((a, k) => {
      const i = doc.pages.findIndex((p) => p.id === ids[k]);
      if (i < 0) return;
      const p = doc.pages[i] as Page;
      switch (a.action) {
        case 'delete':
          if (doc.pages.length <= 1) { done.push(`page ${a.page}: can't delete the only page`); return; }
          doc.pages.splice(i, 1); done.push(`deleted page ${a.page}`); return;
        case 'duplicate': doc.pages.splice(i + 1, 0, clonePage(p) as never); done.push(`duplicated page ${a.page}`); return;
        case 'move': {
          const [m] = doc.pages.splice(i, 1);
          const to = Math.max(0, Math.min(doc.pages.length, (a.to ?? 1) - 1));
          doc.pages.splice(to, 0, m); done.push(`moved page ${a.page} to ${to + 1}`); return;
        }
        case 'background': {
          const f = bgFill(a.color, a.color2);
          if (f) p.background = f;
          if (a.image_query) bgPhotos.push({ pageId: p.id, query: a.image_query });
          done.push(`page ${a.page} background`); return;
        }
        case 'notes': p.notes = a.notes ?? ''; done.push(`page ${a.page} notes`); return;
        case 'transition': p.transition = { ...p.transition, type: a.transition ?? 'fade' }; done.push(`page ${a.page} transition ${a.transition}`); return;
        case 'duration': p.duration = Math.max(500, Math.round((a.seconds ?? 5) * 1000)); done.push(`page ${a.page} ${a.seconds}s`); return;
        case 'rename': p.name = a.name || undefined; done.push(`page ${a.page} renamed`); return;
        case 'layout': {
          const layout = BUILTIN_LAYOUTS.find((l) => l.id === a.layout);
          if (!layout) { done.push(`page ${a.page}: unknown layout`); return; }
          doc.pages[i] = applyLayout(p, layout.build(layoutCtx(doc.width, doc.height, p.background))) as never;
          done.push(`page ${a.page} layout ${a.layout}`); return;
        }
        default: done.push(`page ${a.page}: unknown action ${a.action}`);
      }
    });
  });
  if (bgPhotos.length) {
    const res = await Promise.all(bgPhotos.map(async (b) => ({ b, p: await findPhoto(b.query) })));
    st.commit((doc) => {
      for (const { b, p } of res) {
        const pg = doc.pages.find((x) => x.id === b.pageId);
        if (pg && p) pg.background = { type: 'image', src: p.url, fit: 'cover' };
      }
    });
    done.push(`background photos: found ${res.filter((r) => r.p).length} of ${res.length}`);
  }
  return `${done.join('; ')}. The design now has ${useEditor.getState().design.pages.length} pages.`;
}

/** Same logic as Magic animate, for any page. */
function styleAnimations(page: Page, styleId: string, W: number, H: number): Animation[] {
  const style = PAGE_STYLES.find((s) => s.id === styleId);
  if (!style) return [];
  const ordered = [...page.elements].sort((a, b) => (Math.abs(a.y - b.y) > 40 ? a.y - b.y : a.x - b.x));
  const isBg = (e: DesignElement) => e.width >= W * 0.95 && e.height >= H * 0.95;
  const out: Animation[] = [];
  ordered.filter((e) => !isBg(e)).forEach((e, i) => {
    const textLike = e.type === 'text' || (e.type === 'shape' && !!e.text?.html);
    const pr = textLike && style.textPreset ? style.textPreset : style.preset;
    out.push(newAnimation(e.id, {
      kind: 'entrance', effect: pr.effect, easing: pr.easing, duration: pr.duration, direction: pr.direction, amount: pr.amount,
      textMode: textLike ? pr.textMode : undefined, stagger: pr.stagger, start: i === 0 ? 'afterPrevious' : 'withPrevious', delay: i === 0 ? 0 : i * style.stagger,
    }));
  });
  return out;
}

interface AnimIn { pages?: number[]; remove?: boolean; style?: string; transition?: TransitionType; elements?: { id: string; kind?: AnimKind; effect: string; start?: string; delay_ms?: number; duration_ms?: number }[] }

async function animate(input: AnimIn) {
  const st = useEditor.getState();
  const d = st.design;
  const ids = pageIdsFor(d, input.pages);
  if (input.style) need(PAGE_STYLES.some((s) => s.id === input.style), `Unknown style "${input.style}". Styles: ${PAGE_STYLES.map((s) => s.id).join(', ')}.`);
  const problems: string[] = [];
  let added = 0;
  st.commit((doc) => {
    for (const p of doc.pages as Page[]) {
      if (!ids.includes(p.id)) continue;
      if (input.remove) p.animations = [];
      if (input.style) {
        const own = new Set(p.elements.map((e) => e.id));
        p.animations = p.animations.filter((a) => !(own.has(a.elementId) && a.kind === 'entrance'));
        const fresh = styleAnimations(p, input.style, doc.width, doc.height);
        p.animations = [...fresh, ...p.animations] as never;
        added += fresh.length;
      }
      if (input.transition) p.transition = { ...p.transition, type: input.transition };
    }
    for (const e of input.elements ?? []) {
      const loc = locate(doc as Design, e.id);
      if (!loc) { problems.push(`${e.id}: no element with this id`); continue; }
      const kind = e.kind ?? 'entrance';
      const pr = findPreset(kind, e.effect);
      if (!pr) { problems.push(`${e.id}: unknown ${kind} effect "${e.effect}" (choose from ${ALL_PRESETS[kind].map((p) => p.id).join(', ')})`); continue; }
      const el = loc.list[loc.index];
      const textLike = el.type === 'text' || (el.type === 'shape' && !!el.text?.html);
      const start = e.start === 'on_click' ? 'onClick' : e.start === 'with_previous' ? 'withPrevious' : 'afterPrevious';
      loc.page.animations.push(newAnimation(el.id, {
        kind, effect: pr.effect, easing: pr.easing, duration: e.duration_ms ?? pr.duration, direction: pr.direction, amount: pr.amount,
        textMode: textLike ? pr.textMode : undefined, stagger: pr.stagger, repeat: pr.repeat ?? 1, yoyo: pr.yoyo, start, delay: Math.max(0, e.delay_ms ?? 0),
      }) as never);
      added++;
    }
  });
  const pageWide = input.remove || input.style || input.transition;
  return [`${input.remove ? 'Removed old animations. ' : ''}Added ${added} animation${added === 1 ? '' : 's'}${pageWide ? ` on ${ids.length} page${ids.length === 1 ? '' : 's'}` : ''}${input.transition ? `, transition ${input.transition}` : ''}.`, problems.length ? `Problems: ${problems.join('; ')}` : ''].filter(Boolean).join('\n');
}

async function setTheme(input: { pages?: number[]; background?: string; background2?: string; text_color?: string; accent?: string; heading_font?: string; body_font?: string }) {
  const st = useEditor.getState();
  const ids = pageIdsFor(st.design, input.pages);
  if (input.heading_font) loadGoogleFont(input.heading_font);
  if (input.body_font) loadGoogleFont(input.body_font);
  const bg = bgFill(input.background, input.background2);
  let texts = 0;
  st.commit((doc) => {
    const big = Math.min(doc.width, doc.height) * 0.05;
    for (const p of doc.pages as Page[]) {
      if (!ids.includes(p.id)) continue;
      if (bg) p.background = structuredClone(bg);
      walkElements(p.elements, (e) => {
        const ts = e.type === 'text' ? e.style : e.type === 'shape' ? e.text?.style : undefined;
        if (e.layoutDeco && e.type === 'shape' && isHex(input.accent)) e.fill = { type: 'solid', color: input.accent };
        if (!ts) return;
        const heading = e.placeholder === 'title' || e.placeholder === 'number' || ts.fontSize >= big;
        if (heading && input.heading_font) ts.fontFamily = input.heading_font;
        if (!heading && input.body_font) ts.fontFamily = input.body_font;
        // Only free-standing text follows the text colour; labels on shapes keep theirs.
        if (e.type === 'text') {
          if (e.placeholder === 'number' && isHex(input.accent)) ts.color = input.accent;
          else if (isHex(input.text_color)) ts.color = e.placeholder === 'subtitle' || e.placeholder === 'caption' ? input.text_color.slice(0, 7) + 'bf' : input.text_color;
          ts.gradient = isHex(input.text_color) ? null : ts.gradient;
        }
        texts++;
      });
    }
  });
  const bgNote = bg ? ` background ${fillColor(bg)}` : '';
  return `Restyled ${ids.length} page${ids.length === 1 ? '' : 's'} (${texts} text items)${bgNote}.`;
}

const count = (list: unknown, noun: string) => {
  const n = Array.isArray(list) ? list.length : 0;
  return n ? `${n} ${noun}${n === 1 ? '' : 's'}` : `${noun}s`;
};
const TOOL_LABELS: Record<string, (i: Record<string, unknown>) => string> = {
  get_design: () => 'Reading the design',
  create_slides: (i) => `Creating ${count(i.slides, 'slide')}`,
  edit_elements: (i) => `Editing ${count(i.edits, 'item')}`,
  add_elements: (i) => `Adding ${count(i.elements, 'item')} to page ${i.page}`,
  edit_pages: (i) => `Changing ${count(i.actions, 'page setting')}`,
  animate: (i) => `Animating${i.style ? ` (${i.style})` : ''}`,
  set_theme: () => 'Applying a theme',
};

async function runTool(name: string, input: Record<string, unknown>): Promise<string> {
  switch (name) {
    case 'get_design': { const st = useEditor.getState(); return describeDesign(st.design, st.pageId); }
    case 'create_slides': return createSlides(input as never);
    case 'edit_elements': return editElements(input as never);
    case 'add_elements': return addElements(input as never);
    case 'edit_pages': return editPages(input as never);
    case 'animate': return animate(input as never);
    case 'set_theme': return setTheme(input as never);
    default: throw new ToolError(`Unknown tool ${name}`);
  }
}

// ─────────── on-device mode (free, no account needed for the model) ───────────
// A small local model can't run a long tool loop well, so it answers with one structured plan
// that the same tools carry out.
const LAYOUT_IDS = BUILTIN_LAYOUTS.map((l) => l.id).filter((id) => id !== 'blank');
const LOCAL_PLAN = {
  type: 'object',
  properties: {
    reply: { type: 'string' },
    new_slides: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          layout: { type: 'string', enum: LAYOUT_IDS },
          title: { type: 'string' },
          subtitle: { type: 'string' },
          body: { type: 'string' },
          image_query: { type: 'string' },
          notes: { type: 'string' },
        },
        required: ['layout', 'title'],
      },
    },
    replace_all: { type: 'boolean' },
    theme: {
      type: 'object',
      properties: { background: { type: 'string' }, text_color: { type: 'string' }, accent: { type: 'string' }, heading_font: { type: 'string' }, body_font: { type: 'string' } },
    },
    text_edits: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, text: { type: 'string' } }, required: ['id', 'text'] } },
    delete_ids: { type: 'array', items: { type: 'string' } },
    animation: { type: 'string', enum: ['none', ...PAGE_STYLES.map((s) => s.id)] },
  },
  required: ['reply'],
};

/** Short description for the small model's 4K-token context: page titles plus the current page's texts. */
function describeCompact(d: Design, pageId: string) {
  const cur = d.pages.findIndex((p) => p.id === pageId);
  const lines = [`${d.width}×${d.height} px, ${d.pages.length} pages, user is on page ${cur + 1}.`];
  d.pages.forEach((p, i) => {
    const texts: string[] = [];
    walkElements(p.elements, (e) => {
      const html = e.type === 'text' ? e.html : e.type === 'shape' ? e.text?.html : undefined;
      if (html) texts.push(i === cur ? `[${e.id}] "${clip(plain(html).replace(/\n/g, ' / '), 120)}"` : clip(plain(html).replace(/\n/g, ' / '), 50));
    });
    lines.push(i === cur ? `Page ${i + 1} (current): ${texts.join('; ') || 'empty'}` : `Page ${i + 1}: ${texts.slice(0, 2).join(' | ') || 'empty'}`);
  });
  return clip(lines.join('\n'), 5000);
}

interface LocalPlan {
  reply?: string; new_slides?: SlideIn[]; replace_all?: boolean; theme?: Record<string, string>;
  text_edits?: { id: string; text: string }[]; delete_ids?: string[]; animation?: string;
}

async function runLocal(text: string, add: (i: Omit<LogItem, 'id'>) => void, setActivity: (a: string) => void) {
  add({ kind: 'tool', text: `Using free on-device AI (${localModelLabel()}). Results are simpler than Claude's.`, ok: true });
  setActivity('Starting the on-device model…');
  const llm = await getLocalLLM();
  const st = useEditor.getState();
  setActivity('Thinking (on your device)…');
  const out = await llm.complete({
    system: `You are the design assistant in a presentation editor. Answer with a JSON plan.
- New presentation: fill new_slides with 5 to 8 slides (layouts: ${LAYOUT_IDS.join(', ')}), set replace_all true if the design is empty or a new presentation is asked for, add a theme, and set animation to "rise".
- Slides: short titles, body with 3-5 short bullet lines, an image_query of 2-4 English words for image layouts.
- Editing: use text_edits with the element ids shown, delete_ids to remove elements, or theme to restyle. Change only what was asked.
- Colours are hex like #0f172a. reply: one short sentence about what you did. Use the user's language.`,
    prompt: `Design:\n${describeCompact(st.design, st.pageId)}\n\nRequest: ${text}`,
    schema: LOCAL_PLAN,
    maxTokens: 1500,
  });
  const plan = parseJsonLoose<LocalPlan>(out);
  const run = async (label: string, fn: () => Promise<string>) => {
    setActivity(`${label}…`);
    try { await fn(); add({ kind: 'tool', text: label, ok: true }); } catch (e) { add({ kind: 'tool', text: `${label}: ${(e as Error).message}`, ok: false }); }
  };
  const theme = Object.fromEntries(Object.entries(plan.theme ?? {}).filter(([, v]) => typeof v === 'string' && v));
  if (plan.new_slides?.length) {
    const slides = plan.new_slides.filter((s) => s?.title).slice(0, 12).map((s) => ({ ...s, layout: LAYOUT_IDS.includes(s.layout) ? s.layout : 'titleContent' }));
    const blank = st.design.pages.length === 1 && !st.design.pages[0].elements.length;
    await run(`Creating ${count(slides, 'slide')}`, () => createSlides({ position: plan.replace_all || blank ? 'replace_all' : 'end', theme: { background: theme.background, accent: theme.accent, heading_font: theme.heading_font, body_font: theme.body_font }, slides }));
  } else if (Object.keys(theme).length) {
    await run('Applying a theme', () => setTheme(theme));
  }
  const edits = [...(plan.text_edits ?? []).filter((e) => e?.id && typeof e.text === 'string'), ...(plan.delete_ids ?? []).map((id) => ({ id, delete: true }))];
  if (edits.length) await run(`Editing ${count(edits, 'item')}`, () => editElements({ edits: edits as EditIn[] }));
  if (plan.animation && plan.animation !== 'none') await run(`Animating (${plan.animation})`, () => animate({ style: plan.animation }));
  add({ kind: 'assistant', text: plan.reply?.trim() || 'Done.' });
}

// ─────────── conversation state & loop ───────────
export interface LogItem { id: string; kind: 'user' | 'assistant' | 'tool' | 'error'; text: string; ok?: boolean }

interface AgentState {
  designId: string | null;
  messages: Msg[];
  log: LogItem[];
  busy: boolean;
  activity: string | null;
  costUsd: number;
  lastRunChanged: boolean;
  run: (prompt: string) => Promise<void>;
  stop: () => void;
  reset: () => void;
}

let ctrl: AbortController | null = null;

export const useAgent = create<AgentState>()((set, get) => ({
  designId: null,
  messages: [],
  log: [],
  busy: false,
  activity: null,
  costUsd: 0,
  lastRunChanged: false,
  reset: () => { ctrl?.abort(); set({ messages: [], log: [], busy: false, activity: null, costUsd: 0, lastRunChanged: false }); },
  stop: () => { ctrl?.abort(); set({ activity: 'Stopping…' }); },
  run: async (prompt) => {
    const text = prompt.trim();
    if (!text || get().busy) return;
    const st = useEditor.getState();
    if (get().designId !== st.designId) set({ designId: st.designId, messages: [], log: [], costUsd: 0 });
    const add = (item: Omit<LogItem, 'id'>) => set((s) => ({ log: [...s.log, { ...item, id: uid() }] }));
    add({ kind: 'user', text });
    // Every request carries the design as it is now (the user may have changed it since).
    const messages: Msg[] = [...get().messages, { role: 'user', content: [{ type: 'text', text: `Current design:\n${describeDesign(st.design, st.pageId)}\n\nRequest: ${text}` }] }];
    set({ busy: true, activity: 'Thinking…', messages, lastRunChanged: false });
    ctrl = new AbortController();
    const signal = ctrl.signal;
    const before = st.design;
    st.beginGesture(); // the whole run becomes one undo step
    try {
      for (let step = 0; step < MAX_STEPS && !signal.aborted; step++) {
        set({ activity: step === 0 ? 'Thinking…' : 'Working…' });
        let r: Awaited<ReturnType<typeof AI.agent>>;
        try {
          r = await AI.agent(messages, signal);
        } catch (e) {
          // No cloud AI for this user right now: answer with the free on-device model instead.
          if (!isUnavailable(e)) throw e;
          if (step > 0) {
            add({ kind: 'error', text: 'Free cloud AI ran out partway through. The changes so far are kept; ask again to continue with free on-device AI.' });
            break;
          }
          messages.pop(); // Claude never saw this request; keep its conversation valid
          await runLocal(text, add, (a) => set({ activity: a }));
          break;
        }
        // Claude's message goes back unchanged on the next request (it can contain thinking blocks).
        messages.push({ role: 'assistant', content: r.content as Anthropic.Beta.BetaContentBlockParam[] });
        set((s) => ({ messages: [...messages], costUsd: s.costUsd + (r.costUsd || 0) }));
        for (const b of r.content) if (b.type === 'text' && b.text.trim()) add({ kind: 'assistant', text: b.text.trim() });
        const uses = r.content.filter((b): b is ToolUse => b.type === 'tool_use');
        if (!uses.length) break;
        const results: ToolResult[] = [];
        for (const u of uses) {
          const input = (u.input ?? {}) as Record<string, unknown>;
          if (signal.aborted) { results.push({ type: 'tool_result', tool_use_id: u.id, content: 'Stopped by the user before this ran.', is_error: true }); continue; }
          if (r.stop_reason === 'max_tokens') { results.push({ type: 'tool_result', tool_use_id: u.id, content: 'This call was cut off by the output limit. Make smaller calls (fewer slides or edits per call).', is_error: true }); continue; }
          const label = TOOL_LABELS[u.name]?.(input) ?? u.name;
          set({ activity: `${label}…` });
          try {
            const out = await runTool(u.name, input);
            results.push({ type: 'tool_result', tool_use_id: u.id, content: out });
            if (u.name !== 'get_design') add({ kind: 'tool', text: label, ok: true });
          } catch (e) {
            const msg = e instanceof ToolError ? e.message : `The tool failed: ${(e as Error).message}`;
            results.push({ type: 'tool_result', tool_use_id: u.id, content: msg, is_error: true });
            add({ kind: 'tool', text: `${label}: ${msg}`, ok: false });
          }
        }
        messages.push({ role: 'user', content: results });
        set({ messages: [...messages] });
        if (step === MAX_STEPS - 1) add({ kind: 'error', text: 'Stopped after many steps. Ask again to continue.' });
      }
      if (signal.aborted) add({ kind: 'error', text: 'Stopped.' });
    } catch (e) {
      if ((e as Error).name === 'AbortError') add({ kind: 'error', text: 'Stopped.' });
      else add({ kind: 'error', text: e instanceof ApiError ? e.message : (e as Error).message || 'Something went wrong.' });
    } finally {
      useEditor.getState().endGesture();
      set({ busy: false, activity: null, messages: [...messages], lastRunChanged: useEditor.getState().design !== before });
      ctrl = null;
    }
  },
}));
