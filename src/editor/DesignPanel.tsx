import { useLayoutEffect, useRef, useState } from 'react';
import { useInspector, sectKey } from './inspectorCtx';
import {
  AlignCenterHorizontal, AlignCenterVertical, AlignEndHorizontal, AlignEndVertical, AlignStartHorizontal,
  AlignStartVertical, AlignLeft, AlignCenter, AlignRight, AlignJustify, Bold, Italic, Underline, Strikethrough,
  List, ListOrdered, ArrowUpToLine, ArrowDownToLine, FoldVertical, FlipHorizontal, FlipVertical, Lock, Unlock,
  ChevronsUp, ChevronsDown, ArrowUp, ArrowDown, Crop, Plus, Minus, Trash2, Group, Ungroup, Type, CaseSensitive,
  AlignHorizontalSpaceAround, AlignVerticalSpaceAround, Eye, EyeOff, Link2, ArrowLeftRight, ChevronDown,
} from 'lucide-react';
import { useEditor } from '../store/editor';
import type { DesignElement, TextStyle, ShapeKind, MaskKind, LineCap, ChartElement, Filters, PlaceholderRole, LinePointType } from '../lib/types';
import { DEFAULT_AMOUNT, ensurePoints, refitLine } from '../lib/linePath';
import { NumberField, RangeField, Seg, Toggle, Field, Popover } from '../ui/ui';
import { ColorInput, FillInput } from '../ui/color';
import { FontPicker } from './FontPicker';
import { SHAPE_CATALOG, MASKS, shapeGeometry } from '../lib/shapes';
import { DEFAULT_TEXT_STYLE, ELEMENT_LABELS } from '../lib/defaults';
import { applyKeyframes } from '../lib/animation/engine';
import { execOnSelection } from './TextEditor';
import { pieColors, LINE_CAPS, CapPreview } from '../render/content';
import { AITextTools } from './ai';
import { ImageAISection } from './imageAI';
import { EmbedSection } from './EmbedSection';
import { layoutRoleLabel } from '../lib/layouts';

const BLEND_MODES = ['normal', 'multiply', 'screen', 'overlay', 'darken', 'lighten', 'color-dodge', 'color-burn', 'hard-light', 'soft-light', 'difference', 'exclusion', 'hue', 'saturation', 'color', 'luminosity'];

const IMAGE_FILTERS: { label: string; f: Partial<Filters> }[] = [
  { label: 'None', f: {} },
  { label: 'Vivid', f: { saturate: 150, contrast: 110 } },
  { label: 'B & W', f: { grayscale: 100, contrast: 110 } },
  { label: 'Noir', f: { grayscale: 100, contrast: 150, brightness: 90 } },
  { label: 'Sepia', f: { sepia: 80 } },
  { label: 'Warm', f: { sepia: 25, saturate: 130, hue: -10 } },
  { label: 'Cool', f: { saturate: 110, hue: 15, brightness: 105 } },
  { label: 'Vintage', f: { sepia: 40, contrast: 90, brightness: 105, saturate: 80 } },
  { label: 'Fade', f: { contrast: 80, brightness: 115, saturate: 80 } },
  { label: 'Dramatic', f: { contrast: 140, saturate: 120, brightness: 90 } },
  { label: 'Dreamy', f: { blur: 1, brightness: 110, saturate: 120 } },
  { label: 'Invert', f: { invert: 100 } },
];

/** Words a section can be found by: its visible text, button tooltips and placeholders (not dropdown options). */
function searchableText(root: HTMLElement) {
  const parts: string[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (n.nodeType === Node.TEXT_NODE) {
      if (!n.parentElement?.closest('option, select')) parts.push(n.textContent ?? '');
    } else {
      const el = n as HTMLElement;
      if (el.title) parts.push(el.title);
      const ph = el.getAttribute('placeholder');
      if (ph) parts.push(ph);
    }
  }
  return parts.join(' ').toLowerCase();
}

/** A titled block in the side panels. Collapsible (remembered) and searchable inside the properties panel. */
export function Sect({ title, children, action, k, defaultCollapsed, keywords }: {
  title: React.ReactNode; children: React.ReactNode; action?: React.ReactNode;
  /** Key for remembering the collapsed state when the title isn't plain text. */
  k?: string;
  defaultCollapsed?: boolean;
  /** Extra words this section should be found by. */
  keywords?: string;
}) {
  const ctx = useInspector();
  const key = sectKey(title, k);
  const ref = useRef<HTMLDivElement>(null);
  const q = ctx?.query.trim().toLowerCase() ?? '';
  const [match, setMatch] = useState(true);
  useLayoutEffect(() => {
    if (!q) { setMatch(true); return; }
    const text = (ref.current ? searchableText(ref.current) : '') + ' ' + (keywords ?? '').toLowerCase();
    setMatch(q.split(/\s+/).every((w) => text.includes(w)));
  });
  const collapsible = !!ctx && !!key;
  const collapsed = collapsible && !q && ctx!.isCollapsed(key!, defaultCollapsed);
  return (
    <div ref={ref} className={`sect ${collapsed ? 'collapsed' : ''}`} data-sect={key ?? undefined} style={match ? undefined : { display: 'none' }}>
      <div className="sect-head">
        {collapsible ? (
          <button className="sect-toggle" onClick={() => ctx!.setCollapsed(key!, !collapsed)} aria-expanded={!collapsed} title={collapsed ? 'Show' : 'Hide'}>
            <ChevronDown size={14} className="chev" /><span>{title}</span>
          </button>
        ) : <span>{title}</span>}
        {action}
      </div>
      {!collapsed && children}
    </div>
  );
}

export function useGesture() {
  const st = useEditor.getState();
  return { onStart: () => st.beginGesture(), onEnd: () => st.endGesture() };
}

