import { useState } from 'react';
import { Copy, Trash2, EyeOff, Eye, Plus, Maximize, Flag, X } from 'lucide-react';
import { useEditor } from '../store/editor';
import type { TransitionType } from '../lib/types';
import { NumberField, Seg, Toggle, Field } from '../ui/ui';
import { FillInput } from '../ui/color';
import { Sect, useGesture } from './DesignPanel';
import { EasingSelect } from './AnimatePanel';
import { DESIGN_PRESETS } from '../lib/defaults';
import { pageContentEnd, walkElements } from '../lib/animation/engine';
import { scaleElementContent } from '../lib/geometry';
import type { DesignElement } from '../lib/types';

export const TRANSITIONS: { v: TransitionType; label: string; dir?: boolean }[] = [
  { v: 'none', label: 'None' }, { v: 'fade', label: 'Fade' }, { v: 'fadeBlack', label: 'Through black' }, { v: 'morph', label: 'Morph ✨' },
  { v: 'slide', label: 'Slide', dir: true }, { v: 'push', label: 'Push', dir: true }, { v: 'cover', label: 'Cover', dir: true },
  { v: 'reveal', label: 'Reveal', dir: true }, { v: 'wipe', label: 'Wipe', dir: true }, { v: 'split', label: 'Split', dir: true },
  { v: 'zoom', label: 'Zoom in' }, { v: 'zoomOut', label: 'Zoom out' }, { v: 'iris', label: 'Circle' }, { v: 'blur', label: 'Blur' },
  { v: 'flip', label: 'Flip 3D', dir: true }, { v: 'cube', label: 'Cube 3D', dir: true }, { v: 'stack', label: 'Stack', dir: true },
  { v: 'rotate', label: 'Rotate' }, { v: 'glitch', label: 'Glitch' },
];

