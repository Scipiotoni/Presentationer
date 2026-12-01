import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Play, Trash2, GripVertical, MousePointerClick, Link2, Clock, Wand2, Repeat, Diamond, Plus, PenTool, Zap, X, Eye, EyeOff,
} from 'lucide-react';
import { useEditor } from '../store/editor';
import type { Animation, AnimKind, AnimProp, Direction, DesignElement, Page } from '../lib/types';
import {
  ALL_PRESETS, EFFECTS, KIND_COLORS, PAGE_STYLES, effectLabel, makePathPreset, IDENTITY, type PresetItem, type AnimState,
} from '../lib/animation/presets';
import { animCss, PageView } from '../render/PageView';
import { EASING_GROUPS, getEasing } from '../lib/easing';
import { KEYFRAME_PROPS, buildSchedule, findElement, applyKeyframes, propValue, effectState } from '../lib/animation/engine';
import { newAnimation, elementLabel } from '../lib/defaults';
import { NumberField, RangeField, Seg, Toggle, Field } from '../ui/ui';
import { ColorInput } from '../ui/color';
import { Sect, useGesture } from './DesignPanel';
import { formatTime } from '../lib/util';

const KIND_LABEL: Record<AnimKind, string> = { entrance: 'Enter', emphasis: 'Emphasis', exit: 'Exit', motion: 'Motion' };

export function EasingCurve({ name, size = 34 }: { name: string; size?: number }) {
  const fn = getEasing(name);
  const pts = Array.from({ length: 31 }, (_, i) => {
    const t = i / 30;
    return `${4 + t * (size - 8)},${size - 6 - fn(t) * (size - 14)}`;
  }).join(' ');
  return (
    <svg width={size} height={size} style={{ flex: 'none', background: 'var(--panel-2)', borderRadius: 6, border: '1px solid var(--border)' }}>
      <polyline points={pts} fill="none" stroke="var(--accent)" strokeWidth={2} />
    </svg>
  );
}

export function EasingSelect({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const custom = value.startsWith('cubic-bezier');
  return (
    <div style={{ width: '100%' }}>
      <div className="row">
        <select className="select" value={EASING_GROUPS.some((g) => g.items.some((i) => i.id === value)) ? value : custom ? 'cubic-bezier(0.7,0,0.2,1)' : value} onChange={(e) => onChange(e.target.value)}>
          {EASING_GROUPS.map((g) => (
            <optgroup key={g.label} label={g.label}>
              {g.items.map((i) => <option key={i.id} value={i.id}>{i.label}</option>)}
            </optgroup>
          ))}
        </select>
        <EasingCurve name={value} />
      </div>
      {custom && (
        <input className="input" style={{ marginTop: 6, fontFamily: 'monospace', fontSize: 11 }} value={value} onChange={(e) => onChange(e.target.value)} onKeyDown={(e) => e.stopPropagation()} title="cubic-bezier(x1,y1,x2,y2)" />
      )}
    </div>
  );
}

/** Tiny looping demo of an animation preset, drawn with the real animation engine. */
function AnimDemo({ p, active }: { p: PresetItem; active: boolean }) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const a = newAnimation('demo', { kind: p.kind, effect: p.effect, easing: p.easing, duration: p.duration, direction: p.direction, amount: p.amount === undefined ? undefined : p.kind === 'motion' ? p.amount : Math.min(p.amount, p.effect === 'zoom' || p.effect === 'grow' ? p.amount : 14) });
    if (p.kind === 'motion') a.path = makePathPreset(p.pathPreset ?? 'line', p.direction ?? 'right', 16);
    const ctx = { dir: 'left' as const, x: 9, y: 4, w: 16, h: 16, pageW: 34, pageH: 24 };
    const apply = (prog: number) => {
      const st = effectState(a, prog, ctx);
      const c = animCss({ ...IDENTITY, ...st, tx: (st.tx ?? 0) * (p.kind === 'motion' ? 0.6 : 1), ty: (st.ty ?? 0) * (p.kind === 'motion' ? 0.6 : 1) } as AnimState);
      el.style.transform = [c.outer, c.inner].filter(Boolean).join(' ');
      el.style.opacity = String(c.opacity);
      el.style.filter = c.filter;
      el.style.clipPath = c.clip ?? '';
      el.style.transformOrigin = c.origin;
    };
    if (!active) {
      apply(p.kind === 'entrance' ? 1 : p.kind === 'exit' ? 0 : 0.5);
      return;
    }
    let raf = 0;
    const t0 = performance.now();
    const dur = Math.max(400, Math.min(p.duration, 2000));
    const tick = (now: number) => {
      const t = ((now - t0) % (dur + 500)) / dur;
      apply(Math.min(1, t));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [p, active]);
  return <i ref={ref} />;
}

