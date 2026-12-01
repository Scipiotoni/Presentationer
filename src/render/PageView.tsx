import { createContext, memo, useContext, useMemo } from 'react';
import type { Design, DesignElement, Interaction, Page } from '../lib/types';
import {
  applyKeyframes, buildSchedule, evaluateElement, mergeExtra, timingVisible, unitState, type Schedule, type UnitAnim,
} from '../lib/animation/engine';
import { IDENTITY, type AnimState } from '../lib/animation/presets';
import { fillToStyle } from '../lib/fill';
import {
  ChartContent, IconContent, ImageContent, LineContent, PathContent, QRContent, ShapeContent, TableContent, TextContent, EmbedContent,
  VideoContent, type UnitStyles,
} from './content';
import { RenderCtx } from './context';

export interface PageViewProps {
  design: Design;
  page: Page;
  time?: number;
  animate?: boolean;
  schedule?: Schedule | null;
  ghost?: boolean;
  interactive?: boolean;
  onInteraction?: (it: Interaction, el: DesignElement) => void;
  overrides?: Record<string, { hidden?: boolean }>;
  renderOverride?: (el: DesignElement) => React.ReactNode | undefined;
  stateOverrides?: Record<string, AnimState>;
  playing?: boolean;
  exportMode?: boolean;
  /** Embeds load their live page (otherwise they show as link cards). */
  liveEmbeds?: boolean;
  activeEmbed?: string | null;
  mediaTime?: number;
  transparent?: boolean;
  style?: React.CSSProperties;
  className?: string;
}

interface PageCtx {
  W: number;
  H: number;
  time: number;
  animate: boolean;
  schedule: Schedule | null;
  ghost: boolean;
  interactive: boolean;
  onInteraction?: PageViewProps['onInteraction'];
  overrides?: PageViewProps['overrides'];
  renderOverride?: PageViewProps['renderOverride'];
  stateOverrides?: PageViewProps['stateOverrides'];
}

const Ctx = createContext<PageCtx | null>(null);

export function animCss(s: AnimState, saturate = 1, base?: DesignElement): {
  outer: string; inner: string; origin: string; opacity: number; filter: string; clip?: string;
} {
  const inner: string[] = [];
  if (s.rotX || s.rotY) inner.push('perspective(1200px)');
  if (s.rotX) inner.push(`rotateX(${s.rotX.toFixed(2)}deg)`);
  if (s.rotY) inner.push(`rotateY(${s.rotY.toFixed(2)}deg)`);
  if (s.rot) inner.push(`rotate(${s.rot.toFixed(2)}deg)`);
  const sx = s.scale * s.sx;
  const sy = s.scale * s.sy;
  if (sx !== 1 || sy !== 1) inner.push(`scale(${sx.toFixed(4)}, ${sy.toFixed(4)})`);
  if (s.skewX || s.skewY) inner.push(`skew(${s.skewX.toFixed(2)}deg, ${s.skewY.toFixed(2)}deg)`);
  const f: string[] = [];
  const fl = base?.filters;
  const br = (fl?.brightness ?? 100) / 100 * s.brightness;
  if (br !== 1) f.push(`brightness(${br.toFixed(3)})`);
  if (fl?.contrast !== undefined && fl.contrast !== 100) f.push(`contrast(${fl.contrast / 100})`);
  const sat = ((fl?.saturate ?? 100) / 100) * saturate;
  if (sat !== 1) f.push(`saturate(${sat.toFixed(3)})`);
  const hue = (fl?.hue ?? 0) + s.hue;
  if (hue) f.push(`hue-rotate(${hue.toFixed(1)}deg)`);
  if (fl?.grayscale) f.push(`grayscale(${fl.grayscale / 100})`);
  if (fl?.sepia) f.push(`sepia(${fl.sepia / 100})`);
  if (fl?.invert) f.push(`invert(${fl.invert / 100})`);
  const blur = (fl?.blur ?? 0) + s.blur;
  if (blur > 0.01) f.push(`blur(${blur.toFixed(2)}px)`);
  if (base?.shadow) {
    const sh = base.shadow;
    f.push(`drop-shadow(${sh.x}px ${sh.y}px ${sh.blur}px ${sh.color})`);
  }
  return {
    outer: s.tx || s.ty ? `translate(${s.tx.toFixed(2)}px, ${s.ty.toFixed(2)}px)` : '',
    inner: inner.join(' '),
    origin: `${s.originX * 100}% ${s.originY * 100}%`,
    opacity: s.opacity,
    filter: f.join(' '),
    clip: s.clip ?? undefined,
  };
}

