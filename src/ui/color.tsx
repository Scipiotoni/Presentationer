import { useMemo, useRef, useState } from 'react';
import { Pipette, Plus, Trash2 } from 'lucide-react';
import type { Fill, GradientStop } from '../lib/types';
import { hsvToRgb, parseColor, rgbToHsv, toHex, PRESET_COLORS, PALETTES } from '../lib/color';
import { fillToCss, fillToStyle, GRADIENT_PRESETS, BACKGROUND_PRESETS } from '../lib/fill';
import { Popover, Seg, NumberField, dragPointer } from './ui';
import { useApp } from '../store/app';
import { useEditor } from '../store/editor';
import { walkElements } from '../lib/animation/engine';

export function Swatch({ color, fill, onClick, selected, size, title }: { color?: string; fill?: Fill; onClick?: (e: React.MouseEvent<HTMLButtonElement>) => void; selected?: boolean; size?: 'sm' | 'lg'; title?: string }) {
  return (
    <button type="button" className={`swatch ${size ?? ''} ${selected ? 'selected' : ''}`} onClick={onClick} title={title ?? color}>
      <i style={fill ? fillToStyle(fill) : { background: color }} />
    </button>
  );
}

/** Colours already used in the open design. */
export function useDocColors() {
  const design = useEditor((s) => s.design);
  return useMemo(() => {
    const set = new Set<string>();
    const add = (c?: string) => c && /^#/.test(c) && set.add(c.toLowerCase().slice(0, 7));
    for (const p of design.pages) {
      if (p.background.type === 'solid') add(p.background.color);
      walkElements(p.elements, (el) => {
        if (el.type === 'text') add(el.style.color);
        if ((el.type === 'shape' || el.type === 'path') && el.fill.type === 'solid') add(el.fill.color);
        if (el.type === 'shape' && el.text) add(el.text.style.color);
        if (el.type === 'icon' && !el.multicolor) add(el.color);
        if (el.type === 'line') add(el.stroke.color);
      });
      if (set.size > 24) break;
    }
    return [...set].slice(0, 24);
  }, [design]);
}

