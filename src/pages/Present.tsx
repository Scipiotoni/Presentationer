import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, X, Maximize, Minimize, MonitorSpeaker, Pointer, Square, Grid3x3 } from 'lucide-react';
import type { Design } from '../lib/types';
import { Player, useBoxSize, type PlayerHandle, type PlayerState } from '../render/Player';
import { PageThumb } from '../render/PageView';
import { uid, formatTime } from '../lib/util';

interface PresentProps {
  design: Design;
  startPage?: number;
  onExit?: () => void;
  autoplay?: boolean;
  title?: string;
}

type Msg =
  | { type: 'state'; page: number; step: number; steps: number; startedAt: number }
  | { type: 'design'; design: Design; title: string }
  | { type: 'cmd'; cmd: 'next' | 'prev' | 'goto' | 'hello' | 'black'; index?: number };

/** Full-screen presentation with keyboard / click navigation, laser pointer and presenter view. */
export function PresentMode({ design, startPage = 0, onExit, autoplay, title = 'Presentation' }: PresentProps) {
  const playerRef = useRef<PlayerHandle>(null);
  const [boxRef, size] = useBoxSize<HTMLDivElement>();
  const [state, setState] = useState<PlayerState>({ page: startPage, step: 0, steps: 0, holding: false });
  const [laser, setLaser] = useState(false);
  const [laserPos, setLaserPos] = useState<{ x: number; y: number } | null>(null);
  const [black, setBlack] = useState<null | '#000' | '#fff'>(null);
  const [grid, setGrid] = useState(false);
  const [fs, setFs] = useState(!!document.fullscreenElement);
  const [showUi, setShowUi] = useState(true);
  const [typed, setTyped] = useState('');
  const chan = useRef<BroadcastChannel | null>(null);
  const chanId = useRef(uid());
  const startedAt = useRef(Date.now());

  useEffect(() => {
    const el = document.documentElement;
    if (!document.fullscreenElement && el.requestFullscreen) el.requestFullscreen().catch(() => undefined);
    const onFs = () => setFs(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', onFs);
    const t = setTimeout(() => setShowUi(false), 2500);
    return () => {
      document.removeEventListener('fullscreenchange', onFs);
      clearTimeout(t);
      if (document.fullscreenElement) document.exitFullscreen().catch(() => undefined);
    };
  }, []);

  // Presenter-view channel.
  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    const c = new BroadcastChannel('pt-present-' + chanId.current);
    chan.current = c;
    c.onmessage = (e: MessageEvent<Msg>) => {
      const m = e.data;
      if (m.type !== 'cmd') return;
      if (m.cmd === 'next') playerRef.current?.next();
      if (m.cmd === 'prev') playerRef.current?.prev();
      if (m.cmd === 'goto' && m.index !== undefined) playerRef.current?.goTo(m.index);
      if (m.cmd === 'black') setBlack((b) => (b ? null : '#000'));
      if (m.cmd === 'hello') {
        c.postMessage({ type: 'design', design, title } satisfies Msg);
        const s = playerRef.current?.state();
        if (s) c.postMessage({ type: 'state', ...s, startedAt: startedAt.current } satisfies Msg);
      }
    };
    return () => c.close();
  }, [design, title]);

  const onChange = useCallback((s: PlayerState) => {
    setState(s);
    chan.current?.postMessage({ type: 'state', ...s, startedAt: startedAt.current } satisfies Msg);
  }, []);

  const exit = useCallback(() => {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => undefined);
    onExit?.();
  }, [onExit]);

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const p = playerRef.current;
      if (!p) return;
      if (['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Enter'].includes(e.key)) {
        e.preventDefault();
        if (typed && e.key === 'Enter') { p.goTo(Number(typed) - 1); setTyped(''); return; }
        p.next();
      } else if (['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace'].includes(e.key)) { e.preventDefault(); p.prev(); }
      else if (e.key === 'Home') p.goTo(0);
      else if (e.key === 'End') p.goTo(design.pages.length - 1);
      else if (e.key === 'Escape') { if (grid) setGrid(false); else exit(); }
      else if (e.key.toLowerCase() === 'b' || e.key === '.') setBlack((b) => (b ? null : '#000'));
      else if (e.key.toLowerCase() === 'w' || e.key === ',') setBlack((b) => (b ? null : '#fff'));
      else if (e.key.toLowerCase() === 'l') setLaser((l) => !l);
      else if (e.key.toLowerCase() === 'g') setGrid((g) => !g);
      else if (e.key.toLowerCase() === 'f') toggleFs();
      else if (e.key.toLowerCase() === 'p') openPresenter();
      else if (/^\d$/.test(e.key)) setTyped((t) => (t + e.key).slice(-3));
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  });

  const toggleFs = () => {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => undefined);
    else document.documentElement.requestFullscreen?.().catch(() => undefined);
  };
  const openPresenter = () => {
    window.open(`/presenter?ch=${chanId.current}`, 'pt-presenter-' + chanId.current, 'width=1200,height=760');
  };

  const total = design.pages.filter((p) => !p.hidden).length;
  return (
    <div
      className="present"
      ref={boxRef}
      style={{ cursor: laser ? 'none' : undefined, zIndex: 900 }}
      onMouseMove={(e) => { setShowUi(true); if (laser) setLaserPos({ x: e.clientX, y: e.clientY }); }}
      onClick={(e) => {
        if ((e.target as HTMLElement).closest('.present-ui, [data-eid] [style*="pointer"]')) return;
        if ((e.target as HTMLElement).closest('.pv-el')?.getAttribute('style')?.includes('cursor: pointer')) return;
        playerRef.current?.next();
      }}
      onContextMenu={(e) => { e.preventDefault(); playerRef.current?.prev(); }}
    >
      <Player ref={playerRef} design={design} mode={autoplay ? 'auto' : 'steps'} startPage={startPage} fit={size} onChange={onChange} loop={autoplay && design.settings.loop} />
      {laser && laserPos && <div className="laser" style={{ left: laserPos.x, top: laserPos.y }} />}
      {black && <div className="blackout" style={{ background: black }} onClick={(e) => { e.stopPropagation(); setBlack(null); }} />}
      {grid && (
        <div style={{ position: 'fixed', inset: 0, background: '#0b0b12f2', zIndex: 30, overflow: 'auto', padding: 30, display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 18 }} onClick={(e) => e.stopPropagation()}>
          {design.pages.map((p, i) => (
            <div key={p.id} style={{ cursor: 'pointer', outline: i === state.page ? '3px solid #a855f7' : undefined, borderRadius: 6, overflow: 'hidden', opacity: p.hidden ? 0.4 : 1 }} onClick={() => { playerRef.current?.goTo(i); setGrid(false); }}>
              <PageThumb design={design} page={p} width={260} time={999999} />
              <div style={{ color: '#ccc', fontSize: 12, padding: 4 }}>{i + 1}{p.name ? ` · ${p.name}` : ''}</div>
            </div>
          ))}
        </div>
      )}
      <div className={`present-ui ${showUi ? 'show' : ''}`} onClick={(e) => e.stopPropagation()}>
        <button className="ibtn" title="Previous (←)" onClick={() => playerRef.current?.prev()}><ChevronLeft size={18} /></button>
        <span>{design.pages.slice(0, state.page + 1).filter((p) => !p.hidden).length} / {total}{state.steps ? ` · ${state.step}/${state.steps}` : ''}{state.holding ? ' · paused' : ''}</span>
        <button className="ibtn" title="Next (→ / space / click)" onClick={() => playerRef.current?.next()}><ChevronRight size={18} /></button>
        <button className={`ibtn ${laser ? 'active' : ''}`} title="Laser pointer (L)" onClick={() => setLaser(!laser)}><Pointer size={16} /></button>
        <button className="ibtn" title="Black screen (B)" onClick={() => setBlack('#000')}><Square size={16} /></button>
        <button className="ibtn" title="All pages (G)" onClick={() => setGrid(true)}><Grid3x3 size={16} /></button>
        <button className="ibtn" title="Presenter view with notes & timer (P)" onClick={openPresenter}><MonitorSpeaker size={16} /></button>
        <button className="ibtn" title="Full screen (F)" onClick={toggleFs}>{fs ? <Minimize size={16} /> : <Maximize size={16} />}</button>
        {onExit && <button className="ibtn" title="Exit (Esc)" onClick={exit}><X size={18} /></button>}
      </div>
    </div>
  );
}

