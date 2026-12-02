import { create } from 'zustand';
import { produce, type Draft } from 'immer';
import type {
  Animation, AnimProp, Design, DesignElement, GroupElement, Keyframe, Page, PageStop, Presence, Role,
} from '../lib/types';
import { clonePage, cloneElement, groupOf, newAnimation, newPage } from '../lib/defaults';
import { absBox, boxAabb, elementChain, fitGroup, localFromAbs, unionRect, type Box, type Rect } from '../lib/geometry';
import { evalTrack, findElement, propValue, walkElements } from '../lib/animation/engine';
import { makePathPreset, type PresetItem, type PageStyle } from '../lib/animation/presets';
import { uid, clamp } from '../lib/util';

export type SaveState = 'saved' | 'saving' | 'unsaved' | 'error' | 'offline';
export type LeftTab = 'templates' | 'layouts' | 'elements' | 'text' | 'photos' | 'icons' | 'illustrations' | 'backgrounds' | 'uploads' | 'brand' | 'layers' | 'draw' | 'charts' | 'embeds' | 'assistant';
export type Tool = 'select' | 'draw' | 'motionPath' | 'hand';

const HISTORY_LIMIT = 200;
const KEYFRAMABLE_PATCH: AnimProp[] = ['x', 'y', 'width', 'height', 'rotation', 'opacity'];

export interface EditorState {
  designId: string | null;
  title: string;
  role: Role;
  readOnly: boolean;
  design: Design;
  base: Design | null;
  version: number;
  dirty: boolean;
  saveState: SaveState;
  lastSavedAt: number | null;
  clientId: string;
  presence: Presence[];

  pageId: string;
  selection: string[];
  editingTextId: string | null;
  editingCell: { id: string; r: number; c: number } | null;
  cropId: string | null;
  enteredGroup: string | null;
  hoverId: string | null;
  zoom: number;
  fitZoom: number;
  playhead: number;
  playing: boolean;
  timelineOpen: boolean;
  timelineMode: 'page' | 'video';
  /** Show animation effects on the canvas while editing. */
  animPreview: boolean;
  /** Id of the pause point playback is currently waiting at. */
  heldStop: string | null;
  /** The canvas runs the design live so buttons and interactions can be tried. */
  testMode: boolean;
  /** Properties panel visibility when the workspace opens it on demand (Canva-style). */
  inspectorOpen: boolean;
  /** The page background is selected (clicked directly). */
  bgSelected: boolean;
  /** Selected point of a multi-point line. */
  linePoint: { id: string; index: number } | null;
  /** Embed the user is interacting with on the canvas (double-clicked). */
  embedActive: string | null;
  autoKey: boolean;
  selectedAnimId: string | null;
  selectedKf: { elId: string; prop: AnimProp; id: string } | null;
  previewAnim: Animation | null;
  /** Several animations previewed together on the canvas (an item's or a hover over many items). */
  previewList: Animation[] | null;
  /** Keep replaying the preview (while hovering an effect). */
  previewLoop: boolean;
  previewStart: number;
  leftTab: LeftTab | null;
  rightTab: 'design' | 'animate' | 'interact' | 'page';
  tool: Tool;
  draw: { color: string; width: number; smoothing: number; mode: 'pen' | 'marker' | 'highlighter' };
  notesOpen: boolean;
  commentsOpen: boolean;
  guides: { x: number[]; y: number[] };

  past: Design[];
  future: Design[];
  gestureBase: Design | null;
  lastMergeKey: string | null;
  lastMergeAt: number;
}

interface Actions {
  load: (o: { designId: string | null; title: string; role: Role; design: Design; version: number; readOnly?: boolean }) => void;
  set: (p: Partial<EditorState>) => void;
  commit: (recipe: (d: Draft<Design>) => void, opts?: { history?: boolean; merge?: string }) => void;
  replaceDesign: (d: Design, opts?: { history?: boolean; markDirty?: boolean }) => void;
  beginGesture: () => void;
  endGesture: () => void;
  undo: () => void;
  redo: () => void;

