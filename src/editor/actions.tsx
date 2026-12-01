import { useEffect } from 'react';
import {
  ArrowDown, ArrowUp, ChevronsDown, ChevronsUp, ClipboardPaste, Copy, Eye, EyeOff, Group, Image as ImageIcon, Lock,
  Paintbrush, Scissors, Sparkles, Trash2, Ungroup, Unlock, Wand2, FlipHorizontal, FlipVertical,
} from 'lucide-react';
import { useEditor } from '../store/editor';
import type { Animation, DesignElement } from '../lib/types';
import { cloneElement } from '../lib/defaults';
import { findElement, walkElements } from '../lib/animation/engine';
import { uid, modKey } from '../lib/util';
import type { MenuItem } from '../ui/ui';
import { toast } from '../ui/ui';
import { dropFiles } from './insert';
import { refitLine } from '../lib/linePath';

// ─────────── clipboard ───────────
interface ClipData {
  marker: 'presentationer/elements';
  elements: DesignElement[];
  animations: Animation[];
}
let memClip: ClipData | null = null;

export function copySelection(cut = false) {
  const st = useEditor.getState();
  const page = st.page();
  const els = st.selection.map((id) => findElement(page.elements, id)).filter(Boolean) as DesignElement[];
  if (!els.length) return;
  const ids = new Set<string>();
  els.forEach((e) => walkElements([e], (x) => ids.add(x.id)));
  memClip = { marker: 'presentationer/elements', elements: structuredClone(els), animations: page.animations.filter((a) => ids.has(a.elementId)) };
  try {
    localStorage.setItem('pt-clipboard', JSON.stringify(memClip));
    navigator.clipboard?.writeText(JSON.stringify(memClip)).catch(() => undefined);
  } catch { /* storage full or blocked */ }
  if (cut) st.deleteSelection();
  else toast(`Copied ${els.length} element${els.length > 1 ? 's' : ''}`, 'info', 1200);
}