export function PagePanel() {
  const design = useEditor((s) => s.design);
  const page = useEditor((s) => s.page());
  const st = useEditor.getState();
  const g = useGesture();
  const idx = design.pages.indexOf(page);
  const [w, setW] = useState(design.width);
  const [h, setH] = useState(design.height);
  const [scaleContent, setScaleContent] = useState(true);
  const t = page.transition;
  const contentEnd = pageContentEnd(page);
  const animPreview = useEditor((s) => s.animPreview);
  const bgSelected = useEditor((s) => s.bgSelected);
  const stops = page.stops ?? [];

  const resize = (nw: number, nh: number) => {
    const sx = nw / design.width;
    const sy = nh / design.height;
    st.commit((d) => {
      d.width = Math.round(nw);
      d.height = Math.round(nh);
      if (!scaleContent) return;
      const s = Math.min(sx, sy);
      const ox = (nw - design.width * s) / 2;
      const oy = (nh - design.height * s) / 2;
      for (const p of d.pages) {
        for (const el of p.elements as DesignElement[]) {
          el.x = el.x * s + ox;
          el.y = el.y * s + oy;
          el.width *= s;
          el.height *= s;
          scaleElementContent(el, s, s);
        }
        walkElements(p.elements as DesignElement[], (el) => {
          if (el.keyframes) for (const [k, kfs] of Object.entries(el.keyframes)) {
            if (!kfs) continue;
            if (k === 'x') kfs.forEach((kf) => (kf.v = Number(kf.v) * s + ox));
            if (k === 'y') kfs.forEach((kf) => (kf.v = Number(kf.v) * s + oy));
            if (k === 'width' || k === 'height') kfs.forEach((kf) => (kf.v = Number(kf.v) * s));
          }
        });
      }
    });
    setW(Math.round(nw));
    setH(Math.round(nh));
  };

  return (
    <div>
      {bgSelected && (
        <Sect k="background-selected" title="Background" action={<button className="ibtn sm" title="Deselect (Esc)" onClick={() => st.set({ bgSelected: false })}><X size={14} /></button>}>
          <Field label="Fill"><FillInput value={page.background} backgrounds allowImage onChange={(f) => st.updatePage((p) => { p.background = f; }, 'bg')} {...g} /></Field>
          <div className="row" style={{ gap: 6 }}>
            <button className="btn sm" onClick={() => st.updatePage((p) => { p.background = { type: 'solid', color: '#ffffff' }; })}>Reset to white</button>
            <button className="btn sm" onClick={() => st.commit((d) => { for (const p of d.pages) p.background = structuredClone(page.background) as never; })}>Use on all pages</button>
          </div>
        </Sect>
      )}
      <Sect title={`Page ${idx + 1}`} action={
        <div className="row" style={{ gap: 0 }}>
          <button className="ibtn sm" title="Duplicate page" onClick={() => st.duplicatePage(page.id)}><Copy size={14} /></button>
          <button className="ibtn sm" title={page.hidden ? 'Show page' : 'Hide page in presentations'} onClick={() => st.updatePage((p) => { p.hidden = !p.hidden; })}>{page.hidden ? <Eye size={14} /> : <EyeOff size={14} />}</button>
          <button className="ibtn sm" title="Delete page" disabled={design.pages.length <= 1} onClick={() => st.deletePage(page.id)}><Trash2 size={14} /></button>
        </div>
      }>
        <input className="input" placeholder="Page title (optional)" value={page.name ?? ''} onChange={(e) => st.updatePage((p) => { p.name = e.target.value || undefined; }, 'pname')} onKeyDown={(e) => e.stopPropagation()} style={{ marginBottom: 8 }} />
        <Field label="Background"><FillInput value={page.background} backgrounds onChange={(f) => st.updatePage((p) => { p.background = f; }, 'bg')} {...g} /></Field>
        <Field label="Duration">
          <NumberField value={page.duration / 1000} unit="s" min={0.5} step={0.5} precision={1} onChange={(v) => st.updatePage((p) => { p.duration = Math.round(v * 1000); p.stops?.forEach((x) => { x.t = Math.min(x.t, p.duration); }); }, 'pdur')} {...g} />
          {contentEnd > page.duration && <button className="btn sm" title="Make the page long enough for its animations" onClick={() => st.updatePage((p) => { p.duration = Math.ceil((contentEnd + 800) / 500) * 500; })}>Fit</button>}
        </Field>
        <Field label="Advance">
          <Seg value={page.advance ?? 'click'} onChange={(advance) => st.updatePage((p) => { p.advance = advance; })} options={[{ value: 'click', label: 'On click' }, { value: 'auto', label: 'Auto' }]} />
        </Field>
      </Sect>
      <Sect
        title={`Pause points${stops.length ? ` (${stops.length})` : ''}`}
        action={<button className="ibtn sm" title="Add a pause at the playhead (M)" onClick={() => { st.addStop(); st.set({ timelineOpen: true }); }}><Plus size={14} /></button>}
      >
        {!stops.length && (
          <div className="small muted" style={{ lineHeight: 1.45 }}>
            A pause point freezes the page at that moment until you press a key or click — when presenting, previewing, and in share links. Add one at the playhead with <b>Pause here</b> in the timeline, or press <b>M</b>.
          </div>
        )}
        {stops.map((x, i) => (
          <div key={x.id} className="row" style={{ marginBottom: 6, gap: 4 }}>
            <Flag size={13} color="#f97316" fill="#f97316" style={{ flex: 'none' }} />
            <NumberField value={x.t / 1000} unit="s" min={0} max={page.duration / 1000} step={0.1} precision={2} onChange={(v) => st.updateStop(x.id, { t: v * 1000 }, 'stopt' + x.id)} width={74} title="When the pause happens" />
            <input className="input" style={{ flex: 1, minWidth: 0, height: 28 }} placeholder={`Pause ${i + 1}`} value={x.label ?? ''} maxLength={60} onChange={(e) => st.updateStop(x.id, { label: e.target.value || undefined }, 'stoplabel' + x.id)} onKeyDown={(e) => e.stopPropagation()} />
            <NumberField value={(x.hold ?? 0) / 1000} unit="s" min={0} max={600} step={0.5} precision={1} onChange={(v) => st.updateStop(x.id, { hold: Math.round(v * 1000) }, 'stophold' + x.id)} width={64} title="In exported videos, hold the frame this long (a file can't wait for a key)" />
            <button className="ibtn sm" title="Remove pause" onClick={() => st.removeStop(x.id)}><Trash2 size={13} /></button>
          </div>
        ))}
        {stops.length > 0 && <div className="small muted">Last field: how long exported videos hold the frame (0 = no pause in the file).</div>}
      </Sect>
      <Sect title="Transition into this page">
        <div className="grid3" style={{ marginBottom: 8 }}>
          {TRANSITIONS.map((x) => (
            <button key={x.v} className={`btn sm ${t.type === x.v ? 'active' : ''}`} onClick={() => st.updatePage((p) => { p.transition.type = x.v; })}>{x.label}</button>
          ))}
        </div>
        {t.type !== 'none' && (
          <>
            <Field label="Length"><NumberField value={t.duration / 1000} unit="s" min={0.1} step={0.1} precision={2} onChange={(v) => st.updatePage((p) => { p.transition.duration = Math.round(v * 1000); }, 'tdur')} {...g} /></Field>
            <Field label="Easing"><EasingSelect value={t.easing} onChange={(easing) => st.updatePage((p) => { p.transition.easing = easing; })} /></Field>
            {TRANSITIONS.find((x) => x.v === t.type)?.dir && (
              <Field label="Direction">
                <Seg value={t.direction} onChange={(direction) => st.updatePage((p) => { p.transition.direction = direction; })} options={[{ value: 'left', label: '←' }, { value: 'right', label: '→' }, { value: 'up', label: '↑' }, { value: 'down', label: '↓' }]} />
              </Field>
            )}
            {t.type === 'morph' && <div className="small muted" style={{ marginBottom: 8 }}>Morph smoothly moves, resizes and recolours matching elements from the previous page. Duplicate a page, then change positions, sizes and colours. Elements match by layer name, by being duplicated, or by identical text/image.</div>}
          </>
        )}
        <button className="btn sm block" onClick={() => st.commit((d) => { for (const p of d.pages) p.transition = { ...page.transition }; })}>Apply to all pages</button>
      </Sect>
      <Sect title="Speaker notes">
        <textarea className="input" rows={4} placeholder="Notes only you see in presenter view…" value={page.notes} onChange={(e) => st.updatePage((p) => { p.notes = e.target.value; }, 'notes')} onKeyDown={(e) => e.stopPropagation()} />
      </Sect>
      <Sect title="Design size" action={<span className="small muted">{design.width} × {design.height}</span>}>
        <select className="select" value="" onChange={(e) => {
          const p = DESIGN_PRESETS.find((x) => x.id === e.target.value);
          if (p) resize(p.width, p.height);
        }} style={{ marginBottom: 8 }}>
          <option value="">Resize to…</option>
          {DESIGN_PRESETS.map((p) => <option key={p.id} value={p.id}>{p.label} ({p.width}×{p.height})</option>)}
        </select>
        <div className="row" style={{ marginBottom: 8 }}>
          <NumberField label="W" value={w} min={16} max={20000} onChange={setW} />
          <NumberField label="H" value={h} min={16} max={20000} onChange={setH} />
          <button className="btn sm" onClick={() => resize(w, h)}><Maximize size={13} /> Apply</button>
        </div>
        <Field label="Scale content"><Toggle on={scaleContent} onChange={setScaleContent} /></Field>
      </Sect>
      <Sect title="Canvas & playback">
        <Field label="Animations"><Toggle on={animPreview} onChange={(v) => st.set({ animPreview: v })} title="Show animation effects on the canvas while editing with the timeline open (A). Play always shows them." /></Field>
        <Field label="Snap"><Toggle on={design.settings.snap} onChange={(v) => st.commit((d) => { d.settings.snap = v; })} title="Smart guides & snapping" /></Field>
        <Field label="Grid"><Toggle on={design.settings.grid} onChange={(v) => st.commit((d) => { d.settings.grid = v; })} />
          {design.settings.grid && <NumberField value={design.settings.gridSize} min={4} onChange={(v) => st.commit((d) => { d.settings.gridSize = v; }, { merge: 'grid' })} unit="px" />}
        </Field>
        <Field label="Autoplay"><Toggle on={design.settings.autoplay} onChange={(v) => st.commit((d) => { d.settings.autoplay = v; })} title="View links play pages automatically like a video" /></Field>
        <Field label="Loop"><Toggle on={design.settings.loop} onChange={(v) => st.commit((d) => { d.settings.loop = v; })} /></Field>
      </Sect>
      <button className="btn block" onClick={() => st.addPage(page.id)}><Plus size={14} /> Add page</button>
    </div>
  );
}