export function DesignPanel() {
  const selection = useEditor((s) => s.selection);
  const design = useEditor((s) => s.design);
  const pageId = useEditor((s) => s.pageId);
  const playhead = useEditor((s) => s.playhead);
  const page = design.pages.find((p) => p.id === pageId) ?? design.pages[0];
  const st = useEditor.getState();
  const els = selection.map((id) => st.el(id)).filter(Boolean) as DesignElement[];
  if (!els.length) return null;
  const first = applyKeyframes(els[0], playhead).el;
  const g = useGesture();
  const upd = (recipe: (e: DesignElement) => void, merge?: string) => st.updateEls(selection, recipe as never, merge);
  const multi = els.length > 1;
  const sameType = els.every((e) => e.type === first.type);
  void page;

  return (
    <div>
      <Sect
        k="element"
        title={multi ? `${els.length} elements` : ELEMENT_LABELS[first.type]}
        keywords="align arrange layer order front back forward backward distribute lock hide delete group"
        action={
          <div className="row" style={{ gap: 0 }}>
            <button className="ibtn sm" title={first.locked ? 'Unlock' : 'Lock'} onClick={() => upd((e) => { e.locked = !first.locked; })}>{first.locked ? <Lock size={14} /> : <Unlock size={14} />}</button>
            <button className="ibtn sm" title="Hide" onClick={() => upd((e) => { e.hidden = true; })}><EyeOff size={14} /></button>
            {multi && <button className="ibtn sm" title="Group" onClick={() => st.groupSelection()}><Group size={14} /></button>}
            {!multi && first.type === 'group' && <button className="ibtn sm" title="Ungroup" onClick={() => st.ungroupSelection()}><Ungroup size={14} /></button>}
            <button className="ibtn sm" title="Delete" onClick={() => st.deleteSelection()}><Trash2 size={14} /></button>
          </div>
        }
      >
        <div className="row" style={{ gap: 2, marginBottom: 8 }}>
          <button className="ibtn" title="Align left" onClick={() => st.align('left')}><AlignStartVertical size={16} /></button>
          <button className="ibtn" title="Align centre" onClick={() => st.align('centerH')}><AlignCenterVertical size={16} /></button>
          <button className="ibtn" title="Align right" onClick={() => st.align('right')}><AlignEndVertical size={16} /></button>
          <button className="ibtn" title="Align top" onClick={() => st.align('top')}><AlignStartHorizontal size={16} /></button>
          <button className="ibtn" title="Align middle" onClick={() => st.align('middle')}><AlignCenterHorizontal size={16} /></button>
          <button className="ibtn" title="Align bottom" onClick={() => st.align('bottom')}><AlignEndHorizontal size={16} /></button>
          {els.length >= 3 && (
            <>
              <button className="ibtn" title="Distribute horizontally" onClick={() => st.distribute('h')}><AlignHorizontalSpaceAround size={16} /></button>
              <button className="ibtn" title="Distribute vertically" onClick={() => st.distribute('v')}><AlignVerticalSpaceAround size={16} /></button>
            </>
          )}
        </div>
        <div className="row" style={{ gap: 2 }}>
          <span className="small muted" style={{ width: 56 }}>Layer</span>
          <button className="ibtn sm" title="Bring to front" onClick={() => st.reorder('front')}><ChevronsUp size={15} /></button>
          <button className="ibtn sm" title="Bring forward" onClick={() => st.reorder('forward')}><ArrowUp size={15} /></button>
          <button className="ibtn sm" title="Send backward" onClick={() => st.reorder('backward')}><ArrowDown size={15} /></button>
          <button className="ibtn sm" title="Send to back" onClick={() => st.reorder('back')}><ChevronsDown size={15} /></button>
        </div>
      </Sect>
      {!multi && (
        <Sect title="Position & size" keywords="x y width height rotation rotate flip mirror">
          <>
            <div className="grid2" style={{ marginBottom: 6 }}>
              <NumberField label="X" value={first.x} onChange={(x) => st.setGeometry(first.id, { x }, 'x')} {...g} />
              <NumberField label="Y" value={first.y} onChange={(y) => st.setGeometry(first.id, { y }, 'y')} {...g} />
              <NumberField label="W" value={first.width} min={1} onChange={(width) => st.setGeometry(first.id, { width }, 'w')} {...g} />
              <NumberField label="H" value={first.height} min={1} onChange={(height) => st.setGeometry(first.id, { height }, 'h')} {...g} />
              <NumberField label="↻" unit="°" value={first.rotation} precision={1} onChange={(rotation) => st.setGeometry(first.id, { rotation }, 'r')} {...g} />
              <div className="row" style={{ gap: 2 }}>
                <button className="ibtn" title="Flip horizontal" onClick={() => upd((e) => { e.flipX = !e.flipX; })}><FlipHorizontal size={15} /></button>
                <button className="ibtn" title="Flip vertical" onClick={() => upd((e) => { e.flipY = !e.flipY; })}><FlipVertical size={15} /></button>
              </div>
            </div>
          </>
        </Sect>
      )}

      {sameType && (first.type === 'text' ? <TextSection els={els} /> : null)}
      {!multi && first.type === 'shape' && <ShapeSection el={first} />}
      {!multi && (first.type === 'image' || first.type === 'video') && <MediaSection el={first} />}
      {!multi && first.type === 'icon' && (
        <Sect title="Graphic">
          {first.multicolor ? (
            <div className="small muted">Multi-colour illustration. Use Adjust → Hue to recolour it.</div>
          ) : (
            <Field label="Colour"><ColorInput value={first.color} onChange={(c) => upd((e) => { if (e.type === 'icon') e.color = c; }, 'icolor')} {...g} /></Field>
          )}
        </Sect>
      )}
      {!multi && first.type === 'line' && <LineSection el={first} />}
      {!multi && first.type === 'path' && (
        <Sect title="Drawing">
          <Field label="Stroke">
            <ColorInput value={first.stroke?.color ?? '#000'} onChange={(c) => upd((e) => { if (e.type === 'path') e.stroke = { ...(e.stroke ?? { width: 4, style: 'solid' }), color: c }; }, 'pstroke')} {...g} />
            <NumberField value={first.stroke?.width ?? 0} min={0} onChange={(w) => upd((e) => { if (e.type === 'path') e.stroke = { ...(e.stroke ?? { color: '#000', style: 'solid' }), width: w }; }, 'pw')} {...g} unit="px" />
          </Field>
          <Field label="Fill"><FillInput value={first.fill} onChange={(f) => upd((e) => { if (e.type === 'path') e.fill = f; }, 'pfill')} {...g} /></Field>
        </Sect>
      )}
      {!multi && first.type === 'chart' && <ChartSection el={first} />}
      {!multi && first.type === 'embed' && <EmbedSection el={first} />}
      {!multi && first.type === 'table' && <TableSection el={first} />}
      {!multi && first.type === 'qr' && (
        <Sect title="QR code">
          <input className="input" value={first.value} onChange={(e) => upd((x) => { if (x.type === 'qr') x.value = e.target.value; }, 'qr')} onKeyDown={(e) => e.stopPropagation()} placeholder="https://…" />
          <div className="row" style={{ marginTop: 8 }}>
            <span className="small muted">Colours</span>
            <ColorInput value={first.fg} onChange={(c) => upd((x) => { if (x.type === 'qr') x.fg = c; }, 'qrfg')} {...g} />
            <ColorInput value={first.bg} onChange={(c) => upd((x) => { if (x.type === 'qr') x.bg = c; }, 'qrbg')} {...g} />
          </div>
        </Sect>
      )}
      <EffectsSection els={els} first={first} />
      {!multi && <TimingSection el={first} />}
      {!multi && (
        <Sect title="Name & layout slot" defaultCollapsed keywords="morph matching placeholder">
          <input className="input" placeholder="Layer name (used for Morph matching)" value={first.name ?? ''} onChange={(e) => upd((x) => { x.name = e.target.value || undefined; }, 'name')} onKeyDown={(e) => e.stopPropagation()} style={{ marginBottom: 6 }} />
          <Field label="Layout slot">
            <select className="select" value={first.placeholder ?? ''} onChange={(e) => upd((x) => { x.placeholder = (e.target.value || undefined) as PlaceholderRole | undefined; x.layoutDeco = undefined; })}>
              <option value="">None</option>
              {(['title', 'subtitle', 'body', 'image', 'caption', 'number'] as PlaceholderRole[]).map((r) => <option key={r} value={r}>{layoutRoleLabel(r)}</option>)}
            </select>
          </Field>
        </Sect>
      )}
    </div>
  );
}

// ─────────── text ───────────
const WEIGHTS = [[100, 'Thin'], [200, 'Extra light'], [300, 'Light'], [400, 'Regular'], [500, 'Medium'], [600, 'Semibold'], [700, 'Bold'], [800, 'Extra bold'], [900, 'Black']] as const;

