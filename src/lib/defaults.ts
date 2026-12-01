import type {
  Design, Page, TextElement, ShapeElement, ImageElement, IconElement, LineElement, ChartElement, TableElement,
  QRElement, VideoElement, DesignElement, TextStyle, Transition, ShapeKind, Animation, PathElement, GroupElement, Fill,
} from './types';
import { uid, textToHtml } from './util';

export const DEFAULT_TRANSITION: Transition = { type: 'none', duration: 700, easing: 'easeInOutQuart', direction: 'left' };

export const DEFAULT_TEXT_STYLE: TextStyle = {
  fontFamily: 'Inter',
  fontSize: 48,
  fontWeight: 400,
  italic: false,
  underline: false,
  strike: false,
  color: '#111827',
  align: 'left',
  vAlign: 'top',
  lineHeight: 1.3,
  letterSpacing: 0,
  transform: 'none',
  gradient: null,
  strokeColor: '#000000',
  strokeWidth: 0,
  textShadow: null,
  background: null,
  curve: 0,
  list: 'none',
};

export function newPage(partial: Partial<Page> = {}): Page {
  return {
    id: uid(),
    background: { type: 'solid', color: '#ffffff' },
    elements: [],
    animations: [],
    duration: 5000,
    transition: { ...DEFAULT_TRANSITION },
    notes: '',
    ...partial,
  };
}

export function newDesign(width: number, height: number, pages?: Page[]): Design {
  return {
    v: 1,
    width,
    height,
    pages: pages ?? [newPage()],
    fonts: [],
    palette: [],
    settings: { snap: true, grid: false, gridSize: 40, loop: true, autoplay: false, showControls: true },
  };
}

const base = (x: number, y: number, width: number, height: number) => ({
  id: uid(),
  x,
  y,
  width,
  height,
  rotation: 0,
  opacity: 1,
});

export function textEl(text: string, x: number, y: number, width: number, style: Partial<TextStyle> = {}, height?: number): TextElement {
  const st = { ...DEFAULT_TEXT_STYLE, ...style };
  const lines = text.split('\n').length;
  return {
    ...base(x, y, width, height ?? Math.ceil(st.fontSize * st.lineHeight * lines)),
    type: 'text',
    html: textToHtml(text),
    style: st,
    autoHeight: true,
  };
}

export function shapeEl(shape: ShapeKind, x: number, y: number, w: number, h: number, fill: Fill, extra: Partial<ShapeElement> = {}): ShapeElement {
  return {
    ...base(x, y, w, h),
    type: 'shape',
    shape,
    fill,
    stroke: null,
    params: {},
    text: null,
    ...extra,
  };
}

export function imageEl(src: string, x: number, y: number, w: number, h: number, naturalWidth = w, naturalHeight = h): ImageElement {
  return {
    ...base(x, y, w, h),
    type: 'image',
    src,
    naturalWidth,
    naturalHeight,
    crop: { zoom: 1, x: 0.5, y: 0.5 },
    mask: 'none',
    radius: 0,
    border: null,
  };
}

export function videoEl(src: string, x: number, y: number, w: number, h: number, nw = w, nh = h): VideoElement {
  return {
    ...base(x, y, w, h),
    type: 'video',
    src,
    naturalWidth: nw,
    naturalHeight: nh,
    crop: { zoom: 1, x: 0.5, y: 0.5 },
    mask: 'none',
    radius: 0,
    loop: true,
    muted: true,
    autoplay: true,
    volume: 1,
    trimStart: 0,
    trimEnd: null,
  };
}

export function iconEl(body: string, vbWidth: number, vbHeight: number, x: number, y: number, size: number, color = '#111827', multicolor = false, source?: string): IconElement {
  const ratio = vbWidth / vbHeight;
  return {
    ...base(x, y, ratio >= 1 ? size : size * ratio, ratio >= 1 ? size / ratio : size),
    type: 'icon',
    body,
    vbWidth,
    vbHeight,
    color,
    multicolor,
    source,
  };
}

export function lineEl(x: number, y: number, length: number, extra: Partial<LineElement> = {}): LineElement {
  return {
    ...base(x, y, length, 24),
    type: 'line',
    stroke: { color: '#111827', width: 6, style: 'solid' },
    startCap: 'none',
    endCap: 'none',
    curve: 0,
    lineCap: 'round',
    ...extra,
  };
}

