// Workspace layout menu (presets + sizes) and panel resize handles.
import { useState } from 'react';
import { LayoutDashboard, RotateCcw } from 'lucide-react';
import { useLayout, PRESETS, LIMITS, type PresetId, type WorkspaceLayout } from '../store/layout';
import { Popover, Toggle, Seg, dragPointer } from '../ui/ui';

/** Drag handle on a panel edge. `dir` = +1 if dragging right makes the panel bigger. */
export function Resizer({ prop, dir, edge, title }: { prop: 'leftWidth' | 'rightWidth' | 'pagesSize'; dir: 1 | -1; edge: 'left' | 'right'; title?: string }) {
  return (
    <div className="resizer-slot">
      <div
        className={`resizer ${edge}`}
        title={title ?? 'Drag to resize'}
        onPointerDown={(e) => {
          e.preventDefault();
          const v0 = useLayout.getState().layout[prop];
          document.body.classList.add('resizing');
          dragPointer(e, (dx) => useLayout.getState().update({ [prop]: v0 + dx * dir }), () => document.body.classList.remove('resizing'));
        }}
        onDoubleClick={() => {
          const p = PRESETS.find((x) => x.id === useLayout.getState().preset) ?? PRESETS[0];
          useLayout.getState().update({ [prop]: p.layout[prop] });
        }}
      />
    </div>
  );
}

/** Horizontal drag handle (top edge of the pages strip). */
export function RowResizer({ prop, title }: { prop: 'pagesSize' | 'timelineHeight'; title?: string }) {
  return (
    <div
      className="row-resizer"
      title={title ?? 'Drag to resize'}
      onPointerDown={(e) => {
        e.preventDefault();
        const v0 = useLayout.getState().layout[prop];
        document.body.classList.add('resizing-row');
        dragPointer(e, (_dx, dy) => useLayout.getState().update({ [prop]: v0 - dy }), () => document.body.classList.remove('resizing-row'));
      }}
    />
  );
}

function Diagram({ l }: { l: WorkspaceLayout }) {
  // Tiny picture of the layout: rail, tools, canvas, properties, pages.
  const W = 120;
  const H = 72;
  const rail = l.railLabels ? 8 : 5;
  const left = (l.leftWidth / 1400) * W;
  const right = l.autoHideInspector ? 0 : (l.rightWidth / 1400) * W;
  const side = l.pagesPos === 'side' ? (l.pagesSize + 30) / 1400 * W : 0;
  const bottom = l.pagesPos === 'bottom' ? Math.max(6, (l.pagesSize + 40) / 900 * H) : 0;
  const top = l.compact ? 5 : 7;
  const areaH = H - top - bottom;
  const parts: { x: number; w: number; c: string }[] = [];
  const seq = l.mirrored
    ? [{ w: right, c: 'var(--accent)' }, { w: side, c: 'var(--text-3)' }, { w: -1, c: 'canvas' }, { w: left, c: 'var(--text-2)' }, { w: rail, c: 'var(--text)' }]
    : [{ w: rail, c: 'var(--text)' }, { w: left, c: 'var(--text-2)' }, { w: side, c: 'var(--text-3)' }, { w: -1, c: 'canvas' }, { w: right, c: 'var(--accent)' }];
  const fixed = seq.reduce((a, s) => a + Math.max(0, s.w), 0);
  let x = 0;
  for (const s of seq) {
    const w = s.w < 0 ? W - fixed : s.w;
    if (w > 0) parts.push({ x, w, c: s.c });
    x += w;
  }
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" style={{ display: 'block', borderRadius: 6, background: 'var(--panel-3)' }}>
      <rect x={0} y={0} width={W} height={top} fill="var(--border-strong)" opacity={0.7} />
      {parts.map((p, i) => p.c === 'canvas'
        ? <g key={i}><rect x={p.x} y={top} width={p.w} height={areaH} fill="var(--canvas-bg)" /><rect x={p.x + p.w * 0.15} y={top + areaH * 0.2} width={p.w * 0.7} height={areaH * 0.6} rx={1.5} fill="#fff" stroke="var(--border-strong)" strokeWidth={0.6} /></g>
        : <rect key={i} x={p.x + 0.5} y={top + 0.5} width={Math.max(0, p.w - 1)} height={areaH - 1} rx={1.5} fill={p.c} opacity={p.c === 'var(--text)' ? 0.55 : 0.32} />)}
      {bottom > 0 && <rect x={0} y={H - bottom} width={W} height={bottom} fill="var(--text-3)" opacity={0.28} />}
      {l.floatingToolbar && (() => {
        const c = parts.find((p) => p.c === 'canvas');
        return c ? <rect x={c.x + c.w * 0.18} y={top + 2.5} width={c.w * 0.64} height={5} rx={2.5} fill="var(--accent)" opacity={0.75} /> : null;
      })()}
    </svg>
  );
}