  page: () => Page;
  setPage: (id: string) => void;
  /** Moves to a page keeping playback running (whole-design / video timeline). */
  seekGlobal: (time: number) => void;
  addStop: (t?: number) => void;
  updateStop: (id: string, patch: Partial<PageStop>, merge?: string) => void;
  removeStop: (id: string) => void;
  addPage: (afterId?: string, page?: Page) => string;
  duplicatePage: (id: string) => void;
  deletePage: (id: string) => void;
  movePage: (from: number, to: number) => void;
  updatePage: (recipe: (p: Draft<Page>) => void, merge?: string) => void;

  el: (id: string) => DesignElement | null;
  select: (ids: string[], additive?: boolean) => void;
  addElements: (els: DesignElement[], opts?: { select?: boolean; index?: number }) => void;
  updateEl: (id: string, recipe: (el: Draft<DesignElement>) => void, merge?: string) => void;
  updateEls: (ids: string[], recipe: (el: Draft<DesignElement>) => void, merge?: string) => void;
  setGeometry: (id: string, g: Partial<Pick<DesignElement, 'x' | 'y' | 'width' | 'height' | 'rotation' | 'opacity'>>, merge?: string) => void;
  setAbsBox: (id: string, box: Box, merge?: string) => void;
  deleteSelection: () => void;
  duplicateSelection: () => void;
  groupSelection: () => void;
  ungroupSelection: () => void;
  reorder: (dir: 'forward' | 'backward' | 'front' | 'back') => void;
  align: (kind: 'left' | 'centerH' | 'right' | 'top' | 'middle' | 'bottom', toPage?: boolean) => void;
  distribute: (axis: 'h' | 'v') => void;
  selectionRect: () => Rect | null;

  addAnimation: (elId: string, preset: PresetItem) => string;
  updateAnimation: (id: string, patch: Partial<Animation>, merge?: string) => void;
  removeAnimation: (id: string) => void;
  moveAnimation: (id: string, toIndex: number) => void;
  applyPageStyle: (style: PageStyle | null) => void;

  addKeyframe: (elId: string, prop: AnimProp, t?: number, v?: number | string) => void;
  updateKeyframe: (elId: string, prop: AnimProp, id: string, patch: Partial<Keyframe>, merge?: string) => void;
  removeKeyframe: (elId: string, prop: AnimProp, id: string) => void;
  clearKeyframes: (elId: string, prop?: AnimProp) => void;
}

export function globalOffset(design: Design, pageId: string) {
  let acc = 0;
  for (const p of design.pages) {
    if (p.id === pageId) return acc;
    acc += p.duration;
  }
  return 0;
}

export type EditorStore = EditorState & Actions;

function emptyDesign(): Design {
  return { v: 1, width: 1920, height: 1080, pages: [newPage()], fonts: [], palette: [], settings: { snap: true, grid: false, gridSize: 40, loop: true, autoplay: false, showControls: true } };
}

/** Finds an element anywhere in a page draft and returns it together with its parent list. */
function locate(els: Draft<DesignElement>[], id: string): { list: Draft<DesignElement>[]; index: number; parents: Draft<GroupElement>[] } | null {
  for (let i = 0; i < els.length; i++) {
    const el = els[i];
    if (el.id === id) return { list: els, index: i, parents: [] };
    if (el.type === 'group') {
      const sub = locate(el.children, id);
      if (sub) return { ...sub, parents: [el as Draft<GroupElement>, ...sub.parents] };
    }
  }
  return null;
}

function refitParents(parents: Draft<GroupElement>[]) {
  for (let i = parents.length - 1; i >= 0; i--) fitGroup(parents[i] as GroupElement);
}

function curPage(d: Draft<Design>, pageId: string) {
  return d.pages.find((p) => p.id === pageId) ?? d.pages[0];
}

function removeAnimsFor(page: Draft<Page>, ids: Set<string>) {
  page.animations = page.animations.filter((a) => !ids.has(a.elementId));
}

