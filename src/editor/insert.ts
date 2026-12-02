import { useEditor } from '../store/editor';
import { Uploads } from '../api';
import type { DesignElement, Fill, ShapeKind, ShapeElement, TextStyle, ChartElement, LineCap } from '../lib/types';
import { chartEl, iconEl, imageEl, lineEl, qrEl, shapeEl, tableEl, textEl, videoEl } from '../lib/defaults';
import { loadImageSize, loadVideoSize, uid } from '../lib/util';
import { toast } from '../ui/ui';
import { isDark } from '../lib/color';
import { loadCustomFont } from '../lib/fonts';

export type Asset =
  | { kind: 'shape'; shape: ShapeKind; params?: ShapeElement['params']; ratio?: number; fill?: Fill }
  | { kind: 'text'; text: string; style: Partial<TextStyle>; width?: number }
  | { kind: 'textCombo'; items: { text: string; style: Partial<TextStyle>; dy: number }[] }
  | { kind: 'icon'; body: string; width: number; height: number; palette: boolean; source?: string }
  | { kind: 'photo'; url: string; width: number; height: number; credit?: string; thumb?: string }
  | { kind: 'video'; url: string; width: number; height: number }
  | { kind: 'line'; startCap?: LineCap; endCap?: LineCap; style?: 'solid' | 'dashed' | 'dotted'; curve?: number }
  | { kind: 'chart'; chartType: ChartElement['chartType'] }
  | { kind: 'table'; rows: number; cols: number }
  | { kind: 'qr' }
  | { kind: 'background'; fill: Fill }
  | { kind: 'elements'; elements: DesignElement[] };

/** Representative colour of the current page background. */
function autoBg() {
  const bg = useEditor.getState().page().background;
  if (bg.type === 'solid') return bg.color;
  if (bg.type === 'linear' || bg.type === 'radial' || bg.type === 'conic') return bg.stops[Math.floor(bg.stops.length / 2)]?.color ?? '#ffffff';
  return '#ffffff';
}
/** Text colour that is readable on the current page. */
export function autoTextColor() {
  return isDark(autoBg()) ? '#ffffff' : '#111827';
}

function center(w: number, h: number, at?: { x: number; y: number }) {
  const d = useEditor.getState().design;
  const cx = at?.x ?? d.width / 2;
  const cy = at?.y ?? d.height / 2;
  return { x: Math.round(cx - w / 2), y: Math.round(cy - h / 2) };
}

/** Starts dragging an asset from a panel (HTML5 drag & drop). */
export function dragAsset(e: React.DragEvent, a: Asset) {
  e.dataTransfer.setData('application/x-pt-asset', JSON.stringify(a));
  e.dataTransfer.effectAllowed = 'copy';
}

