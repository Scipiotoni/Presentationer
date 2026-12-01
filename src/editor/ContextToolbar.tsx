// Canva-style contextual toolbar above the canvas: the most used settings for whatever is selected.
// Deeper settings open the properties panel.
import { useState, type ReactNode } from 'react';
import {
  Bold, Italic, Underline, Strikethrough, CaseSensitive, AlignLeft, AlignCenter, AlignRight, AlignJustify, List, ListOrdered,
  Sparkles, Move, Droplet, SlidersHorizontal, Copy, Lock, Unlock, Trash2, Minus, Plus, Crop, FlipHorizontal, FlipVertical,
  ChevronsUp, ChevronsDown, ArrowUp, ArrowDown, AlignStartVertical, AlignCenterVertical, AlignEndVertical, AlignStartHorizontal,
  AlignCenterHorizontal, AlignEndHorizontal, Group, Ungroup, Square, Clock, Layers, Wand2, MoveHorizontal,
  MousePointerClick, Link2, CreditCard, ExternalLink,
} from 'lucide-react';
import { useEditor } from '../store/editor';
import type { DesignElement, TextStyle } from '../lib/types';
import { findElement } from '../lib/animation/engine';
import { ELEMENT_LABELS } from '../lib/defaults';
import { NumberField, RangeField, Popover, Seg } from '../ui/ui';
import { ColorInput, FillInput } from '../ui/color';
import { FontPicker } from './FontPicker';
import { SpacingControls, CapPicker, LinePointsControls, useGesture } from './DesignPanel';
import { ImageAIButtons } from './imageAI';

type Tab = 'design' | 'animate' | 'interact' | 'page';
const openPanel = (tab: Tab) => useEditor.getState().set({ rightTab: tab, inspectorOpen: true });

/** Toolbar button that opens a popover. */
function Pop({ icon, label, title, children, width = 260, active }: { icon?: ReactNode; label?: ReactNode; title: string; children: ReactNode; width?: number; active?: boolean }) {
  const [a, setA] = useState<HTMLElement | null>(null);
  return (
    <>
      <button className={`tb-btn ${a || active ? 'on' : ''}`} title={title} onClick={(e) => setA(a ? null : e.currentTarget)}>{icon}{label && <span>{label}</span>}</button>
      {a && <Popover anchor={a} onClose={() => setA(null)} width={width}>{children}</Popover>}
    </>
  );
}

const Sep = () => <span className="tb-sep" />;

function textStyleOf(el: DesignElement): TextStyle | null {
  if (el.type === 'text') return el.style;
  if (el.type === 'shape' && el.text) return el.text.style;
  return null;
}

