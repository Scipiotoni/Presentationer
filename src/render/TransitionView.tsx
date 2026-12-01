import type { Design, DesignElement, Page, Transition } from '../lib/types';
import { PageView, type PageViewProps } from './PageView';
import { getEasing } from '../lib/easing';
import { fillToStyle, fillColor } from '../lib/fill';
import { mixColors } from '../lib/color';
import { IDENTITY } from '../lib/animation/presets';
import { lerp } from '../lib/util';

export interface TransitionViewProps {
  design: Design;
  from: Page;
  to: Page;
  fromTime: number;
  toTime: number;
  progress: number; // raw 0..1
  transition: Transition;
  toProps?: Partial<PageViewProps>;
  fromProps?: Partial<PageViewProps>;
  exportMode?: boolean;
}

const layer: React.CSSProperties = { position: 'absolute', inset: 0 };

function noise(p: number, k: number) {
  const x = Math.sin(p * 913.7 + k * 77.1) * 43758.5453;
  return x - Math.floor(x);
}

export function TransitionView({ design, from, to, fromTime, toTime, progress, transition, toProps, fromProps, exportMode }: TransitionViewProps) {
  const p = getEasing(transition.easing)(Math.max(0, Math.min(1, progress)));
  const dir = transition.direction;
  const horiz = dir === 'left' || dir === 'right';
  const sgn = dir === 'left' || dir === 'up' ? 1 : -1; // "left" = new page comes from the right moving left
  const axis = (v: number) => (horiz ? `translateX(${v * sgn}%)` : `translateY(${v * sgn}%)`);
  let fromStyle: React.CSSProperties = {};
  let toStyle: React.CSSProperties = {};
  let container: React.CSSProperties = {};
  let blackout = 0;

  switch (transition.type) {
    case 'morph':
      return <MorphView design={design} from={from} to={to} p={p} fromTime={fromTime} toTime={toTime} exportMode={exportMode} toProps={toProps} />;
    case 'fade': toStyle = { opacity: p }; break;
    case 'fadeBlack':
      if (p < 0.5) { fromStyle = { opacity: 1 - p * 2 }; toStyle = { opacity: 0 }; }
      else { fromStyle = { opacity: 0 }; toStyle = { opacity: (p - 0.5) * 2 }; }
      blackout = 1;
      break;
    case 'slide': toStyle = { transform: axis((1 - p) * 100) }; fromStyle = { transform: axis(-p * 30) }; break;
    case 'push': toStyle = { transform: axis((1 - p) * 100) }; fromStyle = { transform: axis(-p * 100) }; break;
    case 'cover': toStyle = { transform: axis((1 - p) * 100), boxShadow: '0 0 60px rgba(0,0,0,.35)' }; break;
    case 'reveal': fromStyle = { transform: axis(-p * 100), zIndex: 2, boxShadow: '0 0 60px rgba(0,0,0,.35)' }; break;
    case 'zoom': toStyle = { transform: `scale(${0.6 + 0.4 * p})`, opacity: p }; fromStyle = { transform: `scale(${1 + 0.25 * p})`, opacity: 1 - p }; break;
    case 'zoomOut': toStyle = { transform: `scale(${1.4 - 0.4 * p})`, opacity: p }; fromStyle = { transform: `scale(${1 - 0.3 * p})`, opacity: 1 - p }; break;
    case 'flip': {
      container = { perspective: 2400 };
      const rot = horiz ? 'rotateY' : 'rotateX';
      if (p < 0.5) { fromStyle = { transform: `${rot}(${-180 * p * sgn}deg)`, backfaceVisibility: 'hidden' }; toStyle = { opacity: 0 }; }
      else { fromStyle = { opacity: 0 }; toStyle = { transform: `${rot}(${180 * (1 - p) * sgn}deg)` }; }
      blackout = 1;
      break;
    }
    case 'cube': {
      container = { perspective: 2400 };
      const rot = horiz ? 'rotateY' : 'rotateX';
      const s = horiz ? sgn : -sgn;
      fromStyle = { transformOrigin: horiz ? (sgn > 0 ? '100% 50%' : '0% 50%') : sgn > 0 ? '50% 100%' : '50% 0%', transform: `${axis(-p * 100)} ${rot}(${-90 * p * s}deg)` };
      toStyle = { transformOrigin: horiz ? (sgn > 0 ? '0% 50%' : '100% 50%') : sgn > 0 ? '50% 0%' : '50% 100%', transform: `${axis((1 - p) * 100)} ${rot}(${90 * (1 - p) * s}deg)` };
      blackout = 1;
      break;
    }
    case 'wipe': {
      const q = `${((1 - p) * 100).toFixed(2)}%`;
      const clip = dir === 'left' ? `inset(0 0 0 ${q})` : dir === 'right' ? `inset(0 ${q} 0 0)` : dir === 'up' ? `inset(${q} 0 0 0)` : `inset(0 0 ${q} 0)`;
      toStyle = { clipPath: clip };
      break;
    }
    case 'split': {
      const q = `${((1 - p) * 50).toFixed(2)}%`;
      toStyle = { clipPath: horiz ? `inset(0 ${q} 0 ${q})` : `inset(${q} 0 ${q} 0)` };
      break;
    }
    case 'iris': toStyle = { clipPath: `circle(${(p * 75).toFixed(2)}% at 50% 50%)` }; break;
    case 'blur': fromStyle = { filter: `blur(${p * 30}px)`, opacity: 1 - p }; toStyle = { filter: `blur(${(1 - p) * 30}px)`, opacity: p }; break;
    case 'rotate': toStyle = { transform: `rotate(${(1 - p) * -25}deg) scale(${0.5 + 0.5 * p})`, opacity: p }; fromStyle = { transform: `rotate(${p * 25}deg) scale(${1 + p * 0.3})`, opacity: 1 - p }; break;
    case 'stack': toStyle = { transform: axis((1 - p) * 100) }; fromStyle = { transform: `scale(${1 - 0.12 * p})`, opacity: 1 - p * 0.6, borderRadius: 24 * p, overflow: 'hidden' }; blackout = 1; break;
    case 'glitch': {
      const j = p < 1 ? (noise(p, 1) - 0.5) * 60 * (1 - Math.abs(p - 0.5) * 2) : 0;
      const showTo = p > 0.5 || noise(p, 3) > 0.7;
      toStyle = { opacity: showTo ? 1 : 0, transform: `translateX(${j}px)`, filter: p < 0.9 ? `hue-rotate(${noise(p, 2) * 180}deg) saturate(${1 + noise(p, 4) * 3})` : undefined };
      fromStyle = { transform: `translateX(${-j}px)` };
      break;
    }
    default: toStyle = { opacity: p >= 1 ? 1 : 0 };
  }
  return (
    <div style={{ position: 'relative', width: design.width, height: design.height, overflow: 'hidden', background: blackout ? '#000' : undefined, ...container }}>
      <div style={{ ...layer, ...fromStyle }}>
        <PageView design={design} page={from} time={fromTime} animate exportMode={exportMode} {...fromProps} />
      </div>
      <div style={{ ...layer, ...toStyle }}>
        <PageView design={design} page={to} time={toTime} animate exportMode={exportMode} {...toProps} />
      </div>
    </div>
  );
}