function readClip(): ClipData | null {
  if (memClip) return memClip;
  try {
    const raw = localStorage.getItem('pt-clipboard');
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function pasteElements(data?: ClipData | null) {
  const st = useEditor.getState();
  const clip = data ?? readClip();
  if (!clip?.elements?.length || st.readOnly) return;
  const idMap = new Map<string, string>();
  const samePage = clip.elements.every((e) => findElement(st.page().elements, e.id));
  const els = clip.elements.map((e) => {
    const c = cloneElement(e, idMap);
    delete c.morphKey;
    if (samePage) { c.x += 24; c.y += 24; }
    return c;
  });
  st.addElements(els);
  const anims = clip.animations.filter((a) => idMap.has(a.elementId)).map((a) => ({ ...a, id: uid(), elementId: idMap.get(a.elementId)! }));
  if (anims.length) st.updatePage((p) => { p.animations.push(...anims); });
  // Next paste offsets further.
  if (samePage) memClip = { ...clip, elements: els };
}

// ─────────── style copy / paste ───────────
let styleClip: Partial<DesignElement> | null = null;
export function copyStyle() {
  const st = useEditor.getState();
  const el = st.el(st.selection[0]);
  if (!el) return;
  const s: Record<string, unknown> = { opacity: el.opacity, shadow: el.shadow, filters: el.filters, blendMode: el.blendMode };
  if (el.type === 'text') s.style = el.style;
  if (el.type === 'shape') Object.assign(s, { fill: el.fill, stroke: el.stroke });
  if (el.type === 'icon') s.color = el.color;
  if (el.type === 'line') Object.assign(s, { stroke: el.stroke, startCap: el.startCap, endCap: el.endCap });
  if (el.type === 'image') Object.assign(s, { radius: el.radius, border: el.border, mask: el.mask });
  styleClip = structuredClone(s) as Partial<DesignElement>;
  toast('Style copied — select elements and paste style');
}
export function pasteStyle() {
  const st = useEditor.getState();
  if (!styleClip) return;
  const sc = styleClip as Record<string, unknown>;
  st.updateEls(st.selection, (el) => {
    const e = el as unknown as Record<string, unknown>;
    for (const k of ['opacity', 'shadow', 'filters', 'blendMode']) if (k in sc) e[k] = structuredClone(sc[k]);
    if (el.type === 'text' && sc.style) el.style = { ...el.style, ...(structuredClone(sc.style) as object), fontSize: el.style.fontSize };
    if (el.type === 'shape') {
      if (sc.fill) el.fill = structuredClone(sc.fill) as never;
      if ('stroke' in sc && (sc.stroke === null || (sc.stroke as { color?: string })?.color)) el.stroke = structuredClone(sc.stroke) as never;
    }
    if (el.type === 'icon' && sc.color) el.color = sc.color as string;
    if (el.type === 'line' && sc.stroke) el.stroke = structuredClone(sc.stroke) as never;
    if (el.type === 'image') for (const k of ['radius', 'border', 'mask']) if (k in sc) e[k] = structuredClone(sc[k]);
  });
}

// ─────────── context menu ───────────
export function contextMenuItems(): MenuItem[] {
  const st = useEditor.getState();
  const sel = st.selection;
  const els = sel.map((id) => st.el(id)).filter(Boolean) as DesignElement[];
  const has = els.length > 0;
  const locked = els.some((e) => e.locked);
  const isGroup = els.length === 1 && els[0].type === 'group';
  const img = els.length === 1 && els[0].type === 'image' ? els[0] : null;
  const m = modKey;
  const items: MenuItem[] = [
    { label: 'Copy', icon: <Copy size={15} />, hint: `${m}+C`, onClick: () => copySelection(), disabled: !has },
    { label: 'Cut', icon: <Scissors size={15} />, hint: `${m}+X`, onClick: () => copySelection(true), disabled: !has },
    { label: 'Paste', icon: <ClipboardPaste size={15} />, hint: `${m}+V`, onClick: () => pasteElements() },
    { label: 'Duplicate', icon: <Copy size={15} />, hint: `${m}+D`, onClick: () => st.duplicateSelection(), disabled: !has },
    { label: 'Delete', icon: <Trash2 size={15} />, hint: 'Del', onClick: () => st.deleteSelection(), disabled: !has || locked, danger: true },
    { sep: true },
    { label: 'Copy style', icon: <Paintbrush size={15} />, hint: `${m}+Alt+C`, onClick: copyStyle, disabled: els.length !== 1 },
    { label: 'Paste style', icon: <Paintbrush size={15} />, hint: `${m}+Alt+V`, onClick: pasteStyle, disabled: !has || !styleClip },
    { sep: true },
    { label: 'Bring forward', icon: <ArrowUp size={15} />, hint: `${m}+]`, onClick: () => st.reorder('forward'), disabled: !has },
    { label: 'Bring to front', icon: <ChevronsUp size={15} />, hint: `${m}+Shift+]`, onClick: () => st.reorder('front'), disabled: !has },
    { label: 'Send backward', icon: <ArrowDown size={15} />, hint: `${m}+[`, onClick: () => st.reorder('backward'), disabled: !has },
    { label: 'Send to back', icon: <ChevronsDown size={15} />, hint: `${m}+Shift+[`, onClick: () => st.reorder('back'), disabled: !has },
    { sep: true },
    isGroup
      ? { label: 'Ungroup', icon: <Ungroup size={15} />, hint: `${m}+Shift+G`, onClick: () => st.ungroupSelection() }
      : { label: 'Group', icon: <Group size={15} />, hint: `${m}+G`, onClick: () => st.groupSelection(), disabled: els.length < 2 },
    { label: locked ? 'Unlock' : 'Lock', icon: locked ? <Unlock size={15} /> : <Lock size={15} />, hint: `${m}+Shift+L`, onClick: () => st.updateEls(sel, (e) => { e.locked = !locked; }), disabled: !has },
    { label: 'Hide', icon: <EyeOff size={15} />, onClick: () => st.updateEls(sel, (e) => { e.hidden = true; }), disabled: !has },
    { label: 'Flip horizontal', icon: <FlipHorizontal size={15} />, onClick: () => st.updateEls(sel, (e) => { e.flipX = !e.flipX; }), disabled: !has },
    { label: 'Flip vertical', icon: <FlipVertical size={15} />, onClick: () => st.updateEls(sel, (e) => { e.flipY = !e.flipY; }), disabled: !has },
    { sep: true },
    { label: 'Animate…', icon: <Sparkles size={15} />, onClick: () => st.set({ rightTab: 'animate' }), disabled: !has },
    { label: 'Add interaction…', icon: <Wand2 size={15} />, onClick: () => st.set({ rightTab: 'interact' }), disabled: !has },
  ];
  if (img) {
    items.push({
      label: 'Set image as background', icon: <ImageIcon size={15} />, onClick: () => {
        st.updatePage((p) => { p.background = { type: 'image', src: img.src, fit: 'cover' }; });
        st.deleteSelection();
      },
    });
  }
  if (!has) items.push({ label: 'Show hidden elements', icon: <Eye size={15} />, onClick: () => st.updatePage((p) => { walkElements(p.elements as DesignElement[], (e) => { (e as DesignElement).hidden = false; }); }) });
  return items;
}

// ─────────── keyboard shortcuts ───────────
export function useShortcuts(opts: { onPresent: () => void; onSave: () => void; onShortcuts: () => void }) {
  useEffect(() => {
    const kd = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest('input, textarea, select, [contenteditable="true"], [contenteditable=""]')) return;
      const st = useEditor.getState();
      const mod = e.metaKey || e.ctrlKey;
      const k = e.key.toLowerCase();
      const ro = st.readOnly;
      // Playback waiting at a pause point: any key continues, Escape stops.
      if (st.playing && st.heldStop && !mod && !e.altKey && !['Shift', 'Control', 'Alt', 'Meta', 'CapsLock', 'Tab'].includes(e.key)) {
        e.preventDefault();
        if (e.key === 'Escape') st.set({ playing: false, heldStop: null });
        else if (!e.repeat) st.set({ heldStop: null });
        return;
      }
      if (mod && k === 'z') { e.preventDefault(); if (e.shiftKey) st.redo(); else st.undo(); return; }
      if (mod && k === 'y') { e.preventDefault(); st.redo(); return; }
      if (mod && k === 's') { e.preventDefault(); opts.onSave(); return; }
      if (st.testMode) return; // the test canvas handles its own keys
      if (k === 'f5' || (mod && k === 'enter')) { e.preventDefault(); opts.onPresent(); return; }
      if (e.key === '?' ) { opts.onShortcuts(); return; }
      if (mod && (k === '=' || k === '+')) { e.preventDefault(); st.set({ zoom: Math.min(8, st.zoom * 1.25) }); return; }
      if (mod && k === '-') { e.preventDefault(); st.set({ zoom: Math.max(0.02, st.zoom / 1.25) }); return; }
      if (mod && k === '0') { e.preventDefault(); st.set({ zoom: st.fitZoom }); return; }
      if (mod && k === '1') { e.preventDefault(); st.set({ zoom: 1 }); return; }
      if (e.key === 'Escape') {
        if (st.embedActive) { st.set({ embedActive: null }); return; }
        if (st.bgSelected) { st.set({ bgSelected: false }); return; }
        if (st.tool !== 'select') st.set({ tool: 'select' });
        else if (st.cropId) st.set({ cropId: null });
        else if (st.enteredGroup) st.set({ enteredGroup: null, selection: [st.enteredGroup] });
        else st.select([]);
        return;
      }
      if (ro) return;
      if (mod && k === 'a') { e.preventDefault(); st.select(st.page().elements.filter((x) => !x.hidden).map((x) => x.id)); return; }
      if (mod && e.altKey && k === 'c') { e.preventDefault(); copyStyle(); return; }
      if (mod && e.altKey && k === 'v') { e.preventDefault(); pasteStyle(); return; }
      if (mod && k === 'c') { copySelection(); return; }
      if (mod && k === 'x') { copySelection(true); return; }
      if (mod && k === 'd') { e.preventDefault(); st.duplicateSelection(); return; }
      if (mod && k === 'g') { e.preventDefault(); if (e.shiftKey) st.ungroupSelection(); else st.groupSelection(); return; }
      if (mod && e.shiftKey && k === 'l') { e.preventDefault(); const lock = !st.selection.some((id) => st.el(id)?.locked); st.updateEls(st.selection, (x) => { x.locked = lock; }); return; }
      if (mod && e.key === ']') { e.preventDefault(); st.reorder(e.shiftKey ? 'front' : 'forward'); return; }
      if (mod && e.key === '[') { e.preventDefault(); st.reorder(e.shiftKey ? 'back' : 'backward'); return; }
      if ((e.key === 'Delete' || e.key === 'Backspace') && st.bgSelected && !st.selection.length) {
        e.preventDefault();
        const bg = st.page().background;
        if (bg.type === 'solid' && bg.color.toLowerCase() === '#ffffff') return;
        st.updatePage((p) => { p.background = { type: 'solid', color: '#ffffff' }; });
        toast('Background cleared — Ctrl+Z to undo', 'info', 2000);
        return;
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && st.linePoint && st.selection.length === 1 && st.selection[0] === st.linePoint.id) {
        // Remove the selected point of a line (a line keeps at least two).
        const el = st.el(st.linePoint.id);
        if (el?.type === 'line' && el.points && el.points.length > 2) {
          e.preventDefault();
          const i = st.linePoint.index;
          st.updateEl(el.id, (d) => { if (d.type === 'line' && d.points) { d.points.splice(i, 1); refitLine(d); } });
          st.set({ linePoint: null });
          return;
        }
      }
      if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); st.deleteSelection(); return; }
      if (e.key.startsWith('Arrow') && st.selection.length) {
        e.preventDefault();
        const step = e.shiftKey ? 10 : 1;
        const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
        const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
        for (const id of st.selection) {
          const el = st.el(id);
          if (el && !el.locked) st.setGeometry(id, { x: el.x + dx, y: el.y + dy }, 'nudge');
        }
        return;
      }
      if (e.key === 'Enter' && st.selection.length === 1) {
        const el = st.el(st.selection[0]);
        if (el?.type === 'text' || (el?.type === 'shape' && el.text)) { e.preventDefault(); st.set({ editingTextId: el.id }); }
        if (el?.type === 'group') { e.preventDefault(); st.set({ enteredGroup: el.id, selection: el.children[0] ? [el.children[0].id] : [] }); }
        return;
      }
      if (mod || e.altKey) return;
      if (k === 't') { e.preventDefault(); import('./insert').then((m) => m.insertAsset({ kind: 'text', text: 'Your text here', style: { fontSize: 64 } })); }
      if (k === 'r') import('./insert').then((m) => m.insertAsset({ kind: 'shape', shape: 'rect' }));
      if (k === 'o') import('./insert').then((m) => m.insertAsset({ kind: 'shape', shape: 'ellipse' }));
      if (k === 'l') import('./insert').then((m) => m.insertAsset({ kind: 'line' }));
      if (k === 'v') st.set({ tool: 'select' });
      if (k === 'h') st.set({ tool: 'hand' });
      if (k === 'p') st.set({ tool: st.tool === 'draw' ? 'select' : 'draw', leftTab: 'draw' });
      if (k === 'k') st.set({ playing: !st.playing, heldStop: null, timelineOpen: true });
      if (k === 'a') {
        st.set({ animPreview: !st.animPreview });
        toast(st.animPreview ? 'Animations hidden while editing (Play still plays them)' : 'Animations shown while editing', 'info', 1600);
      }
      if (k === 'i') { import('./TestStage').then((m) => m.startTesting()); return; }
      if (k === 'm' && st.timelineOpen) { st.addStop(); toast('Pause added at the playhead', 'info', 1200); }
      if (k === 'n') st.addPage(st.pageId);
    };
    const paste = (e: ClipboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest?.('input, textarea, [contenteditable="true"], [contenteditable=""]')) return;
      const st = useEditor.getState();
      if (st.readOnly) return;
      const files = [...(e.clipboardData?.files ?? [])];
      if (files.length) {
        e.preventDefault();
        dropFiles(files);
        return;
      }
      const text = e.clipboardData?.getData('text/plain') ?? '';
      if (text.startsWith('{"marker":"presentationer/elements"')) {
        e.preventDefault();
        try { pasteElements(JSON.parse(text)); } catch { pasteElements(); }
        return;
      }
      if (text.trim()) {
        e.preventDefault();
        if (/^https?:\/\/\S+\.(png|jpe?g|gif|webp|svg)(\?\S*)?$/i.test(text.trim())) {
          import('./insert').then((m) => m.insertAsset({ kind: 'photo', url: text.trim(), width: 1200, height: 800 }));
        } else if (/^(https?:\/\/\S+|<iframe[\s\S]+src=)/i.test(text.trim()) && !/\s/.test(text.trim().replace(/<iframe[\s\S]*$/i, ''))) {
          // A pasted link (or <iframe> code) becomes an embed: website, Google Maps, YouTube…
          import('./embedInsert').then((m) => m.insertEmbed(text.trim()));
        } else {
          import('./insert').then((m) => m.insertAsset({ kind: 'text', text: text.slice(0, 5000), style: { fontSize: 40 }, width: 900 }));
        }
        return;
      }
      if (readClip()) pasteElements();
    };
    window.addEventListener('keydown', kd);
    window.addEventListener('paste', paste);
    return () => {
      window.removeEventListener('keydown', kd);
      window.removeEventListener('paste', paste);
    };
  }, [opts]);
}