function TextTools({ els }: { els: DesignElement[] }) {
  const st = useEditor.getState();
  const g = useGesture();
  const style = textStyleOf(els[0])!;
  const setStyle = (patch: Partial<TextStyle>, merge?: string) =>
    st.updateEls(els.map((e) => e.id), (e) => {
      if (e.type === 'text') Object.assign(e.style, patch);
      if (e.type === 'shape' && e.text) Object.assign(e.text.style, patch);
    }, merge);
  const aligns = ['left', 'center', 'right', 'justify'] as const;
  const AlignIcon = { left: AlignLeft, center: AlignCenter, right: AlignRight, justify: AlignJustify }[style.align];
  const nextList = style.list === 'bullet' ? 'number' : style.list === 'number' ? 'none' : 'bullet';
  return (
    <>
      <div className="tb-font"><FontPicker value={style.fontFamily} onChange={(fontFamily) => setStyle({ fontFamily })} /></div>
      <div className="tb-size">
        <button className="tb-btn sm" title="Smaller" onClick={() => setStyle({ fontSize: Math.max(1, Math.round(style.fontSize - (style.fontSize > 40 ? 4 : 1))) })}><Minus size={13} /></button>
        <NumberField value={style.fontSize} min={1} precision={0} onChange={(fontSize) => setStyle({ fontSize }, 'fs')} width={54} {...g} />
        <button className="tb-btn sm" title="Bigger" onClick={() => setStyle({ fontSize: Math.round(style.fontSize + (style.fontSize >= 40 ? 4 : 1)) })}><Plus size={13} /></button>
      </div>
      <ColorInput value={style.color} onChange={(color) => setStyle({ color, gradient: null }, 'tc')} {...g} title="Text colour" />
      <button className={`tb-btn ${style.fontWeight >= 700 ? 'on' : ''}`} title="Bold" onClick={() => setStyle({ fontWeight: style.fontWeight >= 700 ? 400 : 700 })}><Bold size={15} /></button>
      <button className={`tb-btn ${style.italic ? 'on' : ''}`} title="Italic" onClick={() => setStyle({ italic: !style.italic })}><Italic size={15} /></button>
      <button className={`tb-btn ${style.underline ? 'on' : ''}`} title="Underline" onClick={() => setStyle({ underline: !style.underline })}><Underline size={15} /></button>
      <button className={`tb-btn ${style.strike ? 'on' : ''}`} title="Strikethrough" onClick={() => setStyle({ strike: !style.strike })}><Strikethrough size={15} /></button>
      <button className={`tb-btn ${style.transform === 'uppercase' ? 'on' : ''}`} title="Uppercase" onClick={() => setStyle({ transform: style.transform === 'uppercase' ? 'none' : 'uppercase' })}><CaseSensitive size={16} /></button>
      <button className="tb-btn" title={`Alignment: ${style.align} (click to change)`} onClick={() => setStyle({ align: aligns[(aligns.indexOf(style.align) + 1) % aligns.length] })}><AlignIcon size={15} /></button>
      <button className={`tb-btn ${style.list && style.list !== 'none' ? 'on' : ''}`} title={`List: ${style.list ?? 'none'} (click to change)`} onClick={() => setStyle({ list: nextList })}>{style.list === 'number' ? <ListOrdered size={15} /> : <List size={15} />}</button>
      <Pop icon={<MoveHorizontal size={15} />} label="Spacing" title="Letter and line spacing" width={270}>
        <SpacingControls style={style} setStyle={setStyle} g={g} />
      </Pop>
    </>
  );
}

function PositionPop({ els }: { els: DesignElement[] }) {
  const st = useEditor.getState();
  const g = useGesture();
  const one = els.length === 1 ? els[0] : null;
  return (
    <Pop icon={<Move size={15} />} label="Position" title="Arrange, align and size" width={276}>
      <div className="label">Arrange</div>
      <div className="grid2" style={{ marginBottom: 8 }}>
        <button className="btn sm" onClick={() => st.reorder('forward')}><ArrowUp size={13} /> Forward</button>
        <button className="btn sm" onClick={() => st.reorder('backward')}><ArrowDown size={13} /> Backward</button>
        <button className="btn sm" onClick={() => st.reorder('front')}><ChevronsUp size={13} /> To front</button>
        <button className="btn sm" onClick={() => st.reorder('back')}><ChevronsDown size={13} /> To back</button>
      </div>
      <div className="label">{one ? 'Align to page' : 'Align'}</div>
      <div className="row" style={{ gap: 2, marginBottom: 8 }}>
        <button className="ibtn" title="Left" onClick={() => st.align('left')}><AlignStartVertical size={16} /></button>
        <button className="ibtn" title="Centre" onClick={() => st.align('centerH')}><AlignCenterVertical size={16} /></button>
        <button className="ibtn" title="Right" onClick={() => st.align('right')}><AlignEndVertical size={16} /></button>
        <button className="ibtn" title="Top" onClick={() => st.align('top')}><AlignStartHorizontal size={16} /></button>
        <button className="ibtn" title="Middle" onClick={() => st.align('middle')}><AlignCenterHorizontal size={16} /></button>
        <button className="ibtn" title="Bottom" onClick={() => st.align('bottom')}><AlignEndHorizontal size={16} /></button>
      </div>
      {one && (
        <>
          <div className="label">Size & position</div>
          <div className="grid2">
            <NumberField label="X" value={one.x} onChange={(x) => st.setGeometry(one.id, { x }, 'x')} {...g} />
            <NumberField label="Y" value={one.y} onChange={(y) => st.setGeometry(one.id, { y }, 'y')} {...g} />
            <NumberField label="W" value={one.width} min={1} onChange={(width) => st.setGeometry(one.id, { width }, 'w')} {...g} />
            <NumberField label="H" value={one.height} min={1} onChange={(height) => st.setGeometry(one.id, { height }, 'h')} {...g} />
            <NumberField label="↻" unit="°" value={one.rotation} precision={1} onChange={(rotation) => st.setGeometry(one.id, { rotation }, 'r')} {...g} />
          </div>
        </>
      )}
    </Pop>
  );
}

