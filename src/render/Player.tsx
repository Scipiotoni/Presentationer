import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Design, DesignElement, Interaction, Page } from '../lib/types';
import { PageView } from './PageView';
import { TransitionView } from './TransitionView';
import { buildSchedule, findElement, walkElements, type AnimControl } from '../lib/animation/engine';
import { ensureDesignFonts } from '../lib/fonts';
import { sortedStops } from '../lib/stops';

export interface PlayerHandle {
  next: () => void;
  prev: () => void;
  goTo: (index: number) => void;
  restart: () => void;
  state: () => PlayerState;
}

export interface PlayerState {
  page: number;
  step: number;
  steps: number;
  /** Waiting at a pause point for a key press or click. */
  holding: boolean;
}

export interface PlayerProps {
  design: Design;
  /** 'steps' = presentation (click to advance builds), 'auto' = everything plays by itself */
  mode: 'steps' | 'auto';
  startPage?: number;
  loop?: boolean;
  /** Auto-advance pages after their duration (always true in auto mode). */
  autoAdvance?: boolean;
  fit: { width: number; height: number };
  onChange?: (s: PlayerState) => void;
  skipHidden?: boolean;
  paused?: boolean;
}

interface TransitionState {
  from: number;
  fromTime: number;
  start: number;
}

