import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Play, Pause, SkipBack, X, ChevronRight, ChevronDown, Diamond, Repeat, Maximize2, Circle, Type, Square, Image as ImageIcon,
  Shapes, Minus, Table, BarChart3, QrCode, Group, PenLine, Film,
} from 'lucide-react';
import { useEditor } from '../store/editor';
import { buildSchedule, KEYFRAME_PROPS, evalTrack, pageContentEnd } from '../lib/animation/engine';
import { KIND_COLORS, effectLabel } from '../lib/animation/presets';
import { elementLabel } from '../lib/defaults';
import type { AnimProp, DesignElement, Keyframe } from '../lib/types';
import { NumberField, Toggle, dragPointer } from '../ui/ui';
import { formatTime, clamp } from '../lib/util';

export const TYPE_ICONS: Record<DesignElement['type'], React.ReactNode> = {
  text: <Type size={13} />, shape: <Shapes size={13} />, image: <ImageIcon size={13} />, video: <Film size={13} />, icon: <Square size={13} />,
  line: <Minus size={13} />, path: <PenLine size={13} />, chart: <BarChart3 size={13} />, table: <Table size={13} />, qr: <QrCode size={13} />, group: <Group size={13} />,
};

/** Drives the playhead while playing. */
export function usePlayback() {
  const playing = useEditor((s) => s.playing);
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const st = useEditor.getState();
      const page = st.page();
      const end = Math.max(page.duration, 100);
      let t = st.playhead + (now - last);
      last = now;
      if (t >= end) {
        if (st.design.settings.loop) t = 0;
        else {
          useEditor.setState({ playhead: end, playing: false });
          return;
        }
      }
      useEditor.setState({ playhead: t });
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing]);
}