function TransparencyPop({ els }: { els: DesignElement[] }) {
  const st = useEditor.getState();
  const g = useGesture();
  const v = Math.round(els[0].opacity * 100);
  return (
    <Pop icon={<Droplet size={15} />} title={`Transparency (${v}%)`} width={240}>
      <div className="label">Transparency</div>
      <RangeField value={v} min={0} max={100} unit="%" onChange={(n) => st.updateEls(els.map((e) => e.id), (e) => { e.opacity = n / 100; }, 'op')} {...g} />
    </Pop>
  );
}

function TypeTools({ el }: { el: DesignElement }) {
  const st = useEditor.getState();
  const embedActive = useEditor((s) => s.embedActive);
  const g = useGesture();
  const upd = (r: (e: DesignElement) => void, merge?: string) => st.updateEl(el.id, r as never, merge);
  switch (el.type) {
    case 'shape':
      return (
        <>
          <FillInput value={el.fill} allowImage onChange={(f) => upd((e) => { if (e.type === 'shape') e.fill = f; }, 'fill')} {...g} />
          <Pop icon={<Square size={15} />} label="Border" title="Border" width={250}>
            <div className="label">Border</div>
            <div className="row" style={{ marginBottom: 8 }}>
              <ColorInput value={el.stroke?.color ?? '#111827'} onChange={(color) => upd((e) => { if (e.type === 'shape') e.stroke = { width: e.stroke?.width || 4, style: e.stroke?.style ?? 'solid', color }; }, 'sc')} {...g} />
              <NumberField value={el.stroke?.width ?? 0} min={0} max={80} unit="px" onChange={(w) => upd((e) => { if (e.type === 'shape') e.stroke = w > 0 ? { color: e.stroke?.color ?? '#111827', style: e.stroke?.style ?? 'solid', width: w } : null; }, 'sw')} {...g} />
            </div>
            <Seg value={el.stroke?.style ?? 'solid'} onChange={(style) => upd((e) => { if (e.type === 'shape') e.stroke = { color: e.stroke?.color ?? '#111827', width: e.stroke?.width || 4, style }; })} options={[{ value: 'solid', label: 'Solid' }, { value: 'dashed', label: 'Dash' }, { value: 'dotted', label: 'Dots' }]} />
            {el.params.radius !== undefined || el.shape === 'rect' || el.shape === 'roundRect' ? (
              <>
                <div className="label" style={{ marginTop: 8 }}>Corner rounding</div>
                <RangeField value={Math.round(el.params.radius ?? 0)} min={0} max={Math.round(Math.min(el.width, el.height) / 2)} onChange={(radius) => upd((e) => { if (e.type === 'shape') { e.params = { ...e.params, radius }; if (e.shape === 'rect' && radius > 0) e.shape = 'roundRect'; } }, 'rad')} {...g} />
              </>
            ) : null}
          </Pop>
          {el.text && <><Sep /><TextTools els={[el]} /></>}
        </>
      );
    case 'text':
      return <TextTools els={[el]} />;
    case 'image':
      return (
        <>
          <ImageAIButtons el={el} />
          <button className="tb-btn" title="Crop" onClick={() => st.set({ cropId: el.id })}><Crop size={15} /><span>Crop</span></button>
          <button className="tb-btn" title="Flip horizontally" onClick={() => upd((e) => { e.flipX = !e.flipX; })}><FlipHorizontal size={15} /></button>
          <button className="tb-btn" title="Flip vertically" onClick={() => upd((e) => { e.flipY = !e.flipY; })}><FlipVertical size={15} /></button>
          <button className="tb-btn" title="Filters and adjustments" onClick={() => openPanel('design')}><SlidersHorizontal size={15} /><span>Adjust</span></button>
        </>
      );
    case 'line':
      return (
        <>
          <ColorInput value={el.stroke.color} onChange={(c) => upd((e) => { if (e.type === 'line') e.stroke.color = c; }, 'lc')} {...g} title="Line colour" />
          <NumberField value={el.stroke.width} min={1} max={80} unit="px" width={70} onChange={(w) => upd((e) => { if (e.type === 'line') { e.stroke.width = w; e.height = Math.max(e.height, w * 4); } }, 'lw')} {...g} />
          <Seg value={el.stroke.style} onChange={(s) => upd((e) => { if (e.type === 'line') e.stroke.style = s; })} options={[{ value: 'solid', label: '—' }, { value: 'dashed', label: '- -' }, { value: 'dotted', label: '···' }]} />
          <LinePointsControls el={el} compact />
          <div className="tb-cap"><CapPicker value={el.startCap} size={el.startSize ?? 1} flip g={g} onChange={(c) => upd((e) => { if (e.type === 'line') e.startCap = c; })} onSize={(v) => upd((e) => { if (e.type === 'line') e.startSize = v; }, 'capS')} /></div>
          <div className="tb-cap"><CapPicker value={el.endCap} size={el.endSize ?? 1} g={g} onChange={(c) => upd((e) => { if (e.type === 'line') e.endCap = c; })} onSize={(v) => upd((e) => { if (e.type === 'line') e.endSize = v; }, 'capE')} /></div>
        </>
      );
    case 'icon':
      return el.multicolor ? null : <ColorInput value={el.color} onChange={(c) => upd((e) => { if (e.type === 'icon') e.color = c; }, 'icolor')} {...g} title="Colour" />;
    case 'path':
      return <ColorInput value={el.stroke?.color ?? '#000'} onChange={(c) => upd((e) => { if (e.type === 'path') e.stroke = { ...(e.stroke ?? { width: 4, style: 'solid' }), color: c }; }, 'pstroke')} {...g} title="Stroke colour" />;
    case 'qr':
      return (
        <>
          <ColorInput value={el.fg} onChange={(c) => upd((x) => { if (x.type === 'qr') x.fg = c; }, 'qrfg')} {...g} title="Code colour" />
          <ColorInput value={el.bg} onChange={(c) => upd((x) => { if (x.type === 'qr') x.bg = c; }, 'qrbg')} {...g} title="Background" />
        </>
      );
    case 'embed':
      return (
        <>
          {!el.card && (
            <button className={`tb-btn ${embedActive === el.id ? 'on' : ''}`} title="Use the embed on the canvas: scroll, pan, play (or double-click it)"
              onClick={() => st.set({ embedActive: embedActive === el.id ? null : el.id })}><MousePointerClick size={15} /><span>Use</span></button>
          )}
          <button className="tb-btn" title="Change the link, map place, zoom or view" onClick={() => openPanel('design')}><Link2 size={15} /><span>Edit link</span></button>
          <button className={`tb-btn ${el.card ? 'on' : ''}`} title="Show as a link card instead of the live page" onClick={() => upd((e) => { if (e.type === 'embed') e.card = !e.card; })}><CreditCard size={15} /><span>Card</span></button>
          <a className="tb-btn" href={el.sourceUrl} target="_blank" rel="noopener noreferrer" title="Open in a new tab"><ExternalLink size={15} /></a>
        </>
      );
    case 'chart': case 'table':
      return <button className="tb-btn" onClick={() => openPanel('design')}><SlidersHorizontal size={15} /><span>Edit {el.type === 'chart' ? 'chart' : 'table'}</span></button>;
    default:
      return null;
  }
}