export function insertAsset(a: Asset, opts: { at?: { x: number; y: number }; dropTargetId?: string | null } = {}) {
  const st = useEditor.getState();
  if (st.readOnly) return;
  const d = st.design;
  const base = Math.min(d.width, d.height);
  const at = opts.at;
  const target = opts.dropTargetId ? st.el(opts.dropTargetId) : null;

  switch (a.kind) {
    case 'shape': {
      const ratio = a.ratio ?? 1;
      const h = base * 0.32;
      const w = h * ratio;
      const p = center(w, h, at);
      st.addElements([shapeEl(a.shape, p.x, p.y, w, h, a.fill ?? { type: 'solid', color: '#7c3aed' }, { params: { ...(a.params ?? {}) } })]);
      return;
    }
    case 'text': {
      const scale = base / 1080;
      const style = { color: autoTextColor(), ...a.style, fontSize: Math.round((a.style.fontSize ?? 48) * scale) };
      const w = Math.min(d.width * 0.8, (a.width ?? Math.max(300, a.text.length * (style.fontSize ?? 48) * 0.55)) * (a.width ? scale : 1));
      const el = textEl(a.text, 0, 0, w, style);
      const p = center(w, el.height, at);
      el.x = p.x;
      el.y = p.y;
      st.addElements([el]);
      if (!at) st.set({ editingTextId: el.id });
      return;
    }
    case 'textCombo': {
      const scale = base / 1080;
      const els = a.items.map((it) => {
        const style = { ...it.style, fontSize: Math.round((it.style.fontSize ?? 48) * scale) };
        if (isDark(autoBg()) && (!it.style.color || ['#111827', '#1f2937', '#111', '#000000'].includes(String(it.style.color)))) style.color = '#ffffff';
        return { el: textEl(it.text, 0, 0, d.width * 0.6, { align: 'center', ...style }), dy: it.dy * scale };
      });
      const total = els.reduce((acc, e) => Math.max(acc, e.dy + e.el.height), 0);
      const p = center(d.width * 0.6, total, at);
      els.forEach((e) => { e.el.x = p.x; e.el.y = p.y + e.dy; });
      st.addElements(els.map((e) => e.el));
      if (els.length > 1) st.groupSelection();
      return;
    }
    case 'icon': {
      if (target && target.type === 'icon') {
        st.updateEl(target.id, (el) => {
          if (el.type !== 'icon') return;
          el.body = a.body; el.vbWidth = a.width; el.vbHeight = a.height; el.multicolor = a.palette;
        });
        return;
      }
      const size = base * 0.25;
      const el = iconEl(a.body, a.width, a.height, 0, 0, size, autoTextColor() === '#ffffff' ? '#ffffff' : '#1f2937', a.palette, a.source);
      const p = center(el.width, el.height, at);
      el.x = p.x;
      el.y = p.y;
      st.addElements([el]);
      return;
    }
    case 'photo': {
      if (target && (target.type === 'image' || target.type === 'video') && !target.locked) {
        st.updateEl(target.id, (el) => {
          if (el.type !== 'image') return;
          el.src = a.url; el.naturalWidth = a.width; el.naturalHeight = a.height; el.crop = { zoom: 1, x: 0.5, y: 0.5 }; el.credit = a.credit;
        });
        persistRemote(target.id, a.url);
        return;
      }
      if (target && target.type === 'shape' && !target.locked) {
        st.updateEl(target.id, (el) => { if (el.type === 'shape') el.fill = { type: 'image', src: a.url, fit: 'cover' }; });
        return;
      }
      const ratio = a.width / a.height || 1.5;
      let w = d.width * 0.5;
      let h = w / ratio;
      if (h > d.height * 0.7) { h = d.height * 0.7; w = h * ratio; }
      const p = center(w, h, at);
      const el = imageEl(a.url, p.x, p.y, w, h, a.width, a.height);
      el.credit = a.credit;
      st.addElements([el]);
      persistRemote(el.id, a.url);
      return;
    }
    case 'video': {
      const ratio = a.width / a.height || 16 / 9;
      let w = d.width * 0.6;
      let h = w / ratio;
      if (h > d.height * 0.7) { h = d.height * 0.7; w = h * ratio; }
      const p = center(w, h, at);
      st.addElements([videoEl(a.url, p.x, p.y, w, h, a.width, a.height)]);
      return;
    }
    case 'line': {
      const len = d.width * 0.3;
      const p = center(len, 24, at);
      st.addElements([lineEl(p.x, p.y, len, {
        startCap: a.startCap ?? 'none', endCap: a.endCap ?? 'none', curve: a.curve ?? 0,
        stroke: { color: '#1f2937', width: Math.max(3, Math.round(base / 180)), style: a.style ?? 'solid' },
      })]);
      return;
    }
    case 'chart': {
      const w = d.width * 0.5;
      const h = a.chartType === 'progress' ? w * 0.6 : w * 0.62;
      const p = center(w, h, at);
      const el = chartEl(a.chartType, p.x, p.y, a.chartType === 'progress' ? h : w, h);
      el.options.fontSize = Math.max(12, Math.round(base / 50));
      st.addElements([el]);
      return;
    }
    case 'table': {
      const w = d.width * 0.6;
      const h = Math.min(d.height * 0.6, a.rows * base * 0.075);
      const p = center(w, h, at);
      const el = tableEl(a.rows, a.cols, p.x, p.y, w, h);
      el.style.fontSize = Math.max(12, Math.round(base / 45));
      st.addElements([el]);
      return;
    }
    case 'qr': {
      const s = base * 0.3;
      const p = center(s, s, at);
      st.addElements([qrEl('https://example.com', p.x, p.y, s)]);
      return;
    }
    case 'background':
      st.updatePage((pg) => { pg.background = a.fill; });
      return;
    case 'elements': {
      const els = a.elements.map((e) => ({ ...structuredClone(e), id: uid() }));
      st.addElements(els);
      return;
    }
  }
}

/** Copies a remote image into the user's uploads so the design keeps working and exports cleanly. */
export async function persistRemote(elId: string, url: string) {
  if (!/^https?:/.test(url)) return;
  const st = useEditor.getState();
  try {
    const { upload } = await Uploads.importUrl(url, st.designId ?? undefined);
    useEditor.getState().commit((d) => {
      for (const p of d.pages) {
        const walk = (els: DesignElement[]) => {
          for (const el of els) {
            if (el.id === elId && el.type === 'image' && el.src === url) el.src = upload.url;
            if (el.type === 'group') walk(el.children);
          }
        };
        walk(p.elements as DesignElement[]);
      }
    }, { history: false });
  } catch {
    // Server could not fetch it (offline / blocked): keep using the original URL.
  }
}

export async function uploadFile(file: File) {
  const st = useEditor.getState();
  const isFont = /\.(ttf|otf|woff2?)$/i.test(file.name) || file.type.startsWith('font/');
  let size: { width: number; height: number } | undefined;
  if (file.type.startsWith('image/')) {
    const url = URL.createObjectURL(file);
    size = await loadImageSize(url);
    URL.revokeObjectURL(url);
  } else if (file.type.startsWith('video/')) {
    const url = URL.createObjectURL(file);
    const v = await loadVideoSize(url);
    size = { width: v.width, height: v.height };
    URL.revokeObjectURL(url);
  }
  const { upload } = await Uploads.upload(file, file.name, st.designId ?? undefined, size);
  if (isFont || upload.kind === 'font') {
    const family = file.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ');
    loadCustomFont({ family, url: upload.url });
    st.commit((d) => {
      if (!d.fonts.some((f) => f.family === family)) d.fonts.push({ family, url: upload.url });
    });
    toast(`Font “${family}” added — find it in the font list`);
  }
  return { ...upload, width: upload.width ?? size?.width ?? 800, height: upload.height ?? size?.height ?? 600 };
}

export async function dropFiles(files: File[], at?: { x: number; y: number }) {
  for (const f of files) {
    try {
      toast(`Uploading ${f.name}…`);
      const u = await uploadFile(f);
      if (u.kind === 'image') insertAsset({ kind: 'photo', url: u.url, width: u.width, height: u.height }, { at });
      else if (u.kind === 'video') insertAsset({ kind: 'video', url: u.url, width: u.width, height: u.height }, { at });
    } catch (e) {
      toast((e as Error).message || 'Upload failed', 'error');
    }
  }
}
