// Ready-made buttons: styled shapes with text, a hover effect and an interaction already attached.
import { MousePointerClick } from 'lucide-react';
import { useEditor } from '../store/editor';
import { shapeEl, DEFAULT_TEXT_STYLE } from '../lib/defaults';
import type { Fill, HoverEffect, Interaction, InteractionAction, ShapeElement, ShapeKind, TextStyle } from '../lib/types';
import { uid, textToHtml } from '../lib/util';
import { toast } from '../ui/ui';

export interface ButtonStyle {
  id: string;
  label: string;
  shape: ShapeKind;
  radius: 'pill' | number;
  fill: Fill;
  stroke?: ShapeElement['stroke'];
  color: string;
  shadow?: ShapeElement['shadow'];
  hover: HoverEffect;
  weight?: number;
  /** Width / height in units of the button height. */
  ratio?: number;
}

const ACCENT = '#7c3aed';

export const BUTTON_STYLES: ButtonStyle[] = [
  { id: 'pill', label: 'Pill', shape: 'roundRect', radius: 'pill', fill: { type: 'solid', color: ACCENT }, color: '#ffffff', hover: 'grow' },
  { id: 'rounded', label: 'Rounded', shape: 'roundRect', radius: 14, fill: { type: 'solid', color: '#111827' }, color: '#ffffff', hover: 'lift' },
  { id: 'outline', label: 'Outline', shape: 'roundRect', radius: 'pill', fill: { type: 'none' }, stroke: { color: ACCENT, width: 4, style: 'solid' }, color: ACCENT, hover: 'grow' },
  { id: 'soft', label: 'Soft', shape: 'roundRect', radius: 16, fill: { type: 'solid', color: '#ede9fe' }, color: '#5b21b6', hover: 'brighten' },
  { id: 'gradient', label: 'Gradient', shape: 'roundRect', radius: 'pill', fill: { type: 'linear', angle: 90, stops: [{ offset: 0, color: '#ec4899' }, { offset: 1, color: '#8b5cf6' }] }, color: '#ffffff', hover: 'glow', shadow: { x: 0, y: 10, blur: 30, spread: 0, color: 'rgba(139,92,246,.45)' } },
  { id: 'square', label: 'Square', shape: 'rect', radius: 0, fill: { type: 'solid', color: '#f59e0b' }, color: '#111827', hover: 'tilt', weight: 800 },
  { id: 'glass', label: 'Glass', shape: 'roundRect', radius: 18, fill: { type: 'solid', color: 'rgba(255,255,255,.18)' }, stroke: { color: 'rgba(255,255,255,.6)', width: 2, style: 'solid' }, color: '#ffffff', hover: 'brighten' },
  { id: 'circle', label: 'Circle', shape: 'ellipse', radius: 0, fill: { type: 'solid', color: ACCENT }, color: '#ffffff', hover: 'pulse', ratio: 1 },
];

export interface ButtonAction {
  id: string;
  label: string;
  text: string;
  action: InteractionAction;
  /** The user still has to pick what it acts on. */
  needsTarget?: boolean;
  hint: string;
}

export const BUTTON_ACTIONS: ButtonAction[] = [
  { id: 'next', label: 'Next page', text: 'Next →', action: 'nextPage', hint: 'Goes to the next page' },
  { id: 'back', label: 'Back', text: '← Back', action: 'prevPage', hint: 'Goes to the previous page' },
  { id: 'goto', label: 'Go to page', text: 'Go to page', action: 'goToPage', needsTarget: true, hint: 'Jumps to a page you choose' },
  { id: 'home', label: 'Home', text: 'Home', action: 'firstPage', hint: 'Jumps to the first page' },
  { id: 'toggleAnim', label: 'Toggle animation', text: 'Toggle', action: 'toggleAnimation', needsTarget: true, hint: 'Plays an item’s animation, then plays it backwards on the next click' },
  { id: 'playAnim', label: 'Play animation', text: 'Play', action: 'playAnimation', needsTarget: true, hint: 'Plays (or replays) an item’s animation' },
  { id: 'toggleEl', label: 'Show / hide item', text: 'Show / hide', action: 'toggle', needsTarget: true, hint: 'Shows or hides an item' },
  { id: 'continue', label: 'Continue', text: 'Continue', action: 'continue', hint: 'Continues after a pause point, or plays the next click step' },
  { id: 'web', label: 'Open website', text: 'Visit website', action: 'openUrl', needsTarget: true, hint: 'Opens a link in a new tab' },
  { id: 'video', label: 'Play / pause video', text: '▶ Play video', action: 'toggleMedia', needsTarget: true, hint: 'Plays or pauses a video on the page' },
  { id: 'replay', label: 'Replay page', text: '↻ Replay', action: 'restartPage', hint: 'Plays the page’s animations again' },
];

