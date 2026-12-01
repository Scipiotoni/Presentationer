import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Play, Pause, SkipBack, X, ChevronRight, ChevronDown, Diamond, Repeat, Maximize2, Circle, Type, Square, Image as ImageIcon,
  Shapes, Minus, Table, BarChart3, QrCode, Group, PenLine, Film, Globe, Flag, Sparkles, Trash2, Clapperboard, Layers,
} from 'lucide-react';
import { useEditor, globalOffset } from '../store/editor';
import { useLayout } from '../store/layout';
import { buildSchedule, KEYFRAME_PROPS, evalTrack, pageContentEnd } from '../lib/animation/engine';
import { KIND_COLORS, effectLabel } from '../lib/animation/presets';
import { elementLabel } from '../lib/defaults';
import type { AnimProp, DesignElement, Keyframe, Page, PageStop } from '../lib/types';
import { NumberField, Toggle, Seg, Popover, dragPointer } from '../ui/ui';
import { PageThumb } from '../render/PageView';
import { formatTime, clamp } from '../lib/util';
import { pageOffsets, stopCrossed } from '../lib/stops';

export const TYPE_ICONS: Record<DesignElement['type'], React.ReactNode> = {
  text: <Type size={13} />, shape: <Shapes size={13} />, image: <ImageIcon size={13} />, video: <Film size={13} />, icon: <Square size={13} />,
  line: <Minus size={13} />, path: <PenLine size={13} />, chart: <BarChart3 size={13} />, table: <Table size={13} />, qr: <QrCode size={13} />, group: <Group size={13} />, embed: <Globe size={13} />,
};

const PAGE_RESET = { selection: [], editingTextId: null, cropId: null, enteredGroup: null, selectedAnimId: null, selectedKf: null };

/**
 * Drives the playhead while playing. Stops at pause points until released (any key / click),
 * and in video mode runs on into the next page.
 */