// ─────────── Morph (smart animate between matching elements) ───────────
function textOf(el: DesignElement) {
  return el.type === 'text' ? el.html.replace(/<[^>]+>/g, '').trim() : null;
}

export function matchMorph(from: Page, to: Page) {
  const pairs: [DesignElement, DesignElement][] = [];
  const used = new Set<string>();
  const tryMatch = (b: DesignElement, pred: (a: DesignElement) => boolean) => {
    const a = from.elements.find((x) => !used.has(x.id) && pred(x));
    if (a) {
      used.add(a.id);
      pairs.push([a, b]);
      return true;
    }
    return false;
  };
  const unmatchedTo: DesignElement[] = [];
  for (const b of to.elements) {
    const key = b.morphKey ?? b.id;
    const ok =
      tryMatch(b, (a) => (a.morphKey ?? a.id) === key || a.id === b.morphKey || a.morphKey === b.id) ||
      (!!b.name && tryMatch(b, (a) => a.name === b.name)) ||
      (b.type === 'text' && tryMatch(b, (a) => a.type === 'text' && textOf(a) === textOf(b))) ||
      (b.type === 'image' && tryMatch(b, (a) => a.type === 'image' && a.src === b.src));
    if (!ok) unmatchedTo.push(b);
  }
  const unmatchedFrom = from.elements.filter((a) => !used.has(a.id));
  return { pairs, unmatchedFrom, unmatchedTo };
}