export function ColorPicker({ value, onChange, onStart, onEnd, alpha = true }: { value: string; onChange: (c: string) => void; onStart?: () => void; onEnd?: () => void; alpha?: boolean }) {
  const rgba = parseColor(value);
  const hsv0 = rgbToHsv(rgba);
  const [hue, setHue] = useState(hsv0.h);
  const hsv = { ...hsv0, h: hsv0.s === 0 || hsv0.v === 0 ? hue : hsv0.h };
  const [hex, setHex] = useState(toHex(rgba));
  const svRef = useRef<HTMLDivElement>(null);
  const docColors = useDocColors();
  const brand = useApp((s) => s.brand);
  const recent = useApp((s) => s.recentColors);
  const pushRecent = useApp((s) => s.pushRecentColor);

  const emit = (h: number, s: number, v: number, a = rgba.a) => {
    const c = toHex({ ...hsvToRgb(h, s, v), a });
    setHex(c);
    onChange(c);
  };
  const svDrag = (e: React.PointerEvent) => {
    const r = svRef.current!.getBoundingClientRect();
    onStart?.();
    const at = (x: number, y: number) => emit(hsv.h, Math.min(1, Math.max(0, (x - r.left) / r.width)), Math.min(1, Math.max(0, 1 - (y - r.top) / r.height)));
    at(e.clientX, e.clientY);
    dragPointer(e, (_dx, _dy, ev) => at(ev.clientX, ev.clientY), () => { onEnd?.(); pushRecent(toHex(parseColor(value))); });
  };
  const barDrag = (e: React.PointerEvent, kind: 'hue' | 'alpha') => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    onStart?.();
    const at = (x: number) => {
      const t = Math.min(1, Math.max(0, (x - r.left) / r.width));
      if (kind === 'hue') { setHue(t * 359.9); emit(t * 359.9, hsv.s, hsv.v); }
      else emit(hsv.h, hsv.s, hsv.v, Math.round(t * 100) / 100);
    };
    at(e.clientX);
    dragPointer(e, (_dx, _dy, ev) => at(ev.clientX), () => onEnd?.());
  };
  const pick = (c: string) => {
    setHex(c);
    onChange(c);
    pushRecent(c);
  };
  const eyedrop = async () => {
    const ED = (window as unknown as { EyeDropper?: new () => { open: () => Promise<{ sRGBHex: string }> } }).EyeDropper;
    if (!ED) return;
    try {
      const r = await new ED().open();
      pick(r.sRGBHex);
    } catch { /* cancelled */ }
  };
  const solid = toHex({ ...rgba, a: 1 });
  return (
    <div className="color-pop">
      <div ref={svRef} className="sv-box" onPointerDown={svDrag} style={{ background: `linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, hsl(${hsv.h} 100% 50%))` }}>
        <div className="knob" style={{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%`, background: solid }} />
      </div>
      <div className="hue-bar" onPointerDown={(e) => barDrag(e, 'hue')}>
        <div className="knob" style={{ left: `${(hsv.h / 360) * 100}%`, background: `hsl(${hsv.h} 100% 50%)` }} />
      </div>
      {alpha && (
        <div className="alpha-bar swatch" style={{ width: '100%', height: 12, borderRadius: 6 }} onPointerDown={(e) => barDrag(e, 'alpha')}>
          <i style={{ background: `linear-gradient(90deg, transparent, ${solid})` }} />
          <div className="knob" style={{ left: `${rgba.a * 100}%`, background: solid }} />
        </div>
      )}
      <div className="row" style={{ marginTop: 10 }}>
        <input className="input" value={hex} onChange={(e) => setHex(e.target.value)} onBlur={() => /^#[0-9a-f]{3,8}$/i.test(hex) && pick(hex)} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter' && /^#[0-9a-f]{3,8}$/i.test(hex)) pick(hex); }} />
        {'EyeDropper' in window && <button className="ibtn" title="Pick a colour from the screen" onClick={eyedrop}><Pipette size={16} /></button>}
      </div>
      {docColors.length > 0 && <SwatchRow title="Document colours" colors={docColors} onPick={pick} />}
      {brand?.colors?.length ? <SwatchRow title="Brand colours" colors={brand.colors} onPick={pick} /> : null}
      {recent.length > 0 && <SwatchRow title="Recent" colors={recent} onPick={pick} />}
      <SwatchRow title="Default" colors={PRESET_COLORS} onPick={pick} />
    </div>
  );
}

function SwatchRow({ title, colors, onPick }: { title: string; colors: string[]; onPick: (c: string) => void }) {
  return (
    <>
      <div className="label" style={{ marginTop: 10 }}>{title}</div>
      <div className="row wrap" style={{ gap: 5 }}>
        {colors.map((c, i) => <Swatch key={c + i} color={c} size="sm" onClick={() => onPick(c)} />)}
      </div>
    </>
  );
}

export function ColorInput({ value, onChange, onStart, onEnd, alpha, size, title }: { value: string; onChange: (c: string) => void; onStart?: () => void; onEnd?: () => void; alpha?: boolean; size?: 'sm' | 'lg'; title?: string }) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  return (
    <>
      <Swatch color={value} size={size} title={title} onClick={(e) => setAnchor(anchor ? null : e.currentTarget)} />
      {anchor && (
        <Popover anchor={anchor} onClose={() => setAnchor(null)} placement="left">
          <ColorPicker value={value} onChange={onChange} onStart={onStart} onEnd={onEnd} alpha={alpha} />
        </Popover>
      )}
    </>
  );
}

// ─────────── fill editor (solid / gradient / image) ───────────
export function FillEditor({ value, onChange, onStart, onEnd, allowImage = true, allowNone = true, backgrounds }: {
  value: Fill;
  onChange: (f: Fill) => void;
  onStart?: () => void;
  onEnd?: () => void;
  allowImage?: boolean;
  allowNone?: boolean;
  backgrounds?: boolean;
}) {
  const mode = value.type === 'linear' || value.type === 'radial' || value.type === 'conic' ? 'gradient' : value.type;
  const [sel, setSel] = useState(0);
  const toGradient = (): Fill => {
    const c = value.type === 'solid' ? value.color : '#7c3aed';
    return { type: 'linear', angle: 135, stops: [{ offset: 0, color: c }, { offset: 1, color: '#ec4899' }] };
  };
  const opts = [
    ...(allowNone ? [{ value: 'none', label: 'None' }] : []),
    { value: 'solid', label: 'Solid' },
    { value: 'gradient', label: 'Gradient' },
    ...(allowImage ? [{ value: 'image', label: 'Image' }] : []),
  ] as { value: string; label: string }[];
  return (
    <div style={{ width: 268 }}>
      <Seg
        block
        value={mode}
        options={opts}
        onChange={(m) => {
          if (m === 'none') onChange({ type: 'none' });
          if (m === 'solid') onChange({ type: 'solid', color: value.type === 'linear' || value.type === 'radial' || value.type === 'conic' ? value.stops[0].color : '#7c3aed' });
          if (m === 'gradient') onChange(toGradient());
          if (m === 'image') onChange({ type: 'image', src: BACKGROUND_PRESETS[0].fill.type === 'image' ? BACKGROUND_PRESETS[0].fill.src : '', fit: 'cover' });
        }}
      />
      <div style={{ marginTop: 10 }}>
        {value.type === 'solid' && <ColorPicker value={value.color} onChange={(c) => onChange({ type: 'solid', color: c })} onStart={onStart} onEnd={onEnd} />}
        {(value.type === 'linear' || value.type === 'radial' || value.type === 'conic') && (
          <GradientEditor value={value} onChange={onChange} sel={Math.min(sel, value.stops.length - 1)} setSel={setSel} onStart={onStart} onEnd={onEnd} />
        )}
        {value.type === 'image' && (
          <div>
            <div className="field"><span>Fit</span>
              <Seg value={value.fit} options={[{ value: 'cover', label: 'Fill' }, { value: 'contain', label: 'Fit' }, { value: 'tile', label: 'Tile' }]} onChange={(fit) => onChange({ ...value, fit })} />
            </div>
            {value.fit === 'tile' && <div className="field"><span>Tile size</span><NumberField value={value.scale ?? 1} step={0.05} precision={2} min={0.05} onChange={(scale) => onChange({ ...value, scale })} /></div>}
            <div className="field"><span>Image URL</span><input className="input" value={value.src.startsWith('data:') ? '(generated)' : value.src} onChange={(e) => onChange({ ...value, src: e.target.value })} onKeyDown={(e) => e.stopPropagation()} /></div>
            <div className="small muted">Tip: drag any photo from the Photos panel onto the page background.</div>
          </div>
        )}
      </div>
      {(backgrounds || value.type === 'image') && (
        <>
          <div className="label" style={{ marginTop: 12 }}>Patterns & meshes</div>
          <div className="row wrap" style={{ gap: 5 }}>
            {BACKGROUND_PRESETS.map((b) => <Swatch key={b.label} fill={b.fill} title={b.label} onClick={() => onChange(b.fill)} />)}
          </div>
        </>
      )}
      <div className="label" style={{ marginTop: 12 }}>Gradients</div>
      <div className="row wrap" style={{ gap: 5 }}>
        {GRADIENT_PRESETS.map((g, i) => <Swatch key={i} fill={g} onClick={() => onChange(g)} />)}
      </div>
      <div className="label" style={{ marginTop: 12 }}>Palettes</div>
      {PALETTES.slice(0, 6).map((p) => (
        <div key={p.name} className="row" style={{ gap: 3, marginBottom: 4 }} title={p.name}>
          {p.colors.map((c) => <Swatch key={c} color={c} size="sm" onClick={() => onChange({ type: 'solid', color: c })} />)}
        </div>
      ))}
    </div>
  );
}

function GradientEditor({ value, onChange, sel, setSel, onStart, onEnd }: {
  value: Extract<Fill, { stops: GradientStop[] }>;
  onChange: (f: Fill) => void;
  sel: number;
  setSel: (i: number) => void;
  onStart?: () => void;
  onEnd?: () => void;
}) {
  const barRef = useRef<HTMLDivElement>(null);
  const stops = value.stops;
  const setStops = (s: GradientStop[]) => onChange({ ...value, stops: s } as Fill);
  const linearCss = fillToCss({ type: 'linear', angle: 90, stops });
  return (
    <div>
      <div className="row" style={{ marginBottom: 6 }}>
        <Seg
          value={value.type}
          options={[{ value: 'linear', label: 'Linear' }, { value: 'radial', label: 'Radial' }, { value: 'conic', label: 'Conic' }]}
          onChange={(t) => onChange(t === 'linear' ? { type: 'linear', angle: 'angle' in value ? value.angle : 135, stops } : t === 'radial' ? { type: 'radial', cx: 0.5, cy: 0.5, stops } : { type: 'conic', angle: 0, cx: 0.5, cy: 0.5, stops })}
        />
        <div className="spacer" />
        {(value.type === 'linear' || value.type === 'conic') && (
          <NumberField label="∠" value={value.angle} unit="°" onChange={(angle) => onChange({ ...value, angle } as Fill)} width={84} onStart={onStart} onEnd={onEnd} />
        )}
      </div>
      <div
        ref={barRef}
        className="grad-bar swatch"
        style={{ width: 'auto' }}
        onPointerDown={(e) => {
          if (e.target !== e.currentTarget && !(e.target as HTMLElement).tagName.match(/^I$/)) return;
          const r = barRef.current!.getBoundingClientRect();
          const offset = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
          const next = [...stops, { offset, color: stops[sel]?.color ?? '#ffffff' }].sort((a, b) => a.offset - b.offset);
          setStops(next);
          setSel(next.findIndex((s) => s.offset === offset));
        }}
      >
        <i style={{ background: linearCss }} />
        {stops.map((s, i) => (
          <div
            key={i}
            className={`grad-stop ${i === sel ? 'on' : ''}`}
            style={{ left: `${s.offset * 100}%`, background: s.color }}
            onPointerDown={(e) => {
              e.stopPropagation();
              setSel(i);
              const r = barRef.current!.getBoundingClientRect();
              onStart?.();
              dragPointer(e, (_dx, _dy, ev) => {
                const offset = Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width));
                setStops(stops.map((st, j) => (j === i ? { ...st, offset } : st)));
              }, () => onEnd?.());
            }}
          />
        ))}
      </div>
      <div className="row" style={{ marginBottom: 8 }}>
        <span className="small muted">Click the bar to add a stop</span>
        <div className="spacer" />
        <button className="ibtn sm" title="Add stop" onClick={() => setStops([...stops, { offset: 0.5, color: '#ffffff' }].sort((a, b) => a.offset - b.offset))}><Plus size={14} /></button>
        <button className="ibtn sm" title="Remove stop" disabled={stops.length <= 2} onClick={() => { setStops(stops.filter((_, j) => j !== sel)); setSel(0); }}><Trash2 size={14} /></button>
      </div>
      {stops[sel] && (
        <ColorPicker value={stops[sel].color} onStart={onStart} onEnd={onEnd} onChange={(c) => setStops(stops.map((st, j) => (j === sel ? { ...st, color: c } : st)))} />
      )}
    </div>
  );
}

export function FillInput({ value, onChange, onStart, onEnd, allowImage, allowNone, backgrounds, size }: {
  value: Fill; onChange: (f: Fill) => void; onStart?: () => void; onEnd?: () => void; allowImage?: boolean; allowNone?: boolean; backgrounds?: boolean; size?: 'sm' | 'lg';
}) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  return (
    <>
      <Swatch fill={value} size={size} onClick={(e) => setAnchor(anchor ? null : e.currentTarget)} />
      {anchor && (
        <Popover anchor={anchor} onClose={() => setAnchor(null)} placement="left">
          <FillEditor value={value} onChange={onChange} onStart={onStart} onEnd={onEnd} allowImage={allowImage} allowNone={allowNone} backgrounds={backgrounds} />
        </Popover>
      )}
    </>
  );
}