function Slider({ label, prop }: { label: string; prop: keyof typeof LIMITS }) {
  const v = useLayout((s) => s.layout[prop]);
  const update = useLayout((s) => s.update);
  const [a, b] = LIMITS[prop];
  return (
    <label className="ws-slider">
      <span>{label}</span>
      <input type="range" min={a} max={b} value={v} onChange={(e) => update({ [prop]: Number(e.target.value) })} />
      <span className="muted">{v}px</span>
    </label>
  );
}

export function WorkspaceMenu() {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const preset = useLayout((s) => s.preset);
  const layout = useLayout((s) => s.layout);
  const custom = useLayout((s) => s.custom);
  const { applyPreset, update, reset } = useLayout.getState();
  const cards: { id: PresetId; label: string; hint: string; l: WorkspaceLayout }[] = [
    ...PRESETS.map((p) => ({ id: p.id as PresetId, label: p.label, hint: p.hint, l: p.layout })),
    { id: 'custom', label: 'Custom', hint: custom ? 'Your own sizes — saved automatically' : 'Resize any panel to make your own', l: custom ?? layout },
  ];
  return (
    <>
      <button className={`ibtn ${anchor ? 'active' : ''}`} title="Workspace layout: presets and panel sizes" onClick={(e) => setAnchor(anchor ? null : e.currentTarget)}><LayoutDashboard size={17} /></button>
      {anchor && (
        <Popover anchor={anchor} onClose={() => setAnchor(null)} width={400}>
          <div className="ws-menu">
            <div className="row" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
              <b>Workspace layout</b>
              <button className="btn sm ghost" onClick={reset} title="Back to the default layout"><RotateCcw size={13} /> Reset</button>
            </div>
            <div className="ws-presets">
              {cards.map((c) => (
                <button key={c.id} className={`ws-preset ${preset === c.id ? 'on' : ''}`} title={c.hint} disabled={c.id === 'custom' && !custom} onClick={() => applyPreset(c.id)}>
                  <Diagram l={c.l} />
                  <span>{c.label}</span>
                </button>
              ))}
            </div>
            <div className="small muted" style={{ margin: '4px 0 10px' }}>
              Tip: drag the edge of any panel to resize it. Double-click an edge to reset it. Changes are saved as <b>Custom</b> on this device.
            </div>
            <Slider label="Tools panel" prop="leftWidth" />
            <Slider label="Properties panel" prop="rightWidth" />
            <Slider label="Page thumbnails" prop="pagesSize" />
            <Slider label="Timeline" prop="timelineHeight" />
            <div className="ws-opts">
              <span>Pages</span>
              <Seg value={layout.pagesPos} onChange={(v) => update({ pagesPos: v, pagesSize: v === 'side' ? Math.max(layout.pagesSize, 120) : Math.min(layout.pagesSize, 110) })} options={[{ value: 'bottom', label: 'Below canvas' }, { value: 'side', label: 'Beside canvas' }]} />
              <span>Swap sides</span>
              <Toggle on={layout.mirrored} onChange={(v) => update({ mirrored: v })} title="Tools on the right, properties on the left" />
              <span>Tool labels</span>
              <Toggle on={layout.railLabels} onChange={(v) => update({ railLabels: v })} title="Show names under the tool icons" />
              <span>Compact</span>
              <Toggle on={layout.compact} onChange={(v) => update({ compact: v })} title="Tighter spacing, more room for the canvas" />
              <span>Floating toolbar</span>
              <Toggle on={layout.floatingToolbar} onChange={(v) => update({ floatingToolbar: v })} title="Canva-style toolbar above the canvas with the settings of what's selected" />
              <span>Properties panel</span>
              <Seg value={layout.autoHideInspector ? 'auto' : 'always'} onChange={(v) => update({ autoHideInspector: v === 'auto' })} options={[{ value: 'always', label: 'Always shown' }, { value: 'auto', label: 'When needed' }]} />
            </div>
          </div>
        </Popover>
      )}
    </>
  );
}