function MorphView({ design, from, to, p, fromTime, toTime, exportMode, toProps }: { design: Design; from: Page; to: Page; p: number; fromTime: number; toTime: number; exportMode?: boolean; toProps?: Partial<PageViewProps> }) {
  const { pairs, unmatchedFrom, unmatchedTo } = matchMorph(from, to);
  const geometric = new Set(['shape', 'image', 'video', 'line', 'path', 'qr']);
  const morphed: DesignElement[] = [];
  const scaled: { el: DesignElement; tx: number; ty: number; sx: number; sy: number; rot: number; opacity: number }[] = [];
  for (const [a, b] of pairs) {
    const x = lerp(a.x, b.x, p), y = lerp(a.y, b.y, p), w = lerp(a.width, b.width, p), h = lerp(a.height, b.height, p);
    const rotation = lerp(a.rotation, b.rotation, p);
    const opacity = lerp(a.opacity, b.opacity, p);
    if (a.type === b.type && geometric.has(b.type)) {
      const m = { ...b, x, y, width: w, height: h, rotation, opacity } as DesignElement;
      if (m.type === 'shape' && a.type === 'shape') {
        if (a.fill.type === 'solid' && b.type === 'shape' && b.fill.type === 'solid') m.fill = { type: 'solid', color: mixColors(a.fill.color, b.fill.color, p) };
        if (a.shape !== m.shape && p < 0.5) Object.assign(m, { shape: a.shape, params: a.params });
        if (m.params.radius !== undefined || a.params.radius !== undefined) m.params = { ...m.params, radius: lerp(a.params.radius ?? 0, m.params.radius ?? 0, p) };
      }
      if (m.type === 'image' && a.type === 'image') m.crop = { zoom: lerp(a.crop.zoom, m.crop.zoom, p), x: lerp(a.crop.x, m.crop.x, p), y: lerp(a.crop.y, m.crop.y, p) };
      morphed.push(m);
    } else {
      // Scale-transform both versions into the in-between box and crossfade them.
      const cx = x + w / 2, cy = y + h / 2;
      scaled.push({ el: { ...a, rotation }, tx: cx - (a.x + a.width / 2), ty: cy - (a.y + a.height / 2), sx: w / a.width, sy: h / a.height, rot: 0, opacity: (1 - p) * (a.type === b.type && textOf(a) === textOf(b) ? 1 : 1) });
      scaled.push({ el: { ...b, rotation }, tx: cx - (b.x + b.width / 2), ty: cy - (b.y + b.height / 2), sx: w / b.width, sy: h / b.height, rot: 0, opacity: p });
    }
  }
  const fromBg = fillToStyle(from.background);
  const toBg = fillToStyle(to.background);
  const bothSolid = from.background.type === 'solid' && to.background.type === 'solid';
  const morphPage: Page = { ...to, animations: [], elements: [] };

  // Keep the real stacking order: everything is placed by its layer on the new page. Elements only on
  // the old page sit just above the nearest matched element that was below them there.
  type Group = 'from' | 'morph' | 'scaled' | 'to';
  const toIndex = new Map(to.elements.map((e, i) => [e.id, i]));
  const partner = new Map(pairs.map(([a, b]) => [a.id, b.id]));
  const items: { z: number; group: Group; el: DesignElement }[] = [];
  from.elements.forEach((a, i) => {
    if (partner.has(a.id)) return;
    let z = -1;
    for (let j = i - 1; j >= 0; j--) {
      const bId = partner.get(from.elements[j].id);
      if (bId !== undefined) { z = (toIndex.get(bId) ?? 0) + 0.5; break; }
    }
    items.push({ z: z + i * 1e-4, group: 'from', el: a });
  });
  morphed.forEach((m) => items.push({ z: toIndex.get(m.id) ?? 0, group: 'morph', el: m }));
  scaled.forEach((sc, i) => {
    const bId = i % 2 === 1 ? sc.el.id : scaled[i + 1].el.id;
    items.push({ z: (toIndex.get(bId) ?? 0) + (i % 2) * 1e-5, group: 'scaled', el: sc.el });
  });
  unmatchedTo.forEach((b) => items.push({ z: toIndex.get(b.id) ?? 0, group: 'to', el: b }));
  items.sort((x, y) => x.z - y.z);
  // Consecutive elements of the same kind share one layer.
  const runs: { group: Group; els: DesignElement[] }[] = [];
  for (const it of items) {
    const last = runs[runs.length - 1];
    if (last && last.group === it.group) last.els.push(it.el);
    else runs.push({ group: it.group, els: [it.el] });
  }
  const scaledOverrides = Object.fromEntries(scaled.map((sc) => [sc.el.id, { ...IDENTITY, tx: sc.tx, ty: sc.ty, sx: sc.sx, sy: sc.sy, opacity: sc.opacity }]));
  const renderRun = (r: { group: Group; els: DesignElement[] }, k: number) => {
    switch (r.group) {
      case 'from':
        return (
          <div key={k} style={{ ...layer, opacity: 1 - Math.min(1, p * 1.6) }}>
            <PageView design={design} page={{ ...from, elements: r.els }} time={fromTime} animate transparent exportMode={exportMode} />
          </div>
        );
      case 'morph':
        return <div key={k} style={layer}><PageView design={design} page={{ ...morphPage, elements: r.els }} time={toTime} transparent exportMode={exportMode} /></div>;
      case 'scaled':
        return <div key={k} style={layer}><PageView design={design} page={{ ...morphPage, elements: r.els }} time={toTime} transparent exportMode={exportMode} stateOverrides={scaledOverrides} /></div>;
      default:
        return (
          <div key={k} style={{ ...layer, opacity: Math.max(0, (p - 0.35) / 0.65) }}>
            <PageView design={design} page={{ ...to, elements: r.els }} time={toTime} transparent animate schedule={toProps?.schedule} overrides={toProps?.overrides} exportMode={exportMode} />
          </div>
        );
    }
  };
  return (
    <div style={{ position: 'relative', width: design.width, height: design.height, overflow: 'hidden' }}>
      {bothSolid ? (
        <div style={{ ...layer, background: mixColors(fillColor(from.background), fillColor(to.background), p) }} />
      ) : (
        <>
          <div style={{ ...layer, ...fromBg }} />
          <div style={{ ...layer, ...toBg, opacity: p }} />
        </>
      )}
      {runs.map(renderRun)}
    </div>
  );
}

export { IDENTITY };