function TextSection({ els }: { els: DesignElement[] }) {
  const st = useEditor.getState();
  const editing = useEditor((s) => s.editingTextId);
  const g = useGesture();
  const first = els[0];
  const style: TextStyle = first.type === 'text' ? first.style : first.type === 'shape' && first.text ? first.text.style : DEFAULT_TEXT_STYLE;
  const setStyle = (patch: Partial<TextStyle>, merge?: string) =>
    st.updateEls(els.map((e) => e.id), (e) => {
      if (e.type === 'text') Object.assign(e.style, patch);
      if (e.type === 'shape' && e.text) Object.assign(e.text.style, patch);
    }, merge);
  // Inline formatting when text is being edited & something is selected; otherwise whole element.
  const inline = (cmd: string, value?: string) => {
    const sel = window.getSelection();
    if (editing && sel && !sel.isCollapsed) {
      execOnSelection(cmd, value);
      return true;
    }
    return false;
  };
  const [fx, setFx] = useState<HTMLElement | null>(null);
  return (
    <Sect title="Text" keywords="font size weight colour color bold italic underline align list spacing letter line">
      <div style={{ marginBottom: 6 }}><FontPicker value={style.fontFamily} onChange={(fontFamily) => { if (!inline('fontName', fontFamily)) setStyle({ fontFamily }); }} /></div>
      <div className="grid2" style={{ marginBottom: 6 }}>
        <NumberField label="Size" value={style.fontSize} min={1} precision={1} onChange={(fontSize) => setStyle({ fontSize }, 'fs')} {...g} />
        <select className="select" value={style.fontWeight} onChange={(e) => setStyle({ fontWeight: Number(e.target.value) })}>
          {WEIGHTS.map(([w, l]) => <option key={w} value={w}>{l}</option>)}
        </select>
      </div>
      <div className="row" style={{ gap: 2, marginBottom: 6 }}>
        <ColorInput value={style.color} onChange={(color) => { if (!inline('foreColor', color)) setStyle({ color, gradient: null }, 'tc'); }} {...g} title="Text colour" />
        <button className={`ibtn ${style.fontWeight >= 700 ? 'active' : ''}`} title="Bold" onClick={() => { if (!inline('bold')) setStyle({ fontWeight: style.fontWeight >= 700 ? 400 : 700 }); }}><Bold size={15} /></button>
        <button className={`ibtn ${style.italic ? 'active' : ''}`} title="Italic" onClick={() => { if (!inline('italic')) setStyle({ italic: !style.italic }); }}><Italic size={15} /></button>
        <button className={`ibtn ${style.underline ? 'active' : ''}`} title="Underline" onClick={() => { if (!inline('underline')) setStyle({ underline: !style.underline }); }}><Underline size={15} /></button>
        <button className={`ibtn ${style.strike ? 'active' : ''}`} title="Strikethrough" onClick={() => { if (!inline('strikeThrough')) setStyle({ strike: !style.strike }); }}><Strikethrough size={15} /></button>
        <button className={`ibtn ${style.transform === 'uppercase' ? 'active' : ''}`} title="Uppercase" onClick={() => setStyle({ transform: style.transform === 'uppercase' ? 'none' : 'uppercase' })}><CaseSensitive size={16} /></button>
      </div>
      <div className="row" style={{ gap: 2, marginBottom: 8 }}>
        <Seg value={style.align} onChange={(align) => setStyle({ align })} options={[
          { value: 'left', label: <AlignLeft size={14} />, title: 'Left' }, { value: 'center', label: <AlignCenter size={14} />, title: 'Centre' },
          { value: 'right', label: <AlignRight size={14} />, title: 'Right' }, { value: 'justify', label: <AlignJustify size={14} />, title: 'Justify' },
        ]} />
        <Seg value={style.vAlign} onChange={(vAlign) => setStyle({ vAlign })} options={[
          { value: 'top', label: <ArrowUpToLine size={14} />, title: 'Top' }, { value: 'middle', label: <FoldVertical size={14} />, title: 'Middle' },
          { value: 'bottom', label: <ArrowDownToLine size={14} />, title: 'Bottom' },
        ]} />
      </div>
      <div className="row" style={{ gap: 2, marginBottom: 8 }}>
        <Seg value={style.list ?? 'none'} onChange={(list) => setStyle({ list })} options={[
          { value: 'none', label: <Type size={14} />, title: 'No list' }, { value: 'bullet', label: <List size={14} />, title: 'Bullets' },
          { value: 'number', label: <ListOrdered size={14} />, title: 'Numbers' },
        ]} />
        <div className="spacer" />
        <button className="btn sm" onClick={(e) => setFx(e.currentTarget)}>Effects…</button>
      </div>
      <SpacingControls style={style} setStyle={setStyle} g={g} />
      <AITextTools els={els} />
      {fx && (
        <Popover anchor={fx} onClose={() => setFx(null)} placement="left" width={290}>
          <div className="label">Text effects</div>
          <Field label="Shadow">
            <Toggle on={!!style.textShadow} onChange={(on) => setStyle({ textShadow: on ? { x: 4, y: 4, blur: 10, spread: 0, color: '#00000066' } : null })} />
            {style.textShadow && <ColorInput value={style.textShadow.color} onChange={(color) => setStyle({ textShadow: { ...style.textShadow!, color } }, 'tsc')} {...g} />}
          </Field>
          {style.textShadow && (
            <div className="grid3" style={{ marginBottom: 8 }}>
              <NumberField label="X" value={style.textShadow.x} onChange={(x) => setStyle({ textShadow: { ...style.textShadow!, x } }, 'tsx')} {...g} />
              <NumberField label="Y" value={style.textShadow.y} onChange={(y) => setStyle({ textShadow: { ...style.textShadow!, y } }, 'tsy')} {...g} />
              <NumberField label="Blur" value={style.textShadow.blur} min={0} onChange={(blur) => setStyle({ textShadow: { ...style.textShadow!, blur } }, 'tsb')} {...g} />
            </div>
          )}
          <Field label="Outline">
            <NumberField value={style.strokeWidth ?? 0} min={0} max={40} step={0.5} precision={1} onChange={(strokeWidth) => setStyle({ strokeWidth }, 'sw')} {...g} unit="px" />
            <ColorInput value={style.strokeColor ?? '#000000'} onChange={(strokeColor) => setStyle({ strokeColor }, 'swc')} {...g} />
          </Field>
          <Field label="Gradient">
            <Toggle on={!!style.gradient} onChange={(on) => setStyle({ gradient: on ? { type: 'linear', angle: 90, stops: [{ offset: 0, color: '#7c3aed' }, { offset: 1, color: '#ec4899' }] } : null })} />
            {style.gradient && <FillInput value={style.gradient} allowNone={false} onChange={(gradient) => setStyle({ gradient }, 'tg')} {...g} />}
          </Field>
          <Field label="Highlight">
            <Toggle on={!!style.background} onChange={(on) => setStyle({ background: on ? { color: '#fde047', padding: Math.round(style.fontSize * 0.25), radius: 8 } : null })} />
            {style.background && <ColorInput value={style.background.color} onChange={(color) => setStyle({ background: { ...style.background!, color } }, 'tbg')} {...g} />}
          </Field>
          {style.background && (
            <div className="grid2" style={{ marginBottom: 8 }}>
              <NumberField label="Pad" value={style.background.padding} min={0} onChange={(padding) => setStyle({ background: { ...style.background!, padding } }, 'tbp')} {...g} />
              <NumberField label="Radius" value={style.background.radius} min={0} onChange={(radius) => setStyle({ background: { ...style.background!, radius } }, 'tbr')} {...g} />
            </div>
          )}
          {first.type === 'text' && (
            <>
              <div className="label" style={{ marginTop: 6 }}>Curve</div>
              <RangeField value={style.curve ?? 0} min={-100} max={100} onChange={(curve) => setStyle({ curve }, 'curve')} {...g} />
            </>
          )}
          <div className="label" style={{ marginTop: 10 }}>Quick styles</div>
          <div className="grid2">
            {[
              { label: 'Neon', p: { color: '#ffffff', textShadow: { x: 0, y: 0, blur: 18, spread: 0, color: '#ec4899' }, strokeWidth: 0 } },
              { label: 'Outline', p: { color: 'transparent', strokeWidth: 2, strokeColor: style.color === 'transparent' ? '#111' : style.color } },
              { label: 'Lift', p: { textShadow: { x: 0, y: 8, blur: 24, spread: 0, color: '#00000055' } } },
              { label: 'Echo', p: { textShadow: { x: 6, y: 6, blur: 0, spread: 0, color: '#7c3aed88' } } },
              { label: 'Rainbow', p: { gradient: { type: 'linear', angle: 90, stops: [{ offset: 0, color: '#f43f5e' }, { offset: 0.5, color: '#f59e0b' }, { offset: 1, color: '#8b5cf6' }] } } },
              { label: 'Plain', p: { textShadow: null, strokeWidth: 0, gradient: null, background: null } },
            ].map((q) => <button key={q.label} className="btn sm" onClick={() => setStyle(q.p as Partial<TextStyle>)}>{q.label}</button>)}
          </div>
        </Popover>
      )}
    </Sect>
  );
}