export function pathEl(d: string, vbWidth: number, vbHeight: number, x: number, y: number, w: number, h: number, extra: Partial<PathElement> = {}): PathElement {
  return {
    ...base(x, y, w, h),
    type: 'path',
    d,
    vbWidth,
    vbHeight,
    fill: { type: 'none' },
    stroke: { color: '#111827', width: 6, style: 'solid' },
    lineCap: 'round',
    ...extra,
  };
}

export function chartEl(chartType: ChartElement['chartType'], x: number, y: number, w: number, h: number): ChartElement {
  const pie = chartType === 'pie' || chartType === 'donut';
  return {
    ...base(x, y, w, h),
    type: 'chart',
    chartType,
    labels: pie ? ['Design', 'Video', 'Social', 'Print'] : ['Q1', 'Q2', 'Q3', 'Q4'],
    series: pie
      ? [{ name: 'Share', color: '#7c3aed', values: [42, 26, 20, 12] }]
      : chartType === 'progress'
        ? [{ name: 'Progress', color: '#7c3aed', values: [72] }]
        : [
          { name: '2025', color: '#7c3aed', values: [12, 19, 15, 24] },
          { name: '2026', color: '#ec4899', values: [16, 22, 27, 31] },
        ],
    options: {
      legend: true,
      grid: true,
      values: false,
      axisLabels: true,
      smooth: true,
      fontFamily: 'Inter',
      fontSize: 18,
      textColor: '#334155',
      gridColor: '#e2e8f0',
      barRadius: 8,
      donutHole: 0.6,
      growIn: true,
    },
  };
}

export function tableEl(rows: number, cols: number, x: number, y: number, w: number, h: number): TableElement {
  const cells = Array.from({ length: rows }, (_, r) => Array.from({ length: cols }, (_, c) => (r === 0 ? `Header ${c + 1}` : '')));
  return {
    ...base(x, y, w, h),
    type: 'table',
    cells,
    colWidths: Array(cols).fill(1),
    rowHeights: Array(rows).fill(1),
    style: {
      fontFamily: 'Inter',
      fontSize: 22,
      color: '#1f2937',
      align: 'left',
      headerRow: true,
      headerFill: '#7c3aed',
      headerColor: '#ffffff',
      fill: '#ffffff',
      altFill: '#f5f3ff',
      borderColor: '#e5e7eb',
      borderWidth: 2,
      padding: 14,
      radius: 12,
    },
  };
}

export function qrEl(value: string, x: number, y: number, size: number): QRElement {
  return { ...base(x, y, size, size), type: 'qr', value, fg: '#111827', bg: '#ffffff' };
}

export function newAnimation(elementId: string, partial: Partial<Animation>): Animation {
  return {
    id: uid(),
    elementId,
    kind: 'entrance',
    effect: 'fade',
    start: 'afterPrevious',
    delay: 0,
    duration: 700,
    easing: 'easeOut',
    repeat: 1,
    ...partial,
  };
}

// ─────────── cloning (new ids, remapped animations) ───────────
export function cloneElement<T extends DesignElement>(el: T, idMap: Map<string, string> = new Map()): T {
  const copy = structuredClone(el) as T;
  const reassign = (e: DesignElement) => {
    const nid = uid();
    idMap.set(e.id, nid);
    e.id = nid;
    if (e.keyframes) for (const k of Object.values(e.keyframes)) k?.forEach((kf) => (kf.id = uid()));
    if (e.type === 'group') e.children.forEach(reassign);
  };
  copy.morphKey = el.morphKey ?? el.id;
  reassign(copy);
  return copy;
}

export function clonePage(page: Page): Page {
  const idMap = new Map<string, string>();
  const elements = page.elements.map((e) => cloneElement(e, idMap));
  const animations = page.animations
    .filter((a) => idMap.has(a.elementId))
    .map((a) => ({ ...structuredClone(a), id: uid(), elementId: idMap.get(a.elementId)! }));
  return { ...structuredClone(page), id: uid(), elements, animations };
}

/** Fills in missing fields so older / imported documents always render. */
export function normalizeDesign(d: Partial<Design> & { pages?: Page[] }): Design {
  const design = newDesign(d.width || 1920, d.height || 1080, []);
  design.pages = (d.pages?.length ? d.pages : [newPage()]).map((p) => ({
    ...newPage(),
    ...p,
    transition: { ...DEFAULT_TRANSITION, ...(p.transition || {}) },
    animations: p.animations || [],
    elements: p.elements || [],
  }));
  design.fonts = d.fonts || [];
  design.palette = d.palette || [];
  design.settings = { ...design.settings, ...(d.settings || {}) };
  return design;
}