export function usePlayback() {
  const playing = useEditor((s) => s.playing);
  useEffect(() => {
    if (!playing) {
      if (useEditor.getState().heldStop) useEditor.setState({ heldStop: null });
      return;
    }
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(now - last, 100);
      last = now;
      const st = useEditor.getState();
      if (!st.playing) return;
      if (st.heldStop) {
        raf = requestAnimationFrame(tick);
        return;
      }
      const page = st.page();
      const end = Math.max(page.duration, 100);
      const from = st.playhead;
      let t = from + dt;
      const stop = stopCrossed(page, from, Math.min(t, end));
      if (stop) {
        useEditor.setState({ playhead: stop.t, heldStop: stop.id });
      } else if (t >= end) {
        const pages = st.design.pages;
        const loop = st.design.settings.loop;
        if (st.timelineMode === 'video') {
          const i = pages.findIndex((p) => p.id === page.id);
          const nextPage = pages[i + 1] ?? (loop ? pages[0] : null);
          if (!nextPage) {
            useEditor.setState({ playhead: end, playing: false });
            return;
          }
          t = Math.min(t - end, nextPage.duration);
          const ns = stopCrossed(nextPage, -1, t);
          useEditor.setState({ ...PAGE_RESET, pageId: nextPage.id, playhead: ns ? ns.t : t, heldStop: ns?.id ?? null });
        } else if (loop) {
          const ns = stopCrossed(page, -1, 0);
          useEditor.setState({ playhead: 0, heldStop: ns?.id ?? null });
        } else {
          useEditor.setState({ playhead: end, playing: false });
          return;
        }
      } else {
        useEditor.setState({ playhead: t });
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing]);
}

export function Timeline() {
  const design = useEditor((s) => s.design);
  const page = useEditor((s) => s.page());
  const playhead = useEditor((s) => s.playhead);
  const playing = useEditor((s) => s.playing);
  const selection = useEditor((s) => s.selection);
  const selectedAnimId = useEditor((s) => s.selectedAnimId);
  const selectedKf = useEditor((s) => s.selectedKf);
  const autoKey = useEditor((s) => s.autoKey);
  const mode = useEditor((s) => s.timelineMode);
  const animPreview = useEditor((s) => s.animPreview);
  const readOnly = useEditor((s) => s.readOnly);
  const loop = design.settings.loop;
  const st = useEditor.getState();
  const video = mode === 'video';
  const [pxPerSec, setPxPerSec] = useState(110);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const height = useLayout((s) => s.layout.timelineHeight);
  const [stopEdit, setStopEdit] = useState<{ id: string; anchor: HTMLElement } | null>(null);
  const tracksRef = useRef<HTMLDivElement>(null);
  const sched = useMemo(() => buildSchedule(page), [page]);
  // Turned-off animations are still drawn (greyed out) where they would play.
  const offItems = useMemo(() => {
    if (!page.animations.some((a) => a.disabled)) return null;
    return buildSchedule(page, null, null, { includeDisabled: true }).byElement;
  }, [page]);
  const contentEnd = useMemo(() => pageContentEnd(page), [page]);
  const { offsets, total } = useMemo(() => pageOffsets(design.pages), [design.pages]);
  const offset = video ? globalOffset(design, page.id) : 0;
  const pxPerMs = pxPerSec / 1000;
  const totalMs = video ? Math.max(total, 1000) + 2000 : Math.max(page.duration, contentEnd, 1000) + 2000;
  const width = totalMs * pxPerMs + 40;
  const rows = useMemo(() => [...page.elements].reverse(), [page.elements]);
  /** x of a time on the ruler (global time in video mode). */
  const TX = (t: number) => 10 + t * pxPerMs;
  /** x of a time on the current page. */
  const PX = (t: number) => TX(offset + t);

  // Auto-expand keyframe tracks of the selected element.
  useEffect(() => {
    const id = selection[0];
    if (id && page.elements.find((e) => e.id === id)?.keyframes && !(id in expanded)) setExpanded((x) => ({ ...x, [id]: true }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selection]);

  // Keep the playhead in view while playing across pages.
  useEffect(() => {
    const el = tracksRef.current;
    if (!el || !playing) return;
    const x = PX(playhead);
    if (x < el.scrollLeft || x > el.scrollLeft + el.clientWidth - 40) el.scrollLeft = Math.max(0, x - 60);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playhead, playing, page.id]);

  const fit = () => {
    const w = (tracksRef.current?.clientWidth ?? 800) - 60;
    const span = video ? Math.max(total, 1000) : Math.max(page.duration, contentEnd, 1000);
    setPxPerSec(clamp((w / span) * 1000, 4, 800));
  };

  const timeAt = (clientX: number) => {
    const r = tracksRef.current!.getBoundingClientRect();
    return (clientX - r.left + tracksRef.current!.scrollLeft - 10) / pxPerMs;
  };
  const scrubFrom = (e: React.PointerEvent) => {
    const set = (x: number) => {
      const t = clamp(timeAt(x), 0, totalMs);
      if (video) {
        useEditor.setState({ playing: false, heldStop: null });
        useEditor.getState().seekGlobal(Math.round(t));
      } else {
        useEditor.setState({ playhead: Math.round(t), playing: false, heldStop: null });
      }
    };
    set(e.clientX);
    dragPointer(e, (_dx, _dy, ev) => set(ev.clientX));
  };

  const togglePlay = () => {
    if (!playing) {
      const last = design.pages[design.pages.length - 1];
      if (video && page.id === last.id && playhead >= page.duration - 10) st.seekGlobal(0);
      else if (!video && playhead >= page.duration - 10) st.set({ playhead: 0 });
    }
    st.set({ playing: !playing, heldStop: null });
  };

  /** Drag a pause flag; a click without moving opens its settings. */
  const grabStop = (e: React.PointerEvent, p: Page, s: PageStop) => {
    e.stopPropagation();
    if (readOnly) return;
    const anchor = e.currentTarget as HTMLElement;
    if (p.id !== useEditor.getState().pageId) st.seekGlobal(globalOffset(design, p.id) + s.t);
    const t0 = s.t;
    let moved = false;
    st.beginGesture();
    dragPointer(e, (dx, _dy, ev) => {
      if (!moved && Math.abs(dx) < 3) return;
      moved = true;
      let t = Math.max(0, t0 + dx / pxPerMs);
      if (!ev.altKey) t = Math.round(t / 50) * 50;
      st.updateStop(s.id, { t }, 'stopmove');
    }, () => {
      st.endGesture();
      if (!moved) setStopEdit({ id: s.id, anchor });
    });
  };

  const resizePage = (e: React.PointerEvent, p: Page) => {
    e.stopPropagation();
    if (readOnly) return;
    const d0 = p.duration;
    st.beginGesture();
    dragPointer(e, (dx, _dy, ev) => {
      let d = Math.max(500, d0 + dx / pxPerMs);
      if (!ev.altKey) d = Math.round(d / 100) * 100;
      st.commit((doc) => {
        const pg = doc.pages.find((x) => x.id === p.id);
        if (!pg) return;
        pg.duration = Math.round(d);
        pg.stops?.forEach((s) => { s.t = Math.min(s.t, pg.duration); });
      }, { merge: 'pdur-' + p.id });
    }, () => st.endGesture());
  };

  const tickStep = pxPerSec > 300 ? 250 : pxPerSec > 120 ? 500 : pxPerSec > 50 ? 1000 : pxPerSec > 20 ? 2000 : pxPerSec > 8 ? 5000 : 10000;
  const ticks: number[] = [];
  for (let t = 0; t <= totalMs; t += tickStep) ticks.push(t);

  const kfTimes = (el: DesignElement) => {
    const s = new Set<number>();
    for (const k of Object.values(el.keyframes ?? {})) k?.forEach((kf) => s.add(kf.t));
    return [...s];
  };

  // Pause flags: every page's in video mode, the current page's otherwise.
  const flags = video
    ? design.pages.flatMap((p, i) => (p.stops ?? []).map((s) => ({ p, s, x: TX(offsets[i] + s.t) })))
    : (page.stops ?? []).map((s) => ({ p: page, s, x: PX(s.t) }));
  const editing = stopEdit ? page.stops?.find((s) => s.id === stopEdit.id) : null;
  const thumbH = 20;
  const thumbW = Math.max(12, Math.round((thumbH * design.width) / design.height));

  return (
    <div className="timeline" style={{ ['--tl-h' as string]: `${height}px` }}>
      <div className="tl-resize" title="Drag to resize the timeline" onPointerDown={(e) => { const h0 = height; dragPointer(e, (_dx, dy) => useLayout.getState().update({ timelineHeight: clamp(h0 - dy, 140, window.innerHeight * 0.75) })); }} />
      <div className="tl-head">
        <Seg
          value={mode}
          onChange={(v) => { st.set({ timelineMode: v }); setTimeout(fit, 0); }}
          options={[
            { value: 'page', label: <><Layers size={13} /> Page</>, title: 'Edit the timeline of this page' },
            { value: 'video', label: <><Clapperboard size={13} /> Video</>, title: 'All pages end to end, like a video editor' },
          ]}
        />
        <button className="ibtn" title="Back to start" onClick={() => { st.set({ playhead: 0, heldStop: null }); if (video) st.seekGlobal(0); }}><SkipBack size={16} /></button>
        <button className="btn primary sm" style={{ width: 74 }} onClick={togglePlay}>
          {playing ? <><Pause size={14} /> Pause</> : <><Play size={14} /> Play</>}
        </button>
        <span className="tl-time">
          {formatTime(offset + playhead)} <span className="muted">/ {formatTime(video ? total : page.duration)}</span>
        </span>
        <span className="small muted">Page length</span>
        <NumberField value={page.duration / 1000} unit="s" min={0.5} step={0.5} precision={1} onChange={(v) => st.updatePage((p) => { p.duration = Math.round(v * 1000); p.stops?.forEach((s) => { s.t = Math.min(s.t, p.duration); }); }, 'pdur')} width={86} />
        {contentEnd > page.duration && (
          <button className="btn sm" onClick={() => st.updatePage((p) => { p.duration = Math.ceil((contentEnd + 800) / 500) * 500; })} title="Animations run past the end of the page">Fit to animations</button>
        )}
        {!readOnly && (
          <button className="btn sm" onClick={() => st.addStop()} title="Add a pause point at the playhead (M). Playback waits there until you press a key or click.">
            <Flag size={13} /> Pause here
          </button>
        )}
        <div className="spacer" />
        <label className="row small" title="Show animation effects on the canvas while editing (A). Play always shows them."><Sparkles size={13} /> Effects <Toggle on={animPreview} onChange={(v) => st.set({ animPreview: v })} /></label>
        <label className="row small" title="Loop playback"><Repeat size={14} /> <Toggle on={loop} onChange={(v) => st.commit((d) => { d.settings.loop = v; })} /></label>
        <label className="row small" title="Record keyframes when you move, resize or rotate elements"><Circle size={12} fill={autoKey ? '#ef4444' : 'none'} color="#ef4444" /> Auto-key <Toggle on={autoKey} onChange={(v) => st.set({ autoKey: v })} /></label>
        <input type="range" min={4} max={800} value={pxPerSec} onChange={(e) => setPxPerSec(Number(e.target.value))} style={{ width: 100, accentColor: 'var(--accent)' }} title="Timeline zoom" />
        <button className="ibtn sm" title="Fit" onClick={fit}><Maximize2 size={14} /></button>
        <button className="ibtn sm" title="Close timeline" onClick={() => st.set({ timelineOpen: false, playing: false, heldStop: null })}><X size={16} /></button>
      </div>
      <div className="tl-main">
        <div className="tl-names">
          <div className="tl-name-head">{video ? `VIDEO · ${design.pages.length} pages` : `LAYERS · ${page.animations.length} animations`}</div>
          {video && (
            <>
              <div className="tl-row-name clips-name"><Clapperboard size={13} className="muted" /> <span className="nm">Pages</span></div>
              <div className="tl-row-name sub muted" style={{ fontWeight: 600, fontSize: 10.5, letterSpacing: '.04em' }}>PAGE {design.pages.findIndex((p) => p.id === page.id) + 1} LAYERS</div>
            </>
          )}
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
              {flags.map(({ p, s, x }) => (
                <div
                  key={s.id}
                  className={`tl-flag ${p.id === page.id ? '' : 'other'} ${stopEdit?.id === s.id ? 'on' : ''}`}
                  style={{ left: x }}
                  title={`${s.label ? s.label + ' · ' : ''}Pause at ${formatTime(s.t)} — waits for a key press or click${s.hold ? ` · holds ${s.hold / 1000}s in exported videos` : ''}. Drag to move, click to edit.`}
                  onPointerDown={(e) => grabStop(e, p, s)}
                >
                  <Flag size={11} fill="currentColor" />
                </div>
              ))}
            </div>
            {/* Shade everything outside the page being edited. */}
            {video ? (
              <>
                <div className="tl-end" style={{ left: 0, width: PX(0) }} />
                <div className="tl-end" style={{ left: PX(page.duration), right: 0 }} />
              </>
            ) : (
              <div className="tl-end" style={{ left: PX(page.duration), right: 0 }} />
            )}
            {sched.stepTimes.slice(1).map((t, i) => (
              <div key={i} className="tl-step" style={{ left: PX(t) }} title={`Click ${i + 1}`} />
            ))}
            {flags.map(({ s, x }) => <div key={s.id} className="tl-stop-line" style={{ left: x }} />)}

            {video && (
              <>
                <div className="tl-row clips">
                  {design.pages.map((p, i) => {
                    const trW = i > 0 && p.transition.type !== 'none' ? Math.min(p.transition.duration, p.duration) * pxPerMs : 0;
                    const w = p.duration * pxPerMs;
                    return (
                      <div
                        key={p.id}
                        className={`tl-clip ${p.id === page.id ? 'on' : ''} ${p.hidden ? 'hidden' : ''}`}
                        style={{ left: TX(offsets[i]), width: w }}
                        title={`Page ${i + 1}${p.name ? ` · ${p.name}` : ''} · ${formatTime(p.duration)}${trW ? ` · ${p.transition.type} transition` : ''}. Drag the right edge to change its length.`}
                        onPointerDown={scrubFrom}
                      >
                        {trW > 0 && <div className="tr" style={{ width: trW }} />}
                        {w > thumbW + 16 && <div className="thumb" style={{ width: thumbW, height: thumbH }}><PageThumb design={design} page={p} width={thumbW} time={999999} /></div>}
                        {w > 40 && <span className="nm">{i + 1}{p.name ? ` · ${p.name}` : ''}</span>}
                        {!readOnly && <div className="rz" onPointerDown={(e) => resizePage(e, p)} />}
                      </div>
                    );
                  })}
                </div>
                <div className="tl-row sub" />
              </>
            )}

            {rows.map((el) => {
              const items = [...(sched.byElement.get(el.id) ?? []), ...((offItems?.get(el.id) ?? []).filter((it) => it.anim.disabled))];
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
                      <div className="tl-life" style={{ left: PX(timing.start), width: Math.max(6, PX(timing.end ?? page.duration) - PX(timing.start)) }}>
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
                      const off = !!a.disabled;
                      const select = () => st.set({ selectedAnimId: a.id, rightTab: 'animate', selection: [el.id] });
                      if (!Number.isFinite(it.start)) {
                        return <div key={a.id} className={`tl-block ${selectedAnimId === a.id ? 'on' : ''} ${off ? 'off' : ''}`} style={{ left: PX(0), width: 70, background: KIND_COLORS[a.kind], opacity: off ? undefined : 0.6 }} onClick={select}>⚡ trigger</div>;
                      }
                      const w = Math.max(10, it.total * pxPerMs);
                      const loopW = it.infinite ? Math.max(0, PX(page.duration) - PX(it.end)) : 0;
                      return (
                        <div
                          key={a.id}
                          className={`tl-block ${selectedAnimId === a.id ? 'on' : ''} ${off ? 'off' : ''}`}
                          style={{ left: PX(it.start), width: w, background: KIND_COLORS[a.kind] }}
                          title={`${effectLabel(a)}${off ? ' (turned off)' : ''} · ${formatTime(it.start)} → ${formatTime(it.end)}${a.start === 'onClick' ? ' · waits for click when presenting' : ''}`}
                          onPointerDown={(e) => {
                            e.stopPropagation();
                            select();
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
                    {!open && kfTimes(el).map((t) => <div key={t} className="tl-kf" style={{ left: PX(t), opacity: 0.7, pointerEvents: 'none', width: 9, height: 9 }} />)}
                  </div>
                  {open && tracks.map(([prop, kfs]) => (
                    <div
                      key={prop}
                      className="tl-row sub"
                      onDoubleClick={(e) => {
                        const t = clamp(timeAt(e.clientX) - offset, 0, page.duration);
                        st.addKeyframe(el.id, prop, t, evalTrack(kfs, t));
                      }}
                      title="Double-click to add a keyframe"
                    >
                      {kfs.length > 1 && <div className="tl-kf-line" style={{ left: PX(kfs[0].t), width: PX(kfs[kfs.length - 1].t) - PX(kfs[0].t) }} />}
                      {kfs.map((kf) => (
                        <div
                          key={kf.id}
                          className={`tl-kf ${selectedKf?.id === kf.id ? 'on' : ''}`}
                          style={{ left: PX(kf.t) }}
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
            <div className="tl-playhead" style={{ left: PX(playhead) }} />
          </div>
        </div>
      </div>
      {stopEdit && editing && (
        <Popover anchor={stopEdit.anchor} onClose={() => setStopEdit(null)} placement="bottom" width={270}>
          <StopEditor stop={editing} max={page.duration} onDone={() => setStopEdit(null)} />
        </Popover>
      )}
    </div>
  );
}

function StopEditor({ stop, max, onDone }: { stop: PageStop; max: number; onDone: () => void }) {
  const st = useEditor.getState();
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div className="row" style={{ fontWeight: 700 }}><Flag size={14} color="#f97316" fill="#f97316" /> Pause point</div>
      <div className="small muted" style={{ lineHeight: 1.45 }}>
        Playback freezes here until you press a key or click — in the editor, when presenting, in share links and embeds.
      </div>
      <input
        className="input"
        placeholder="Label (optional), e.g. “Ask the audience”"
        defaultValue={stop.label ?? ''}
        maxLength={60}
        onChange={(e) => st.updateStop(stop.id, { label: e.target.value || undefined }, 'stoplabel')}
      />
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <span className="small">At</span>
        <NumberField value={stop.t / 1000} unit="s" min={0} max={max / 1000} step={0.1} precision={2} onChange={(v) => st.updateStop(stop.id, { t: v * 1000 }, 'stopt')} width={100} />
      </div>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <span className="small" title="A video file can't wait for a key press, so the frame is held for this long instead. 0 = keep playing.">In exported videos, hold for</span>
        <NumberField value={(stop.hold ?? 0) / 1000} unit="s" min={0} max={600} step={0.5} precision={1} onChange={(v) => st.updateStop(stop.id, { hold: Math.round(v * 1000) }, 'stophold')} width={100} />
      </div>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <button className="btn sm danger" onClick={() => { st.removeStop(stop.id); onDone(); }}><Trash2 size={13} /> Remove</button>
        <button className="btn sm primary" onClick={onDone}>Done</button>
      </div>
    </div>
  );
}