/** Letter and line spacing sliders with quick presets (inspector and floating toolbar). */
export function SpacingControls({ style, setStyle, g }: { style: TextStyle; setStyle: (patch: Partial<TextStyle>, merge?: string) => void; g: ReturnType<typeof useGesture> }) {
  const near = (a: number, b: number) => Math.abs(a - b) < 0.001;
  return (
    <div className="spacing-box">
      <div className="spacing-row">
        <span title="Space between letters (in % of the font size)">Letter spacing</span>
        <div className="seg mini">
          {[['Tight', -4], ['Normal', 0], ['Wide', 12]].map(([l, v]) => (
            <button key={l} className={near(style.letterSpacing, v as number) ? 'on' : ''} onClick={() => setStyle({ letterSpacing: v as number })}>{l}</button>
          ))}
        </div>
      </div>
      <RangeField value={style.letterSpacing} min={-20} max={100} step={1} onChange={(letterSpacing) => setStyle({ letterSpacing }, 'ls')} {...g} />
      <div className="spacing-row">
        <span title="Height of each line, as a multiple of the font size">Line spacing</span>
        <div className="seg mini">
          {[['Tight', 1], ['Normal', 1.3], ['Loose', 1.7]].map(([l, v]) => (
            <button key={l} className={near(style.lineHeight, v as number) ? 'on' : ''} onClick={() => setStyle({ lineHeight: v as number })}>{l}</button>
          ))}
        </div>
      </div>
      <RangeField value={style.lineHeight} min={0.6} max={3} step={0.05} precision={2} unit="×" onChange={(lineHeight) => setStyle({ lineHeight }, 'lh')} {...g} />
    </div>
  );
}

// ─────────── shape ───────────
function ShapeSection({ el }: { el: Extract<DesignElement, { type: 'shape' }> }) {
  const st = useEditor.getState();
  const g = useGesture();
  const [pick, setPick] = useState<HTMLElement | null>(null);
  const upd = (r: (e: Extract<DesignElement, { type: 'shape' }>) => void, merge?: string) => st.updateEl(el.id, (e) => { if (e.type === 'shape') r(e as never); }, merge);
  const hasRadius = !['ellipse', 'ring', 'heart', 'cloud', 'moon', 'blob1', 'blob2', 'blob3', 'drop', 'teardrop', 'leaf', 'wave', 'squircle', 'speechRound', 'plaque', 'shield', 'flower', 'arch', 'semicircle', 'quarter', 'pie', 'cylinder'].includes(el.shape);
  return (
    <Sect title="Shape">
      <Field label="Shape">
        <button className="btn sm" style={{ width: '100%' }} onClick={(e) => setPick(e.currentTarget)}>
          <svg width="18" height="18" viewBox="0 0 40 40"><path d={shapeGeometry(el.shape, 40, 40, el.params).d} fill="currentColor" /></svg>
          Change shape
        </button>
      </Field>
      <Field label="Fill"><FillInput value={el.fill} onChange={(fill) => upd((e) => { e.fill = fill; }, 'fill')} {...g} /></Field>
      <Field label="Border">
        <ColorInput value={el.stroke?.color ?? '#111827'} onChange={(c) => upd((e) => { e.stroke = { width: e.stroke?.width || 4, style: e.stroke?.style ?? 'solid', color: c }; }, 'sc')} {...g} />
        <NumberField value={el.stroke?.width ?? 0} min={0} unit="px" onChange={(w) => upd((e) => { e.stroke = { color: e.stroke?.color ?? '#111827', style: e.stroke?.style ?? 'solid', width: w }; }, 'sw')} {...g} />
        <select className="select" style={{ width: 86 }} value={el.stroke?.style ?? 'solid'} onChange={(ev) => upd((e) => { e.stroke = { color: e.stroke?.color ?? '#111827', width: e.stroke?.width || 4, style: ev.target.value as 'solid' }; })}>
          <option value="solid">Solid</option><option value="dashed">Dashed</option><option value="dotted">Dotted</option>
        </select>
      </Field>
      {hasRadius && <Field label="Corners"><RangeField value={el.params.radius ?? 0} min={0} max={Math.round(Math.min(el.width, el.height) / 2)} onChange={(radius) => upd((e) => { e.params.radius = radius; }, 'rad')} {...g} /></Field>}
      {(el.shape === 'star' || el.shape === 'burst' || el.shape === 'flower' || el.shape === 'gear') && (
        <Field label="Points"><RangeField value={el.params.points ?? 5} min={3} max={40} onChange={(points) => upd((e) => { e.params.points = points; }, 'pts')} {...g} /></Field>
      )}
      {(el.shape === 'star' || el.shape === 'burst' || el.shape === 'star4' || el.shape === 'star6') && (
        <Field label="Inner"><RangeField value={el.params.inner ?? 0.45} min={0.05} max={0.95} step={0.01} precision={2} onChange={(inner) => upd((e) => { e.params.inner = inner; }, 'inner')} {...g} /></Field>
      )}
      {el.shape === 'polygon' && <Field label="Sides"><RangeField value={el.params.sides ?? 7} min={3} max={20} onChange={(sides) => upd((e) => { e.params.sides = sides; }, 'sides')} {...g} /></Field>}
      {['ring', 'cross', 'frame', 'arrowRight', 'arrowLeft', 'arrowUp', 'arrowDown', 'arrowDouble'].includes(el.shape) && (
        <Field label="Thickness"><RangeField value={el.params.ratio ?? 0.5} min={0.05} max={0.95} step={0.01} precision={2} onChange={(ratio) => upd((e) => { e.params.ratio = ratio; }, 'ratio')} {...g} /></Field>
      )}
      {!el.text ? (
        <button className="btn sm block" onClick={() => { upd((e) => { e.text = { html: '<div>Text</div>', style: { ...DEFAULT_TEXT_STYLE, fontSize: Math.round(Math.min(el.width, el.height) / 5), color: '#ffffff', align: 'center', vAlign: 'middle', fontWeight: 600 } }; }); st.set({ editingTextId: el.id }); }}>
          <Plus size={14} /> Add text inside shape
        </button>
      ) : null}
      {el.text && <TextSection els={[el]} />}
      {pick && (
        <Popover anchor={pick} onClose={() => setPick(null)} placement="left" width={300}>
          {SHAPE_CATALOG.map((grp) => (
            <div key={grp.group}>
              <div className="label" style={{ marginTop: 6 }}>{grp.group}</div>
              <div className="asset-grid" style={{ gridTemplateColumns: 'repeat(6, 1fr)' }}>
                {grp.items.map((it, i) => (
                  <button key={i} className="asset" style={{ padding: 6, cursor: 'pointer' }} title={it.label} onClick={() => upd((e) => { e.shape = it.kind as ShapeKind; e.params = { ...(it.params ?? {}), radius: e.params.radius }; })}>
                    <svg viewBox="0 0 40 40"><path d={shapeGeometry(it.kind, 40, 40, it.params).d} fill="var(--text-2)" fillRule="evenodd" /></svg>
                  </button>
                ))}
              </div>
            </div>
          ))}
        </Popover>
      )}
    </Sect>
  );
}