function PageTools() {
  const page = useEditor((s) => s.page());
  const bgSelected = useEditor((s) => s.bgSelected);
  const st = useEditor.getState();
  const g = useGesture();
  const bg = page.background;
  return (
    <>
      <span className="tb-label">{bgSelected ? 'Background' : 'Page'}</span>
      <FillInput value={bg} backgrounds allowImage onChange={(f) => st.updatePage((p) => { p.background = f; }, 'bg')} {...g} />
      {bgSelected && bg.type === 'image' && (
        <button className="tb-btn" title="Remove the background image" onClick={() => st.updatePage((p) => { p.background = { type: 'solid', color: '#ffffff' }; })}><Trash2 size={15} /><span>Remove image</span></button>
      )}
      {bgSelected && bg.type !== 'image' && !(bg.type === 'solid' && bg.color.toLowerCase() === '#ffffff') && (
        <button className="tb-btn" title="Reset to a white background (Delete)" onClick={() => st.updatePage((p) => { p.background = { type: 'solid', color: '#ffffff' }; })}><Trash2 size={15} /><span>Clear</span></button>
      )}
      <div className="tb-size" title="How long the page plays">
        <Clock size={14} className="muted" />
        <NumberField value={page.duration / 1000} unit="s" min={0.5} step={0.5} precision={1} width={70} onChange={(v) => st.updatePage((p) => { p.duration = Math.round(v * 1000); }, 'pdur')} {...g} />
      </div>
      <button className="tb-btn" onClick={() => openPanel('animate')} title="Animate this page"><Sparkles size={15} /><span>Animate</span></button>
      <button className="tb-btn" onClick={() => openPanel('page')} title="Transition, pause points, notes and size"><Layers size={15} /><span>Page settings</span></button>
    </>
  );
}