function unitStylesFrom(units: UnitAnim[], el: DesignElement, W: number, H: number, mode: 'letter' | 'word' | 'line'): UnitStyles {
  return {
    mode,
    styles: (i) => {
      const st: AnimState = { ...IDENTITY };
      for (const u of units) {
        const s = unitState(u, i, el, W, H);
        if (s.tx) st.tx += s.tx;
        if (s.ty) st.ty += s.ty;
        if (s.scale !== undefined) st.scale *= s.scale;
        if (s.sx !== undefined) st.sx *= s.sx;
        if (s.sy !== undefined) st.sy *= s.sy;
        if (s.rot) st.rot += s.rot;
        if (s.rotX) st.rotX += s.rotX;
        if (s.rotY) st.rotY += s.rotY;
        if (s.skewX) st.skewX += s.skewX;
        if (s.opacity !== undefined) st.opacity *= Math.max(0, Math.min(1, s.opacity));
        if (s.blur) st.blur = Math.max(st.blur, s.blur);
        if (s.clip) st.clip = s.clip;
        if (s.originX !== undefined) st.originX = s.originX;
        if (s.originY !== undefined) st.originY = s.originY;
      }
      const c = animCss(st);
      return {
        transform: [c.outer, c.inner].filter(Boolean).join(' '),
        opacity: st.opacity,
        filter: c.filter || undefined,
        clipPath: c.clip,
        transformOrigin: c.origin,
      };
    },
  };
}

export interface ElementViewProps {
  el: DesignElement;
  stateOverride?: AnimState;
  opacityMul?: number;
  forceVisible?: boolean;
}

export const ElementView = memo(function ElementView({ el: rawEl, stateOverride: so, opacityMul = 1, forceVisible }: ElementViewProps) {
  const ctx = useContext(Ctx)!;
  const stateOverride = so ?? ctx.stateOverrides?.[rawEl.id];
  const ov = ctx.overrides?.[rawEl.id];
  const hidden = ov?.hidden ?? rawEl.hidden;
  if (hidden && !forceVisible) return null;
  const { el, extra } = applyKeyframes(rawEl, ctx.time);
  let visible = timingVisible(el, ctx.time);
  let state = stateOverride ?? IDENTITY;
  let units: UnitAnim[] = [];
  const items = ctx.schedule?.byElement.get(el.id);
  if (ctx.animate && !stateOverride) {
    const r = evaluateElement(el, items, ctx.time, ctx.W, ctx.H);
    state = r.state;
    visible = visible && r.visible;
    units = r.units;
  }
  if (forceVisible) visible = true;
  let ghost = false;
  if (!visible) {
    if (!ctx.ghost) return null;
    ghost = true;
  }
  const merged = mergeExtra(state, extra);
  const css = animCss(merged.state, merged.saturate, el);
  const override = ctx.renderOverride?.(el);

  let content: React.ReactNode;
  if (override !== undefined) content = override;
  else {
    switch (el.type) {
      case 'text':
      case 'shape': {
        let us: UnitStyles | null = null;
        if (units.length) {
          const mode = units[0].item.anim.textMode;
          if (mode && mode !== 'whole') us = unitStylesFrom(units, el, ctx.W, ctx.H, mode);
        }
        content = el.type === 'text' ? <TextContent el={el} units={us} /> : <ShapeContent el={el} units={us} />;
        break;
      }
      case 'image': content = <ImageContent el={el} />; break;
      case 'video': content = <VideoContent el={el} />; break;
      case 'icon': content = <IconContent el={el} />; break;
      case 'line': content = <LineContent el={el} />; break;
      case 'path': content = <PathContent el={el} />; break;
      case 'qr': content = <QRContent el={el} />; break;
      case 'embed': content = <EmbedContent el={el} />; break;
      case 'table': content = <TableContent el={el} />; break;
      case 'chart': {
        let progress = 1;
        if (ctx.animate && el.options.growIn) {
          const entrance = items?.find((i) => i.anim.kind === 'entrance');
          const t0 = entrance ? entrance.start : el.timing?.start ?? 0;
          progress = (ctx.time - t0) / 1400;
        }
        content = <ChartContent el={el} progress={progress} />;
        break;
      }
      case 'group':
        content = el.children.map((c) => <ElementView key={c.id} el={c} />);
        break;
    }
  }

  const clickable = ctx.interactive && (el.link || el.interactions?.length);
  const handlers: React.HTMLAttributes<HTMLDivElement> = {};
  if (ctx.interactive && ctx.onInteraction) {
    const fire = (trigger: Interaction['trigger']) => (e: React.SyntheticEvent) => {
      const list = (el.interactions ?? []).filter((i) => i.trigger === trigger);
      if (trigger === 'click' && el.link) {
        list.unshift({ id: 'link', trigger: 'click', action: el.link.type === 'url' ? 'openUrl' : 'goToPage', target: el.link.value });
      }
      if (!list.length) return;
      e.stopPropagation();
      list.forEach((it) => ctx.onInteraction!(it, el));
    };
    handlers.onClick = fire('click');
    handlers.onDoubleClick = fire('doubleClick');
    handlers.onMouseEnter = fire('hover');
    handlers.onMouseLeave = fire('hoverEnd');
  }

  const flip = el.flipX || el.flipY ? `scale(${el.flipX ? -1 : 1}, ${el.flipY ? -1 : 1})` : undefined;
  const hover = ctx.interactive && el.hover && el.hover !== 'none' ? `hv hv-${el.hover}` : '';

  return (
    <div
      data-eid={el.id}
      data-action={clickable ? '' : undefined}
      className={`pv-el${ghost ? ' pv-ghost' : ''}`}
      style={{
        position: 'absolute',
        left: el.x,
        top: el.y,
        width: el.width,
        height: el.height,
        transform: `${css.outer} rotate(${el.rotation}deg)`,
        opacity: el.opacity * opacityMul * (ghost ? 0.22 : 1),
        mixBlendMode: (el.blendMode as React.CSSProperties['mixBlendMode']) || undefined,
        cursor: clickable ? 'pointer' : undefined,
      }}
      {...handlers}
    >
      <div
        className="pv-anim"
        style={{
          position: 'absolute',
          inset: 0,
          transform: css.inner || undefined,
          transformOrigin: css.origin,
          opacity: css.opacity,
          filter: css.filter || undefined,
          clipPath: css.clip,
        }}
      >
        <div className={hover || undefined} style={{ position: 'absolute', inset: 0 }}>
          <div style={{ position: 'absolute', inset: 0, transform: flip }}>{content}</div>
        </div>
      </div>
    </div>
  );
});