/** Separate window with notes, timer, current & next slide. Syncs with the presentation via BroadcastChannel. */
export function PresenterView() {
  const ch = new URLSearchParams(location.search).get('ch') ?? '';
  const [design, setDesign] = useState<Design | null>(null);
  const [title, setTitle] = useState('');
  const [st, setSt] = useState({ page: 0, step: 0, steps: 0, startedAt: Date.now() });
  const [, setTick] = useState(0);
  const chan = useRef<BroadcastChannel | null>(null);
  useEffect(() => {
    const c = new BroadcastChannel('pt-present-' + ch);
    chan.current = c;
    c.onmessage = (e: MessageEvent<Msg>) => {
      if (e.data.type === 'design') { setDesign(e.data.design); setTitle(e.data.title); }
      if (e.data.type === 'state') setSt(e.data);
    };
    c.postMessage({ type: 'cmd', cmd: 'hello' } satisfies Msg);
    const i = setInterval(() => setTick((x) => x + 1), 1000);
    return () => { c.close(); clearInterval(i); };
  }, [ch]);
  const send = (cmd: 'next' | 'prev' | 'goto' | 'black', index?: number) => chan.current?.postMessage({ type: 'cmd', cmd, index } satisfies Msg);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (['ArrowRight', ' ', 'PageDown'].includes(e.key)) { e.preventDefault(); send('next'); }
      if (['ArrowLeft', 'PageUp'].includes(e.key)) { e.preventDefault(); send('prev'); }
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  });
  if (!design) return <div className="center-fill" style={{ background: '#111', color: '#aaa' }}>Waiting for the presentation window… keep it open.</div>;
  const page = design.pages[st.page];
  const next = design.pages.slice(st.page + 1).find((p) => !p.hidden);
  return (
    <div style={{ height: '100vh', background: '#101018', color: '#eee', display: 'grid', gridTemplateColumns: '1.4fr 1fr', gridTemplateRows: 'auto 1fr auto', gap: 16, padding: 18, boxSizing: 'border-box' }}>
      <div style={{ gridColumn: '1 / 3', display: 'flex', alignItems: 'center', gap: 16 }}>
        <b style={{ fontSize: 16 }}>{title}</b>
        <span style={{ opacity: 0.6 }}>Slide {st.page + 1} of {design.pages.length}{st.steps ? ` · build ${st.step}/${st.steps}` : ''}</span>
        <div style={{ flex: 1 }} />
        <span style={{ fontSize: 28, fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>{formatTime(Date.now() - st.startedAt).replace(/\.\d$/, '')}</span>
        <span style={{ opacity: 0.6 }}>{new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
      </div>
      <div>
        <div style={{ opacity: 0.6, marginBottom: 6 }}>Current</div>
        <div style={{ borderRadius: 8, overflow: 'hidden', boxShadow: '0 0 0 2px #a855f7' }}><PageThumb design={design} page={page} width={Math.min(760, window.innerWidth * 0.52)} time={999999} /></div>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12, minHeight: 0 }}>
        <div style={{ opacity: 0.6 }}>Next</div>
        {next ? <div style={{ borderRadius: 8, overflow: 'hidden', opacity: 0.85 }}><PageThumb design={design} page={next} width={Math.min(420, window.innerWidth * 0.35)} time={999999} /></div> : <div style={{ opacity: 0.5 }}>End of presentation</div>}
        <div style={{ opacity: 0.6 }}>Notes</div>
        <div style={{ flex: 1, overflow: 'auto', background: '#1a1a26', borderRadius: 10, padding: 14, fontSize: 20, lineHeight: 1.5, whiteSpace: 'pre-wrap' }}>{page?.notes || <span style={{ opacity: 0.4 }}>No notes for this slide.</span>}</div>
      </div>
      <div style={{ gridColumn: '1 / 3', display: 'flex', gap: 10, justifyContent: 'center' }}>
        <button className="btn lg" onClick={() => send('prev')}><ChevronLeft size={18} /> Previous</button>
        <button className="btn lg primary" onClick={() => send('next')}>Next <ChevronRight size={18} /></button>
        <button className="btn lg" onClick={() => send('black')}><Square size={16} /> Black screen</button>
      </div>
    </div>
  );
}