/** The animation a preset would add to an element. */
function presetAnim(elId: string, p: PresetItem, motionSize: number) {
  const a = newAnimation(elId, { kind: p.kind, effect: p.effect, easing: p.easing, duration: p.duration, direction: p.direction, amount: p.amount, textMode: p.textMode, stagger: p.stagger, repeat: p.repeat === 0 ? 0 : 1, yoyo: p.yoyo });
  if (p.kind === 'motion') a.path = makePathPreset(p.pathPreset ?? 'line', p.direction ?? 'right', motionSize);
  return a;
}

/** The selected item itself, playing a preset in miniature. */
function ItemDemo({ el, p, active }: { el: DesignElement; p: PresetItem; active: boolean }) {
  const design = useEditor((s) => s.design);
  const m = Math.max(8, Math.max(el.width, el.height) * 0.12);
  const W = el.width + m * 2;
  const H = el.height + m * 2;
  const scale = Math.min(58 / W, 34 / H);
  const mini = useMemo(() => {
    const a = presetAnim(el.id, p, Math.min(W, H) * 0.35);
    const page: Page = {
      id: 'demo', background: { type: 'none' }, elements: [{ ...el, x: m, y: m, hidden: false, timing: null } as DesignElement],
      animations: [{ ...a, start: 'afterPrevious', delay: 0 }], duration: 5000, transition: { type: 'none', duration: 0, easing: 'linear', direction: 'left' }, notes: '',
    };
    const sched = buildSchedule(page);
    return { design: { ...design, width: W, height: H }, page, end: Math.max(300, sched.end) };
  }, [el, p, design, W, H, m]);
  const [t, setT] = useState(0);
  useEffect(() => {
    if (!active) { setT(mini.end * 0.5); return; }
    let raf = 0;
    const t0 = performance.now();
    const tick = (now: number) => { setT((now - t0) % (mini.end + 500)); raf = requestAnimationFrame(tick); };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [active, mini.end]);
  return (
    <span style={{ width: W * scale, height: H * scale, position: 'relative', overflow: 'hidden', display: 'block' }}>
      <span style={{ position: 'absolute', left: 0, top: 0, width: W, height: H, transform: `scale(${scale})`, transformOrigin: '0 0' }}>
        <PageView design={mini.design} page={mini.page} time={t} animate transparent />
      </span>
    </span>
  );
}

function PresetTile({ p, kind, el, onEnter, onLeave, onClick }: { p: PresetItem; kind: AnimKind; el: DesignElement | null; onEnter: () => void; onLeave: () => void; onClick: () => void }) {
  const [hover, setHover] = useState(false);
  return (
    <button className="anim-tile" onMouseEnter={() => { setHover(true); onEnter(); }} onMouseLeave={() => { setHover(false); onLeave(); }} onClick={onClick}>
      <span className={`demo ${el ? 'item' : ''}`} style={{ background: `${KIND_COLORS[kind]}1f` }}>{el ? <ItemDemo el={el} p={p} active={hover} /> : <AnimDemo p={p} active={hover} />}</span>
      {p.label}
    </button>
  );
}

/** Loops a preset on every selected item on the canvas while hovering its tile. */
function previewPreset(els: DesignElement[], p: PresetItem) {
  const st = useEditor.getState();
  const size = Math.min(st.design.width, st.design.height) * 0.3;
  const list = els.map((e, i) => ({ ...presetAnim(e.id, p, size), start: (i === 0 ? 'afterPrevious' : 'withPrevious') as Animation['start'] }));
  st.set({ previewList: list, previewAnim: null, previewLoop: true, previewStart: performance.now() });
}

/** Plays animations once on the canvas (one item's, or the whole page's). */
export function previewAnimations(list: Animation[]) {
  const anims = list.filter((a) => !a.disabled).map((a) => (a.start === 'onTrigger' ? { ...a, start: 'afterPrevious' as const } : a));
  if (!anims.length) return;
  useEditor.getState().set({ previewList: anims, previewAnim: null, previewLoop: false, previewStart: performance.now(), playing: false });
}
const stopPreview = () => useEditor.getState().set({ previewList: null, previewAnim: null, previewLoop: false });

export function AnimatePanel() {
  const selection = useEditor((s) => s.selection);
  const design = useEditor((s) => s.design);
  const pageId = useEditor((s) => s.pageId);
  const selectedAnimId = useEditor((s) => s.selectedAnimId);
  const page = design.pages.find((p) => p.id === pageId) ?? design.pages[0];
  const st = useEditor.getState();
  const [kind, setKind] = useState<AnimKind>('entrance');
  const els = selection.map((id) => findElement(page.elements, id)).filter(Boolean) as DesignElement[];
  const selAnim = page.animations.find((a) => a.id === selectedAnimId) ?? null;
  const elAnims = page.animations.filter((a) => selection.includes(a.elementId));
  const textLike = els.some((e) => e.type === 'text' || (e.type === 'shape' && e.text));
  const [showItem, setShowItem] = useState(() => { try { return localStorage.getItem('vela-anim-item-tiles') !== '0'; } catch { return true; } });
  // Stop any canvas preview when leaving the panel.
  useEffect(() => stopPreview, []);

  return (
    <div>
      {els.length > 0 && (
        <Sect title={els.length > 1 ? `Animate ${els.length} elements` : `Animate “${elementLabel(els[0])}”`}>
          <Seg block value={kind} onChange={setKind} options={(['entrance', 'emphasis', 'exit', 'motion'] as AnimKind[]).map((k) => ({ value: k, label: <><span className="dot" style={{ width: 7, height: 7, borderRadius: 9, background: KIND_COLORS[k], display: 'inline-block' }} />{KIND_LABEL[k]}</> }))} />
          <div className="grid3" style={{ marginTop: 10 }}>
            {ALL_PRESETS[kind].filter((p) => !p.textMode || textLike).map((p) => (
              <PresetTile
                key={p.id}
                p={p}
                kind={kind}
                el={els.length === 1 && showItem ? els[0] : null}
                onEnter={() => els.length && previewPreset(els, p)}
                onLeave={stopPreview}
                onClick={() => {
                  stopPreview();
                  let last = '';
                  for (const e of els) last = st.addAnimation(e.id, p);
                  if (p.pathPreset === 'custom') st.set({ tool: 'motionPath', selectedAnimId: last });
                }}
              />
            ))}
          </div>
          <div className="small muted" style={{ marginTop: 8 }}>
            Hover an effect to see it on {els.length > 1 ? 'the selected items' : 'your item'} on the canvas · click to add. Combine as many as you like.
          </div>
          {els.length === 1 && (
            <label className="row small muted" style={{ marginTop: 6 }}>
              <Toggle on={showItem} onChange={(v) => { setShowItem(v); try { localStorage.setItem('vela-anim-item-tiles', v ? '1' : '0'); } catch { /* blocked */ } }} /> Show my item in the effect tiles
            </label>
          )}
          {elAnims.length > 0 && (
            <>
              <div className="row" style={{ marginTop: 12, justifyContent: 'space-between' }}>
                <div className="label" style={{ margin: 0 }}>On this element</div>
                <button className="btn sm" title="Play this item's animations on the canvas" onClick={() => previewAnimations(elAnims)}><Play size={12} /> Preview</button>
              </div>
              {elAnims.map((a) => <AnimRow key={a.id} a={a} index={page.animations.indexOf(a)} />)}
            </>
          )}
        </Sect>
      )}

      {selAnim && <AnimEditor a={selAnim} />}
      {els.length === 1 && <KeyframesSection el={els[0]} />}

      {els.length === 0 && (
        <Sect title={<span className="row"><Wand2 size={15} /> Magic animate</span>}>
          <div className="small muted" style={{ marginBottom: 8 }}>Animate everything on this page in one click.</div>
          <div className="grid3">
            {PAGE_STYLES.map((s) => (
              <button key={s.id} className="anim-tile" onClick={() => st.applyPageStyle(s)}>
                <span className="demo" style={{ background: 'var(--accent-soft)' }}><Wand2 size={14} color="var(--accent)" /></span>
                {s.label}
              </button>
            ))}
          </div>
          <button className="btn sm block" style={{ marginTop: 8 }} onClick={() => st.applyPageStyle(null)}><X size={13} /> Remove page entrance animations</button>
        </Sect>
      )}
      <AnimationOrder />
    </div>
  );
}

function stepLabels(anims: Animation[]) {
  let step = 0;
  return anims.map((a) => {
    if (a.disabled) return '–';
    if (a.start === 'onClick') step++;
    return a.start === 'onTrigger' ? '⚡' : String(step);
  });
}

function AnimRow({ a, index, draggable, onDragStart, onDropAt }: { a: Animation; index: number; draggable?: boolean; onDragStart?: () => void; onDropAt?: (i: number) => void }) {
  const selected = useEditor((s) => s.selectedAnimId === a.id);
  const page = useEditor((s) => s.page());
  const st = useEditor.getState();
  const el = findElement(page.elements, a.elementId);
  const labels = useMemo(() => stepLabels(page.animations), [page.animations]);
  return (
    <div
      className={`anim-item ${selected ? 'on' : ''} ${a.disabled ? 'off' : ''}`}
      draggable={draggable}
      onDragStart={(e) => { e.dataTransfer.setData('text/x-anim', a.id); onDragStart?.(); }}
      onDragOver={(e) => draggable && e.preventDefault()}
      onDrop={(e) => { e.preventDefault(); onDropAt?.(index); }}
      onClick={() => st.set({ selectedAnimId: a.id, selection: [a.elementId], rightTab: 'animate' })}
    >
      {draggable && <GripVertical size={13} className="muted" style={{ cursor: 'grab' }} />}
      <span className="step" title={a.start === 'onClick' ? 'Starts on click' : 'Click step'}>{labels[index]}</span>
      <span className="dot" style={{ background: KIND_COLORS[a.kind] }} />
      <span className="name">
        <b>{effectLabel(a)}</b> <span className="muted">· {el ? elementLabel(el) : '?'}</span>
      </span>
      {a.start === 'onClick' ? <MousePointerClick size={13} className="muted" /> : a.start === 'withPrevious' ? <Link2 size={13} className="muted" /> : a.start === 'onTrigger' ? <Zap size={13} className="muted" /> : <Clock size={13} className="muted" />}
      {a.repeat === 0 && <Repeat size={13} className="muted" />}
      <button className="ibtn sm" title="Preview this animation" onClick={(e) => { e.stopPropagation(); previewAnimations([{ ...a, start: 'afterPrevious', delay: 0, disabled: false }]); }}><Play size={12} /></button>
      <button className="ibtn sm" title={a.disabled ? 'Turn this animation on' : 'Turn this animation off (kept, but not played or exported)'} onClick={(e) => { e.stopPropagation(); st.updateAnimation(a.id, { disabled: !a.disabled }); }}>
        {a.disabled ? <EyeOff size={13} /> : <Eye size={13} />}
      </button>
      <button className="ibtn sm" title="Remove" onClick={(e) => { e.stopPropagation(); st.removeAnimation(a.id); }}><Trash2 size={13} /></button>
    </div>
  );
}

function AnimationOrder() {
  const page = useEditor((s) => s.page());
  const st = useEditor.getState();
  const [drag, setDrag] = useState<string | null>(null);
  const sched = useMemo(() => buildSchedule(page), [page]);
  if (!page.animations.length) {
    return (
      <Sect title="Animation order">
        <div className="small muted">No animations yet. Select an element and pick an effect, or use Magic animate.</div>
      </Sect>
    );
  }
  return (
    <Sect title={`Animation order (${page.animations.length})`} action={
      <span className="row" style={{ gap: 6 }}>
        <span className="small muted">{sched.stepCount} click{sched.stepCount === 1 ? '' : 's'} · {formatTime(sched.end)}</span>
        <button className="ibtn sm" title="Preview every animation on this page" onClick={() => previewAnimations(page.animations)}><Play size={13} /></button>
      </span>
    }>
      {page.animations.map((a, i) => (
        <AnimRow key={a.id} a={a} index={i} draggable onDragStart={() => setDrag(a.id)} onDropAt={(to) => { if (drag) st.moveAnimation(drag, to); setDrag(null); }} />
      ))}
      <div className="row" style={{ marginTop: 6, justifyContent: 'space-between' }}>
        <span className="small muted">Drag to reorder. Numbered steps wait for a click when presenting.</span>
        <button
          className="btn sm"
          style={{ flex: 'none' }}
          title="Turn every animation on this page on or off (they keep their settings)"
          onClick={() => { const on = page.animations.some((x) => x.disabled); st.updatePage((p) => { p.animations.forEach((x) => { x.disabled = !on; }); }); }}
        >
          {page.animations.some((x) => x.disabled) ? <><Eye size={13} /> All on</> : <><EyeOff size={13} /> All off</>}
        </button>
      </div>
    </Sect>
  );
}

function AnimEditor({ a }: { a: Animation }) {
  const st = useEditor.getState();
  const g = useGesture();
  const page = useEditor((s) => s.page());
  const el = findElement(page.elements, a.elementId);
  const def = EFFECTS[a.effect];
  const upd = (patch: Partial<Animation>, merge?: string) => st.updateAnimation(a.id, patch, merge);
  const textLike = el && (el.type === 'text' || (el.type === 'shape' && el.text));
  const effects = ALL_PRESETS[a.kind];
  const uniqueEffects = [...new Map(effects.map((p) => [p.effect, p])).values()];
  const play = () => previewAnimations([{ ...a, start: 'afterPrevious', delay: 0, repeat: a.repeat === 0 ? 2 : a.repeat, disabled: false }]);
  // Live preview: replay on the canvas whenever a setting changes.
  const [live, setLive] = useState(() => { try { return localStorage.getItem('vela-anim-live') !== '0'; } catch { return true; } });
  const sig = JSON.stringify({ ...a, id: undefined, disabled: undefined });
  const seen = useRef({ id: a.id, sig });
  useEffect(() => {
    // Only real edits replay it, not selecting another animation.
    if (seen.current.id !== a.id) { seen.current = { id: a.id, sig }; return; }
    if (!live || sig === seen.current.sig) return;
    seen.current.sig = sig;
    const t = setTimeout(play, 280);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig, live, a.id]);
  return (
    <Sect
      title={<span className="row"><span className="dot" style={{ width: 9, height: 9, borderRadius: 9, background: KIND_COLORS[a.kind], display: 'inline-block' }} />{effectLabel(a)}</span>}
      action={
        <div className="row" style={{ gap: 0 }}>
          <button className="ibtn sm" title="Preview" onClick={play}><Play size={14} /></button>
          <Toggle on={!a.disabled} onChange={(v) => upd({ disabled: !v })} title={a.disabled ? 'Turn this animation on' : 'Turn this animation off (kept, but not played or exported)'} />
          <button className="ibtn sm" title="Remove" onClick={() => st.removeAnimation(a.id)}><Trash2 size={14} /></button>
          <button className="ibtn sm" title="Close" onClick={() => st.set({ selectedAnimId: null })}><X size={14} /></button>
        </div>
      }
    >
      <label className="row small muted" style={{ marginBottom: 8 }} title="Replay the animation on the canvas each time you change a setting">
        <Toggle on={live} onChange={(v) => { setLive(v); try { localStorage.setItem('vela-anim-live', v ? '1' : '0'); } catch { /* blocked */ } }} /> Live preview on the canvas
      </label>
      {a.disabled && <div className="small muted" style={{ marginBottom: 8 }}>This animation is turned off. It keeps its settings but won't play when presenting or in exports.</div>}
      <Field label="Effect">
        <select className="select" value={a.effect} onChange={(e) => {
          const p = effects.find((x) => x.effect === e.target.value)!;
          upd({ effect: p.effect, direction: p.direction ?? EFFECTS[p.effect]?.directions?.[0], amount: undefined, easing: p.easing });
        }}>
          {uniqueEffects.map((p) => <option key={p.effect} value={p.effect}>{p.label}</option>)}
        </select>
      </Field>
      <Field label="Start">
        <select className="select" value={a.start} onChange={(e) => upd({ start: e.target.value as Animation['start'] })}>
          <option value="onClick">On click</option>
          <option value="withPrevious">With previous</option>
          <option value="afterPrevious">After previous</option>
          <option value="onTrigger">On interaction (trigger)</option>
        </select>
      </Field>
      <div className="grid2" style={{ marginBottom: 7 }}>
        <NumberField label="Delay" unit="s" precision={2} step={0.05} min={0} value={a.delay / 1000} onChange={(v) => upd({ delay: Math.round(v * 1000) }, 'delay')} {...g} />
        <NumberField label="Length" unit="s" precision={2} step={0.05} min={0.02} value={a.duration / 1000} onChange={(v) => upd({ duration: Math.max(20, Math.round(v * 1000)) }, 'dur')} {...g} />
      </div>
      <Field label="Easing"><EasingSelect value={a.easing} onChange={(easing) => upd({ easing })} /></Field>
      {def?.directions && (
        <Field label="Direction">
          <select className="select" value={a.direction ?? def.directions[0]} onChange={(e) => upd({ direction: e.target.value as Direction })}>
            {def.directions.map((d) => <option key={d} value={d}>{({ left: 'From left', right: 'From right', up: 'From top', down: 'From bottom', upLeft: 'From top-left', upRight: 'From top-right', downLeft: 'From bottom-left', downRight: 'From bottom-right', in: 'In', out: 'Out' } as Record<string, string>)[d] ?? d}</option>)}
          </select>
        </Field>
      )}
      {def?.amount && (
        <Field label={def.amount.label}>
          <RangeField value={a.amount ?? def.amount.default} min={def.amount.min} max={def.amount.max} step={def.amount.step} precision={def.amount.step < 1 ? 2 : 0} onChange={(v) => upd({ amount: v }, 'amount')} {...g} />
        </Field>
      )}
      <Field label="Repeat">
        <NumberField value={a.repeat === 0 ? 1 : a.repeat} min={1} max={999} onChange={(v) => upd({ repeat: Math.round(v) }, 'rep')} width={70} />
        <span className="small muted">Loop</span>
        <Toggle on={a.repeat === 0} onChange={(on) => upd({ repeat: on ? 0 : 1 })} />
      </Field>
      <Field label="Ping-pong"><Toggle on={!!a.yoyo} onChange={(yoyo) => upd({ yoyo })} title="Reverse direction on every other repeat" /></Field>
      {textLike && a.kind !== 'motion' && (
        <>
          <Field label="Animate by">
            <Seg value={a.textMode ?? 'whole'} onChange={(textMode) => upd({ textMode, stagger: a.stagger ?? (textMode === 'letter' ? 40 : textMode === 'word' ? 100 : 200) })} options={[
              { value: 'whole', label: 'Box' }, { value: 'line', label: 'Line' }, { value: 'word', label: 'Word' }, { value: 'letter', label: 'Letter' },
            ]} />
          </Field>
          {a.textMode && a.textMode !== 'whole' && (
            <Field label="Stagger"><NumberField value={(a.stagger ?? 60) / 1000} unit="s" precision={3} step={0.005} min={0} onChange={(v) => upd({ stagger: Math.round(v * 1000) }, 'stg')} {...g} /></Field>
          )}
        </>
      )}
      {a.kind === 'motion' && a.path && (
        <>
          <Field label="Smooth"><Toggle on={a.path.smooth} onChange={(smooth) => upd({ path: { ...a.path!, smooth } })} /></Field>
          <Field label="Orient"><Toggle on={a.path.orient} onChange={(orient) => upd({ path: { ...a.path!, orient } })} title="Rotate along the path" /></Field>
          <Field label="Closed"><Toggle on={!!a.path.closed} onChange={(closed) => upd({ path: { ...a.path!, closed } })} /></Field>
          <div className="row">
            <button className="btn sm" onClick={() => st.set({ tool: 'motionPath', selection: [a.elementId] })}><PenTool size={13} /> Draw new path</button>
            <select className="select" value="" onChange={(e) => e.target.value && upd({ path: makePathPreset(e.target.value, 'right', Math.min(st.design.width, st.design.height) * 0.3) })}>
              <option value="">Preset path…</option>
              {['line', 'arc', 'circle', 'wave', 'zigzag', 'bounce', 'figure8', 'spiral', 'square', 'heart'].map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
          </div>
          <div className="small muted" style={{ marginTop: 6 }}>Drag the path points on the canvas to reshape it.</div>
        </>
      )}
      {a.start === 'onTrigger' && <div className="small muted">Fire this from the Interact tab of any element (action “Play animation”).</div>}
    </Sect>
  );
}

// ─────────── keyframes ───────────
function KeyframesSection({ el }: { el: DesignElement }) {
  const st = useEditor.getState();
  const g = useGesture();
  const playhead = useEditor((s) => s.playhead);
  const autoKey = useEditor((s) => s.autoKey);
  const selKf = useEditor((s) => s.selectedKf);
  const tracks = Object.entries(el.keyframes ?? {}).filter(([, k]) => k && k.length) as [AnimProp, NonNullable<DesignElement['keyframes']>[AnimProp]][];
  const props = KEYFRAME_PROPS.filter((p) => {
    if (p.id === 'fillColor') return ['shape', 'path', 'icon'].includes(el.type) && !(el.type === 'icon' && el.multicolor);
    if (p.id === 'textColor') return el.type === 'text' || (el.type === 'shape' && !!el.text);
    if (p.id === 'radius') return ['shape', 'image', 'video'].includes(el.type);
    return true;
  });
  const [adding, setAdding] = useState<AnimProp>('x');
  const kf = selKf && selKf.elId === el.id ? el.keyframes?.[selKf.prop]?.find((k) => k.id === selKf.id) : null;
  const kfProp = KEYFRAME_PROPS.find((p) => p.id === selKf?.prop);
  const cur = applyKeyframes(el, playhead).el;
  return (
    <Sect title={<span className="row"><Diamond size={14} /> Keyframes</span>} action={
      <label className="row small" title="When on, moving / resizing / rotating with the timeline open records keyframes at the playhead">
        Auto-key <Toggle on={autoKey} onChange={(v) => st.set({ autoKey: v, timelineOpen: v ? true : useEditor.getState().timelineOpen })} />
      </label>
    }>
      <div className="small muted" style={{ marginBottom: 8 }}>
        Animate any property over time like in a video editor. Playhead at <b>{formatTime(playhead)}</b>.
      </div>
      <div className="row" style={{ marginBottom: 8 }}>
        <select className="select" value={adding} onChange={(e) => setAdding(e.target.value as AnimProp)}>
          {props.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
        </select>
        <button className="btn sm" onClick={() => { st.set({ timelineOpen: true }); st.addKeyframe(el.id, adding); }}><Plus size={13} /> Key</button>
      </div>
      {tracks.map(([prop, kfs]) => {
        const info = KEYFRAME_PROPS.find((p) => p.id === prop);
        return (
          <div key={prop} className="row" style={{ justifyContent: 'space-between', padding: '4px 0' }}>
            <span><Diamond size={11} color="#f59e0b" /> {info?.label ?? prop} <span className="muted">· {kfs!.length}</span></span>
            <span className="row" style={{ gap: 0 }}>
              <button className="ibtn sm" title="Add keyframe at playhead" onClick={() => st.addKeyframe(el.id, prop)}><Plus size={13} /></button>
              <button className="ibtn sm" title="Remove all keyframes of this property" onClick={() => st.clearKeyframes(el.id, prop)}><Trash2 size={13} /></button>
            </span>
          </div>
        );
      })}
      {kf && kfProp && selKf && (
        <div style={{ marginTop: 8, padding: 10, background: 'var(--panel-2)', borderRadius: 9 }}>
          <div className="label">Selected keyframe · {kfProp.label}</div>
          <div className="grid2" style={{ marginBottom: 7 }}>
            <NumberField label="Time" unit="s" precision={2} step={0.05} min={0} value={kf.t / 1000} onChange={(v) => st.updateKeyframe(el.id, selKf.prop, kf.id, { t: v * 1000 }, 'kft')} {...g} />
            {kfProp.kind === 'color' ? (
              <ColorInput value={String(kf.v)} onChange={(c) => st.updateKeyframe(el.id, selKf.prop, kf.id, { v: c }, 'kfv')} {...g} />
            ) : (
              <NumberField label="Value" unit={kfProp.unit} precision={kfProp.step && kfProp.step < 1 ? 2 : 1} step={kfProp.step ?? 1} value={Number(kf.v)} onChange={(v) => st.updateKeyframe(el.id, selKf.prop, kf.id, { v }, 'kfv')} {...g} />
            )}
          </div>
          <Field label="Ease out"><EasingSelect value={kf.ease} onChange={(ease) => st.updateKeyframe(el.id, selKf.prop, kf.id, { ease })} /></Field>
          <div className="row">
            <button className="btn sm" onClick={() => st.set({ playhead: kf.t })}>Go to</button>
            <button className="btn sm danger" onClick={() => st.removeKeyframe(el.id, selKf.prop, kf.id)}><Trash2 size={13} /> Delete</button>
          </div>
        </div>
      )}
      {!tracks.length && <div className="small muted">Tip: turn on Auto-key, move the playhead in the timeline, then drag the element.</div>}
      <div className="small muted" style={{ marginTop: 6 }}>Current: x {Math.round(cur.x)}, y {Math.round(cur.y)}, {Math.round(cur.rotation)}°, opacity {Math.round(cur.opacity * 100)}% · base {String(propValue(el, 'x'))}</div>
    </Sect>
  );
}