export function makeButton(style: ButtonStyle, text: string, interaction: Interaction | null, at?: { x: number; y: number }): ShapeElement {
  const d = useEditor.getState().design;
  const h = Math.round(Math.max(48, Math.min(d.width, d.height) * 0.085));
  const fontSize = Math.round(h * 0.36);
  const w = style.ratio ? h * style.ratio : Math.round(Math.max(h * 2.6, text.length * fontSize * 0.62 + h * 1.1));
  const spot = at ? { x: at.x - w / 2, y: at.y - h / 2 } : freeSpot(w, h);
  const { x, y } = spot;
  const tStyle: TextStyle = {
    ...DEFAULT_TEXT_STYLE, fontFamily: 'Inter', fontSize: style.ratio ? Math.round(h * 0.42) : fontSize, fontWeight: style.weight ?? 600,
    color: style.color, align: 'center', vAlign: 'middle', lineHeight: 1.1,
  };
  const el = shapeEl(style.shape, Math.round(x), Math.round(y), w, h, structuredClone(style.fill), {
    stroke: style.stroke ? { ...style.stroke } : null,
    params: style.shape === 'roundRect' ? { radius: style.radius === 'pill' ? h / 2 : style.radius } : {},
    text: { html: textToHtml(style.ratio ? circleLabel(text) : text), style: tStyle },
  });
  el.name = `Button · ${text}`;
  el.hover = style.hover;
  if (style.shadow) el.shadow = { ...style.shadow };
  if (interaction) el.interactions = [interaction];
  return el;
}

/** A place near the bottom of the page that doesn't cover other items. */
function freeSpot(w: number, h: number) {
  const st = useEditor.getState();
  const d = st.design;
  const els = st.page().elements.filter((e) => !e.hidden);
  const gap = h * 0.35;
  const hits = (x: number, y: number) => els.some((e) => x < e.x + e.width + gap && x + w + gap > e.x && y < e.y + e.height + gap && y + h + gap > e.y);
  const cx = (d.width - w) / 2;
  const rows = [0.72, 0.84, 0.6, 0.48, 0.36];
  for (const r of rows) {
    const y = d.height * r - h / 2;
    for (const dx of [0, 1, -1, 2, -2, 3, -3]) {
      const x = cx + dx * (w + gap);
      if (x < gap * 0.5 || x + w > d.width - gap * 0.5) continue;
      if (!hits(x, y)) return { x, y };
    }
  }
  return { x: cx, y: d.height * 0.72 - h / 2 };
}

/** A round button only fits a symbol or a letter. */
function circleLabel(text: string) {
  return text.match(/[→←▶↻]/)?.[0] ?? (text.trim()[0] ?? '•').toUpperCase();
}

/** Adds a button, selects it and opens the Interact tab so its target can be picked. */
export function addButton(style: ButtonStyle, action: ButtonAction | null, at?: { x: number; y: number }) {
  const st = useEditor.getState();
  if (st.readOnly) return;
  const a = action ?? BUTTON_ACTIONS[0];
  const el = makeButton(style, a.text, { id: uid(), trigger: 'click', action: a.action }, at);
  st.addElements([el]);
  st.set({ rightTab: 'interact', selection: [el.id] });
  toast(a.needsTarget ? `Button added — choose what it ${a.action === 'openUrl' ? 'opens' : 'acts on'} in the Interact tab` : `Button added: ${a.hint.toLowerCase()}. Press I (or the pointer button under the canvas) to test it.`, 'info', 3200);
}

/** Small preview tile for a button style. */
export function ButtonTile({ style, onClick }: { style: ButtonStyle; onClick: () => void }) {
  const bg = style.fill.type === 'solid' ? style.fill.color : style.fill.type === 'linear' ? `linear-gradient(90deg, ${style.fill.stops.map((s) => s.color).join(', ')})` : 'transparent';
  return (
    <button className="btn-tile" title={`${style.label} button`} onClick={onClick} style={style.id === 'glass' ? { background: 'linear-gradient(135deg, #6366f1, #ec4899)' } : undefined}>
      <span
        style={{
          background: bg,
          color: style.color,
          border: style.stroke ? `2px solid ${style.stroke.color}` : undefined,
          borderRadius: style.shape === 'ellipse' ? '50%' : style.radius === 'pill' ? 999 : Math.min(8, Number(style.radius) / 2),
          width: style.ratio ? 30 : undefined,
          height: style.ratio ? 30 : undefined,
          padding: style.ratio ? 0 : '6px 12px',
          fontWeight: style.weight ?? 600,
          boxShadow: style.shadow ? '0 4px 12px rgba(139,92,246,.4)' : undefined,
        }}
      >
        {style.ratio ? '→' : 'Button'}
      </span>
    </button>
  );
}

export const ButtonIcon = MousePointerClick;