// ─────────── image / video ───────────
function MediaSection({ el }: { el: Extract<DesignElement, { type: 'image' | 'video' }> }) {
  const st = useEditor.getState();
  const g = useGesture();
  const upd = (r: (e: Extract<DesignElement, { type: 'image' | 'video' }>) => void, merge?: string) =>
    st.updateEl(el.id, (e) => { if (e.type === 'image' || e.type === 'video') r(e as never); }, merge);
  const f = el.filters ?? {};
  const setF = (patch: Partial<Filters>, merge?: string) => upd((e) => { e.filters = { ...(e.filters ?? {}), ...patch }; }, merge);
  return (
    <>
      <Sect title={el.type === 'image' ? 'Image' : 'Video'}>
        <div className="row" style={{ marginBottom: 8 }}>
          <button className="btn sm" onClick={() => st.set({ cropId: el.id })}><Crop size={14} /> Crop</button>
          <button className="btn sm" onClick={() => upd((e) => { e.crop = { zoom: 1, x: 0.5, y: 0.5 }; e.height = e.width * (e.naturalHeight / e.naturalWidth); })}>Reset size</button>
        </div>
        <div className="label">Shape mask</div>
        <div className="asset-grid" style={{ gridTemplateColumns: 'repeat(5, 1fr)', marginBottom: 8 }}>
          {MASKS.map((m) => (
            <button key={m.kind} className="asset" title={m.label} style={{ padding: 6, cursor: 'pointer', borderColor: el.mask === m.kind ? 'var(--accent)' : undefined }} onClick={() => upd((e) => { e.mask = m.kind as MaskKind; })}>
              {m.kind === 'none' ? <span className="small muted">None</span> : (
                <svg viewBox="0 0 40 40"><path d={shapeGeometry(m.kind === 'circle' ? 'ellipse' : m.kind === 'rounded' ? 'roundRect' : (m.kind as ShapeKind), 40, 40, { radius: 8 }).d} fill="var(--text-2)" /></svg>
              )}
            </button>
          ))}
        </div>
        <Field label="Corners"><RangeField value={el.radius ?? 0} min={0} max={Math.round(Math.min(el.width, el.height) / 2)} onChange={(radius) => upd((e) => { e.radius = radius; }, 'irad')} {...g} /></Field>
        {el.type === 'image' && (
          <Field label="Border">
            <ColorInput value={el.border?.color ?? '#ffffff'} onChange={(color) => upd((e) => { if (e.type === 'image') e.border = { width: e.border?.width || 8, style: 'solid', color }; }, 'ib')} {...g} />
            <NumberField value={el.border?.width ?? 0} min={0} unit="px" onChange={(width) => upd((e) => { if (e.type === 'image') e.border = { color: e.border?.color ?? '#ffffff', style: 'solid', width }; }, 'ibw')} {...g} />
          </Field>
        )}
        {el.type === 'image' && el.credit && <div className="small muted" style={{ marginTop: 4 }}>Credit: {el.credit}</div>}
        {el.type === 'image' && <ImageAISection el={el} />}
      </Sect>
      {el.type === 'video' && (
        <Sect title="Playback">
          <Field label="Autoplay"><Toggle on={el.autoplay} onChange={(v) => upd((e) => { if (e.type === 'video') e.autoplay = v; })} /></Field>
          <Field label="Loop"><Toggle on={el.loop} onChange={(v) => upd((e) => { if (e.type === 'video') e.loop = v; })} /></Field>
          <Field label="Muted"><Toggle on={el.muted} onChange={(v) => upd((e) => { if (e.type === 'video') e.muted = v; })} /></Field>
          {!el.muted && <Field label="Volume"><RangeField value={Math.round(el.volume * 100)} min={0} max={100} onChange={(v) => upd((e) => { if (e.type === 'video') e.volume = v / 100; }, 'vol')} {...g} /></Field>}
          <div className="grid2">
            <NumberField label="Start" unit="s" precision={1} step={0.1} min={0} value={el.trimStart} onChange={(v) => upd((e) => { if (e.type === 'video') e.trimStart = v; }, 'ts')} {...g} />
            <NumberField label="End" unit="s" precision={1} step={0.1} min={0} value={el.trimEnd ?? 0} onChange={(v) => upd((e) => { if (e.type === 'video') e.trimEnd = v || null; }, 'te')} {...g} />
          </div>
        </Sect>
      )}
      <Sect title="Filters">
        <div className="grid3" style={{ marginBottom: 10 }}>
          {IMAGE_FILTERS.map((p) => (
            <button key={p.label} className="btn sm" onClick={() => upd((e) => { e.filters = { ...p.f }; })}>{p.label}</button>
          ))}
        </div>
        <Field label="Brightness"><RangeField value={f.brightness ?? 100} min={0} max={200} onChange={(v) => setF({ brightness: v }, 'fb')} {...g} /></Field>
        <Field label="Contrast"><RangeField value={f.contrast ?? 100} min={0} max={200} onChange={(v) => setF({ contrast: v }, 'fc')} {...g} /></Field>
        <Field label="Saturation"><RangeField value={f.saturate ?? 100} min={0} max={300} onChange={(v) => setF({ saturate: v }, 'fs')} {...g} /></Field>
        <Field label="Hue"><RangeField value={f.hue ?? 0} min={-180} max={180} onChange={(v) => setF({ hue: v }, 'fh')} {...g} /></Field>
        <Field label="Blur"><RangeField value={f.blur ?? 0} min={0} max={40} step={0.5} precision={1} onChange={(v) => setF({ blur: v }, 'fbl')} {...g} /></Field>
        <Field label="Grayscale"><RangeField value={f.grayscale ?? 0} min={0} max={100} onChange={(v) => setF({ grayscale: v }, 'fg')} {...g} /></Field>
        <Field label="Sepia"><RangeField value={f.sepia ?? 0} min={0} max={100} onChange={(v) => setF({ sepia: v }, 'fse')} {...g} /></Field>
      </Sect>
    </>
  );
}

// ─────────── line ───────────
const CAP_PRESETS: { label: string; start: LineCap; end: LineCap }[] = [
  { label: 'Plain', start: 'none', end: 'none' },
  { label: 'Arrow', start: 'none', end: 'arrow' },
  { label: 'Solid arrow', start: 'none', end: 'triangle' },
  { label: 'Both ends', start: 'triangle', end: 'triangle' },
  { label: 'Sharp', start: 'tail', end: 'stealth' },
  { label: 'Connector', start: 'circle', end: 'circle' },
  { label: 'Pointer', start: 'dot', end: 'arrow' },
  { label: 'Dotted end', start: 'none', end: 'dots' },
];

/** Button showing a line end; opens a grid of every end style plus a size slider. */
export function CapPicker({ value, size, flip, onChange, onSize, g }: {
  value: LineCap; size: number; flip?: boolean; onChange: (c: LineCap) => void; onSize: (v: number) => void; g: ReturnType<typeof useGesture>;
}) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const label = LINE_CAPS.find((c) => c.v === value)?.label ?? value;
  return (
    <>
      <button className="select cap-btn" title={label} onClick={(e) => setAnchor(anchor ? null : e.currentTarget)}>
        <CapPreview cap={value} flip={flip} size={Math.min(size, 1.6)} />
        <span>{label}</span>
      </button>
      {anchor && (
        <Popover anchor={anchor} onClose={() => setAnchor(null)} width={292} placement="left">
          <div className="cap-grid">
            {LINE_CAPS.map((c) => (
              <button key={c.v} className={`cap-cell ${c.v === value ? 'on' : ''}`} title={c.label} onClick={() => onChange(c.v)}>
                <CapPreview cap={c.v} flip={flip} width={52} />
                <span>{c.label}</span>
              </button>
            ))}
          </div>
          <Field label="Size"><RangeField value={Math.round(size * 100)} min={40} max={400} step={10} unit="%" onChange={(v) => onSize(v / 100)} {...g} /></Field>
        </Popover>
      )}
    </>
  );
}

