import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Copy, Lock, MoreHorizontal, RotateCw, Sparkles, Trash2, Unlock, ZoomIn, ZoomOut, MousePointer2, Hand, Pencil, Check, X, Pause,
} from 'lucide-react';
import { useEditor, type EditorStore } from '../store/editor';
import { PageView } from '../render/PageView';
import { TransitionView } from '../render/TransitionView';
import { ShapeContent, TableContent } from '../render/content';
import { TextEditor } from './TextEditor';
import { TestButton } from './TestStage';
import { absBox, boxAabb, rectIntersects, rotatePt, scaleElementContent, unionRect, type Box, type Rect } from '../lib/geometry';
import { buildSchedule, findElement, applyKeyframes, walkElements } from '../lib/animation/engine';
import { samplePath } from '../lib/animation/presets';
import type { DesignElement, ImageElement, Page, PathElement } from '../lib/types';
import { dragPointer, Popover, Menu } from '../ui/ui';
import { contextMenuItems } from './actions';
import { insertAsset, dropFiles } from './insert';
import { clamp } from '../lib/util';
import { pathEl } from '../lib/defaults';
import { absPoints, ensurePoints, refitLine, DEFAULT_AMOUNT } from '../lib/linePath';
import { textToHtml } from '../lib/util';

const PAD = 44;
const SNAP_PX = 6;

type Handle = { hx: -1 | 0 | 1; hy: -1 | 0 | 1 };

/** Page with keyframed properties resolved at time t (what the user sees on the canvas). */
function kfPage(page: Page, t: number): Page {
  let any = false;
  walkElements(page.elements, (e) => { if (e.keyframes && Object.values(e.keyframes).some((k) => k?.length)) any = true; });
  if (!any) return page;
  const map = (els: DesignElement[]): DesignElement[] => els.map((e) => {
    const r = applyKeyframes(e, t).el;
    return r.type === 'group' ? { ...r, children: map(r.children) } : r;
  });
  return { ...page, elements: map(page.elements) };
}
const geomPage = () => {
  const s = useEditor.getState();
  return kfPage(s.page(), s.playhead);
};
const selRect = () => {
  const s = useEditor.getState();
  const gp = geomPage();
  return unionRect(s.selection.map((id) => absBox(gp, id)).filter(Boolean).map((b) => boxAabb(b!)));
};

function rectEdges(r: Rect) {
  return { x: [r.x, r.x + r.w / 2, r.x + r.w], y: [r.y, r.y + r.h / 2, r.y + r.h] };
}