export function groupOf(children: DesignElement[]): GroupElement {
  const minX = Math.min(...children.map((c) => c.x));
  const minY = Math.min(...children.map((c) => c.y));
  const maxX = Math.max(...children.map((c) => c.x + c.width));
  const maxY = Math.max(...children.map((c) => c.y + c.height));
  return {
    ...base(minX, minY, maxX - minX, maxY - minY),
    type: 'group',
    children: children.map((c) => ({ ...c, x: c.x - minX, y: c.y - minY })),
  };
}

export const ELEMENT_LABELS: Record<DesignElement['type'], string> = {
  text: 'Text', shape: 'Shape', image: 'Image', video: 'Video', icon: 'Graphic', line: 'Line', path: 'Drawing',
  chart: 'Chart', table: 'Table', qr: 'QR code', group: 'Group', embed: 'Embed',
};

export function elementLabel(el: DesignElement) {
  if (el.name) return el.name;
  if (el.type === 'text') {
    const t = el.html.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
    return t ? (t.length > 28 ? t.slice(0, 28) + '…' : t) : 'Text';
  }
  if (el.type === 'shape') return el.text?.html ? `Shape · ${el.text.html.replace(/<[^>]+>/g, '').slice(0, 18)}` : `Shape (${el.shape})`;
  if (el.type === 'embed') return el.title ? `${el.provider === 'map' ? 'Map' : 'Embed'} · ${el.title.slice(0, 24)}` : 'Embed';
  return ELEMENT_LABELS[el.type];
}

export const DESIGN_PRESETS: { id: string; label: string; group: string; width: number; height: number; kind: string }[] = [
  { id: 'pres169', label: 'Presentation (16:9)', group: 'Presentations', width: 1920, height: 1080, kind: 'presentation' },
  { id: 'pres43', label: 'Presentation (4:3)', group: 'Presentations', width: 1024, height: 768, kind: 'presentation' },
  { id: 'video', label: 'Video (1080p)', group: 'Video', width: 1920, height: 1080, kind: 'video' },
  { id: 'reel', label: 'Reel / TikTok', group: 'Video', width: 1080, height: 1920, kind: 'video' },
  { id: 'igpost', label: 'Instagram post', group: 'Social', width: 1080, height: 1080, kind: 'social' },
  { id: 'igportrait', label: 'Instagram portrait', group: 'Social', width: 1080, height: 1350, kind: 'social' },
  { id: 'story', label: 'Story', group: 'Social', width: 1080, height: 1920, kind: 'social' },
  { id: 'yt', label: 'YouTube thumbnail', group: 'Social', width: 1280, height: 720, kind: 'social' },
  { id: 'fbcover', label: 'Facebook cover', group: 'Social', width: 1640, height: 624, kind: 'social' },
  { id: 'linkedin', label: 'LinkedIn banner', group: 'Social', width: 1584, height: 396, kind: 'social' },
  { id: 'xpost', label: 'X / Twitter post', group: 'Social', width: 1600, height: 900, kind: 'social' },
  { id: 'pin', label: 'Pinterest pin', group: 'Social', width: 1000, height: 1500, kind: 'social' },
  { id: 'a4', label: 'A4 document', group: 'Print', width: 2480, height: 3508, kind: 'print' },
  { id: 'letter', label: 'US Letter', group: 'Print', width: 2550, height: 3300, kind: 'print' },
  { id: 'poster', label: 'Poster (18×24)', group: 'Print', width: 1800, height: 2400, kind: 'print' },
  { id: 'flyer', label: 'Flyer (A5)', group: 'Print', width: 1748, height: 2480, kind: 'print' },
  { id: 'card', label: 'Business card', group: 'Print', width: 1050, height: 600, kind: 'print' },
  { id: 'logo', label: 'Logo', group: 'Branding', width: 1000, height: 1000, kind: 'logo' },
  { id: 'banner', label: 'Web banner', group: 'Branding', width: 1200, height: 400, kind: 'web' },
  { id: 'wallpaper', label: 'Desktop wallpaper', group: 'Branding', width: 2560, height: 1440, kind: 'web' },
];

/** Soft illustrated placeholder used for empty image frames and layout image slots. */
export function placeholderImage() {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="800" height="800" viewBox="0 0 800 800"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ede9fe"/><stop offset="1" stop-color="#fce7f3"/></linearGradient></defs><rect width="800" height="800" fill="url(#g)"/><path d="M250 520l110-140 80 100 60-70 110 110z" fill="#c4b5fd"/><circle cx="520" cy="300" r="46" fill="#f9a8d4"/></svg>')}`;
}