export const SHORTCUTS: [string, string][] = [
  [`${modKey}+Z / ${modKey}+Shift+Z`, 'Undo / redo'],
  [`${modKey}+C / X / V`, 'Copy / cut / paste'],
  [`${modKey}+D`, 'Duplicate'],
  [`${modKey}+G / ${modKey}+Shift+G`, 'Group / ungroup'],
  [`${modKey}+] / [`, 'Bring forward / send backward'],
  [`${modKey}+Shift+L`, 'Lock / unlock'],
  [`${modKey}+Alt+C / V`, 'Copy / paste style'],
  ['Arrows (+Shift)', 'Nudge 1px (10px)'],
  ['Alt + drag', 'Duplicate while dragging'],
  ['Shift + drag', 'Constrain / multi-select'],
  ['Double-click', 'Edit text, crop image, enter group'],
  ['T / R / O / L', 'Add text / rectangle / circle / line'],
  ['P', 'Draw tool'],
  ['V / H / Space', 'Select / pan'],
  ['K', 'Play / pause timeline'],
  ['Any key (while paused at a pause point)', 'Continue playback'],
  ['M', 'Add a pause at the playhead'],
  ['A', 'Show / hide animations while editing'],
  ['I', 'Test buttons and interactions on the canvas (Esc to stop)'],
  ['N', 'New page'],
  [`${modKey}+Enter or F5`, 'Present'],
  [`${modKey}+ + / - / 0 / 1`, 'Zoom in / out / fit / 100%'],
  [`${modKey}+S`, 'Save now'],
  ['?', 'Show shortcuts'],
];