export function Stage() {
  const design = useEditor((s) => s.design);
  const pageId = useEditor((s) => s.pageId);
  const page = design.pages.find((p) => p.id === pageId) ?? design.pages[0];
  const zoom = useEditor((s) => s.zoom);
  const selection = useEditor((s) => s.selection);
  const editingTextId = useEditor((s) => s.editingTextId);
  const editingCell = useEditor((s) => s.editingCell);
  const cropId = useEditor((s) => s.cropId);
  const playhead = useEditor((s) => s.playhead);
  const playing = useEditor((s) => s.playing);
  const timelineOpen = useEditor((s) => s.timelineOpen);
  const previewAnim = useEditor((s) => s.previewAnim);
  const previewList = useEditor((s) => s.previewList);
  const previewLoop = useEditor((s) => s.previewLoop);
  const previewStart = useEditor((s) => s.previewStart);
  const animPreview = useEditor((s) => s.animPreview);
  const timelineMode = useEditor((s) => s.timelineMode);
  const heldStop = useEditor((s) => s.heldStop);
  const bgSelected = useEditor((s) => s.bgSelected);
  const linePoint = useEditor((s) => s.linePoint);
  const embedActive = useEditor((s) => s.embedActive);
  const tool = useEditor((s) => s.tool);
  const hoverId = useEditor((s) => s.hoverId);
  const guides = useEditor((s) => s.guides);
  const enteredGroup = useEditor((s) => s.enteredGroup);
  const readOnly = useEditor((s) => s.readOnly);
  const presence = useEditor((s) => s.presence);
  const clientId = useEditor((s) => s.clientId);
  const selectedAnimId = useEditor((s) => s.selectedAnimId);
  const draw = useEditor((s) => s.draw);
  const gpage = useMemo(() => kfPage(page, playhead), [page, playhead]);

  const scrollRef = useRef<HTMLDivElement>(null);
  const pageRef = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ w: 800, h: 600 });
  const [marquee, setMarquee] = useState<Rect | null>(null);
  const [badge, setBadge] = useState<{ x: number; y: number; text: string } | null>(null);
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number } | null>(null);
  const [drawPts, setDrawPts] = useState<{ x: number; y: number }[] | null>(null);
  const [pathPts, setPathPts] = useState<{ x: number; y: number }[] | null>(null);
  const [now, setNow] = useState(0);
  const zoomAnchor = useRef<{ px: number; py: number; cx: number; cy: number } | null>(null);
  const spaceDown = useRef(false);

  // ─────────── layout / zoom ───────────
  useLayoutEffect(() => {
    const el = scrollRef.current!;
    const ro = new ResizeObserver(() => setView({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setView({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);
  const fitZoom = useMemo(() => Math.max(0.02, Math.min((view.w - PAD * 2) / design.width, (view.h - PAD * 2) / design.height)), [view, design.width, design.height]);
  const fitRef = useRef(true);
  useEffect(() => {
    useEditor.setState({ fitZoom });
    if (fitRef.current) useEditor.setState({ zoom: fitZoom });
  }, [fitZoom]);
  useEffect(() => {
    fitRef.current = Math.abs(zoom - fitZoom) < 0.0001;
  }, [zoom, fitZoom]);

  const pw = design.width * zoom;
  const ph = design.height * zoom;
  const cw = Math.max(view.w, pw + PAD * 2);
  const ch = Math.max(view.h, ph + PAD * 2);
  const left = (cw - pw) / 2;
  const top = (ch - ph) / 2;

  useLayoutEffect(() => {
    const a = zoomAnchor.current;
    const el = scrollRef.current;
    if (!el) return;
    if (!a) {
      // Keep the page centred when zooming with buttons / shortcuts.
      el.scrollLeft = (cw - view.w) / 2;
      el.scrollTop = (ch - view.h) / 2;
      return;
    }
    el.scrollLeft = left + a.px * zoom - a.cx;
    el.scrollTop = top + a.py * zoom - a.cy;
    zoomAnchor.current = null;
  }, [zoom, left, top]);

  useEffect(() => {
    const el = scrollRef.current!;
    const wheel = (e: WheelEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const s = useEditor.getState();
      const cx = e.clientX - r.left;
      const cy = e.clientY - r.top;
      const px = (el.scrollLeft + cx - left) / s.zoom;
      const py = (el.scrollTop + cy - top) / s.zoom;
      const nz = clamp(s.zoom * Math.exp(-e.deltaY * 0.0022), 0.02, 8);
      zoomAnchor.current = { px, py, cx, cy };
      useEditor.setState({ zoom: nz });
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, [left, top]);

  useEffect(() => {
    const kd = (e: KeyboardEvent) => {
      if (e.code === 'Space' && !(e.target as HTMLElement).closest('input, textarea, [contenteditable]')) spaceDown.current = true;
    };
    const ku = (e: KeyboardEvent) => e.code === 'Space' && (spaceDown.current = false);
    window.addEventListener('keydown', kd);
    window.addEventListener('keyup', ku);
    return () => { window.removeEventListener('keydown', kd); window.removeEventListener('keyup', ku); };
  }, []);

  // Live clock for animation previews.
  useEffect(() => {
    if (!previewAnim && !previewList) return;
    let raf = 0;
    const tick = () => { setNow(performance.now()); raf = requestAnimationFrame(tick); };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [previewAnim, previewList]);

  // ─────────── coordinates ───────────
  const toPage = useCallback((clientX: number, clientY: number) => {
    const r = pageRef.current!.getBoundingClientRect();
    const z = useEditor.getState().zoom;
    return { x: (clientX - r.left) / z, y: (clientY - r.top) / z };
  }, []);

  // ─────────── animation state shown on canvas ───────────
  // Playback always animates; while editing, the timeline shows effects only if the preview toggle is on.
  const previewing = !!previewAnim || !!previewList;
  const animate = playing || previewing || (timelineOpen && animPreview);
  const previewPage: Page = useMemo(() => {
    if (previewList) return { ...page, animations: previewList };
    if (!previewAnim) return page;
    return { ...page, animations: [{ ...previewAnim, start: 'afterPrevious', delay: 0 }] };
  }, [page, previewAnim, previewList]);
  const schedule = useMemo(() => (animate ? buildSchedule(previewPage) : null), [animate, previewPage]);
  const previewEnd = previewing && schedule ? Math.max(400, schedule.end) : 0;
  const elapsed = Math.max(0, now - previewStart - 150);
  const time = previewing ? (previewLoop ? elapsed % (previewEnd + 700) : elapsed) : playhead;
  // A one-off preview ends by itself.
  useEffect(() => {
    if (previewing && !previewLoop && elapsed > previewEnd + 900) useEditor.setState({ previewAnim: null, previewList: null });
  }, [previewing, previewLoop, elapsed, previewEnd]);
  // Video timeline: play the transition from the previous page over the start of this one.
  const prevPage = useMemo(() => {
    const i = design.pages.findIndex((p) => p.id === page.id);
    return i > 0 ? design.pages[i - 1] : null;
  }, [design.pages, page.id]);
  const showTransition = playing && timelineOpen && timelineMode === 'video' && !previewing && !!prevPage
    && page.transition.type !== 'none' && playhead < page.transition.duration;
  const heldLabel = heldStop ? page.stops?.find((s) => s.id === heldStop)?.label : undefined;

  // ─────────── text auto-height ───────────
  useLayoutEffect(() => {
    if (playing || !pageRef.current) return;
    const fix: { id: string; h: number }[] = [];
    const walk = (els: DesignElement[]) => {
      for (const el of els) {
        if (el.type === 'group') walk(el.children);
        if (el.type !== 'text' || el.autoHeight === false || el.style.curve || el.id === editingTextId || el.keyframes?.height?.length) continue;
        const node = pageRef.current!.querySelector<HTMLElement>(`[data-eid="${el.id}"] .txt > div`);
        if (!node) continue;
        const pad = el.style.background ? el.style.background.padding * 2 : 0;
        const h = Math.ceil(node.offsetHeight + pad);
        if (h > 0 && Math.abs(h - el.height) > 1) fix.push({ id: el.id, h });
      }
    };
    walk(page.elements);
    if (fix.length) {
      useEditor.getState().commit((d) => {
        const p = d.pages.find((x) => x.id === page.id);
        if (!p) return;
        for (const f of fix) {
          const el = findElement(p.elements as DesignElement[], f.id) as DesignElement | null;
          if (el) el.height = f.h;
        }
      }, { history: false });
    }
  });
  useEffect(() => {
    const onFonts = () => useEditor.setState({ lastMergeAt: Date.now() });
    document.fonts.addEventListener('loadingdone', onFonts);
    return () => document.fonts.removeEventListener('loadingdone', onFonts);
  }, []);

  // ─────────── hit testing ───────────
  const pickTarget = (target: EventTarget | null): string | null => {
    let n = target as HTMLElement | null;
    const ids: string[] = [];
    while (n && n !== pageRef.current) {
      if (n.dataset?.eid) ids.unshift(n.dataset.eid);
      n = n.parentElement;
    }
    if (!ids.length) return null;
    const st = useEditor.getState();
    if (st.enteredGroup) {
      const i = ids.indexOf(st.enteredGroup);
      if (i >= 0 && ids[i + 1]) return ids[i + 1];
    }
    return ids[0];
  };

  // ─────────── snapping ───────────
  const snapTargets = useCallback((exclude: Set<string>) => {
    const xs = [0, design.width / 2, design.width];
    const ys = [0, design.height / 2, design.height];
    for (const el of gpage.elements) {
      if (exclude.has(el.id) || el.hidden) continue;
      const b = absBox(gpage, el.id);
      if (!b) continue;
      const e = rectEdges(boxAabb(b));
      xs.push(...e.x);
      ys.push(...e.y);
    }
    return { xs, ys };
  }, [design.width, design.height, gpage]);

  const snap = (vals: number[], targets: number[], thresh: number) => {
    let best: { d: number; t: number } | null = null;
    for (const v of vals) for (const t of targets) {
      const d = t - v;
      if (Math.abs(d) <= thresh && (!best || Math.abs(d) < Math.abs(best.d))) best = { d, t };
    }
    return best;
  };

  // ─────────── pointer: select / move / marquee ───────────
  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button === 1 || spaceDown.current || tool === 'hand') return startPan(e);
    if (e.button !== 0) return;
    const st = useEditor.getState();
    if (st.heldStop && st.playing) { st.set({ heldStop: null }); return; }
    if (readOnly) return;
    if (tool === 'draw') return startDraw(e);
    if (tool === 'motionPath') return addPathPoint(e);
    const id = pickTarget(e.target);
    if (st.embedActive && id !== st.embedActive) st.set({ embedActive: null });
    if (st.editingTextId && id === st.editingTextId) return;
    if (st.editingTextId) st.set({ editingTextId: null });
    if (st.editingCell && id !== st.editingCell.id) st.set({ editingCell: null });
    if (st.cropId && id === st.cropId) return startCropDrag(e, st.cropId);
    if (st.cropId) st.set({ cropId: null });
    if (!id) {
      if (st.enteredGroup) st.set({ enteredGroup: null });
      return startMarquee(e);
    }
    let sel = st.selection;
    if (e.shiftKey) {
      st.select([id], true);
      return;
    }
    if (!sel.includes(id)) {
      st.select([id]);
      sel = [id];
    }
    startMove(e, sel);
  };

  const startPan = (e: React.PointerEvent) => {
    const el = scrollRef.current!;
    const sl = el.scrollLeft;
    const stp = el.scrollTop;
    dragPointer(e, (dx, dy) => {
      el.scrollLeft = sl - dx;
      el.scrollTop = stp - dy;
    });
  };

  const startMarquee = (e: React.PointerEvent) => {
    const p0 = toPage(e.clientX, e.clientY);
    const st = useEditor.getState();
    st.select([]);
    let moved = false;
    dragPointer(e, (_dx, _dy, ev) => {
      const p = toPage(ev.clientX, ev.clientY);
      moved = true;
      setMarquee({ x: Math.min(p0.x, p.x), y: Math.min(p0.y, p.y), w: Math.abs(p.x - p0.x), h: Math.abs(p.y - p0.y) });
    }, (ev) => {
      setMarquee(null);
      if (!moved) {
        // A plain click (no drag) on the page itself selects its background.
        const d = useEditor.getState().design;
        if (p0.x >= 0 && p0.y >= 0 && p0.x <= d.width && p0.y <= d.height) useEditor.setState({ bgSelected: true, rightTab: 'page' });
        return;
      }
      const p = toPage(ev.clientX, ev.clientY);
      const r = { x: Math.min(p0.x, p.x), y: Math.min(p0.y, p.y), w: Math.abs(p.x - p0.x), h: Math.abs(p.y - p0.y) };
      const ids = gpage.elements.filter((el) => !el.hidden && rectIntersects(boxAabb(absBox(gpage, el.id)!), r)).map((el) => el.id);
      useEditor.getState().select(ids);
    });
  };

  const startMove = (e: React.PointerEvent, ids: string[]) => {
    const st = useEditor.getState();
    const movable = ids.filter((id) => !st.el(id)?.locked);
    if (!movable.length) return;
    const boxes = movable.map((id) => ({ id, b: absBox(gpage, id)! })).filter((x) => x.b);
    const aabb = boxes.map((x) => boxAabb(x.b));
    const union = aabb.reduce((a, r) => ({ x: Math.min(a.x, r.x), y: Math.min(a.y, r.y), x2: Math.max(a.x2, r.x + r.w), y2: Math.max(a.y2, r.y + r.h) }), { x: Infinity, y: Infinity, x2: -Infinity, y2: -Infinity });
    const ur = { x: union.x, y: union.y, w: union.x2 - union.x, h: union.y2 - union.y };
    const targets = snapTargets(new Set(movable));
    let started = false;
    const dup = e.altKey;
    dragPointer(e, (dx, dy, ev) => {
      if (!started && Math.hypot(dx, dy) < 3) return;
      if (!started) {
        started = true;
        st.beginGesture();
        if (dup) {
          st.duplicateSelection();
        }
      }
      const z = useEditor.getState().zoom;
      let mx = dx / z;
      let my = dy / z;
      if (ev.shiftKey) (Math.abs(mx) > Math.abs(my) ? (my = 0) : (mx = 0));
      const gx: number[] = [];
      const gy: number[] = [];
      const d = useEditor.getState().design;
      if (d.settings.snap && !ev.ctrlKey && !ev.metaKey) {
        const e2 = rectEdges({ ...ur, x: ur.x + mx, y: ur.y + my });
        const sx = snap(e2.x, targets.xs, SNAP_PX / z);
        const sy = snap(e2.y, targets.ys, SNAP_PX / z);
        if (sx) { mx += sx.d; gx.push(sx.t); }
        if (sy) { my += sy.d; gy.push(sy.t); }
      }
      if (d.settings.grid && !gx.length) mx = Math.round((ur.x + mx) / d.settings.gridSize) * d.settings.gridSize - ur.x;
      if (d.settings.grid && !gy.length) my = Math.round((ur.y + my) / d.settings.gridSize) * d.settings.gridSize - ur.y;
      const cur = useEditor.getState();
      const sel = dup ? cur.selection : movable;
      sel.forEach((id, i) => {
        const b = boxes[i]?.b ?? absBox(geomPage(), id);
        if (b) cur.setAbsBox(id, { ...b, cx: b.cx + mx, cy: b.cy + my }, 'move');
      });
      useEditor.setState({ guides: { x: gx, y: gy } });
      setBadge({ x: ur.x + mx + ur.w / 2, y: ur.y + my + ur.h, text: `${Math.round(ur.x + mx)}, ${Math.round(ur.y + my)}` });
    }, () => {
      if (started) useEditor.getState().endGesture();
      useEditor.setState({ guides: { x: [], y: [] } });
      setBadge(null);
    });
  };

  // ─────────── resize ───────────
  const startResize = (e: React.PointerEvent, h: Handle) => {
    e.stopPropagation();
    const st = useEditor.getState();
    const ids = st.selection.filter((id) => !st.el(id)?.locked);
    if (!ids.length) return;
    st.beginGesture();
    if (ids.length === 1) {
      const id = ids[0];
      const el0 = applyKeyframes(st.el(id)!, st.playhead).el;
      const b = absBox(geomPage(), id)!;
      const isText = el0.type === 'text';
      const keepRatio = h.hx !== 0 && h.hy !== 0 && (['image', 'video', 'icon', 'text', 'group', 'qr', 'chart', 'table'].includes(el0.type));
      const targets = snapTargets(new Set([id]));
      dragPointer(e, (_dx, _dy, ev) => {
        const p = toPage(ev.clientX, ev.clientY);
        const lp = rotatePt(p.x - b.cx, p.y - b.cy, -b.rot);
        const fromCenter = ev.altKey;
        const ax = fromCenter ? 0 : -h.hx * b.w / 2;
        const ay = fromCenter ? 0 : -h.hy * b.h / 2;
        let nw = h.hx ? Math.max(4, (lp.x - ax) * h.hx * (fromCenter ? 2 : 1)) : b.w;
        let nh = h.hy ? Math.max(4, (lp.y - ay) * h.hy * (fromCenter ? 2 : 1)) : b.h;
        // Edge snapping (unrotated only).
        const z = useEditor.getState().zoom;
        if (!b.rot && useEditor.getState().design.settings.snap && !fromCenter) {
          if (h.hx) {
            const edge = b.cx + ax + h.hx * nw;
            const s = snap([edge], targets.xs, SNAP_PX / z);
            if (s) nw += s.d * h.hx;
          }
          if (h.hy) {
            const edge = b.cy + ay + h.hy * nh;
            const s = snap([edge], targets.ys, SNAP_PX / z);
            if (s) nh += s.d * h.hy;
          }
        }
        if ((keepRatio && !ev.shiftKey) || (!keepRatio && ev.shiftKey && h.hx && h.hy)) {
          const s = Math.max(nw / b.w, nh / b.h);
          nw = b.w * s;
          nh = b.h * s;
        }
        if (isText && !h.hy) nh = b.h;
        const lcx = fromCenter ? 0 : h.hx ? ax + (h.hx * nw) / 2 : 0;
        const lcy = fromCenter ? 0 : h.hy ? ay + (h.hy * nh) / 2 : 0;
        const c = rotatePt(lcx, lcy, b.rot);
        const cur = useEditor.getState();
        cur.setAbsBox(id, { cx: b.cx + c.x, cy: b.cy + c.y, w: nw, h: nh, rot: b.rot }, 'resize');
        // Content scaling for corner drags on text / groups.
        if ((isText && h.hx && h.hy) || el0.type === 'group') {
          const sx = nw / b.w;
          const sy = nh / b.h;
          cur.updateEl(id, (d) => {
            const fresh = structuredClone(el0) as DesignElement;
            scaleElementContent(fresh, sx, sy);
            if (d.type === 'text' && fresh.type === 'text') d.style = fresh.style;
            if (d.type === 'group' && fresh.type === 'group') d.children = fresh.children;
          }, 'resize');
        }
        setBadge({ x: b.cx + c.x, y: b.cy + c.y + nh / 2, text: `${Math.round(nw)} × ${Math.round(nh)}` });
      }, () => {
        useEditor.getState().endGesture();
        setBadge(null);
      });
      return;
    }
    // Multi-selection: scale everything relative to the selection box.
    const page0 = geomPage();
    const items = ids.map((id) => ({ id, b: absBox(page0, id)!, el: findElement(page0.elements, id)! }));
    const r = selRect()!;
    dragPointer(e, (_dx, _dy, ev) => {
      const p = toPage(ev.clientX, ev.clientY);
      const ax = h.hx === 1 ? r.x : h.hx === -1 ? r.x + r.w : r.x;
      const ay = h.hy === 1 ? r.y : h.hy === -1 ? r.y + r.h : r.y;
      let sx = h.hx ? Math.max(0.02, ((p.x - ax) * h.hx) / r.w) : 1;
      let sy = h.hy ? Math.max(0.02, ((p.y - ay) * h.hy) / r.h) : 1;
      if (h.hx && h.hy && !ev.shiftKey) sx = sy = Math.max(sx, sy);
      const ox = h.hx === -1 ? r.x + r.w : r.x;
      const oy = h.hy === -1 ? r.y + r.h : r.y;
      const cur = useEditor.getState();
      for (const it of items) {
        const ncx = ox + (it.b.cx - ox) * sx;
        const ncy = oy + (it.b.cy - oy) * sy;
        cur.setAbsBox(it.id, { cx: ncx, cy: ncy, w: it.b.w * sx, h: it.b.h * sy, rot: it.b.rot }, 'resize');
        if (sx === sy) cur.updateEl(it.id, (d) => {
          const fresh = structuredClone(it.el) as DesignElement;
          scaleElementContent(fresh, sx, sy);
          if (d.type === 'text' && fresh.type === 'text') d.style = fresh.style;
          if (d.type === 'group' && fresh.type === 'group') d.children = fresh.children;
          if (d.type === 'shape' && fresh.type === 'shape') { d.stroke = fresh.stroke; d.text = fresh.text; }
        }, 'resize');
      }
      setBadge({ x: r.x + r.w * sx / 2, y: r.y + r.h * sy, text: `${Math.round(r.w * sx)} × ${Math.round(r.h * sy)}` });
    }, () => {
      useEditor.getState().endGesture();
      setBadge(null);
    });
  };

  // ─────────── rotate ───────────
  const startRotate = (e: React.PointerEvent) => {
    e.stopPropagation();
    const st = useEditor.getState();
    const ids = st.selection.filter((id) => !st.el(id)?.locked);
    if (!ids.length) return;
    const page0 = geomPage();
    const boxes = ids.map((id) => ({ id, b: absBox(page0, id)! }));
    const r = selRect()!;
    const c = ids.length === 1 ? { x: boxes[0].b.cx, y: boxes[0].b.cy } : { x: r.x + r.w / 2, y: r.y + r.h / 2 };
    const p0 = toPage(e.clientX, e.clientY);
    const a0 = Math.atan2(p0.y - c.y, p0.x - c.x);
    st.beginGesture();
    dragPointer(e, (_dx, _dy, ev) => {
      const p = toPage(ev.clientX, ev.clientY);
      let da = ((Math.atan2(p.y - c.y, p.x - c.x) - a0) * 180) / Math.PI;
      const base = ids.length === 1 ? boxes[0].b.rot : 0;
      let target = base + da;
      if (ev.shiftKey) target = Math.round(target / 15) * 15;
      else {
        const near = Math.round(target / 45) * 45;
        if (Math.abs(near - target) < 2.5) target = near;
      }
      da = target - base;
      const cur = useEditor.getState();
      for (const { id, b } of boxes) {
        const v = rotatePt(b.cx - c.x, b.cy - c.y, da);
        let rot = (b.rot + da) % 360;
        if (rot > 180) rot -= 360;
        if (rot < -180) rot += 360;
        cur.setAbsBox(id, { ...b, cx: c.x + v.x, cy: c.y + v.y, rot: Math.round(rot * 10) / 10 }, 'rotate');
      }
      const disp = ((Math.round((base + da) * 10) / 10) % 360 + 360) % 360;
      setBadge({ x: c.x, y: c.y, text: `${disp}°` });
    }, () => {
      useEditor.getState().endGesture();
      setBadge(null);
    });
  };

  // ─────────── line endpoints ───────────
  /** Drags point `index` of a line (inserting a new point there first when `insert` is given). */
  const startLinePoint = (e: React.PointerEvent, id: string, index: number, b: Box, insert?: { x: number; y: number }) => {
    e.stopPropagation();
    e.preventDefault();
    // Take keyboard focus off any panel field so Delete / arrows act on the point.
    (document.activeElement as HTMLElement | null)?.blur?.();
    const st = useEditor.getState();
    const el0 = st.el(id);
    if (!el0 || el0.type !== 'line' || el0.locked) return;
    const w = el0.width;
    const h = el0.height;
    st.beginGesture();
    if (insert) {
      st.updateEl(id, (d) => {
        if (d.type !== 'line') return;
        ensurePoints(d);
        d.points!.splice(index, 0, { x: insert.x / w, y: insert.y / h, type: d.bend ?? 'smooth', amount: DEFAULT_AMOUNT });
      }, 'lpt');
    }
    st.set({ linePoint: { id, index } });
    const cur = useEditor.getState().el(id) as Extract<DesignElement, { type: 'line' }>;
    const start = { x: cur.points![index].x * w, y: cur.points![index].y * h };
    let moved = false;
    dragPointer(e, (dx, dy, ev) => {
      if (!moved && Math.hypot(dx, dy) < 2) return;
      moved = true;
      const z = useEditor.getState().zoom;
      const dl = rotatePt(dx / z, dy / z, -b.rot);
      let x = start.x + dl.x;
      let y = start.y + dl.y;
      // Snap into line with the neighbouring points (hold Alt to place freely).
      const now = useEditor.getState().el(id) as Extract<DesignElement, { type: 'line' }>;
      if (!ev.altKey && now.points) {
        const t = SNAP_PX / z;
        for (const j of [index - 1, index + 1]) {
          const q = now.points[j];
          if (!q) continue;
          if (Math.abs(q.x * w - x) < t) x = q.x * w;
          if (Math.abs(q.y * h - y) < t) y = q.y * h;
        }
      }
      useEditor.getState().updateEl(id, (d) => {
        if (d.type === 'line' && d.points?.[index]) { d.points[index].x = x / w; d.points[index].y = y / h; }
      }, 'lpt');
    }, () => {
      useEditor.getState().updateEl(id, (d) => { if (d.type === 'line') refitLine(d); }, 'lpt');
      useEditor.getState().endGesture();
    });
  };
  const cycleLinePoint = (id: string, index: number) => {
    const next = { sharp: 'round', round: 'smooth', smooth: 'sharp' } as const;
    useEditor.getState().updateEl(id, (d) => {
      if (d.type === 'line' && d.points?.[index]) d.points[index].type = next[d.points[index].type];
    });
  };

  const startLineEnd = (e: React.PointerEvent, end: 0 | 1) => {
    e.stopPropagation();
    const st = useEditor.getState();
    const id = st.selection[0];
    const b = absBox(geomPage(), id)!;
    const v = rotatePt(b.w / 2, 0, b.rot);
    const other = end === 1 ? { x: b.cx - v.x, y: b.cy - v.y } : { x: b.cx + v.x, y: b.cy + v.y };
    st.beginGesture();
    dragPointer(e, (_dx, _dy, ev) => {
      let p = toPage(ev.clientX, ev.clientY);
      if (ev.shiftKey) {
        const ang = Math.round((Math.atan2(p.y - other.y, p.x - other.x) * 180) / Math.PI / 15) * 15;
        const len = Math.hypot(p.x - other.x, p.y - other.y);
        p = { x: other.x + Math.cos((ang * Math.PI) / 180) * len, y: other.y + Math.sin((ang * Math.PI) / 180) * len };
      }
      const a = end === 1 ? other : p;
      const z = end === 1 ? p : other;
      const len = Math.max(4, Math.hypot(z.x - a.x, z.y - a.y));
      const rot = (Math.atan2(z.y - a.y, z.x - a.x) * 180) / Math.PI;
      useEditor.getState().setAbsBox(id, { cx: (a.x + z.x) / 2, cy: (a.y + z.y) / 2, w: len, h: b.h, rot }, 'line');
      setBadge({ x: p.x, y: p.y + 20, text: `${Math.round(len)}px · ${Math.round(rot)}°` });
    }, () => {
      useEditor.getState().endGesture();
      setBadge(null);
    });
  };

  // ─────────── crop ───────────
  const startCropDrag = (e: React.PointerEvent, id: string) => {
    const st = useEditor.getState();
    const el = st.el(id) as ImageElement;
    if (!el) return;
    const s = Math.max(el.width / el.naturalWidth, el.height / el.naturalHeight) * el.crop.zoom;
    const ow = el.naturalWidth * s - el.width;
    const oh = el.naturalHeight * s - el.height;
    const c0 = { ...el.crop };
    st.beginGesture();
    dragPointer(e, (dx, dy) => {
      const z = useEditor.getState().zoom;
      useEditor.getState().updateEl(id, (d) => {
        if (d.type !== 'image' && d.type !== 'video') return;
        d.crop.x = ow > 0 ? clamp(c0.x - dx / z / ow, 0, 1) : 0.5;
        d.crop.y = oh > 0 ? clamp(c0.y - dy / z / oh, 0, 1) : 0.5;
      }, 'crop');
    }, () => useEditor.getState().endGesture());
  };

  // ─────────── freehand drawing ───────────
  const startDraw = (e: React.PointerEvent) => {
    const pts = [toPage(e.clientX, e.clientY)];
    setDrawPts([...pts]);
    dragPointer(e, (_dx, _dy, ev) => {
      const p = toPage(ev.clientX, ev.clientY);
      const last = pts[pts.length - 1];
      if (Math.hypot(p.x - last.x, p.y - last.y) > 1.5) {
        pts.push(p);
        setDrawPts([...pts]);
      }
    }, () => {
      setDrawPts(null);
      if (pts.length < 2) return;
      const st = useEditor.getState();
      const w = st.draw.mode === 'highlighter' ? st.draw.width * 3 : st.draw.width;
      const xs = pts.map((p) => p.x);
      const ys = pts.map((p) => p.y);
      const minX = Math.min(...xs) - w / 2;
      const minY = Math.min(...ys) - w / 2;
      const bw = Math.max(1, Math.max(...xs) - Math.min(...xs) + w);
      const bh = Math.max(1, Math.max(...ys) - Math.min(...ys) + w);
      const loc = pts.map((p) => ({ x: p.x - minX, y: p.y - minY }));
      let d = `M${loc[0].x.toFixed(1)} ${loc[0].y.toFixed(1)}`;
      for (let i = 1; i < loc.length - 1; i++) {
        const mx = (loc[i].x + loc[i + 1].x) / 2;
        const my = (loc[i].y + loc[i + 1].y) / 2;
        d += ` Q${loc[i].x.toFixed(1)} ${loc[i].y.toFixed(1)} ${mx.toFixed(1)} ${my.toFixed(1)}`;
      }
      d += ` L${loc[loc.length - 1].x.toFixed(1)} ${loc[loc.length - 1].y.toFixed(1)}`;
      const el: PathElement = pathEl(d, bw, bh, minX, minY, bw, bh, {
        stroke: { color: st.draw.color, width: w, style: 'solid' },
        name: st.draw.mode === 'highlighter' ? 'Highlight' : 'Drawing',
      });
      if (st.draw.mode === 'highlighter') { el.opacity = 0.45; el.blendMode = 'multiply'; el.lineCap = 'butt'; }
      if (st.draw.mode === 'marker') el.opacity = 0.85;
      st.addElements([el], { select: false });
    });
  };

  // ─────────── custom motion path drawing ───────────
  const pathAnim = useMemo(() => page.animations.find((a) => a.id === selectedAnimId && a.kind === 'motion'), [page.animations, selectedAnimId]);
  const addPathPoint = (e: React.PointerEvent) => {
    if (!pathAnim) return useEditor.setState({ tool: 'select' });
    const b = absBox(gpage, pathAnim.elementId);
    if (!b) return;
    const p = toPage(e.clientX, e.clientY);
    const pts = pathPts ?? [{ x: 0, y: 0 }];
    setPathPts([...pts, { x: p.x - b.cx, y: p.y - b.cy }]);
  };
  const finishPath = (save: boolean) => {
    if (save && pathAnim && pathPts && pathPts.length > 1) {
      useEditor.getState().updateAnimation(pathAnim.id, { path: { points: pathPts, smooth: true, orient: pathAnim.path?.orient ?? false } });
    }
    setPathPts(null);
    useEditor.setState({ tool: 'select' });
  };
  useEffect(() => {
    if (tool !== 'motionPath') return;
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Enter') finishPath(true);
      if (e.key === 'Escape') finishPath(false);
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  });

  // ─────────── double click ───────────
  const onDoubleClick = (e: React.MouseEvent) => {
    if (readOnly) return;
    if (tool === 'motionPath') return finishPath(true);
    const st = useEditor.getState();
    let n = e.target as HTMLElement | null;
    const chain: string[] = [];
    while (n && n !== pageRef.current) {
      if (n.dataset?.eid) chain.unshift(n.dataset.eid);
      n = n.parentElement;
    }
    if (!chain.length) return;
    const id = pickTarget(e.target)!;
    const el = st.el(id);
    if (!el || el.locked) return;
    if (el.type === 'group') {
      const idx = chain.indexOf(id);
      const child = chain[idx + 1];
      st.set({ enteredGroup: id });
      if (child) st.select([child]);
      return;
    }
    if (el.type === 'text') return st.set({ editingTextId: id, selection: [id] });
    if (el.type === 'shape') {
      if (!el.text) {
        st.updateEl(id, (d) => {
          if (d.type === 'shape') d.text = { html: textToHtml(''), style: { ...defaultShapeText(), color: '#ffffff' } };
        });
      }
      return st.set({ editingTextId: id, selection: [id] });
    }
    if (el.type === 'image' || el.type === 'video') return st.set({ cropId: id, selection: [id] });
    if (el.type === 'embed') return st.set({ embedActive: id, selection: [id] });
    if (el.type === 'table') {
      const td = (e.target as HTMLElement).closest('[data-cell]') as HTMLElement | null;
      if (td) {
        const [r, c] = td.dataset.cell!.split(':').map(Number);
        st.set({ editingCell: { id, r, c }, selection: [id] });
      }
    }
  };

  // ─────────── drag & drop of assets / files ───────────
  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    if (readOnly) return;
    const p = toPage(e.clientX, e.clientY);
    const json = e.dataTransfer.getData('application/x-pt-asset');
    if (json) {
      const target = pickTarget(document.elementFromPoint(e.clientX, e.clientY));
      insertAsset(JSON.parse(json), { at: p, dropTargetId: target });
      return;
    }
    if (e.dataTransfer.files.length) dropFiles([...e.dataTransfer.files], p);
  };

  // ─────────── renderOverride for editing ───────────
  const renderOverride = useCallback((el: DesignElement) => {
    if (el.id === editingTextId && (el.type === 'text' || (el.type === 'shape' && el.text))) {
      if (el.type === 'shape') {
        return (
          <>
            <ShapeBackdrop el={el} />
            <TextEditor el={el} />
          </>
        );
      }
      return <TextEditor el={el} />;
    }
    if (editingCell && el.id === editingCell.id && el.type === 'table') {
      return (
        <TableContent
          el={el}
          editingCell={[editingCell.r, editingCell.c]}
          onCellInput={(r, c, html) => useEditor.getState().updateEl(el.id, (d) => { if (d.type === 'table') d.cells[r][c] = html; }, `cell-${el.id}-${r}-${c}`)}
        />
      );
    }
    return undefined;
  }, [editingTextId, editingCell]);

  // ─────────── overlay data ───────────
  const selBoxes = useMemo(() => selection.map((id) => ({ id, b: absBox(gpage, id), el: findElement(gpage.elements, id) })).filter((x) => x.b && x.el) as { id: string; b: Box; el: DesignElement }[], [selection, gpage]);
  const S = (x: number, y: number) => ({ left: left + x * zoom, top: top + y * zoom });
  const single = selBoxes.length === 1 ? selBoxes[0] : null;
  const mr = selBoxes.length > 1 ? unionRect(selBoxes.map((s) => boxAabb(s.b))) : null;
  const hoverBox = hoverId && !selection.includes(hoverId) ? absBox(gpage, hoverId) : null;
  const anyLocked = selBoxes.some((s) => s.el.locked);
  const showHandles = !readOnly && !playing && !editingTextId && !cropId && tool === 'select' && !anyLocked;

  const boxStyle = (b: Box): React.CSSProperties => ({
    ...S(b.cx - b.w / 2, b.cy - b.h / 2),
    width: b.w * zoom,
    height: b.h * zoom,
    transform: `rotate(${b.rot}deg)`,
  });

  const handlesFor = (b: Box, el: DesignElement | null) => {
    if (el?.type === 'line') {
      const v = rotatePt(b.w / 2, 0, b.rot);
      const pts = absPoints(el);
      const toPage = (x: number, y: number) => { const q = rotatePt(x - b.w / 2, y - b.h / 2, b.rot); return { x: b.cx + q.x, y: b.cy + q.y }; };
      const mids = pts.slice(1).map((p, i) => ({ x: (p.x + pts[i].x) / 2, y: (p.y + pts[i].y) / 2, i }));
      return (
        <>
          {!el.points?.length ? (
            <>
              <div className="handle" style={{ ...S(b.cx - v.x, b.cy - v.y), cursor: 'move' }} onPointerDown={(e) => startLineEnd(e, 0)} />
              <div className="handle" style={{ ...S(b.cx + v.x, b.cy + v.y), cursor: 'move' }} onPointerDown={(e) => startLineEnd(e, 1)} />
            </>
          ) : pts.map((p, i) => {
            const q = toPage(p.x, p.y);
            const on = linePoint?.id === el.id && linePoint.index === i;
            return (
              <div
                key={i}
                className={`lp-handle ${p.type} ${on ? 'on' : ''}`}
                style={{ ...S(q.x, q.y) }}
                title={`${p.type === 'smooth' ? 'Smooth' : p.type === 'round' ? 'Rounded' : 'Sharp'} point — drag to move, double-click to change type`}
                onPointerDown={(e) => startLinePoint(e, el.id, i, b)}
                onDoubleClick={(e) => { e.stopPropagation(); cycleLinePoint(el.id, i); }}
              />
            );
          })}
          {mids.map((m) => {
            const q = toPage(m.x, m.y);
            return (
              <div key={'m' + m.i} className="lp-add" style={S(q.x, q.y)} title="Drag to add a point and bend the line" onPointerDown={(e) => startLinePoint(e, el.id, m.i + 1, b, { x: m.x, y: m.y })}>+</div>
            );
          })}
        </>
      );
    }
    const isText = el?.type === 'text';
    const list: Handle[] = [
      { hx: -1, hy: -1 }, { hx: 1, hy: -1 }, { hx: 1, hy: 1 }, { hx: -1, hy: 1 },
      { hx: -1, hy: 0 }, { hx: 1, hy: 0 },
      ...(isText ? [] : [{ hx: 0, hy: -1 } as Handle, { hx: 0, hy: 1 } as Handle]),
    ];
    const small = b.w * zoom < 40 || b.h * zoom < 40;
    return list.map((h, i) => {
      if (small && (h.hx === 0 || h.hy === 0)) return null;
      const p = rotatePt((h.hx * b.w) / 2, (h.hy * b.h) / 2, b.rot);
      const ang = ((Math.atan2(h.hy, h.hx) * 180) / Math.PI + b.rot + 360) % 180;
      const cursor = ang < 22.5 || ang > 157.5 ? 'ew-resize' : ang < 67.5 ? 'nwse-resize' : ang < 112.5 ? 'ns-resize' : 'nesw-resize';
      const side = h.hx === 0 || h.hy === 0;
      return (
        <div
          key={i}
          className={`handle ${side ? `side ${h.hx ? 'h' : 'v'}` : ''}`}
          style={{ ...S(b.cx + p.x, b.cy + p.y), cursor, transform: `translate(-50%, -50%) rotate(${b.rot}deg)` }}
          onPointerDown={(e) => startResize(e, h)}
        />
      );
    });
  };

  const rotHandle = (b: Box) => {
    const p = rotatePt(0, b.h / 2 + 28 / zoom, b.rot);
    return (
      <div className="rot-handle" style={S(b.cx + p.x, b.cy + p.y)} onPointerDown={startRotate} title="Rotate (Shift = 15° steps)">
        <RotateCw size={14} />
      </div>
    );
  };

  // Floating quick-action bar.
  const barAnchor = single ? boxAabb(single.b) : mr;
  const st = useEditor.getState() as EditorStore;

  // Motion path overlay for the selected motion animation.
  const motionOverlay = (() => {
    if (!pathAnim?.path && !pathPts) return null;
    const b = absBox(gpage, pathAnim?.elementId ?? '');
    if (!b) return null;
    const pts = pathPts ?? samplePath(pathAnim!.path!).pts;
    const ctrl = pathPts ?? pathAnim!.path!.points;
    const d = pts.map((p, i) => `${i ? 'L' : 'M'}${left + (b.cx + p.x) * zoom} ${top + (b.cy + p.y) * zoom}`).join(' ');
    return (
      <svg style={{ position: 'absolute', left: 0, top: 0, width: cw, height: ch, overflow: 'visible', pointerEvents: 'none' }}>
        <path d={d} fill="none" stroke="#3b82f6" strokeWidth={2} strokeDasharray="6 5" />
        {ctrl.map((p, i) => (
          <circle
            key={i}
            cx={left + (b.cx + p.x) * zoom}
            cy={top + (b.cy + p.y) * zoom}
            r={i === 0 ? 6 : 5}
            fill={i === 0 ? '#10b981' : i === ctrl.length - 1 ? '#ef4444' : '#fff'}
            stroke="#3b82f6"
            strokeWidth={2}
            style={{ pointerEvents: pathPts || i === 0 ? 'none' : 'auto', cursor: 'move' }}
            onPointerDown={(e) => {
              if (!pathAnim?.path) return;
              e.stopPropagation();
              const p0 = { ...p };
              const s0 = useEditor.getState();
              s0.beginGesture();
              dragPointer(e, (dx, dy) => {
                const z = useEditor.getState().zoom;
                const points = pathAnim.path!.points.map((q, j) => (j === i ? { x: p0.x + dx / z, y: p0.y + dy / z } : q));
                useEditor.getState().updateAnimation(pathAnim.id, { path: { ...pathAnim.path!, points } }, 'path');
              }, () => useEditor.getState().endGesture());
            }}
          />
        ))}
      </svg>
    );
  })();

  return (
    <div
      className={`stage tool-${tool}`}
      tabIndex={-1}
      onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; }}
      onDrop={onDrop}
      onContextMenu={(e) => {
        e.preventDefault();
        if (readOnly) return;
        const id = pickTarget(e.target);
        if (id && !useEditor.getState().selection.includes(id)) useEditor.getState().select([id]);
        setCtxMenu({ x: e.clientX, y: e.clientY });
      }}
    >
      <div className="stage-scroll" ref={scrollRef} style={{ overflow: 'auto' }} onPointerDown={(e) => { if (e.target === e.currentTarget || e.target === scrollRef.current?.firstChild) onPointerDown(e); }}>
        <div style={{ position: 'relative', width: cw, height: ch }}>
          <div className="page-shadow" style={{ left, top, width: pw, height: ph }} />
          {bgSelected && !playing && (
            <div className="bg-sel" style={{ left: left - 2, top: top - 2, width: pw + 4, height: ph + 4 }}><span>Background</span></div>
          )}
          <div
            ref={pageRef}
            style={{ position: 'absolute', left, top, width: design.width, height: design.height, transform: `scale(${zoom})`, transformOrigin: '0 0' }}
            onPointerDown={onPointerDown}
            onDoubleClick={onDoubleClick}
            onPointerMove={(e) => {
              if (e.buttons || tool !== 'select') return;
              const id = pickTarget(e.target);
              if (id !== useEditor.getState().hoverId) useEditor.setState({ hoverId: id });
            }}
            onPointerLeave={() => useEditor.setState({ hoverId: null })}
          >
            {showTransition ? (
              <TransitionView
                design={design}
                from={prevPage!}
                to={page}
                fromTime={prevPage!.duration}
                toTime={playhead}
                progress={playhead / page.transition.duration}
                transition={page.transition}
                toProps={{ schedule: schedule ?? undefined, playing: playing && !heldStop }}
              />
            ) : (
              <PageView
                design={design}
                page={previewPage}
                time={time}
                animate={animate}
                schedule={schedule}
                ghost={!playing}
                renderOverride={renderOverride}
                liveEmbeds
                activeEmbed={embedActive}
                playing={playing && !heldStop}
                mediaTime={playing && !heldStop ? undefined : time}
              />
            )}
            {design.settings.grid && (
              <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none', backgroundImage: `linear-gradient(to right, rgba(124,58,237,.14) 1px, transparent 1px), linear-gradient(to bottom, rgba(124,58,237,.14) 1px, transparent 1px)`, backgroundSize: `${design.settings.gridSize}px ${design.settings.gridSize}px` }} />
            )}
          </div>

          {/* ───── overlay ───── */}
          <div className="overlay">
            {hoverBox && !playing && <div className="sel-box hover" style={boxStyle(hoverBox)} />}
            {presence.filter((p) => p.clientId !== clientId && p.pageId === page.id).flatMap((p) =>
              p.selection.map((id) => {
                const b = absBox(gpage, id);
                if (!b) return null;
                return (
                  <div key={p.clientId + id} className="sel-box" style={{ ...boxStyle(b), borderColor: p.color, borderWidth: 2 }}>
                    <span style={{ position: 'absolute', top: -20, left: -2, background: p.color, color: '#fff', fontSize: 10, fontWeight: 700, padding: '2px 6px', borderRadius: 4, whiteSpace: 'nowrap' }}>{p.name}</span>
                  </div>
                );
              }),
            )}
            {selBoxes.map((s) => (
              <div key={s.id} className={`sel-box ${selBoxes.length > 1 ? 'multi-child' : ''} ${s.el.locked ? 'locked' : ''}`} style={boxStyle(s.b)} />
            ))}
            {enteredGroup && (() => {
              const gb = absBox(gpage, enteredGroup);
              return gb ? <div className="sel-box multi-child" style={{ ...boxStyle(gb), borderColor: '#94a3b8' }} /> : null;
            })()}
            {cropId && single && single.el.type === 'image' && (() => {
              const el = single.el as ImageElement;
              const s = Math.max(el.width / el.naturalWidth, el.height / el.naturalHeight) * el.crop.zoom;
              const dw = el.naturalWidth * s;
              const dh = el.naturalHeight * s;
              const ox = -(dw - el.width) * el.crop.x;
              const oy = -(dh - el.height) * el.crop.y;
              return (
                <div style={{ ...boxStyle(single.b), overflow: 'visible', position: 'absolute' }}>
                  <img src={el.src} alt="" style={{ position: 'absolute', left: ox * zoom, top: oy * zoom, width: dw * zoom, height: dh * zoom, opacity: 0.35, pointerEvents: 'none', outline: '1px dashed #fff' }} />
                </div>
              );
            })()}
            {single && showHandles && handlesFor(single.b, single.el)}
            {single && showHandles && single.el.type !== 'line' && rotHandle(single.b)}
            {single && single.el.type === 'embed' && !playing && (
              <div className={`embed-hint ${embedActive === single.el.id ? 'on' : ''}`} style={S(single.b.cx, single.b.cy + single.b.h / 2)}>
                {embedActive === single.el.id ? 'Using the embed · Esc or click outside to stop' : 'Double-click to scroll, pan or play it'}
              </div>
            )}
            {mr && showHandles && (
              <>
                <div className="sel-box" style={{ ...S(mr.x, mr.y), width: mr.w * zoom, height: mr.h * zoom }} />
                {handlesFor({ cx: mr.x + mr.w / 2, cy: mr.y + mr.h / 2, w: mr.w, h: mr.h, rot: 0 }, null)}
                {rotHandle({ cx: mr.x + mr.w / 2, cy: mr.y + mr.h / 2, w: mr.w, h: mr.h, rot: 0 })}
              </>
            )}
            {guides.x.map((x, i) => <div key={'gx' + i} className="guide v" style={{ left: left + x * zoom }} />)}
            {guides.y.map((y, i) => <div key={'gy' + i} className="guide h" style={{ top: top + y * zoom }} />)}
            {marquee && <div className="marquee" style={{ ...S(marquee.x, marquee.y), width: marquee.w * zoom, height: marquee.h * zoom }} />}
            {badge && <div className="size-badge" style={{ ...S(badge.x, badge.y), marginTop: 30 }}>{badge.text}</div>}
            {drawPts && (
              <svg style={{ position: 'absolute', left: 0, top: 0, width: cw, height: ch, overflow: 'visible' }}>
                <polyline points={drawPts.map((p) => `${left + p.x * zoom},${top + p.y * zoom}`).join(' ')} fill="none" stroke={draw.color} strokeWidth={(draw.mode === 'highlighter' ? draw.width * 3 : draw.width) * zoom} strokeLinecap="round" strokeLinejoin="round" opacity={draw.mode === 'highlighter' ? 0.45 : 1} />
              </svg>
            )}
            {motionOverlay}
            {barAnchor && !playing && !readOnly && tool === 'select' && !editingTextId && !marquee && !badge && (
              <div className="float-bar" style={{ ...S(barAnchor.x + barAnchor.w / 2, barAnchor.y), marginTop: -12 }}>
                {cropId ? (
                  <>
                    <span className="small muted" style={{ padding: '0 6px', alignSelf: 'center' }}>Drag to reposition</span>
                    <input type="range" min={1} max={4} step={0.01} value={(single?.el as ImageElement)?.crop?.zoom ?? 1} onChange={(e) => st.updateEl(cropId, (d) => { if (d.type === 'image' || d.type === 'video') d.crop.zoom = Number(e.target.value); }, 'cropzoom')} style={{ width: 110, accentColor: 'var(--accent)' }} title="Zoom" />
                    <button className="ibtn sm" title="Done" onClick={() => st.set({ cropId: null })}><Check size={15} /></button>
                  </>
                ) : (
                  <>
                    <button className="ibtn sm" title="Animate" onClick={() => st.set({ rightTab: 'animate' })}><Sparkles size={15} /></button>
                    <button className="ibtn sm" title="Duplicate (Ctrl+D)" onClick={() => st.duplicateSelection()}><Copy size={15} /></button>
                    <button className="ibtn sm" title={anyLocked ? 'Unlock' : 'Lock'} onClick={() => st.updateEls(st.selection, (d) => { d.locked = !anyLocked; })}>{anyLocked ? <Unlock size={15} /> : <Lock size={15} />}</button>
                    <button className="ibtn sm" title="Delete" onClick={() => st.deleteSelection()}><Trash2 size={15} /></button>
                    <button className="ibtn sm" title="More" onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setCtxMenu({ x: r.left, y: r.bottom + 4 }); }}><MoreHorizontal size={15} /></button>
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="stage-tools">
        <button className={`ibtn ${tool === 'select' ? 'active' : ''}`} title="Select (V)" onClick={() => st.set({ tool: 'select' })}><MousePointer2 size={16} /></button>
        <button className={`ibtn ${tool === 'hand' ? 'active' : ''}`} title="Pan (H or hold Space)" onClick={() => st.set({ tool: 'hand' })}><Hand size={16} /></button>
        <button className={`ibtn ${tool === 'draw' ? 'active' : ''}`} title="Draw (P)" onClick={() => st.set({ tool: tool === 'draw' ? 'select' : 'draw', leftTab: 'draw' })}><Pencil size={16} /></button>
        {!readOnly && <><span className="tools-sep" /><TestButton /></>}
        {tool === 'motionPath' && (
          <>
            <span className="small" style={{ alignSelf: 'center', padding: '0 6px', fontWeight: 600 }}>Click to add points · Enter to finish</span>
            <button className="ibtn" title="Finish path" onClick={() => finishPath(true)}><Check size={16} /></button>
            <button className="ibtn" title="Cancel" onClick={() => finishPath(false)}><X size={16} /></button>
          </>
        )}
      </div>
      {heldStop && playing && (
        <button className="hold-banner" onClick={() => useEditor.setState({ heldStop: null })} title="Continue playback">
          <Pause size={14} style={{ flex: 'none' }} />
          <span>{heldLabel ? <b>{heldLabel} · </b> : null}Paused — press any key or click to continue</span>
        </button>
      )}
      <div className="zoom-bar">
        <button className="ibtn sm" title="Zoom out" onClick={() => st.set({ zoom: Math.max(0.02, zoom / 1.25) })}><ZoomOut size={15} /></button>
        <span title="Fit to screen" onClick={() => st.set({ zoom: fitZoom })}>{Math.round(zoom * 100)}%</span>
        <button className="ibtn sm" title="Zoom in" onClick={() => st.set({ zoom: Math.min(8, zoom * 1.25) })}><ZoomIn size={15} /></button>
      </div>
      {ctxMenu && (
        <Popover anchor={{ x: ctxMenu.x, y: ctxMenu.y }} onClose={() => setCtxMenu(null)} placement="bottom">
          <Menu items={contextMenuItems()} onClose={() => setCtxMenu(null)} />
        </Popover>
      )}
    </div>
  );
}

function ShapeBackdrop({ el }: { el: DesignElement }) {
  // The shape itself while its text is being edited.
  return el.type === 'shape' ? <ShapeContent el={{ ...el, text: null }} /> : null;
}

function defaultShapeText() {
  return {
    fontFamily: 'Inter', fontSize: 40, fontWeight: 600, italic: false, underline: false, strike: false, color: '#ffffff',
    align: 'center' as const, vAlign: 'middle' as const, lineHeight: 1.25, letterSpacing: 0, transform: 'none' as const,
  };
}