export function ContextToolbar() {
  const selection = useEditor((s) => s.selection);
  const page = useEditor((s) => s.page());
  const readOnly = useEditor((s) => s.readOnly);
  const editingText = useEditor((s) => s.editingTextId);
  if (readOnly) return null;
  const els = selection.map((id) => findElement(page.elements, id)).filter(Boolean) as DesignElement[];
  const st = useEditor.getState();
  const first = els[0];
  const multi = els.length > 1;
  const allText = els.length > 0 && els.every((e) => textStyleOf(e));
  const locked = els.some((e) => e.locked);
  return (
    <div className="ctx-row">
      <div className="ctx-bar" key={first ? first.id : 'page'}>
        {!first && <PageTools />}
        {first && (
          <>
            {!multi && <span className="tb-label">{ELEMENT_LABELS[first.type]}</span>}
            {multi && <span className="tb-label">{els.length} selected</span>}
            {!multi ? <TypeTools el={first} /> : allText ? <TextTools els={els} /> : null}
            {multi && <button className="tb-btn" title="Group (Ctrl+G)" onClick={() => st.groupSelection()}><Group size={15} /><span>Group</span></button>}
            {!multi && first.type === 'group' && <button className="tb-btn" title="Ungroup" onClick={() => st.ungroupSelection()}><Ungroup size={15} /><span>Ungroup</span></button>}
            <Sep />
            <button className="tb-btn" title="Animate" onClick={() => openPanel('animate')}><Sparkles size={15} /><span>Animate</span></button>
            {!multi && <button className="tb-btn" title="Make it a button: links, actions, hover" onClick={() => openPanel('interact')}><Wand2 size={15} /><span>Interact</span></button>}
            <PositionPop els={els} />
            <TransparencyPop els={els} />
            <button className="tb-btn" title="All settings" onClick={() => openPanel('design')}><SlidersHorizontal size={15} /></button>
            <Sep />
            <button className="tb-btn" title="Duplicate (Ctrl+D)" onClick={() => st.duplicateSelection()}><Copy size={15} /></button>
            <button className="tb-btn" title={locked ? 'Unlock' : 'Lock'} onClick={() => st.updateEls(selection, (e) => { e.locked = !locked; })}>{locked ? <Lock size={15} /> : <Unlock size={15} />}</button>
            <button className="tb-btn danger" title="Delete" disabled={locked} onClick={() => st.deleteSelection()}><Trash2 size={15} /></button>
          </>
        )}
        {editingText && <span className="small muted" style={{ paddingRight: 6 }}>Editing text</span>}
      </div>
    </div>
  );
}