export function Timeline() {
  const page = useEditor((s) => s.page());
  const playhead = useEditor((s) => s.playhead);
  const playing = useEditor((s) => s.playing);
  const selection = useEditor((s) => s.selection);
  const selectedAnimId = useEditor((s) => s.selectedAnimId);
  const selectedKf = useEditor((s) => s.selectedKf);
  const autoKey = useEditor((s) => s.autoKey);
  const loop = useEditor((s) => s.design.settings.loop);
  const st = useEditor.getState();
  const [pxPerSec, setPxPerSec] = useState(110);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [height, setHeight] = useState(270);
  const tracksRef = useRef<HTMLDivElement>(null);
  const sched = useMemo(() => buildSchedule(page), [page]);
  const contentEnd = useMemo(() => pageContentEnd(page), [page]);
  const pxPerMs = pxPerSec / 1000;
  const totalMs = Math.max(page.duration, contentEnd, 1000) + 2000;
  const width = totalMs * pxPerMs + 40;
  const rows = useMemo(() => [...page.elements].reverse(), [page.elements]);

  // Auto-expand keyframe tracks of the selected element.
  useEffect(() => {
    const id = selection[0];
    if (id && page.elements.find((e) => e.id === id)?.keyframes && !(id in expanded)) setExpanded((x) => ({ ...x, [id]: true }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selection]);

  const fit = () => {
    const w = (tracksRef.current?.clientWidth ?? 800) - 60;
    setPxPerSec(clamp((w / Math.max(page.duration, contentEnd, 1000)) * 1000, 10, 800));
  };

  const scrubFrom = (e: React.PointerEvent) => {
    const r = tracksRef.current!.getBoundingClientRect();
    const set = (x: number) => {
      const t = clamp((x - r.left + tracksRef.current!.scrollLeft - 10) / pxPerMs, 0, totalMs);
      useEditor.setState({ playhead: Math.round(t), playing: false });
    };
    set(e.clientX);
    dragPointer(e, (_dx, _dy, ev) => set(ev.clientX));
  };

  const tickStep = pxPerSec > 300 ? 250 : pxPerSec > 120 ? 500 : pxPerSec > 50 ? 1000 : pxPerSec > 20 ? 2000 : 5000;
  const ticks: number[] = [];
  for (let t = 0; t <= totalMs; t += tickStep) ticks.push(t);
  const TX = (t: number) => 10 + t * pxPerMs;

  const kfTimes = (el: DesignElement) => {
    const s = new Set<number>();
    for (const k of Object.values(el.keyframes ?? {})) k?.forEach((kf) => s.add(kf.t));
    return [...s];
  };

  return (
    <div className="timeline" style={{ ['--tl-h' as string]: `${height}px` }}>
      <div className="tl-resize" onPointerDown={(e) => { const h0 = height; dragPointer(e, (_dx, dy) => setHeight(clamp(h0 - dy, 140, window.innerHeight * 0.7))); }} />
      <div className="tl-head">
        <button className="ibtn" title="Back to start" onClick={() => st.set({ playhead: 0 })}><SkipBack size={16} /></button>
        <button className="btn primary sm" style={{ width: 74 }} onClick={() => { if (!playing && playhead >= page.duration - 10) st.set({ playhead: 0 }); st.set({ playing: !playing }); }}>
          {playing ? <><Pause size={14} /> Pause</> : <><Play size={14} /> Play</>}
        </button>
        <span className="tl-time">{formatTime(playhead)} <span className="muted">/ {formatTime(page.duration)}</span></span>
        <span className="small muted">Page length</span>
        <NumberField value={page.duration / 1000} unit="s" min={0.5} step={0.5} precision={1} onChange={(v) => st.updatePage((p) => { p.duration = Math.round(v * 1000); }, 'pdur')} width={86} />
        {contentEnd > page.duration && (
          <button className="btn sm" onClick={() => st.updatePage((p) => { p.duration = Math.ceil((contentEnd + 800) / 500) * 500; })} title="Animations run past the end of the page">Fit to animations</button>
        )}
        <div className="spacer" />
        <label className="row small" title="Loop playback"><Repeat size={14} /> <Toggle on={loop} onChange={(v) => st.commit((d) => { d.settings.loop = v; })} /></label>
        <label className="row small" title="Record keyframes when you move, resize or rotate elements"><Circle size={12} fill={autoKey ? '#ef4444' : 'none'} color="#ef4444" /> Auto-key <Toggle on={autoKey} onChange={(v) => st.set({ autoKey: v })} /></label>
        <input type="range" min={10} max={800} value={pxPerSec} onChange={(e) => setPxPerSec(Number(e.target.value))} style={{ width: 100, accentColor: 'var(--accent)' }} title="Timeline zoom" />
        <button className="ibtn sm" title="Fit" onClick={fit}><Maximize2 size={14} /></button>
        <button className="ibtn sm" title="Close timeline" onClick={() => st.set({ timelineOpen: false, playing: false })}><X size={16} /></button>
      </div>
      <div className="tl-main">
        <div className="tl-names">
          <div className="tl-name-head">LAYERS · {page.animations.length} animations</div>
          {rows.map((el) => {
            const tracks = Object.entries(el.keyframes ?? {}).filter(([, k]) => k?.length) as [AnimProp, Keyframe[]][];
            const open = expanded[el.id];
            return (
              <div key={el.id}>
                <div className={`tl-row-name ${selection.includes(el.id) ? 'on' : ''}`} onClick={() => st.select([el.id])}>
                  <button className="ibtn sm" style={{ width: 18, height: 18, visibility: tracks.length ? 'visible' : 'hidden' }} onClick={(e) => { e.stopPropagation(); setExpanded((x) => ({ ...x, [el.id]: !open })); }}>
                    {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                  </button>
                  <span className="muted">{TYPE_ICONS[el.type]}</span>
                  <span className="nm">{elementLabel(el)}</span>
                  <button className="ibtn sm" style={{ width: 20, height: 20 }} title="Add keyframes for position here" onClick={(e) => { e.stopPropagation(); st.addKeyframe(el.id, 'x'); st.addKeyframe(el.id, 'y'); setExpanded((x) => ({ ...x, [el.id]: true })); }}>
                    <Diamond size={11} />
                  </button>
                </div>
                {open && tracks.map(([prop]) => (
                  <div key={prop} className="tl-row-name sub">
                    <Diamond size={10} color="#f59e0b" /> <span className="nm">{KEYFRAME_PROPS.find((p) => p.id === prop)?.label ?? prop}</span>
                    <button className="ibtn sm" style={{ width: 20, height: 20 }} title="Add keyframe at playhead" onClick={() => st.addKeyframe(el.id, prop)}>+</button>
                  </div>
                ))}
              </div>
            );
          })}
        </div>
        <div className="tl-tracks" ref={tracksRef}>
          <div style={{ width, position: 'relative', minHeight: '100%' }}>
            <div className="tl-ruler" onPointerDown={scrubFrom}>
              {ticks.map((t) => (
                <div key={t} className="tick" style={{ left: TX(t) }}>{t % 1000 === 0 ? `${t / 1000}s` : ''}</div>
              ))}
            </div>
            <div className="tl-end" style={{ left: TX(page.duration), right: 0 }} />
            {sched.stepTimes.slice(1).map((t, i) => (
              <div key={i} className="tl-step" style={{ left: TX(t) }} title={`Click ${i + 1}`} />
            ))}
            {rows.map((el) => {
              const items = sched.byElement.get(el.id) ?? [];
              const tracks = Object.entries(el.keyframes ?? {}).filter(([, k]) => k?.length) as [AnimProp, Keyframe[]][];
              const open = expanded[el.id];
              const timing = el.timing;
              return (
                <div key={el.id}>
                  <div
                    className={`tl-row ${selection.includes(el.id) ? 'on' : ''}`}
                    onPointerDown={(e) => { if (e.target === e.currentTarget) { st.select([el.id]); scrubFrom(e); } }}
                  >
                    {timing && (
                      <div className="tl-life" style={{ left: TX(timing.start), width: Math.max(6, TX(timing.end ?? page.duration) - TX(timing.start)) }}>
                        <div className="grip l" onPointerDown={(e) => {
                          e.stopPropagation();
                          const s0 = timing.start;
                          st.beginGesture();
                          dragPointer(e, (dx) => st.updateEl(el.id, (d) => { if (d.timing) d.timing.start = Math.max(0, Math.round(s0 + dx / pxPerMs)); }, 'life'), () => st.endGesture());
                        }} />
                        <div className="grip r" onPointerDown={(e) => {
                          e.stopPropagation();
                          const e0 = timing.end ?? page.duration;
                          st.beginGesture();
                          dragPointer(e, (dx) => st.updateEl(el.id, (d) => { if (d.timing) d.timing.end = Math.max((d.timing.start ?? 0) + 50, Math.round(e0 + dx / pxPerMs)); }, 'life'), () => st.endGesture());
                        }} />
                      </div>
                    )}
                    {items.map((it) => {
                      const a = it.anim;
                      if (!Number.isFinite(it.start)) {
                        return <div key={a.id} className={`tl-block ${selectedAnimId === a.id ? 'on' : ''}`} style={{ left: TX(0), width: 70, background: KIND_COLORS[a.kind], opacity: 0.6 }} onClick={() => st.set({ selectedAnimId: a.id, rightTab: 'animate', selection: [el.id] })}>⚡ trigger</div>;
                      }
                      const w = Math.max(10, it.total * pxPerMs);
                      const loopW = it.infinite ? Math.max(0, TX(page.duration) - TX(it.end)) : 0;
                      return (
                        <div
                          key={a.id}
                          className={`tl-block ${selectedAnimId === a.id ? 'on' : ''}`}
                          style={{ left: TX(it.start), width: w, background: KIND_COLORS[a.kind] }}
                          title={`${effectLabel(a)} · ${formatTime(it.start)} → ${formatTime(it.end)}${a.start === 'onClick' ? ' · waits for click when presenting' : ''}`}
                          onPointerDown={(e) => {
                            e.stopPropagation();
                            st.set({ selectedAnimId: a.id, rightTab: 'animate', selection: [el.id] });
                            const d0 = a.delay;
                            st.beginGesture();
                            dragPointer(e, (dx, _dy, ev) => {
                              let nd = Math.max(0, d0 + dx / pxPerMs);
                              if (!ev.altKey) nd = Math.round(nd / 50) * 50;
                              st.updateAnimation(a.id, { delay: nd }, 'adelay');
                            }, () => st.endGesture());
                          }}
                        >
                          {a.start === 'onClick' ? '🖱 ' : ''}{effectLabel(a)}
                          {loopW > 0 && <div className="loop" style={{ left: '100%', width: loopW }} />}
                          <div className="rz" onPointerDown={(e) => {
                            e.stopPropagation();
                            const dur0 = a.duration;
                            const reps = it.infinite ? 1 : Math.max(1, a.repeat);
                            st.beginGesture();
                            dragPointer(e, (dx, _dy, ev) => {
                              let nd = Math.max(50, dur0 + dx / pxPerMs / reps);
                              if (!ev.altKey) nd = Math.round(nd / 50) * 50;
                              st.updateAnimation(a.id, { duration: nd }, 'adur');
                            }, () => st.endGesture());
                          }} />
                        </div>
                      );
                    })}
                    {!open && kfTimes(el).map((t) => <div key={t} className="tl-kf" style={{ left: TX(t), opacity: 0.7, pointerEvents: 'none', width: 9, height: 9 }} />)}
                  </div>
                  {open && tracks.map(([prop, kfs]) => (
                    <div
                      key={prop}
                      className="tl-row sub"
                      onDoubleClick={(e) => {
                        const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
                        const t = Math.max(0, (e.clientX - r.left - 10) / pxPerMs);
                        st.addKeyframe(el.id, prop, t, evalTrack(kfs, t));
                      }}
                      title="Double-click to add a keyframe"
                    >
                      {kfs.length > 1 && <div className="tl-kf-line" style={{ left: TX(kfs[0].t), width: TX(kfs[kfs.length - 1].t) - TX(kfs[0].t) }} />}
                      {kfs.map((kf) => (
                        <div
                          key={kf.id}
                          className={`tl-kf ${selectedKf?.id === kf.id ? 'on' : ''}`}
                          style={{ left: TX(kf.t) }}
                          title={`${formatTime(kf.t)} · ${typeof kf.v === 'number' ? Math.round(kf.v * 100) / 100 : kf.v}`}
                          onPointerDown={(e) => {
                            e.stopPropagation();
                            st.set({ selectedKf: { elId: el.id, prop, id: kf.id }, selection: [el.id], rightTab: 'animate' });
                            const t0 = kf.t;
                            st.beginGesture();
                            dragPointer(e, (dx, _dy, ev) => {
                              let t = Math.max(0, t0 + dx / pxPerMs);
                              if (!ev.altKey && Math.abs(t - useEditor.getState().playhead) * pxPerMs < 6) t = useEditor.getState().playhead;
                              else if (!ev.altKey) t = Math.round(t / 10) * 10;
                              st.updateKeyframe(el.id, prop, kf.id, { t }, 'kfmove');
                            }, () => st.endGesture());
                          }}
                          onDoubleClick={(e) => { e.stopPropagation(); st.set({ playhead: kf.t }); }}
                        />
                      ))}
                    </div>
                  ))}
                </div>
              );
            })}
            <div className="tl-playhead" style={{ left: TX(playhead) }} />
          </div>
        </div>
      </div>
    </div>
  );
}
