// Editor workspace layout: panel sizes and arrangement, with presets. Saved per browser.
import { create } from 'zustand';

export interface WorkspaceLayout {
  /** Assets / tools panel width. */
  leftWidth: number;
  /** Properties (inspector) panel width. */
  rightWidth: number;
  /** Tools on the right, properties on the left. */
  mirrored: boolean;
  /** Page thumbnails: strip under the canvas, or a column beside it (like PowerPoint). */
  pagesPos: 'bottom' | 'side';
  /** Thumbnail height (bottom) or width (side), px. */
  pagesSize: number;
  timelineHeight: number;
  railLabels: boolean;
  compact: boolean;
  /** Canva-style contextual toolbar above the canvas. */
  floatingToolbar: boolean;
  /** The properties panel only opens when asked for (toolbar buttons), like Canva. */
  autoHideInspector: boolean;
}

export type PresetId = 'default' | 'canva' | 'powerpoint' | 'focus' | 'mirrored' | 'custom';

export const LIMITS = {
  leftWidth: [240, 640],
  rightWidth: [240, 560],
  pagesSize: [44, 200],
  timelineHeight: [140, 720],
} as const;

export const PRESETS: { id: Exclude<PresetId, 'custom'>; label: string; hint: string; layout: WorkspaceLayout }[] = [
  {
    id: 'canva', label: 'Canva-style', hint: 'Floating toolbar above the canvas; the properties panel opens only when you need it',
    layout: { leftWidth: 390, rightWidth: 300, mirrored: false, pagesPos: 'bottom', pagesSize: 96, timelineHeight: 250, railLabels: true, compact: false, floatingToolbar: true, autoHideInspector: true },
  },
  {
    id: 'default', label: 'Classic', hint: 'Tools left, properties panel always on the right, pages below',
    layout: { leftWidth: 336, rightWidth: 308, mirrored: false, pagesPos: 'bottom', pagesSize: 70, timelineHeight: 270, railLabels: true, compact: false, floatingToolbar: false, autoHideInspector: false },
  },
  {
    id: 'powerpoint', label: 'PowerPoint-style', hint: 'Slide list beside the canvas, roomy format pane',
    layout: { leftWidth: 300, rightWidth: 340, mirrored: false, pagesPos: 'side', pagesSize: 150, timelineHeight: 260, railLabels: false, compact: false, floatingToolbar: false, autoHideInspector: false },
  },
  {
    id: 'focus', label: 'Focus', hint: 'Compact panels and a bigger canvas',
    layout: { leftWidth: 280, rightWidth: 264, mirrored: false, pagesPos: 'bottom', pagesSize: 48, timelineHeight: 220, railLabels: false, compact: true, floatingToolbar: false, autoHideInspector: false },
  },
  {
    id: 'mirrored', label: 'Mirrored', hint: 'Properties left, tools right',
    layout: { leftWidth: 336, rightWidth: 308, mirrored: true, pagesPos: 'bottom', pagesSize: 70, timelineHeight: 270, railLabels: true, compact: false, floatingToolbar: false, autoHideInspector: false },
  },
];

const KEY = 'vela-workspace';
/** New users start with the Canva-style layout. */
export const DEFAULT_PRESET = 'canva' as const;
const defaultLayout = () => PRESETS.find((p) => p.id === DEFAULT_PRESET)!.layout;
/** Fills fields missing from layouts saved by older versions (which had no floating toolbar). */
const CLASSIC = () => PRESETS.find((p) => p.id === 'default')!.layout;
interface Saved { preset: PresetId; layout: WorkspaceLayout; custom: WorkspaceLayout | null }

function load(): Saved {
  const def = { preset: DEFAULT_PRESET as PresetId, layout: defaultLayout(), custom: null };
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return def;
    const j = JSON.parse(raw) as Partial<Saved>;
    const layout = clampLayout({ ...CLASSIC(), ...(j.layout ?? {}) });
    return { preset: j.preset ?? 'default', layout, custom: j.custom ? clampLayout({ ...CLASSIC(), ...j.custom }) : null };
  } catch {
    return def;
  }
}

function clampLayout(l: WorkspaceLayout): WorkspaceLayout {
  const c = (v: number, [a, b]: readonly [number, number]) => Math.round(Math.min(b, Math.max(a, Number(v) || a)));
  return {
    ...l,
    leftWidth: c(l.leftWidth, LIMITS.leftWidth),
    rightWidth: c(l.rightWidth, LIMITS.rightWidth),
    pagesSize: c(l.pagesSize, LIMITS.pagesSize),
    timelineHeight: c(l.timelineHeight, LIMITS.timelineHeight),
    pagesPos: l.pagesPos === 'side' ? 'side' : 'bottom',
  };
}

interface LayoutStore extends Saved {
  applyPreset: (id: PresetId) => void;
  /** Any manual change turns the layout into (and saves it as) "Custom". */
  update: (patch: Partial<WorkspaceLayout>) => void;
  reset: () => void;
}

function save(s: Saved) {
  try { localStorage.setItem(KEY, JSON.stringify({ preset: s.preset, layout: s.layout, custom: s.custom })); } catch { /* storage blocked */ }
}

export const useLayout = create<LayoutStore>((set, get) => ({
  ...load(),
  applyPreset: (id) => {
    const layout = id === 'custom' ? get().custom ?? get().layout : PRESETS.find((p) => p.id === id)!.layout;
    set({ preset: id, layout: { ...layout } });
    save(get());
  },
  update: (patch) => {
    const layout = clampLayout({ ...get().layout, ...patch });
    set({ preset: 'custom', layout, custom: layout });
    save(get());
  },
  reset: () => {
    set({ preset: DEFAULT_PRESET, layout: { ...defaultLayout() } });
    save(get());
  },
}));