/** Plays a design: page navigation, click steps, transitions (incl. morph) and interactions. */
export const Player = forwardRef<PlayerHandle, PlayerProps>(function Player(
  { design, mode, startPage = 0, loop = false, autoAdvance, fit, onChange, skipHidden = true, paused },
  ref,
) {
  const pages = design.pages;
  const visible = useMemo(() => pages.map((p, i) => (!skipHidden || !p.hidden ? i : -1)).filter((i) => i >= 0), [pages, skipHidden]);
  const [pageIdx, setPageIdx] = useState(() => (visible.includes(startPage) ? startPage : visible[0] ?? 0));
  const [pageStart, setPageStart] = useState(() => performance.now());
  const [stepStarts, setStepStarts] = useState<number[]>([0]);
  /** Animations played / toggled by buttons. `at` is wall-clock time, so they keep running during pauses. */
  const [ctl, setCtl] = useState<Record<string, { at: number; delay?: number; reverse?: boolean; off?: boolean }>>({});
  const [overrides, setOverrides] = useState<Record<string, { hidden?: boolean }>>({});
  const [trans, setTrans] = useState<TransitionState | null>(null);
  const [now, setNow] = useState(() => performance.now());
  /** Pause points already released during this visit of the page. */
  const [passed, setPassed] = useState<string[]>([]);
  const pausedAt = useRef<number | null>(null);
  const page = pages[pageIdx] ?? pages[0];
  const rawT = now - pageStart;
  const stops = useMemo(() => sortedStops(page), [page]);
  // Playback freezes at the first pause point it reaches until next() releases it.
  const hold = stops.find((s) => s.t <= rawT && !passed.includes(s.id)) ?? null;
  const t = hold ? hold.t : rawT;
  const ctlNow = hold && Object.keys(ctl).length ? now : 0;
  const control = useMemo(() => {
    const out: Record<string, AnimControl> = {};
    for (const [id, c] of Object.entries(ctl)) {
      // Page time of the moment the button was pressed (page time is frozen during a pause).
      const start = hold ? hold.t - (ctlNow - c.at) : c.at - pageStart;
      out[id] = { start: start + (c.delay ?? 0), reverse: c.reverse, off: c.off };
    }
    return out;
  }, [ctl, hold, ctlNow, pageStart]);
  const schedule = useMemo(
    () => buildSchedule(page, mode === 'steps' ? stepStarts : null, null, { control }),
    [page, mode, stepStarts, control],
  );
  const live = useRef({ schedule, t });
  live.current = { schedule, t };
  const step = stepStarts.length - 1;

  useEffect(() => { ensureDesignFonts(design); }, [design]);

  // Clock.
  useEffect(() => {
    if (paused) {
      pausedAt.current = performance.now();
      return;
    }
    if (pausedAt.current !== null) {
      const d = performance.now() - pausedAt.current;
      setPageStart((s) => s + d);
      setCtl((c) => Object.fromEntries(Object.entries(c).map(([k, v]) => [k, { ...v, at: v.at + d }])));
      pausedAt.current = null;
    }
    let raf = 0;
    const tick = () => {
      setNow(performance.now());
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [paused]);

  const enterPage = useCallback((idx: number, withTransition = true, final = false) => {
    const n = performance.now();
    const target = pages[idx];
    if (!target) return;
    if (withTransition && target.transition.type !== 'none' && idx !== pageIdx) setTrans({ from: pageIdx, fromTime: n - pageStart, start: n });
    else setTrans(null);
    setPageIdx(idx);
    setOverrides({});
    setCtl({});
    // Stepping backwards shows the finished page, so its pauses count as done.
    setPassed(final ? (target.stops ?? []).map((s) => s.id) : []);
    if (final) {
      // Show the page in its finished state (used when stepping backwards).
      const s = buildSchedule(target);
      setStepStarts(Array.from({ length: s.stepCount + 1 }, () => 0));
      setPageStart(n - s.end - 10);
    } else {
      setStepStarts([0]);
      setPageStart(n);
    }
  }, [pages, pageIdx, pageStart]);

  const nextPageIndex = (dir: 1 | -1) => {
    const pos = visible.indexOf(pageIdx);
    let np = pos + dir;
    if (np >= visible.length) np = loop ? 0 : -1;
    if (np < 0 && dir === -1) np = loop ? visible.length - 1 : -1;
    return np >= 0 ? visible[np] : -1;
  };

  const release = useCallback(() => {
    if (!hold) return false;
    setPassed((p) => [...p, hold.id]);
    setPageStart(performance.now() - hold.t);
    return true;
  }, [hold]);

  const next = useCallback(() => {
    if (release()) return;
    if (mode === 'steps' && step < schedule.stepCount) {
      setStepStarts((s) => [...s, performance.now() - pageStart]);
      return;
    }
    const n = nextPageIndex(1);
    if (n >= 0) enterPage(n);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [release, mode, step, schedule.stepCount, pageStart, enterPage, visible, pageIdx, loop]);

  const prev = useCallback(() => {
    if (mode === 'steps' && step > 0) {
      setStepStarts((s) => s.slice(0, -1).map((x) => Math.min(x, -100000)));
      return;
    }
    const n = nextPageIndex(-1);
    if (n >= 0) enterPage(n, false, mode === 'steps');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, step, enterPage, visible, pageIdx, loop]);

  const goTo = useCallback((i: number) => enterPage(Math.max(0, Math.min(pages.length - 1, i))), [enterPage, pages.length]);
  const restart = useCallback(() => enterPage(pageIdx, false), [enterPage, pageIdx]);
  const holding = !!hold;

  useImperativeHandle(ref, () => ({ next, prev, goTo, restart, state: () => ({ page: pageIdx, step, steps: schedule.stepCount, holding }) }), [next, prev, goTo, restart, pageIdx, step, schedule.stepCount, holding]);

  useEffect(() => { onChange?.({ page: pageIdx, step, steps: schedule.stepCount, holding }); }, [pageIdx, step, schedule.stepCount, holding, onChange]);

  // While waiting at a pause point, any key continues. Runs before the page's own key handlers
  // so the same key press doesn't also advance a click step. Back / exit keys keep their meaning.
  useEffect(() => {
    if (!holding || paused) return;
    const k = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      if (['Shift', 'Control', 'Alt', 'Meta', 'Escape', 'Tab', 'CapsLock', 'ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace'].includes(e.key)) return;
      const tgt = e.target as HTMLElement | null;
      if (tgt && (tgt.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(tgt.tagName))) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      release();
    };
    window.addEventListener('keydown', k, true);
    return () => window.removeEventListener('keydown', k, true);
  }, [holding, paused, release]);

  // Auto advance.
  const auto = mode === 'auto' || autoAdvance || page.advance === 'auto';
  useEffect(() => {
    if (!auto || paused || hold) return;
    const allStepsDone = mode === 'auto' || step >= schedule.stepCount;
    if (allStepsDone && t >= page.duration) {
      const n = nextPageIndex(1);
      if (n >= 0 && n !== pageIdx) enterPage(n);
      else if (n === pageIdx) enterPage(n, false);
    }
    // In presentation mode with auto-advancing pages, click steps fire on their own.
    if (mode === 'steps' && page.advance === 'auto' && step < schedule.stepCount) {
      const due = buildSchedule(page).stepTimes[step + 1];
      if (due !== undefined && t >= due) setStepStarts((s) => [...s, t]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t, auto, paused, hold]);

  if (trans && now - trans.start >= pages[pageIdx].transition.duration) setTimeout(() => setTrans(null), 0);

  // Interactions.
  const onInteraction = useCallback((it: Interaction, _el: DesignElement) => {
    const target = it.target;
    switch (it.action) {
      case 'nextPage': { const n = nextPageIndex(1); if (n >= 0) enterPage(n); break; }
      case 'prevPage': { const n = nextPageIndex(-1); if (n >= 0) enterPage(n); break; }
      case 'firstPage': enterPage(visible[0] ?? 0); break;
      case 'goToPage': { const i = pages.findIndex((p) => p.id === target); if (i >= 0) enterPage(i); break; }
      case 'openUrl': if (target && /^(https?:|mailto:|tel:)/i.test(target)) window.open(target, '_blank', 'noopener,noreferrer'); break;
      case 'playAnimation': case 'toggleAnimation': {
        const ids = animTargets(page, target);
        if (!ids.length) break;
        const real = performance.now();
        const { schedule: sc, t: pt } = live.current;
        setCtl((x) => {
          const nc = { ...x };
          for (const id of ids) {
            const a = page.animations.find((y) => y.id === id)!;
            if (it.action === 'playAnimation') { nc[id] = { at: real, delay: Math.max(0, a.delay) }; continue; }
            // Toggle: played → play backwards, not played / reversed → play forwards (from where it is),
            // looping → stop / start.
            const item = sc.items.find((y) => y.anim.id === id);
            if (!item) { nc[id] = { at: real }; continue; }
            const raw = pt - item.start;
            if (item.infinite) nc[id] = raw >= 0 ? { at: real, off: true } : { at: real };
            else if (item.reverse) nc[id] = { at: raw >= item.total ? real : real - (item.total - raw) };
            else if (!(raw >= 0)) nc[id] = { at: real };
            else nc[id] = { at: real - (item.total - Math.min(raw, item.total)), reverse: true };
          }
          return nc;
        });
        break;
      }
      case 'continue': next(); break;
      case 'lastPage': enterPage(visible[visible.length - 1] ?? pages.length - 1); break;
      case 'show': if (target) setOverrides((o) => ({ ...o, [target]: { hidden: false } })); break;
      case 'hide': if (target) setOverrides((o) => ({ ...o, [target]: { hidden: true } })); break;
      case 'toggle': if (target) setOverrides((o) => {
        const el = page.elements.find((e) => e.id === target);
        const cur = o[target]?.hidden ?? el?.hidden ?? false;
        return { ...o, [target]: { hidden: !cur } };
      }); break;
      case 'playMedia': case 'pauseMedia': case 'toggleMedia': {
        const v = document.querySelector<HTMLVideoElement>(`[data-eid="${target}"] video`);
        if (!v) break;
        const play = it.action === 'playMedia' || (it.action === 'toggleMedia' && v.paused);
        if (play) v.play().catch(() => undefined); else v.pause();
        break;
      }
      case 'restartPage': restart(); break;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pages, page, pageStart, enterPage, restart, visible, next]);

  const scale = Math.min(fit.width / design.width, fit.height / design.height);
  const stage = (
    <div style={{ width: design.width, height: design.height, transform: `scale(${scale})`, transformOrigin: '0 0' }}>
      {trans ? (
        <TransitionView
          design={design}
          from={pages[trans.from]}
          to={page}
          fromTime={trans.fromTime}
          toTime={t}
          progress={(now - trans.start) / page.transition.duration}
          transition={page.transition}
          toProps={{ schedule, overrides, interactive: true, onInteraction, playing: !paused && !hold, liveEmbeds: true }}
        />
      ) : (
        <PageView design={design} page={page} time={t} animate schedule={schedule} interactive onInteraction={onInteraction} overrides={overrides} playing={!paused && !hold} liveEmbeds />
      )}
    </div>
  );
  return (
    <div
      className="present-stage"
      style={{ width: design.width * scale, height: design.height * scale, overflow: 'hidden', position: 'relative' }}
      onClickCapture={(e) => {
        // During a pause, a click continues, except on buttons, which do their own thing.
        if (!hold || paused || (e.target as HTMLElement).closest('[data-action]')) return;
        e.stopPropagation();
        release();
      }}
    >
      {stage}
      {hold && !paused && (
        <div className="hold-overlay">
          <span className="hold-pill">{hold.label ? <b>{hold.label} · </b> : null}Press any key or click to continue</span>
        </div>
      )}
    </div>
  );
});

/** Animation ids an interaction targets: one animation, or every animation of an element ("el:<id>"). */
export function animTargets(page: Page, target?: string): string[] {
  if (!target) return [];
  if (target.startsWith('el:')) {
    const elId = target.slice(3);
    const ids = new Set<string>();
    const el = page.elements.length ? findElement(page.elements, elId) : null;
    if (el) walkElements([el], (x) => ids.add(x.id));
    return page.animations.filter((a) => ids.has(a.elementId) && !a.disabled).map((a) => a.id);
  }
  return page.animations.some((a) => a.id === target && !a.disabled) ? [target] : [];
}

/** Measures an element's size (for fitting the player). */
export function useBoxSize<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [size, setSize] = useState({ width: 800, height: 600 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ width: el.clientWidth, height: el.clientHeight }));
    ro.observe(el);
    setSize({ width: el.clientWidth, height: el.clientHeight });
    return () => ro.disconnect();
  }, []);
  return [ref, size] as const;
}