function collectIds(el: DesignElement, out: Set<string>) {
  out.add(el.id);
  if (el.type === 'group') el.children.forEach((c) => collectIds(c, out));
}

export const useEditor = create<EditorStore>()((set, get) => ({
  designId: null,
  title: 'Untitled design',
  role: 'owner',
  readOnly: false,
  design: emptyDesign(),
  base: null,
  version: 0,
  dirty: false,
  saveState: 'saved',
  lastSavedAt: null,
  clientId: uid(),
  presence: [],
  pageId: '',
  selection: [],
  editingTextId: null,
  editingCell: null,
  cropId: null,
  enteredGroup: null,
  hoverId: null,
  zoom: 0.5,
  fitZoom: 0.5,
  playhead: 0,
  playing: false,
  timelineOpen: false,
  timelineMode: 'page',
  animPreview: true,
  heldStop: null,
  testMode: false,
  inspectorOpen: false,
  bgSelected: false,
  linePoint: null,
  embedActive: null,
  autoKey: false,
  selectedAnimId: null,
  selectedKf: null,
  previewAnim: null,
  previewList: null,
  previewLoop: false,
  previewStart: 0,
  leftTab: 'templates',
  rightTab: 'design',
  tool: 'select',
  draw: { color: '#7c3aed', width: 8, smoothing: 0.5, mode: 'pen' },
  notesOpen: false,
  commentsOpen: false,
  guides: { x: [], y: [] },
  past: [],
  future: [],
  gestureBase: null,
  lastMergeKey: null,
  lastMergeAt: 0,

  load: ({ designId, title, role, design, version, readOnly }) =>
    set({
      designId, title, role, design, base: design, version, readOnly: !!readOnly, dirty: false, saveState: 'saved',
      pageId: design.pages[0]?.id ?? '', selection: [], past: [], future: [], editingTextId: null, cropId: null,
      enteredGroup: null, playhead: 0, playing: false, selectedAnimId: null, selectedKf: null, gestureBase: null,
      testMode: false, heldStop: null, bgSelected: false,
    }),

  set: (p) => set(p),

  commit: (recipe, opts = {}) => {
    const s = get();
    if (s.readOnly) return;
    const next = produce(s.design, recipe);
    if (next === s.design) return;
    const history = opts.history !== false && !s.gestureBase;
    const now = Date.now();
    const coalesce = !!opts.merge && s.lastMergeKey === opts.merge && now - s.lastMergeAt < 1200;
    set({
      design: next,
      dirty: true,
      saveState: 'unsaved',
      past: history && !coalesce ? [...s.past.slice(-HISTORY_LIMIT), s.design] : s.past,
      future: history ? [] : s.future,
      lastMergeKey: opts.merge ?? null,
      lastMergeAt: now,
    });
  },

  replaceDesign: (d, opts = {}) => {
    const s = get();
    const pageOk = d.pages.some((p) => p.id === s.pageId);
    set({
      design: d,
      past: opts.history ? [...s.past.slice(-HISTORY_LIMIT), s.design] : s.past,
      future: opts.history ? [] : s.future,
      dirty: opts.markDirty ?? s.dirty,
      saveState: opts.markDirty ? 'unsaved' : s.saveState,
      pageId: pageOk ? s.pageId : d.pages[0]?.id ?? '',
      selection: s.selection.filter((id) => d.pages.some((p) => findElement(p.elements, id))),
    });
  },

  beginGesture: () => {
    if (!get().gestureBase) set({ gestureBase: get().design });
  },
  endGesture: () => {
    const s = get();
    if (!s.gestureBase) return;
    if (s.gestureBase !== s.design) set({ past: [...s.past.slice(-HISTORY_LIMIT), s.gestureBase], future: [], gestureBase: null, lastMergeKey: null });
    else set({ gestureBase: null });
  },

  undo: () => {
    const s = get();
    if (!s.past.length || s.readOnly) return;
    const prev = s.past[s.past.length - 1];
    set({ design: prev, past: s.past.slice(0, -1), future: [s.design, ...s.future], dirty: true, saveState: 'unsaved', lastMergeKey: null });
    get().replaceDesign(prev);
  },
  redo: () => {
    const s = get();
    if (!s.future.length || s.readOnly) return;
    const next = s.future[0];
    set({ design: next, future: s.future.slice(1), past: [...s.past, s.design], dirty: true, saveState: 'unsaved', lastMergeKey: null });
    get().replaceDesign(next);
  },

  // ─────────── pages ───────────
  page: () => {
    const s = get();
    return s.design.pages.find((p) => p.id === s.pageId) ?? s.design.pages[0];
  },
  setPage: (id) => set({ pageId: id, selection: [], editingTextId: null, cropId: null, enteredGroup: null, selectedAnimId: null, selectedKf: null, playhead: 0, playing: false, heldStop: null, bgSelected: false }),
  seekGlobal: (time) => {
    const s = get();
    let acc = 0;
    const pages = s.design.pages;
    for (let i = 0; i < pages.length; i++) {
      const p = pages[i];
      if (time < acc + p.duration || i === pages.length - 1) {
        const local = clamp(time - acc, 0, p.duration);
        if (p.id === s.pageId) set({ playhead: local });
        else set({ pageId: p.id, playhead: local, selection: [], editingTextId: null, cropId: null, enteredGroup: null, selectedAnimId: null, selectedKf: null });
        return;
      }
      acc += p.duration;
    }
  },
  addStop: (t) => {
    const s = get();
    const time = Math.round(t ?? s.playhead);
    s.updatePage((p) => {
      p.stops ??= [];
      if (p.stops.some((x) => Math.abs(x.t - time) < 50)) return;
      p.stops.push({ id: uid(), t: time, hold: 0 });
      p.stops.sort((a, b) => a.t - b.t);
    });
  },
  updateStop: (id, patch, merge) =>
    get().updatePage((p) => {
      const st = p.stops?.find((x) => x.id === id);
      if (!st) return;
      Object.assign(st, patch);
      if (patch.t !== undefined) {
        st.t = clamp(Math.round(st.t), 0, p.duration);
        p.stops!.sort((a, b) => a.t - b.t);
      }
    }, merge),
  removeStop: (id) =>
    get().updatePage((p) => {
      p.stops = (p.stops ?? []).filter((x) => x.id !== id);
    }),
  addPage: (afterId, page) => {
    const p = page ?? newPage({ background: get().page()?.background ?? { type: 'solid', color: '#ffffff' } });
    get().commit((d) => {
      const idx = afterId ? d.pages.findIndex((x) => x.id === afterId) : d.pages.length - 1;
      d.pages.splice(idx + 1, 0, p as Draft<Page>);
    });
    get().setPage(p.id);
    return p.id;
  },
  duplicatePage: (id) => {
    const src = get().design.pages.find((p) => p.id === id);
    if (!src) return;
    get().addPage(id, clonePage(src));
  },
  deletePage: (id) => {
    const s = get();
    if (s.design.pages.length <= 1) return;
    const idx = s.design.pages.findIndex((p) => p.id === id);
    s.commit((d) => {
      d.pages = d.pages.filter((p) => p.id !== id);
    });
    const pages = get().design.pages;
    if (s.pageId === id) get().setPage(pages[Math.max(0, idx - 1)].id);
  },
  movePage: (from, to) =>
    get().commit((d) => {
      const [p] = d.pages.splice(from, 1);
      d.pages.splice(clamp(to, 0, d.pages.length), 0, p);
    }),
  updatePage: (recipe, merge) => {
    const pid = get().pageId;
    get().commit((d) => recipe(curPage(d, pid)), { merge });
  },

  // ─────────── elements ───────────
  el: (id) => findElement(get().page()?.elements ?? [], id),
  select: (ids, additive) => {
    const s = get();
    let sel = ids;
    if (additive) {
      const cur = new Set(s.selection);
      for (const id of ids) (cur.has(id) ? cur.delete(id) : cur.add(id));
      sel = [...cur];
    }
    set({ selection: sel, editingTextId: null, editingCell: null, cropId: s.cropId && sel.includes(s.cropId) ? s.cropId : null, selectedKf: null, bgSelected: false, linePoint: s.linePoint && sel.length === 1 && sel[0] === s.linePoint.id ? s.linePoint : null, embedActive: s.embedActive && sel.includes(s.embedActive) ? s.embedActive : null });
  },
  addElements: (els, opts = {}) => {
    const pid = get().pageId;
    get().commit((d) => {
      const p = curPage(d, pid);
      if (opts.index !== undefined) p.elements.splice(opts.index, 0, ...(els as Draft<DesignElement>[]));
      else p.elements.push(...(els as Draft<DesignElement>[]));
    });
    if (opts.select !== false) set({ selection: els.map((e) => e.id), enteredGroup: null });
  },
  updateEl: (id, recipe, merge) => get().updateEls([id], recipe, merge),
  updateEls: (ids, recipe, merge) => {
    const pid = get().pageId;
    get().commit((d) => {
      const p = curPage(d, pid);
      for (const id of ids) {
        const loc = locate(p.elements, id);
        if (!loc) continue;
        recipe(loc.list[loc.index]);
        refitParents(loc.parents);
      }
    }, { merge });
  },

  /**
   * Geometry edits respect keyframes: if a property is animated (or auto-key is on while the
   * timeline is open) the value is written as a keyframe at the playhead instead of the base value.
   */
  setGeometry: (id, g, merge) => {
    const s = get();
    const pid = s.pageId;
    s.commit((d) => {
      const p = curPage(d, pid);
      const loc = locate(p.elements, id);
      if (!loc) return;
      const el = loc.list[loc.index];
      for (const [k, v] of Object.entries(g) as [AnimProp, number][]) {
        if (v === undefined || !KEYFRAMABLE_PATCH.includes(k)) continue;
        const track = el.keyframes?.[k];
        if ((track && track.length) || (s.autoKey && s.timelineOpen)) {
          el.keyframes ??= {};
          const kfs = (el.keyframes[k] ??= []);
          if (!kfs.length && s.autoKey) {
            // First auto-key: also pin the original value at t=0 so there is something to animate from.
            if (s.playhead > 0) kfs.push({ id: uid(), t: 0, v: (el as unknown as Record<string, number>)[k], ease: 'easeInOut' });
          }
          const t = Math.round(s.playhead);
          const ex = kfs.find((kf) => Math.abs(kf.t - t) < 20);
          if (ex) ex.v = v;
          else kfs.push({ id: uid(), t, v, ease: 'easeInOut' });
          kfs.sort((a, b) => a.t - b.t);
        } else (el as unknown as Record<string, number>)[k] = v;
      }
      refitParents(loc.parents);
    }, { merge });
  },

  setAbsBox: (id, box, merge) => {
    const s = get();
    const chain = elementChain(s.page().elements, id);
    if (!chain) return;
    const local = localFromAbs(chain.slice(0, -1), box);
    s.setGeometry(id, local, merge);
  },

  deleteSelection: () => {
    const s = get();
    if (!s.selection.length) return;
    const pid = s.pageId;
    const ids = new Set<string>();
    for (const id of s.selection) {
      const el = s.el(id);
      if (el && !el.locked) collectIds(el, ids);
    }
    s.commit((d) => {
      const p = curPage(d, pid);
      for (const id of s.selection) {
        const loc = locate(p.elements, id);
        if (!loc || loc.list[loc.index].locked) continue;
        loc.list.splice(loc.index, 1);
        refitParents(loc.parents);
      }
      // Remove empty groups.
      const prune = (els: Draft<DesignElement>[]) => {
        for (let i = els.length - 1; i >= 0; i--) {
          const e = els[i];
          if (e.type === 'group') {
            prune(e.children);
            if (!e.children.length) els.splice(i, 1);
          }
        }
      };
      prune(p.elements);
      removeAnimsFor(p, ids);
    });
    set({ selection: [], editingTextId: null, cropId: null });
  },

  duplicateSelection: () => {
    const s = get();
    const page = s.page();
    const pid = s.pageId;
    const newIds: string[] = [];
    s.commit((d) => {
      const p = curPage(d, pid);
      for (const id of s.selection) {
        const loc = locate(p.elements, id);
        if (!loc) continue;
        const idMap = new Map<string, string>();
        const copy = cloneElement(findElement(page.elements, id)!, idMap);
        delete copy.morphKey;
        copy.x += 24;
        copy.y += 24;
        copy.locked = false;
        loc.list.splice(loc.index + 1, 0, copy as Draft<DesignElement>);
        newIds.push(copy.id);
        refitParents(loc.parents);
        for (const a of page.animations) {
          if (idMap.has(a.elementId)) p.animations.push({ ...structuredClone(a), id: uid(), elementId: idMap.get(a.elementId)! });
        }
      }
    });
    set({ selection: newIds });
  },

  groupSelection: () => {
    const s = get();
    const page = s.page();
    const top = s.selection.filter((id) => page.elements.some((e) => e.id === id));
    if (top.length < 2) return;
    const order = page.elements.filter((e) => top.includes(e.id));
    const g = groupOf(order);
    const pid = s.pageId;
    s.commit((d) => {
      const p = curPage(d, pid);
      const firstIdx = p.elements.findIndex((e) => top.includes(e.id));
      p.elements = p.elements.filter((e) => !top.includes(e.id));
      p.elements.splice(Math.min(firstIdx, p.elements.length), 0, g as Draft<DesignElement>);
    });
    set({ selection: [g.id] });
  },

  ungroupSelection: () => {
    const s = get();
    const pid = s.pageId;
    const out: string[] = [];
    s.commit((d) => {
      const p = curPage(d, pid);
      for (const id of s.selection) {
        const idx = p.elements.findIndex((e) => e.id === id);
        const g = p.elements[idx];
        if (!g || g.type !== 'group') continue;
        const kids = g.children.map((c) => {
          const cb = absBox(s.page(), c.id)!;
          out.push(c.id);
          return { ...c, x: cb.cx - c.width / 2, y: cb.cy - c.height / 2, rotation: cb.rot, opacity: c.opacity * g.opacity };
        });
        p.elements.splice(idx, 1, ...(kids as Draft<DesignElement>[]));
        // Move group animations onto the first child so they are not lost.
        for (const a of p.animations) if (a.elementId === g.id && kids[0]) a.elementId = kids[0].id;
      }
    });
    set({ selection: out, enteredGroup: null });
  },

  reorder: (dir) => {
    const s = get();
    const pid = s.pageId;
    s.commit((d) => {
      const p = curPage(d, pid);
      for (const id of dir === 'forward' || dir === 'front' ? [...s.selection].reverse() : s.selection) {
        const loc = locate(p.elements, id);
        if (!loc) continue;
        const [el] = loc.list.splice(loc.index, 1);
        const to = dir === 'front' ? loc.list.length : dir === 'back' ? 0 : dir === 'forward' ? Math.min(loc.list.length, loc.index + 1) : Math.max(0, loc.index - 1);
        loc.list.splice(to, 0, el);
      }
    });
  },

  selectionRect: () => {
    const s = get();
    const page = s.page();
    if (!page) return null;
    return unionRect(s.selection.map((id) => absBox(page, id)).filter(Boolean).map((b) => boxAabb(b!)));
  },

  align: (kind, toPage) => {
    const s = get();
    const page = s.page();
    const single = s.selection.length === 1;
    const ref: Rect = toPage || single ? { x: 0, y: 0, w: s.design.width, h: s.design.height } : s.selectionRect()!;
    if (!ref) return;
    s.beginGesture();
    for (const id of s.selection) {
      const b = absBox(page, id);
      if (!b) continue;
      const r = boxAabb(b);
      let dx = 0;
      let dy = 0;
      if (kind === 'left') dx = ref.x - r.x;
      if (kind === 'centerH') dx = ref.x + ref.w / 2 - (r.x + r.w / 2);
      if (kind === 'right') dx = ref.x + ref.w - (r.x + r.w);
      if (kind === 'top') dy = ref.y - r.y;
      if (kind === 'middle') dy = ref.y + ref.h / 2 - (r.y + r.h / 2);
      if (kind === 'bottom') dy = ref.y + ref.h - (r.y + r.h);
      s.setAbsBox(id, { ...b, cx: b.cx + dx, cy: b.cy + dy });
    }
    s.endGesture();
  },

  distribute: (axis) => {
    const s = get();
    const page = s.page();
    const items = s.selection.map((id) => ({ id, b: absBox(page, id)! })).filter((i) => i.b);
    if (items.length < 3) return;
    const rects = items.map((i) => ({ ...i, r: boxAabb(i.b) }));
    rects.sort((a, b) => (axis === 'h' ? a.r.x - b.r.x : a.r.y - b.r.y));
    const first = rects[0].r;
    const last = rects[rects.length - 1].r;
    const totalSize = rects.reduce((acc, i) => acc + (axis === 'h' ? i.r.w : i.r.h), 0);
    const span = axis === 'h' ? last.x + last.w - first.x : last.y + last.h - first.y;
    const gap = (span - totalSize) / (rects.length - 1);
    let pos = axis === 'h' ? first.x : first.y;
    s.beginGesture();
    for (const i of rects) {
      const d = pos - (axis === 'h' ? i.r.x : i.r.y);
      s.setAbsBox(i.id, { ...i.b, cx: i.b.cx + (axis === 'h' ? d : 0), cy: i.b.cy + (axis === 'v' ? d : 0) });
      pos += (axis === 'h' ? i.r.w : i.r.h) + gap;
    }
    s.endGesture();
  },

  // ─────────── animations ───────────
  addAnimation: (elId, preset) => {
    const s = get();
    const el = s.el(elId);
    const anim = newAnimation(elId, {
      kind: preset.kind,
      effect: preset.effect,
      easing: preset.easing,
      duration: preset.duration,
      direction: preset.direction,
      amount: preset.amount,
      textMode: el && (el.type === 'text' || (el.type === 'shape' && el.text)) ? preset.textMode : undefined,
      stagger: preset.stagger,
      repeat: preset.repeat ?? 1,
      yoyo: preset.yoyo,
      start: s.page().animations.length === 0 ? 'afterPrevious' : preset.kind === 'emphasis' && preset.repeat === 0 ? 'withPrevious' : 'afterPrevious',
    });
    if (preset.kind === 'motion') {
      const size = Math.min(s.design.width, s.design.height) * 0.3;
      anim.path = makePathPreset(preset.pathPreset ?? 'line', preset.direction ?? 'right', size);
      if (preset.yoyo) anim.yoyo = true;
    }
    s.updatePage((p) => {
      p.animations.push(anim as Draft<Animation>);
    });
    set({ selectedAnimId: anim.id });
    return anim.id;
  },
  updateAnimation: (id, patch, merge) =>
    get().updatePage((p) => {
      const a = p.animations.find((x) => x.id === id);
      if (a) Object.assign(a, patch);
    }, merge),
  removeAnimation: (id) => {
    get().updatePage((p) => {
      p.animations = p.animations.filter((a) => a.id !== id);
    });
    if (get().selectedAnimId === id) set({ selectedAnimId: null });
  },
  moveAnimation: (id, toIndex) =>
    get().updatePage((p) => {
      const i = p.animations.findIndex((a) => a.id === id);
      if (i < 0) return;
      const [a] = p.animations.splice(i, 1);
      p.animations.splice(clamp(toIndex, 0, p.animations.length), 0, a);
    }),
  applyPageStyle: (style) => {
    const s = get();
    const page = s.page();
    s.updatePage((p) => {
      const ids = new Set(page.elements.map((e) => e.id));
      p.animations = p.animations.filter((a) => !(ids.has(a.elementId) && a.kind === 'entrance'));
      if (!style) return;
      // Animate in reading order: top-to-bottom, then left-to-right.
      const ordered = [...page.elements].filter((e) => !e.locked || true).sort((a, b) => (Math.abs(a.y - b.y) > 40 ? a.y - b.y : a.x - b.x));
      const isBg = (e: DesignElement) => e.width >= s.design.width * 0.95 && e.height >= s.design.height * 0.95;
      let first = true;
      ordered.forEach((e, i) => {
        if (isBg(e)) return;
        const textLike = e.type === 'text' || (e.type === 'shape' && !!e.text?.html);
        const pr = textLike && style.textPreset ? style.textPreset : style.preset;
        p.animations.unshift({
          ...newAnimation(e.id, {
            kind: 'entrance', effect: pr.effect, easing: pr.easing, duration: pr.duration, direction: pr.direction, amount: pr.amount,
            textMode: textLike ? pr.textMode : undefined, stagger: pr.stagger,
            start: first ? 'afterPrevious' : 'withPrevious', delay: first ? 0 : i * style.stagger,
          }),
        } as Draft<Animation>);
        first = false;
      });
      // unshift reversed the order; restore reading order among the new entries.
      const fresh = p.animations.filter((a) => ids.has(a.elementId) && a.kind === 'entrance');
      const rest = p.animations.filter((a) => !(ids.has(a.elementId) && a.kind === 'entrance'));
      fresh.sort((a, b) => a.delay - b.delay);
      if (fresh[0]) fresh[0].start = 'afterPrevious';
      fresh.slice(1).forEach((a) => (a.start = 'withPrevious'));
      p.animations = [...fresh, ...rest];
    });
  },

  // ─────────── keyframes ───────────
  addKeyframe: (elId, prop, t, v) => {
    const s = get();
    const el = s.el(elId);
    if (!el) return;
    const time = Math.round(t ?? s.playhead);
    let value = v;
    if (value === undefined) {
      const kfs = el.keyframes?.[prop];
      value = kfs?.length ? evalTrack(kfs, time) : propValue(el, prop);
      if (typeof value === 'number') value = Math.round(value * 1000) / 1000;
    }
    const id = uid();
    s.updateEl(elId, (e) => {
      e.keyframes ??= {};
      const kfs = (e.keyframes[prop] ??= []);
      const ex = kfs.find((k) => Math.abs(k.t - time) < 20);
      if (ex) ex.v = value!;
      else kfs.push({ id, t: time, v: value!, ease: 'easeInOut' });
      kfs.sort((a, b) => a.t - b.t);
    });
    set({ selectedKf: { elId, prop, id } });
  },
  updateKeyframe: (elId, prop, id, patch, merge) =>
    get().updateEl(elId, (e) => {
      const kfs = e.keyframes?.[prop];
      const k = kfs?.find((x) => x.id === id);
      if (!k || !kfs) return;
      Object.assign(k, patch);
      if (patch.t !== undefined) {
        k.t = Math.max(0, Math.round(k.t));
        kfs.sort((a, b) => a.t - b.t);
      }
    }, merge),
  removeKeyframe: (elId, prop, id) => {
    get().updateEl(elId, (e) => {
      const kfs = e.keyframes?.[prop];
      if (!kfs || !e.keyframes) return;
      const idx = kfs.findIndex((k) => k.id === id);
      if (idx < 0) return;
      // Keep the value the user sees when the last keyframe goes away.
      if (kfs.length === 1 && KEYFRAMABLE_PATCH.includes(prop)) (e as unknown as Record<string, number | string>)[prop] = kfs[0].v;
      kfs.splice(idx, 1);
      if (!kfs.length) delete e.keyframes[prop];
    });
    set({ selectedKf: null });
  },
  clearKeyframes: (elId, prop) =>
    get().updateEl(elId, (e) => {
      if (!e.keyframes) return;
      if (prop) delete e.keyframes[prop];
      else e.keyframes = {};
    }),
}));

/** All element ids on the current page (flattened). */
export function allIds(page: Page) {
  const out: string[] = [];
  walkElements(page.elements, (e) => out.push(e.id));
  return out;
}

export const editor = () => useEditor.getState();