export function PageView({
  design, page, time = 0, animate = false, schedule, ghost = false, interactive = false, onInteraction, overrides,
  renderOverride, stateOverrides, playing = false, exportMode = false, mediaTime, transparent, style, className,
  liveEmbeds = false, activeEmbed = null,
}: PageViewProps) {
  const sched = useMemo(() => (animate ? schedule ?? buildSchedule(page) : null), [animate, schedule, page]);
  const ctx: PageCtx = {
    W: design.width, H: design.height, time, animate, schedule: sched, ghost, interactive, onInteraction, overrides, renderOverride,
    stateOverrides,
  };
  const rctx = useMemo(
    () => ({ exportMode, playing, mediaTime, liveEmbeds: liveEmbeds && !exportMode, activeEmbed, interactive }),
    [exportMode, playing, mediaTime, liveEmbeds, activeEmbed, interactive],
  );
  return (
    <RenderCtx.Provider value={rctx}>
      <Ctx.Provider value={ctx}>
        <div
          className={`pv-page${className ? ' ' + className : ''}`}
          style={{
            position: 'relative',
            width: design.width,
            height: design.height,
            overflow: 'hidden',
            ...(transparent ? {} : fillToStyle(page.background)),
            ...style,
          }}
        >
          {page.elements.map((el) => <ElementView key={el.id} el={el} />)}
        </div>
      </Ctx.Provider>
    </RenderCtx.Provider>
  );
}

/** Renders a page scaled to fit a box (thumbnails, pages strip, dashboard). */
export function PageThumb({ design, page, width, time = 0, animate = false }: { design: Design; page: Page; width: number; time?: number; animate?: boolean }) {
  const scale = width / design.width;
  return (
    <div style={{ width, height: design.height * scale, overflow: 'hidden', position: 'relative', pointerEvents: 'none' }}>
      <div style={{ transform: `scale(${scale})`, transformOrigin: '0 0', width: design.width, height: design.height }}>
        <PageView design={design} page={page} time={time} animate={animate} />
      </div>
    </div>
  );
}