const LINE_SHAPES: { value: LinePointType; label: string; title: string }[] = [
  { value: 'sharp', label: 'Straight', title: 'Sharp corners at every point' },
  { value: 'round', label: 'Rounded', title: 'Straight segments with rounded corners' },
  { value: 'smooth', label: 'Curved', title: 'A smooth curve through the points' },
];

/** The line's overall shape: the type its middle points share (or what new points get). */
export function lineShape(el: Extract<DesignElement, { type: 'line' }>): LinePointType | 'mixed' {
  const mid = (el.points ?? []).slice(1, -1);
  if (!mid.length) return el.bend ?? 'smooth';
  return mid.every((p) => p.type === mid[0].type) ? mid[0].type : 'mixed';
}

/** Shape, smoothness, points and the selected point of a line (properties panel and toolbar). */
export function LinePointsControls({ el, compact }: { el: Extract<DesignElement, { type: 'line' }>; compact?: boolean }) {
  const st = useEditor.getState();
  const g = useGesture();
  const linePoint = useEditor((s) => s.linePoint);
  const upd = (r: (e: Extract<DesignElement, { type: 'line' }>) => void, merge?: string) => st.updateEl(el.id, (e) => { if (e.type === 'line') r(e as never); }, merge);
  const shape = lineShape(el);
  const pts = el.points ?? [];
  const amount = pts.slice(1, -1).find((p) => p.type !== 'sharp')?.amount ?? DEFAULT_AMOUNT;
  const sel = linePoint?.id === el.id ? pts[linePoint.index] : undefined;
  const setShape = (type: LinePointType) => upd((e) => {
    e.bend = type;
    if (e.points) e.points.forEach((p, i) => { if (i > 0 && i < e.points!.length - 1) p.type = type; });
  });
  const addPoint = () => upd((e) => {
    ensurePoints(e);
    const P = e.points!;
    // Split the longest segment.
    let best = 0;
    let bestLen = -1;
    for (let i = 0; i < P.length - 1; i++) {
      const l = Math.hypot((P[i + 1].x - P[i].x) * e.width, (P[i + 1].y - P[i].y) * e.height);
      if (l > bestLen) { bestLen = l; best = i; }
    }
    const a = P[best];
    const b = P[best + 1];
    // Offset the new point a little so the bend is visible straight away.
    const nx = -(b.y - a.y) * e.height;
    const ny = (b.x - a.x) * e.width;
    const nl = Math.hypot(nx, ny) || 1;
    const off = Math.min(80, bestLen * 0.25);
    P.splice(best + 1, 0, { x: (a.x + b.x) / 2 + (nx / nl) * off / e.width, y: (a.y + b.y) / 2 + (ny / nl) * off / e.height, type: e.bend ?? 'smooth', amount: DEFAULT_AMOUNT });
    refitLine(e);
  });
  return (
    <div className={compact ? 'row' : undefined} style={compact ? { gap: 6 } : { margin: '4px 0 8px' }}>
      {!compact && <div className="label">Shape</div>}
      <Seg value={shape === 'mixed' ? ('' as LinePointType) : shape} onChange={setShape} options={LINE_SHAPES} />
      {!compact && shape !== 'sharp' && pts.length > 2 && (
        <Field label={shape === 'round' ? 'Rounding' : 'Smoothness'}>
          <RangeField value={Math.round(amount * 100)} min={0} max={100} unit="%" onChange={(v) => upd((e) => { e.points?.forEach((p) => { if (p.type !== 'sharp') p.amount = v / 100; }); }, 'lamt')} {...g} />
        </Field>
      )}
      {!compact && (
        <>
          <div className="row" style={{ gap: 6, marginTop: 6 }}>
            <button className="btn sm" onClick={addPoint} title="Add a point in the middle of the longest segment"><Plus size={13} /> Add point</button>
            {pts.length > 2 && <button className="btn sm" title="Remove the middle points" onClick={() => upd((e) => { if (e.points) { e.points = [e.points[0], e.points[e.points.length - 1]]; refitLine(e); } })}>Straighten</button>}
            <span className="small muted">{pts.length || 2} points</span>
          </div>
          <div className="small muted" style={{ marginTop: 6, lineHeight: 1.4 }}>
            Drag the <b>+</b> on the line to add a point and bend it. Drag points to move them; double-click one to switch sharp / rounded / smooth. Delete removes the selected point.
          </div>
          {sel && linePoint && (
            <div className="point-box">
              <div className="row" style={{ justifyContent: 'space-between', marginBottom: 6 }}>
                <b className="small">Point {linePoint.index + 1} of {pts.length}</b>
                {pts.length > 2 && <button className="ibtn sm" title="Delete this point" onClick={() => { upd((e) => { e.points?.splice(linePoint.index, 1); refitLine(e); }); st.set({ linePoint: null }); }}><Trash2 size={13} /></button>}
              </div>
              <Seg block value={sel.type} onChange={(type) => upd((e) => { if (e.points?.[linePoint.index]) e.points[linePoint.index].type = type; })} options={[
                { value: 'sharp', label: 'Sharp' }, { value: 'round', label: 'Rounded' }, { value: 'smooth', label: 'Smooth' },
              ]} />
              {sel.type !== 'sharp' && (
                <div style={{ marginTop: 6 }}>
                  <RangeField value={Math.round((sel.amount ?? DEFAULT_AMOUNT) * 100)} min={0} max={100} unit="%" onChange={(v) => upd((e) => { if (e.points?.[linePoint.index]) e.points[linePoint.index].amount = v / 100; }, 'pamt')} {...g} />
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}

function LineSection({ el }: { el: Extract<DesignElement, { type: 'line' }> }) {
  const st = useEditor.getState();
  const g = useGesture();
  const upd = (r: (e: Extract<DesignElement, { type: 'line' }>) => void, merge?: string) => st.updateEl(el.id, (e) => { if (e.type === 'line') r(e as never); }, merge);
  return (
    <Sect title="Line">
      <Field label="Colour"><ColorInput value={el.stroke.color} onChange={(c) => upd((e) => { e.stroke.color = c; }, 'lc')} {...g} /></Field>
      <Field label="Weight"><RangeField value={el.stroke.width} min={1} max={80} onChange={(w) => upd((e) => { e.stroke.width = w; e.height = Math.max(e.height, w * 4); }, 'lw')} {...g} /></Field>
      <Field label="Style">
        <Seg value={el.stroke.style} onChange={(s) => upd((e) => { e.stroke.style = s; if (s === 'dotted' && e.lineCap === 'butt') e.lineCap = 'round'; })} options={[{ value: 'solid', label: 'Solid' }, { value: 'dashed', label: 'Dash' }, { value: 'dotted', label: 'Dots' }]} />
      </Field>
      <div className="cap-presets">
        {CAP_PRESETS.map((p) => (
          <button key={p.label} className={`cap-preset ${el.startCap === p.start && el.endCap === p.end ? 'on' : ''}`} title={p.label} onClick={() => upd((e) => { e.startCap = p.start; e.endCap = p.end; })}>
            <span style={{ display: 'flex' }}><CapPreview cap={p.start} flip width={26} /><CapPreview cap={p.end} width={26} /></span>
          </button>
        ))}
      </div>
      <Field label="Start">
        <CapPicker value={el.startCap} size={el.startSize ?? 1} flip g={g} onChange={(c) => upd((e) => { e.startCap = c; })} onSize={(v) => upd((e) => { e.startSize = v; }, 'capS')} />
      </Field>
      <Field label="End">
        <CapPicker value={el.endCap} size={el.endSize ?? 1} g={g} onChange={(c) => upd((e) => { e.endCap = c; })} onSize={(v) => upd((e) => { e.endSize = v; }, 'capE')} />
      </Field>
      <div className="row" style={{ justifyContent: 'flex-end', margin: '-2px 0 6px' }}>
        <button className="btn sm ghost" title="Swap the start and end" onClick={() => upd((e) => {
          const [a, b, sa, sb] = [e.startCap, e.endCap, e.startSize, e.endSize];
          e.startCap = b; e.endCap = a; e.startSize = sb; e.endSize = sa;
        })}><ArrowLeftRight size={13} /> Swap ends</button>
      </div>
      <LinePointsControls el={el} />
      {!el.points?.length && (
        <Field label="Bend"><RangeField value={Math.round(el.curve * 100)} min={-100} max={100} onChange={(v) => upd((e) => { e.curve = v / 100; e.height = Math.max(24, Math.abs(v / 100) * e.width * 0.6 + e.stroke.width * 4); }, 'curve')} {...g} /></Field>
      )}
      <Field label="Line tips">
        <Seg value={el.lineCap} onChange={(c) => upd((e) => { e.lineCap = c; })} options={[{ value: 'butt', label: 'Flat' }, { value: 'round', label: 'Round' }, { value: 'square', label: 'Square' }]} />
      </Field>
    </Sect>
  );
}

// ─────────── chart ───────────
function ChartSection({ el }: { el: ChartElement }) {
  const st = useEditor.getState();
  const g = useGesture();
  const upd = (r: (e: ChartElement) => void, merge?: string) => st.updateEl(el.id, (e) => { if (e.type === 'chart') r(e as never); }, merge);
  const pie = el.chartType === 'pie' || el.chartType === 'donut';
  const progress = el.chartType === 'progress';
  return (
    <Sect title="Chart">
      <Field label="Type">
        <select className="select" value={el.chartType} onChange={(e) => upd((c) => { c.chartType = e.target.value as ChartElement['chartType']; })}>
          <option value="bar">Column</option><option value="hbar">Bar</option><option value="stacked">Stacked column</option>
          <option value="line">Line</option><option value="area">Area</option><option value="pie">Pie</option>
          <option value="donut">Donut</option><option value="radar">Radar</option><option value="progress">Progress ring</option>
        </select>
      </Field>
      <input className="input" placeholder="Chart title (optional)" value={el.options.title ?? ''} onChange={(e) => upd((c) => { c.options.title = e.target.value; }, 'ctitle')} onKeyDown={(e) => e.stopPropagation()} style={{ marginBottom: 8 }} />
      <div className="label">Data</div>
      <div style={{ overflowX: 'auto', marginBottom: 8 }}>
        <table style={{ borderCollapse: 'collapse', fontSize: 12 }}>
          <thead>
            <tr>
              <th />
              {el.series.map((s, si) => (
                <th key={si} style={{ padding: 2 }}>
                  <div className="row" style={{ gap: 3 }}>
                    <ColorInput value={s.color} size="sm" onChange={(c) => upd((x) => { x.series[si].color = c; }, 'scol')} {...g} />
                    <input className="input" style={{ height: 26, width: 70 }} value={s.name} onChange={(e) => upd((x) => { x.series[si].name = e.target.value; }, 'sname')} onKeyDown={(e) => e.stopPropagation()} />
                    {!pie && !progress && el.series.length > 1 && <button className="ibtn sm" onClick={() => upd((x) => { x.series.splice(si, 1); })}><Minus size={12} /></button>}
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {(progress ? ['Value %'] : el.labels).map((l, li) => (
              <tr key={li}>
                <td style={{ padding: 2 }}>
                  {progress ? <span className="small muted">Percent</span> : (
                    <input className="input" style={{ height: 26, width: 74 }} value={l} onChange={(e) => upd((x) => { x.labels[li] = e.target.value; }, 'lbl')} onKeyDown={(e) => e.stopPropagation()} />
                  )}
                </td>
                {el.series.map((s, si) => (
                  <td key={si} style={{ padding: 2 }}>
                    <NumberField value={s.values[li] ?? 0} precision={2} onChange={(v) => upd((x) => { x.series[si].values[li] = v; }, `v${si}-${li}`)} width={96} {...g} />
                  </td>
                ))}
                {!progress && <td><button className="ibtn sm" onClick={() => upd((x) => { x.labels.splice(li, 1); x.series.forEach((s) => s.values.splice(li, 1)); })}><Minus size={12} /></button></td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!progress && (
        <div className="row" style={{ marginBottom: 8 }}>
          <button className="btn sm" onClick={() => upd((x) => { x.labels.push(`Item ${x.labels.length + 1}`); x.series.forEach((s) => s.values.push(10)); })}><Plus size={13} /> Row</button>
          {!pie && <button className="btn sm" onClick={() => upd((x) => { x.series.push({ name: `Series ${x.series.length + 1}`, color: pieColors('#7c3aed', x.series.length + 1)[x.series.length], values: x.labels.map(() => 10) }); })}><Plus size={13} /> Series</button>}
        </div>
      )}
      <Field label="Legend"><Toggle on={el.options.legend} onChange={(v) => upd((x) => { x.options.legend = v; })} /></Field>
      <Field label="Values"><Toggle on={el.options.values} onChange={(v) => upd((x) => { x.options.values = v; })} /></Field>
      {!pie && <Field label="Grid & axes"><Toggle on={el.options.grid} onChange={(v) => upd((x) => { x.options.grid = v; x.options.axisLabels = v; })} /></Field>}
      {(el.chartType === 'line' || el.chartType === 'area') && <Field label="Smooth"><Toggle on={el.options.smooth} onChange={(v) => upd((x) => { x.options.smooth = v; })} /></Field>}
      <Field label="Grow in"><Toggle on={el.options.growIn} onChange={(v) => upd((x) => { x.options.growIn = v; })} title="Animate data when the page plays" /></Field>
      {el.chartType === 'donut' && <Field label="Hole"><RangeField value={el.options.donutHole} min={0.1} max={0.9} step={0.01} precision={2} onChange={(v) => upd((x) => { x.options.donutHole = v; }, 'hole')} {...g} /></Field>}
      {(el.chartType === 'bar' || el.chartType === 'hbar' || el.chartType === 'stacked') && <Field label="Bar radius"><RangeField value={el.options.barRadius} min={0} max={40} onChange={(v) => upd((x) => { x.options.barRadius = v; }, 'br')} {...g} /></Field>}
      <div style={{ marginBottom: 6 }}><FontPicker value={el.options.fontFamily} onChange={(f) => upd((x) => { x.options.fontFamily = f; })} /></div>
      <div className="row">
        <NumberField label="Size" value={el.options.fontSize} min={6} onChange={(v) => upd((x) => { x.options.fontSize = v; }, 'cfs')} {...g} />
        <ColorInput value={el.options.textColor} onChange={(c) => upd((x) => { x.options.textColor = c; }, 'ctc')} {...g} title="Text colour" />
        <ColorInput value={el.options.gridColor} onChange={(c) => upd((x) => { x.options.gridColor = c; }, 'cgc')} {...g} title="Grid colour" />
      </div>
    </Sect>
  );
}

// ─────────── table ───────────
function TableSection({ el }: { el: Extract<DesignElement, { type: 'table' }> }) {
  const st = useEditor.getState();
  const g = useGesture();
  const upd = (r: (e: Extract<DesignElement, { type: 'table' }>) => void, merge?: string) => st.updateEl(el.id, (e) => { if (e.type === 'table') r(e as never); }, merge);
  const s = el.style;
  return (
    <Sect title="Table">
      <div className="small muted" style={{ marginBottom: 8 }}>Double-click a cell to edit it.</div>
      <div className="grid2" style={{ marginBottom: 8 }}>
        <div className="row"><span className="small muted">Rows {el.cells.length}</span>
          <button className="ibtn sm" onClick={() => upd((t) => { t.cells.push(t.cells[0].map(() => '')); t.rowHeights.push(1); })}><Plus size={13} /></button>
          <button className="ibtn sm" disabled={el.cells.length <= 1} onClick={() => upd((t) => { t.cells.pop(); t.rowHeights.pop(); })}><Minus size={13} /></button>
        </div>
        <div className="row"><span className="small muted">Cols {el.cells[0]?.length}</span>
          <button className="ibtn sm" onClick={() => upd((t) => { t.cells.forEach((r) => r.push('')); t.colWidths.push(1); })}><Plus size={13} /></button>
          <button className="ibtn sm" disabled={(el.cells[0]?.length ?? 0) <= 1} onClick={() => upd((t) => { t.cells.forEach((r) => r.pop()); t.colWidths.pop(); })}><Minus size={13} /></button>
        </div>
      </div>
      <div style={{ marginBottom: 6 }}><FontPicker value={s.fontFamily} onChange={(f) => upd((t) => { t.style.fontFamily = f; })} /></div>
      <div className="grid2" style={{ marginBottom: 6 }}>
        <NumberField label="Size" value={s.fontSize} min={6} onChange={(v) => upd((t) => { t.style.fontSize = v; }, 'tfs')} {...g} />
        <NumberField label="Pad" value={s.padding} min={0} onChange={(v) => upd((t) => { t.style.padding = v; }, 'tpad')} {...g} />
      </div>
      <Field label="Align"><Seg value={s.align} onChange={(align) => upd((t) => { t.style.align = align; })} options={[{ value: 'left', label: <AlignLeft size={14} /> }, { value: 'center', label: <AlignCenter size={14} /> }, { value: 'right', label: <AlignRight size={14} /> }]} /></Field>
      <Field label="Header row"><Toggle on={s.headerRow} onChange={(v) => upd((t) => { t.style.headerRow = v; })} />
        <ColorInput value={s.headerFill} onChange={(c) => upd((t) => { t.style.headerFill = c; }, 'thf')} {...g} title="Header fill" />
        <ColorInput value={s.headerColor} onChange={(c) => upd((t) => { t.style.headerColor = c; }, 'thc')} {...g} title="Header text" />
      </Field>
      <Field label="Cells">
        <ColorInput value={s.fill} onChange={(c) => upd((t) => { t.style.fill = c; }, 'tf')} {...g} title="Fill" />
        <ColorInput value={s.color} onChange={(c) => upd((t) => { t.style.color = c; }, 'tc')} {...g} title="Text" />
        <span className="small muted">Bands</span>
        <Toggle on={!!s.altFill} onChange={(v) => upd((t) => { t.style.altFill = v ? '#f5f3ff' : null; })} />
        {s.altFill && <ColorInput value={s.altFill} onChange={(c) => upd((t) => { t.style.altFill = c; }, 'taf')} {...g} />}
      </Field>
      <Field label="Borders">
        <ColorInput value={s.borderColor} onChange={(c) => upd((t) => { t.style.borderColor = c; }, 'tbc')} {...g} />
        <NumberField value={s.borderWidth} min={0} unit="px" onChange={(v) => upd((t) => { t.style.borderWidth = v; }, 'tbw')} {...g} />
        <NumberField label="R" value={s.radius} min={0} onChange={(v) => upd((t) => { t.style.radius = v; }, 'trad')} {...g} />
      </Field>
    </Sect>
  );
}

// ─────────── effects (all elements) ───────────
function EffectsSection({ els, first }: { els: DesignElement[]; first: DesignElement }) {
  const st = useEditor.getState();
  const g = useGesture();
  const ids = els.map((e) => e.id);
  const upd = (r: (e: DesignElement) => void, merge?: string) => st.updateEls(ids, r as never, merge);
  const isMedia = first.type === 'image' || first.type === 'video';
  return (
    <Sect title="Appearance">
      <Field label="Opacity">
        <RangeField value={Math.round(first.opacity * 100)} min={0} max={100} unit="%" onChange={(v) => { if (els.length === 1) st.setGeometry(first.id, { opacity: v / 100 }, 'op'); else upd((e) => { e.opacity = v / 100; }, 'op'); }} {...g} />
      </Field>
      <Field label="Blend">
        <select className="select" value={first.blendMode ?? 'normal'} onChange={(e) => upd((x) => { x.blendMode = e.target.value === 'normal' ? undefined : e.target.value; })}>
          {BLEND_MODES.map((b) => <option key={b} value={b}>{b}</option>)}
        </select>
      </Field>
      <Field label="Shadow">
        <Toggle on={!!first.shadow} onChange={(on) => upd((e) => { e.shadow = on ? { x: 0, y: 12, blur: 30, spread: 0, color: '#00000040' } : null; })} />
        {first.shadow && <ColorInput value={first.shadow.color} onChange={(c) => upd((e) => { if (e.shadow) e.shadow.color = c; }, 'shc')} {...g} />}
      </Field>
      {first.shadow && (
        <div className="grid3" style={{ marginBottom: 8 }}>
          <NumberField label="X" value={first.shadow.x} onChange={(v) => upd((e) => { if (e.shadow) e.shadow.x = v; }, 'shx')} {...g} />
          <NumberField label="Y" value={first.shadow.y} onChange={(v) => upd((e) => { if (e.shadow) e.shadow.y = v; }, 'shy')} {...g} />
          <NumberField label="Blur" value={first.shadow.blur} min={0} onChange={(v) => upd((e) => { if (e.shadow) e.shadow.blur = v; }, 'shb')} {...g} />
        </div>
      )}
      {!isMedia && (
        <>
          <Field label="Blur"><RangeField value={first.filters?.blur ?? 0} min={0} max={60} step={0.5} precision={1} onChange={(v) => upd((e) => { e.filters = { ...(e.filters ?? {}), blur: v }; }, 'eblur')} {...g} /></Field>
          <Field label="Hue"><RangeField value={first.filters?.hue ?? 0} min={-180} max={180} onChange={(v) => upd((e) => { e.filters = { ...(e.filters ?? {}), hue: v }; }, 'ehue')} {...g} /></Field>
          <Field label="Brightness"><RangeField value={first.filters?.brightness ?? 100} min={0} max={200} onChange={(v) => upd((e) => { e.filters = { ...(e.filters ?? {}), brightness: v }; }, 'ebr')} {...g} /></Field>
        </>
      )}
    </Sect>
  );
}

function TimingSection({ el }: { el: DesignElement }) {
  const st = useEditor.getState();
  const g = useGesture();
  const duration = useEditor((s) => (s.design.pages.find((p) => p.id === s.pageId) ?? s.design.pages[0]).duration);
  const t = el.timing;
  return (
    <Sect title="Timing" action={<Toggle on={!!t} onChange={(on) => st.updateEl(el.id, (e) => { e.timing = on ? { start: 0, end: null } : null; })} title="Show only during part of the page" />}>
      {t ? (
        <>
          <div className="grid2">
            <NumberField label="In" unit="s" precision={2} step={0.1} min={0} value={t.start / 1000} onChange={(v) => st.updateEl(el.id, (e) => { if (e.timing) e.timing.start = Math.round(v * 1000); }, 'tin')} {...g} />
            <NumberField label="Out" unit="s" precision={2} step={0.1} min={0} value={(t.end ?? duration) / 1000} onChange={(v) => st.updateEl(el.id, (e) => { if (e.timing) e.timing.end = Math.round(v * 1000); }, 'tout')} {...g} />
          </div>
          <div className="small muted" style={{ marginTop: 6 }}>Drag the grey bar in the timeline to adjust visually.</div>
        </>
      ) : (
        <div className="small muted">Element is visible for the whole page. Turn on to make it appear and disappear at exact times.</div>
      )}
      {el.link && <div className="chip accent" style={{ marginTop: 8 }}><Link2 size={12} /> Has a link</div>}
      {el.hidden && <button className="btn sm" onClick={() => st.updateEl(el.id, (e) => { e.hidden = false; })}><Eye size={13} /> Show</button>}
    </Sect>
  );
}
