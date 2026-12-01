// Visual content of each element type (no positioning / animation – see ElementView).
import { memo, useEffect, useMemo, useRef } from 'react';
import QRCode from 'qrcode';
import type {
  ChartElement, DesignElement, Fill, IconElement, ImageElement, LineCap, LineElement, PathElement, QRElement,
  ShapeElement, TableElement, TextElement, TextStyle, VideoElement, EmbedElement,
} from '../lib/types';
import { fillToCss, fillToStyle, svgPaint, angleToVector } from '../lib/fill';
import { shapeGeometry, maskClipPath } from '../lib/shapes';
import { fontStack } from '../lib/fonts';
import { splitHtml, safeHtml, safeSvg } from '../lib/html';
import { useRenderCtx, resolveSrc } from './context';
import { buildLinePath, absPoints } from '../lib/linePath';

// ─────────── shared ───────────
function GradientDefs({ id, fill }: { id: string; fill: Fill }) {
  if (fill.type === 'linear') {
    const v = angleToVector(fill.angle);
    return (
      <linearGradient id={id} x1={v.x1} y1={v.y1} x2={v.x2} y2={v.y2}>
        {fill.stops.map((s, i) => <stop key={i} offset={s.offset} stopColor={s.color} />)}
      </linearGradient>
    );
  }
  if (fill.type === 'radial' || fill.type === 'conic') {
    return (
      <radialGradient id={id} cx={fill.cx} cy={fill.cy} r={0.75}>
        {fill.stops.map((s, i) => <stop key={i} offset={s.offset} stopColor={s.color} />)}
      </radialGradient>
    );
  }
  if (fill.type === 'image') {
    return (
      <pattern id={id} patternUnits="objectBoundingBox" width="1" height="1" patternContentUnits="objectBoundingBox">
        <image href={fill.src} width="1" height="1" preserveAspectRatio={fill.fit === 'contain' ? 'xMidYMid meet' : 'xMidYMid slice'} />
      </pattern>
    );
  }
  return null;
}

const dash = (style: string | undefined, w: number) =>
  style === 'dashed' ? `${w * 3} ${w * 2}` : style === 'dotted' ? `0 ${w * 2}` : undefined;

// ─────────── text ───────────
export function textCss(s: TextStyle): React.CSSProperties {
  const css: React.CSSProperties = {
    fontFamily: fontStack(s.fontFamily),
    fontSize: s.fontSize,
    fontWeight: s.fontWeight,
    fontStyle: s.italic ? 'italic' : 'normal',
    textDecoration: [s.underline && 'underline', s.strike && 'line-through'].filter(Boolean).join(' ') || 'none',
    color: s.color,
    textAlign: s.align,
    lineHeight: s.lineHeight,
    letterSpacing: `${s.letterSpacing / 100}em`,
    textTransform: s.transform,
    whiteSpace: 'pre-wrap',
    overflowWrap: 'break-word',
  };
  if (s.gradient && s.gradient.type !== 'none' && s.gradient.type !== 'solid') {
    Object.assign(css, fillToStyle(s.gradient));
    css.WebkitBackgroundClip = 'text';
    css.backgroundClip = 'text';
    css.color = 'transparent';
    css.WebkitTextFillColor = 'transparent';
  }
  if (s.strokeWidth) {
    css.WebkitTextStroke = `${s.strokeWidth}px ${s.strokeColor || '#000'}`;
    css.paintOrder = 'stroke fill';
  }
  if (s.textShadow) css.textShadow = `${s.textShadow.x}px ${s.textShadow.y}px ${s.textShadow.blur}px ${s.textShadow.color}`;
  return css;
}

export interface UnitStyles {
  mode: 'letter' | 'word' | 'line';
  styles: (i: number) => React.CSSProperties | null;
}

function UnitText({ html, units }: { html: string; units: UnitStyles }) {
  const ref = useRef<HTMLDivElement>(null);
  const split = useMemo(() => splitHtml(safeHtml(html), units.mode), [html, units.mode]);
  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    root.querySelectorAll<HTMLElement>('[data-u]').forEach((n) => {
      const st = units.styles(Number(n.dataset.u));
      n.style.transform = (st?.transform as string) || '';
      n.style.opacity = st?.opacity !== undefined ? String(st.opacity) : '';
      n.style.filter = (st?.filter as string) || '';
      n.style.clipPath = (st?.clipPath as string) || '';
      n.style.transformOrigin = (st?.transformOrigin as string) || '';
    });
  });
  return <div ref={ref} dangerouslySetInnerHTML={{ __html: split.html }} />;
}

function CurvedText({ el }: { el: TextElement }) {
  const s = el.style;
  const text = el.html.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
  const curve = s.curve ?? 0;
  const w = el.width;
  const sag = (curve / 100) * w * 0.5;
  const pad = Math.abs(sag) + s.fontSize;
  const midY = curve > 0 ? pad : el.height - pad + s.fontSize * 0.3;
  const d = `M0 ${midY} Q${w / 2} ${midY - sag * 2} ${w} ${midY}`;
  const id = `cv-${el.id}`;
  return (
    <svg width="100%" height="100%" viewBox={`0 0 ${w} ${el.height}`} style={{ overflow: 'visible' }}>
      <defs><path id={id} d={d} /></defs>
      <text style={{ ...textCss(s), whiteSpace: 'pre' }} fill={s.color} textAnchor="middle" dominantBaseline="middle">
        <textPath href={`#${id}`} startOffset="50%">{text}</textPath>
      </text>
    </svg>
  );
}

export const TextContent = memo(function TextContent({ el, units }: { el: TextElement; units?: UnitStyles | null }) {
  const s = el.style;
  if (s.curve) return <CurvedText el={el} />;
  const bg = s.background;
  return (
    <div
      className={`txt${s.list && s.list !== 'none' ? ` list-${s.list}` : ''}`}
      style={{
        ...textCss(s),
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: s.vAlign === 'middle' ? 'center' : s.vAlign === 'bottom' ? 'flex-end' : 'flex-start',
        background: bg ? bg.color : undefined,
        padding: bg ? bg.padding : undefined,
        borderRadius: bg ? bg.radius : undefined,
        boxSizing: 'border-box',
      }}
    >
      {units ? <UnitText html={el.html} units={units} /> : <div dangerouslySetInnerHTML={{ __html: safeHtml(el.html) }} />}
    </div>
  );
});

// ─────────── shape ───────────
export const ShapeContent = memo(function ShapeContent({ el, units }: { el: ShapeElement; units?: UnitStyles | null }) {
  const w = Math.max(1, el.width);
  const h = Math.max(1, el.height);
  const geo = shapeGeometry(el.shape, w, h, el.params);
  const fp = svgPaint(el.fill, `f-${el.id}`);
  const sw = el.stroke?.width ?? 0;
  const tb = geo.textBox ?? [0.08, 0.08, 0.84, 0.84];
  return (
    <>
      <svg width="100%" height="100%" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" style={{ overflow: 'visible', display: 'block' }}>
        {fp.def && <defs><GradientDefs id={fp.def.id} fill={fp.def.fill} /></defs>}
        <path
          d={geo.d}
          fill={fp.paint}
          fillRule={geo.evenOdd ? 'evenodd' : 'nonzero'}
          stroke={el.stroke && sw > 0 ? el.stroke.color : 'none'}
          strokeWidth={sw}
          strokeDasharray={el.stroke ? dash(el.stroke.style, sw) : undefined}
          strokeLinecap={el.stroke?.style === 'dotted' ? 'round' : 'butt'}
          strokeLinejoin="round"
        />
      </svg>
      {el.text && (el.text.html || units) && (
        <div style={{ position: 'absolute', left: `${tb[0] * 100}%`, top: `${tb[1] * 100}%`, width: `${tb[2] * 100}%`, height: `${tb[3] * 100}%` }}>
          <TextContent el={{ ...el, type: 'text', html: el.text.html, style: { ...el.text.style, vAlign: el.text.style.vAlign ?? 'middle' }, width: w * tb[2], height: h * tb[3] } as unknown as TextElement} units={units} />
        </div>
      )}
    </>
  );
});

// ─────────── image / video ───────────
export function coverBox(fw: number, fh: number, nw: number, nh: number, crop: { zoom: number; x: number; y: number }) {
  const s = Math.max(fw / Math.max(1, nw), fh / Math.max(1, nh)) * Math.max(1, crop.zoom);
  const dw = nw * s;
  const dh = nh * s;
  return { width: dw, height: dh, left: -(dw - fw) * crop.x, top: -(dh - fh) * crop.y };
}

function MediaFrame({ el, children }: { el: ImageElement | VideoElement; children: React.ReactNode }) {
  const clip = maskClipPath(el.mask, el.width, el.height, el.radius ?? 0);
  const border = el.type === 'image' ? el.border : null;
  const geo = border && border.width > 0 ? (el.mask === 'none' ? null : shapeGeometry(el.mask === 'star' ? 'star' : (el.mask as never), el.width, el.height)) : null;
  return (
    <>
      <div style={{ position: 'absolute', inset: 0, overflow: 'hidden', clipPath: clip }}>{children}</div>
      {border && border.width > 0 && (
        geo || el.mask !== 'none' ? (
          <svg width="100%" height="100%" viewBox={`0 0 ${el.width} ${el.height}`} style={{ position: 'absolute', inset: 0, overflow: 'visible' }}>
            <path d={geo?.d ?? ''} fill="none" stroke={border.color} strokeWidth={border.width * 2} strokeDasharray={dash(border.style, border.width * 2)} clipPath={undefined} style={{ clipPath: clip }} />
          </svg>
        ) : (
          <div style={{ position: 'absolute', inset: 0, borderRadius: el.radius ?? 0, border: `${border.width}px ${border.style} ${border.color}`, pointerEvents: 'none' }} />
        )
      )}
    </>
  );
}

export const ImageContent = memo(function ImageContent({ el }: { el: ImageElement }) {
  const ctx = useRenderCtx();
  const box = coverBox(el.width, el.height, el.naturalWidth, el.naturalHeight, el.crop);
  return (
    <MediaFrame el={el}>
      <img
        src={resolveSrc(el.src, ctx.exportMode)}
        alt=""
        draggable={false}
        crossOrigin={ctx.exportMode ? 'anonymous' : undefined}
        style={{ position: 'absolute', left: box.left, top: box.top, width: box.width, height: box.height, maxWidth: 'none', userSelect: 'none' }}
      />
    </MediaFrame>
  );
});

export function VideoContent({ el }: { el: VideoElement }) {
  const ctx = useRenderCtx();
  const ref = useRef<HTMLVideoElement>(null);
  const box = coverBox(el.width, el.height, el.naturalWidth, el.naturalHeight, el.crop);
  const playing = ctx.playing && el.autoplay;
  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    v.muted = el.muted;
    v.volume = Math.max(0, Math.min(1, el.volume));
    if (playing) {
      if (v.currentTime < el.trimStart) v.currentTime = el.trimStart;
      v.play().catch(() => undefined);
    } else {
      v.pause();
      if (ctx.mediaTime !== undefined) {
        const t = el.trimStart + ctx.mediaTime / 1000;
        const end = el.trimEnd ?? v.duration;
        if (Number.isFinite(t)) v.currentTime = el.loop && end ? el.trimStart + ((t - el.trimStart) % Math.max(0.1, end - el.trimStart)) : t;
      }
    }
  }, [playing, el.muted, el.volume, el.trimStart, el.trimEnd, el.loop, ctx.mediaTime]);
  return (
    <MediaFrame el={el}>
      <video
        ref={ref}
        src={resolveSrc(el.src, ctx.exportMode)}
        muted={el.muted}
        loop={el.loop}
        playsInline
        crossOrigin={ctx.exportMode ? 'anonymous' : undefined}
        onTimeUpdate={(e) => {
          const v = e.currentTarget;
          if (el.trimEnd && v.currentTime >= el.trimEnd) {
            if (el.loop) v.currentTime = el.trimStart;
            else v.pause();
          }
        }}
        style={{ position: 'absolute', left: box.left, top: box.top, width: box.width, height: box.height, objectFit: 'cover' }}
      />
    </MediaFrame>
  );
}

// ─────────── icon / path / line ───────────
export const IconContent = memo(function IconContent({ el }: { el: IconElement }) {
  return (
    <svg
      viewBox={`0 0 ${el.vbWidth} ${el.vbHeight}`}
      width="100%"
      height="100%"
      preserveAspectRatio="none"
      style={{ color: el.color, display: 'block', overflow: 'visible' }}
      dangerouslySetInnerHTML={{ __html: safeSvg(el.body) }}
    />
  );
});

export const PathContent = memo(function PathContent({ el }: { el: PathElement }) {
  const fp = svgPaint(el.fill, `pf-${el.id}`);
  const sw = el.stroke?.width ?? 0;
  return (
    <svg viewBox={`0 0 ${el.vbWidth} ${el.vbHeight}`} width="100%" height="100%" preserveAspectRatio="none" style={{ overflow: 'visible', display: 'block' }}>
      {fp.def && <defs><GradientDefs id={fp.def.id} fill={fp.def.fill} /></defs>}
      <path
        d={el.d}
        fill={fp.paint}
        stroke={el.stroke && sw ? el.stroke.color : 'none'}
        strokeWidth={sw}
        strokeLinecap={el.lineCap ?? 'round'}
        strokeLinejoin="round"
        strokeDasharray={el.stroke ? dash(el.stroke.style, sw) : undefined}
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
});

export interface CapShape {
  /** Path in end-local coordinates: the line's end is at (0, 0) and the line arrives from -x. */
  d: string;
  /** fill = solid shape, stroke = drawn with the line's weight, both = outline shape. */
  mode: 'fill' | 'stroke';
  /** How far to pull the line back so it doesn't show through the end. */
  inset: number;
}

export const LINE_CAPS: { v: LineCap; label: string }[] = [
  { v: 'none', label: 'None' }, { v: 'round', label: 'Rounded' },
  { v: 'arrow', label: 'Arrow' }, { v: 'arrowWide', label: 'Wide arrow' }, { v: 'triangle', label: 'Triangle' }, { v: 'triangleOpen', label: 'Open triangle' },
  { v: 'stealth', label: 'Sharp arrow' }, { v: 'doubleArrow', label: 'Double arrow' }, { v: 'harpoon', label: 'Half arrow' }, { v: 'tail', label: 'Tail' },
  { v: 'circle', label: 'Circle' }, { v: 'circleOpen', label: 'Open circle' }, { v: 'dot', label: 'Dot' }, { v: 'dots', label: 'Dotted end' },
  { v: 'square', label: 'Square' }, { v: 'squareOpen', label: 'Open square' }, { v: 'diamond', label: 'Diamond' }, { v: 'diamondOpen', label: 'Open diamond' },
  { v: 'bar', label: 'Bar' }, { v: 'cross', label: 'Cross' },
];

const circ = (cx: number, r: number) => `M${cx - r} 0 A${r} ${r} 0 1 0 ${cx + r} 0 A${r} ${r} 0 1 0 ${cx - r} 0 Z`;

/** Shape of a line end. `s` is the base size (≈ line weight × size factor), `sw` the line weight. */
export function capShape(cap: LineCap, s: number, sw: number): CapShape | null {
  switch (cap) {
    case 'arrow': return { d: `M${-s * 1.7} ${-s * 1.2} L0 0 L${-s * 1.7} ${s * 1.2}`, mode: 'stroke', inset: sw * 0.5 };
    case 'arrowWide': return { d: `M${-s * 1.3} ${-s * 2} L0 0 L${-s * 1.3} ${s * 2}`, mode: 'stroke', inset: sw * 0.5 };
    case 'harpoon': return { d: `M${-s * 2} ${-s * 1.4} L0 0`, mode: 'stroke', inset: sw * 0.5 };
    case 'doubleArrow': return { d: `M${-s * 1.6} ${-s * 1.15} L0 0 L${-s * 1.6} ${s * 1.15} M${-s * 3} ${-s * 1.15} L${-s * 1.4} 0 L${-s * 3} ${s * 1.15}`, mode: 'stroke', inset: sw * 0.5 };
    case 'triangle': return { d: `M${-s * 2.6} ${-s * 1.3} L0 0 L${-s * 2.6} ${s * 1.3} Z`, mode: 'fill', inset: s * 1.3 };
    case 'triangleOpen': return { d: `M${-s * 2.6} ${-s * 1.3} L0 0 L${-s * 2.6} ${s * 1.3} Z`, mode: 'stroke', inset: s * 2.6 };
    case 'stealth': return { d: `M0 0 L${-s * 3.2} ${-s * 1.4} L${-s * 2.2} 0 L${-s * 3.2} ${s * 1.4} Z`, mode: 'fill', inset: s * 1.6 };
    case 'tail': return { d: `M${s * 0.2} ${-s * 1.3} L${-s * 1.4} 0 L${s * 0.2} ${s * 1.3}`, mode: 'stroke', inset: 0 };
    case 'circle': return { d: circ(0, s * 1.15), mode: 'fill', inset: 0 };
    case 'circleOpen': return { d: circ(-s * 1.15, s * 1.15), mode: 'stroke', inset: s * 2.3 };
    case 'dot': return { d: circ(0, Math.max(sw * 0.5, s * 0.75)), mode: 'fill', inset: 0 };
    case 'round': return { d: circ(0, sw / 2), mode: 'fill', inset: 0 };
    case 'square': return { d: `M${-s} ${-s} H${s} V${s} H${-s} Z`, mode: 'fill', inset: 0 };
    case 'squareOpen': return { d: `M${-s * 2} ${-s} H0 V${s} H${-s * 2} Z`, mode: 'stroke', inset: s * 2 };
    case 'diamond': return { d: `M${-s * 1.5} 0 L0 ${-s * 1.25} L${s * 1.5} 0 L0 ${s * 1.25} Z`, mode: 'fill', inset: 0 };
    case 'diamondOpen': return { d: `M${-s * 3} 0 L${-s * 1.5} ${-s * 1.25} L0 0 L${-s * 1.5} ${s * 1.25} Z`, mode: 'stroke', inset: s * 3 };
    case 'bar': return { d: `M0 ${-s * 1.6} L0 ${s * 1.6}`, mode: 'stroke', inset: 0 };
    case 'cross': return { d: `M${-s} ${-s} L${s} ${s} M${-s} ${s} L${s} ${-s}`, mode: 'stroke', inset: 0 };
    case 'dots': {
      // The line breaks up into a trail of dots.
      const r = sw * 0.55 * Math.max(0.6, s / Math.max(3, sw));
      const gap = r * 3.2;
      return { d: [0, 1, 2].map((i) => circ(-r - i * gap, r * (1 - i * 0.18))).join(' '), mode: 'fill', inset: r * 2 + gap * 2 + r * 1.6 };
    }
    default: return null;
  }
}

export function linePathD(el: LineElement) {
  const h = el.height / 2;
  const w = el.width;
  if (!el.curve) return { d: `M0 ${h} L${w} ${h}`, a0: 0, a1: 0, cy: h };
  const cy = h - el.curve * w * 0.5;
  const a0 = (Math.atan2(cy - h, w / 2) * 180) / Math.PI;
  return { d: `M0 ${h} Q${w / 2} ${cy} ${w} ${h}`, a0, a1: -a0, cy };
}

/** The line's path with each end pulled back by the given distances (so open ends don't show the line through them). */
function trimmedLine(el: LineElement, inset0: number, inset1: number) {
  const h = el.height / 2;
  const w = el.width;
  if (!inset0 && !inset1) return linePathD(el).d;
  if (!el.curve) {
    const x0 = Math.min(inset0, w / 2);
    const x1 = Math.max(w - inset1, x0);
    return `M${x0} ${h} L${x1} ${h}`;
  }
  // Quadratic curve: cut at parameters a, b (arc length is close to linear in t for gentle curves).
  const cy = h - el.curve * w * 0.5;
  const P0 = [0, h];
  const C = [w / 2, cy];
  const P2 = [w, h];
  let len = 0;
  let prev = P0;
  for (let i = 1; i <= 24; i++) {
    const t = i / 24;
    const pt = [(1 - t) ** 2 * P0[0] + 2 * t * (1 - t) * C[0] + t * t * P2[0], (1 - t) ** 2 * P0[1] + 2 * t * (1 - t) * C[1] + t * t * P2[1]];
    len += Math.hypot(pt[0] - prev[0], pt[1] - prev[1]);
    prev = pt;
  }
  const a = Math.min(0.49, inset0 / Math.max(1, len));
  const b = Math.max(a, 1 - inset1 / Math.max(1, len));
  const blossom = (u: number, v: number) => [0, 1].map((k) => (1 - u) * (1 - v) * P0[k] + ((1 - u) * v + u * (1 - v)) * C[k] + u * v * P2[k]);
  const s0 = blossom(a, a);
  const c = blossom(a, b);
  const s1 = blossom(b, b);
  return `M${s0[0]} ${s0[1]} Q${c[0]} ${c[1]} ${s1[0]} ${s1[1]}`;
}

export const LineContent = memo(function LineContent({ el }: { el: LineElement }) {
  const sw = el.stroke.width;
  const base = Math.max(3, sw);
  const start = capShape(el.startCap, base * (el.startSize ?? 1), sw);
  const end = capShape(el.endCap, base * (el.endSize ?? 1), sw);
  const h = el.height / 2;
  let d: string;
  let p0 = { x: 0, y: h };
  let p1 = { x: el.width, y: h };
  let a0: number;
  let a1: number;
  if (el.points && el.points.length >= 2) {
    // Multi-point line.
    const r = buildLinePath(absPoints(el), start?.inset ?? 0, end?.inset ?? 0);
    ({ d, a0, a1 } = r);
    p0 = r.start;
    p1 = r.end;
    a0 = r.a0;
  } else {
    ({ a0, a1 } = linePathD(el));
    d = trimmedLine(el, start?.inset ?? 0, end?.inset ?? 0);
  }
  const capProps = (c: CapShape) => ({
    d: c.d,
    fill: c.mode === 'fill' ? el.stroke.color : 'none',
    stroke: c.mode === 'stroke' ? el.stroke.color : 'none',
    strokeWidth: c.mode === 'stroke' ? sw : 0,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
  });
  return (
    <svg width="100%" height="100%" viewBox={`0 0 ${el.width} ${el.height}`} style={{ overflow: 'visible', display: 'block' }}>
      <path d={d} fill="none" stroke={el.stroke.color} strokeWidth={sw} strokeLinecap={el.lineCap} strokeDasharray={dash(el.stroke.style, sw)} />
      {start && <path transform={`translate(${p0.x} ${p0.y}) rotate(${180 + a0})`} {...capProps(start)} />}
      {end && <path transform={`translate(${p1.x} ${p1.y}) rotate(${a1})`} {...capProps(end)} />}
    </svg>
  );
});

/** Small preview of a line end, for pickers. */
export function CapPreview({ cap, flip, size = 1, width = 56 }: { cap: LineCap; flip?: boolean; size?: number; width?: number }) {
  const sw = 3;
  const c = capShape(cap, Math.max(3, sw) * size, sw);
  const x1 = width - 10;
  const inset = c?.inset ?? 0;
  return (
    <svg viewBox={`0 0 ${width} 24`} width={width} height={24} style={{ display: 'block', transform: flip ? 'scaleX(-1)' : undefined }}>
      <path d={`M6 12 L${x1 - inset} 12`} stroke="currentColor" strokeWidth={sw} strokeLinecap="butt" />
      {c && <path transform={`translate(${x1} 12)`} d={c.d} fill={c.mode === 'fill' ? 'currentColor' : 'none'} stroke={c.mode === 'stroke' ? 'currentColor' : 'none'} strokeWidth={c.mode === 'stroke' ? sw : 0} strokeLinejoin="round" strokeLinecap="round" />}
    </svg>
  );
}

// ─────────── QR ───────────
export const QRContent = memo(function QRContent({ el }: { el: QRElement }) {
  const d = useMemo(() => {
    try {
      const qr = QRCode.create(el.value || ' ', { errorCorrectionLevel: 'M' });
      const n = qr.modules.size;
      let p = '';
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (qr.modules.get(y, x)) p += `M${x + 2} ${y + 2}h1v1h-1z`;
      return { p, n: n + 4 };
    } catch {
      return { p: '', n: 10 };
    }
  }, [el.value]);
  return (
    <svg viewBox={`0 0 ${d.n} ${d.n}`} width="100%" height="100%" preserveAspectRatio="none" shapeRendering="crispEdges" style={{ display: 'block' }}>
      <rect width={d.n} height={d.n} fill={el.bg} />
      <path d={d.p} fill={el.fg} />
    </svg>
  );
});

// ─────────── table ───────────
export const TableContent = memo(function TableContent({ el, editingCell, onCellInput }: {
  el: TableElement;
  editingCell?: [number, number] | null;
  onCellInput?: (r: number, c: number, html: string) => void;
}) {
  const s = el.style;
  const cw = el.colWidths.reduce((a, b) => a + b, 0) || 1;
  const rh = el.rowHeights.reduce((a, b) => a + b, 0) || 1;
  return (
    <div style={{ width: '100%', height: '100%', borderRadius: s.radius, overflow: 'hidden', border: `${s.borderWidth}px solid ${s.borderColor}`, boxSizing: 'border-box', background: s.fill }}>
      <table style={{ width: '100%', height: '100%', borderCollapse: 'collapse', tableLayout: 'fixed', fontFamily: fontStack(s.fontFamily), fontSize: s.fontSize, color: s.color }}>
        <colgroup>{el.colWidths.map((w, i) => <col key={i} style={{ width: `${(w / cw) * 100}%` }} />)}</colgroup>
        <tbody>
          {el.cells.map((row, r) => {
            const header = s.headerRow && r === 0;
            const bg = header ? s.headerFill : s.altFill && r % 2 === (s.headerRow ? 0 : 1) ? s.altFill : s.fill;
            return (
              <tr key={r} style={{ height: `${((el.rowHeights[r] ?? 1) / rh) * 100}%` }}>
                {row.map((cell, c) => {
                  const editing = editingCell && editingCell[0] === r && editingCell[1] === c;
                  return (
                    <td
                      key={c}
                      data-cell={`${r}:${c}`}
                      style={{
                        background: bg,
                        color: header ? s.headerColor : s.color,
                        fontWeight: header ? 700 : 400,
                        padding: s.padding,
                        textAlign: s.align,
                        verticalAlign: 'middle',
                        borderRight: c < row.length - 1 ? `${s.borderWidth}px solid ${s.borderColor}` : undefined,
                        borderBottom: r < el.cells.length - 1 ? `${s.borderWidth}px solid ${s.borderColor}` : undefined,
                        overflow: 'hidden',
                        wordBreak: 'break-word',
                        lineHeight: 1.25,
                      }}
                    >
                      {editing ? (
                        <div
                          contentEditable
                          suppressContentEditableWarning
                          className="cell-editor"
                          ref={(n) => {
                            if (n && !n.dataset.init) {
                              n.dataset.init = '1';
                              n.innerHTML = safeHtml(cell);
                              n.focus();
                              const sel = window.getSelection();
                              sel?.selectAllChildren(n);
                              sel?.collapseToEnd();
                            }
                          }}
                          onInput={(e) => onCellInput?.(r, c, (e.target as HTMLDivElement).innerHTML)}
                          style={{ outline: 'none', minHeight: '1em', cursor: 'text' }}
                        />
                      ) : (
                        <div dangerouslySetInnerHTML={{ __html: safeHtml(cell) }} />
                      )}
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
});

// ─────────── chart ───────────
const smoothPath = (pts: [number, number][]) => {
  if (pts.length < 3) return 'M' + pts.map((p) => p.join(' ')).join(' L');
  let d = `M${pts[0][0]} ${pts[0][1]}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] ?? pts[i];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[i + 2] ?? p2;
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += ` C${c1[0]} ${c1[1]} ${c2[0]} ${c2[1]} ${p2[0]} ${p2[1]}`;
  }
  return d;
};

const niceMax = (v: number) => {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  const n = v / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p;
};

const fmt = (v: number) => (Math.abs(v) >= 1000 ? `${Math.round(v / 100) / 10}k` : String(Math.round(v * 10) / 10));

export function ChartContent({ el, progress = 1 }: { el: ChartElement; progress?: number }) {
  const o = el.options;
  const W = el.width;
  const H = el.height;
  const fs = o.fontSize;
  const g = Math.max(0, Math.min(1, o.growIn ? progress : 1));
  const ease = 1 - (1 - g) ** 3;
  const legendH = o.legend && el.chartType !== 'progress' ? fs * 2 : 0;
  const titleH = o.title ? fs * 2 : 0;
  const text = { fontFamily: fontStack(o.fontFamily), fontSize: fs, fill: o.textColor };
  const series = el.series;
  const labels = el.labels;

  let body: React.ReactNode = null;
  if (el.chartType === 'pie' || el.chartType === 'donut') {
    const vals = series[0]?.values ?? [];
    const total = vals.reduce((a, b) => a + Math.max(0, b), 0) || 1;
    const cx = W / 2;
    const cy = titleH + (H - titleH - legendH) / 2;
    const r = Math.max(4, Math.min(W, H - titleH - legendH) / 2 - 4);
    const hole = el.chartType === 'donut' ? r * o.donutHole : 0;
    let a = -Math.PI / 2;
    const colors = pieColors(series[0]?.color ?? '#7c3aed', vals.length);
    body = vals.map((v, i) => {
      const sweep = (Math.max(0, v) / total) * Math.PI * 2 * ease;
      const a0 = a;
      const a1 = a + sweep;
      a = a1;
      const large = sweep > Math.PI ? 1 : 0;
      const p = (ang: number, rr: number) => `${cx + Math.cos(ang) * rr} ${cy + Math.sin(ang) * rr}`;
      const d = hole
        ? `M${p(a0, r)} A${r} ${r} 0 ${large} 1 ${p(a1, r)} L${p(a1, hole)} A${hole} ${hole} 0 ${large} 0 ${p(a0, hole)} Z`
        : `M${cx} ${cy} L${p(a0, r)} A${r} ${r} 0 ${large} 1 ${p(a1, r)} Z`;
      const mid = (a0 + a1) / 2;
      return (
        <g key={i}>
          <path d={d} fill={colors[i]} stroke="#fff" strokeWidth={sweep > 0.01 ? 2 : 0} />
          {o.values && sweep > 0.25 && (
            <text x={cx + Math.cos(mid) * (hole ? (r + hole) / 2 : r * 0.62)} y={cy + Math.sin(mid) * (hole ? (r + hole) / 2 : r * 0.62)} textAnchor="middle" dominantBaseline="middle" style={{ ...text, fill: '#fff', fontWeight: 700 }}>
              {Math.round((v / total) * 100)}%
            </text>
          )}
        </g>
      );
    });
  } else if (el.chartType === 'progress') {
    const v = Math.max(0, Math.min(100, series[0]?.values[0] ?? 0));
    const cx = W / 2;
    const cy = H / 2;
    const r = Math.min(W, H) / 2 - Math.min(W, H) * 0.08;
    const sw = Math.min(W, H) * 0.1;
    const c = 2 * Math.PI * r;
    body = (
      <g>
        <circle cx={cx} cy={cy} r={r} fill="none" stroke={o.gridColor} strokeWidth={sw} />
        <circle cx={cx} cy={cy} r={r} fill="none" stroke={series[0]?.color ?? '#7c3aed'} strokeWidth={sw} strokeLinecap="round" strokeDasharray={`${(c * v * ease) / 100} ${c}`} transform={`rotate(-90 ${cx} ${cy})`} />
        <text x={cx} y={cy} textAnchor="middle" dominantBaseline="middle" style={{ ...text, fontSize: Math.min(W, H) * 0.22, fontWeight: 800 }}>{Math.round(v * ease)}%</text>
      </g>
    );
  } else if (el.chartType === 'radar') {
    const cx = W / 2;
    const cy = titleH + (H - titleH - legendH) / 2;
    const r = Math.min(W, H - titleH - legendH) / 2 - fs * 2;
    const n = Math.max(3, labels.length);
    const max = niceMax(Math.max(1, ...series.flatMap((s) => s.values)));
    const pt = (i: number, v: number) => {
      const a = -Math.PI / 2 + (i / n) * Math.PI * 2;
      return [cx + Math.cos(a) * r * v, cy + Math.sin(a) * r * v] as [number, number];
    };
    body = (
      <g>
        {[0.25, 0.5, 0.75, 1].map((k) => (
          <polygon key={k} points={Array.from({ length: n }, (_, i) => pt(i, k).join(',')).join(' ')} fill="none" stroke={o.gridColor} />
        ))}
        {labels.map((l, i) => {
          const [x, y] = pt(i, 1.12);
          return <text key={i} x={x} y={y} textAnchor="middle" dominantBaseline="middle" style={text}>{l}</text>;
        })}
        {series.map((s, si) => (
          <polygon key={si} points={labels.map((_, i) => pt(i, ((s.values[i] ?? 0) / max) * ease).join(',')).join(' ')} fill={s.color} fillOpacity={0.25} stroke={s.color} strokeWidth={3} />
        ))}
      </g>
    );
  } else {
    // cartesian charts
    const horiz = el.chartType === 'hbar';
    const stacked = el.chartType === 'stacked';
    const left = o.axisLabels ? (horiz ? fs * 5 : fs * 3) : 8;
    const bottom = o.axisLabels ? fs * 1.8 : 8;
    const top = titleH + fs * 0.6;
    const right = fs;
    const pw = Math.max(10, W - left - right);
    const ph = Math.max(10, H - top - bottom - legendH);
    const n = labels.length || 1;
    const maxV = niceMax(Math.max(1, ...(stacked ? labels.map((_, i) => series.reduce((a, s) => a + Math.max(0, s.values[i] ?? 0), 0)) : series.flatMap((s) => s.values))));
    const grid = [0, 0.25, 0.5, 0.75, 1];
    const parts: React.ReactNode[] = [];
    if (o.grid) {
      grid.forEach((k, i) =>
        parts.push(horiz
          ? <line key={`g${i}`} x1={left + pw * k} x2={left + pw * k} y1={top} y2={top + ph} stroke={o.gridColor} />
          : <line key={`g${i}`} x1={left} x2={left + pw} y1={top + ph * (1 - k)} y2={top + ph * (1 - k)} stroke={o.gridColor} />),
      );
    }
    if (o.axisLabels) {
      grid.forEach((k, i) =>
        parts.push(horiz
          ? <text key={`v${i}`} x={left + pw * k} y={top + ph + fs * 1.3} textAnchor="middle" style={{ ...text, fontSize: fs * 0.8 }}>{fmt(maxV * k)}</text>
          : <text key={`v${i}`} x={left - 8} y={top + ph * (1 - k)} textAnchor="end" dominantBaseline="middle" style={{ ...text, fontSize: fs * 0.8 }}>{fmt(maxV * k)}</text>),
      );
      labels.forEach((l, i) =>
        parts.push(horiz
          ? <text key={`l${i}`} x={left - 8} y={top + (ph / n) * (i + 0.5)} textAnchor="end" dominantBaseline="middle" style={text}>{l}</text>
          : <text key={`l${i}`} x={left + (pw / n) * (i + 0.5)} y={top + ph + fs * 1.3} textAnchor="middle" style={text}>{l}</text>),
      );
    }
    if (el.chartType === 'line' || el.chartType === 'area') {
      series.forEach((s, si) => {
        const pts = labels.map((_, i) => [left + (pw / Math.max(1, n - 1)) * i, top + ph - (ph * Math.max(0, s.values[i] ?? 0) * ease) / maxV] as [number, number]);
        if (n === 1) pts[0][0] = left + pw / 2;
        const d = o.smooth ? smoothPath(pts) : 'M' + pts.map((p) => p.join(' ')).join(' L');
        if (el.chartType === 'area') parts.push(<path key={`a${si}`} d={`${d} L${pts[pts.length - 1][0]} ${top + ph} L${pts[0][0]} ${top + ph} Z`} fill={s.color} fillOpacity={0.22} />);
        parts.push(<path key={`s${si}`} d={d} fill="none" stroke={s.color} strokeWidth={Math.max(2, fs / 5)} strokeLinecap="round" strokeLinejoin="round" />);
        pts.forEach((p, i) => {
          parts.push(<circle key={`p${si}-${i}`} cx={p[0]} cy={p[1]} r={Math.max(3, fs / 4)} fill="#fff" stroke={s.color} strokeWidth={Math.max(2, fs / 7)} />);
          if (o.values) parts.push(<text key={`t${si}-${i}`} x={p[0]} y={p[1] - fs * 0.7} textAnchor="middle" style={{ ...text, fontSize: fs * 0.8, fontWeight: 600 }}>{fmt(s.values[i] ?? 0)}</text>);
        });
      });
    } else {
      const groupSize = (horiz ? ph : pw) / n;
      const inner = groupSize * 0.72;
      const bw = stacked ? inner : inner / Math.max(1, series.length);
      labels.forEach((_, i) => {
        let acc = 0;
        series.forEach((s, si) => {
          const v = Math.max(0, s.values[i] ?? 0) * ease;
          const len = ((horiz ? pw : ph) * v) / maxV;
          const offset = (horiz ? top : left) + groupSize * i + (groupSize - inner) / 2 + (stacked ? 0 : bw * si);
          const rr = Math.min(o.barRadius, bw / 2, len / 2);
          const key = `b${i}-${si}`;
          if (horiz) {
            const x = left + ((acc * pw) / maxV);
            parts.push(<rect key={key} x={x} y={offset} width={Math.max(0, len)} height={bw * 0.92} rx={rr} fill={s.color} />);
            if (o.values && v > 0) parts.push(<text key={key + 't'} x={x + len + 6} y={offset + bw * 0.46} dominantBaseline="middle" style={{ ...text, fontSize: fs * 0.8, fontWeight: 600 }}>{fmt(s.values[i] ?? 0)}</text>);
          } else {
            const y = top + ph - ((acc * ph) / maxV) - len;
            parts.push(<rect key={key} x={offset} y={y} width={bw * 0.92} height={Math.max(0, len)} rx={rr} fill={s.color} />);
            if (o.values && v > 0) parts.push(<text key={key + 't'} x={offset + bw * 0.46} y={y - 6} textAnchor="middle" style={{ ...text, fontSize: fs * 0.8, fontWeight: 600 }}>{fmt(s.values[i] ?? 0)}</text>);
          }
          if (stacked) acc += Math.max(0, s.values[i] ?? 0) * ease;
        });
      });
    }
    body = parts;
  }

  const legendItems = el.chartType === 'pie' || el.chartType === 'donut'
    ? labels.map((l, i) => ({ name: l, color: pieColors(series[0]?.color ?? '#7c3aed', labels.length)[i] }))
    : series.map((s) => ({ name: s.name, color: s.color }));
  return (
    <svg width="100%" height="100%" viewBox={`0 0 ${W} ${H}`} style={{ display: 'block', overflow: 'visible' }}>
      {o.title && <text x={W / 2} y={fs * 1.1} textAnchor="middle" style={{ ...text, fontWeight: 700, fontSize: fs * 1.15 }}>{o.title}</text>}
      {body}
      {legendH > 0 && (
        <g transform={`translate(0 ${H - fs * 0.6})`}>
          {(() => {
            const itemW = legendItems.map((li) => fs * 1.6 + li.name.length * fs * 0.6 + fs);
            const total = itemW.reduce((a, b) => a + b, 0);
            let x = Math.max(0, (W - total) / 2);
            return legendItems.map((li, i) => {
              const g = (
                <g key={i} transform={`translate(${x} 0)`}>
                  <rect y={-fs * 0.75} width={fs * 0.9} height={fs * 0.9} rx={fs * 0.2} fill={li.color} />
                  <text x={fs * 1.3} y={0} style={{ ...text, fontSize: fs * 0.9 }}>{li.name}</text>
                </g>
              );
              x += itemW[i];
              return g;
            });
          })()}
        </g>
      )}
    </svg>
  );
}

const PIE_EXTRA = ['#ec4899', '#f59e0b', '#10b981', '#3b82f6', '#8b5cf6', '#ef4444', '#14b8a6', '#f97316', '#6366f1', '#84cc16'];
export function pieColors(first: string, n: number) {
  return Array.from({ length: n }, (_, i) => (i === 0 ? first : PIE_EXTRA[(i - 1) % PIE_EXTRA.length]));
}

export type { DesignElement };
export { fillToCss };

// ─────────── embeds (websites, maps, videos) ───────────
const PROVIDER_NAMES: Record<EmbedElement['provider'], string> = {
  map: 'Map', youtube: 'YouTube', vimeo: 'Vimeo', spotify: 'Spotify', loom: 'Loom', figma: 'Figma', google: 'Google', codepen: 'CodePen', website: 'Website',
};

function embedHost(url: string) {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return url; }
}

/** Static preview used in thumbnails, exports, and for sites that can't be framed. */
function EmbedCard({ el }: { el: EmbedElement }) {
  const r = useRenderCtx();
  const base = Math.max(10, Math.min(el.width / 18, el.height / 6.5));
  const radius = el.radius ?? Math.min(24, base);
  const map = el.provider === 'map';
  const video = ['youtube', 'vimeo', 'loom'].includes(el.provider);
  const host = embedHost(el.sourceUrl || el.url);
  const title = el.title || (map ? 'Map' : host);
  const showImage = !!el.image && !map && el.width > base * 14;
  const sideImage = showImage && el.width / el.height > 2.2;
  const card = (
    <div
      style={{
        position: 'absolute', inset: 0, borderRadius: radius, overflow: 'hidden', display: 'flex', flexDirection: sideImage ? 'row' : 'column',
        background: video ? '#0f0f14' : '#ffffff', color: video ? '#fff' : '#0f172a', fontFamily: fontStack('Inter'),
        boxShadow: 'inset 0 0 0 1px rgba(15,23,42,.12)',
      }}
    >
      {map && (
        <div style={{ flex: 1, minHeight: 0, position: 'relative', background: 'linear-gradient(135deg,#dbeafe,#dcfce7)' }}>
          <svg width="100%" height="100%" style={{ position: 'absolute', inset: 0 }} preserveAspectRatio="none" viewBox="0 0 100 100">
            <path d="M0 62 C 20 55, 35 70, 55 60 S 85 40, 100 48" stroke="#fff" strokeWidth="3.5" fill="none" />
            <path d="M30 0 C 34 30, 28 60, 38 100" stroke="#fff" strokeWidth="2.5" fill="none" />
            <path d="M70 0 L 64 100" stroke="#fde68a" strokeWidth="2" fill="none" />
          </svg>
          <svg viewBox="0 0 24 24" style={{ position: 'absolute', left: '50%', top: '42%', width: base * 2.6, height: base * 2.6, transform: 'translate(-50%,-75%)' }}>
            <path d="M12 2a7 7 0 0 0-7 7c0 5.2 7 13 7 13s7-7.8 7-13a7 7 0 0 0-7-7z" fill="#ea4335" />
            <circle cx="12" cy="9" r="2.6" fill="#7f1d1d" />
          </svg>
        </div>
      )}
      {video && (
        <div style={{ flex: 1, minHeight: 0, display: 'grid', placeItems: 'center', background: el.image ? `center/cover url("${resolveSrc(el.image, r.exportMode)}")` : 'linear-gradient(135deg,#1e1b4b,#0f172a)' }}>
          <div style={{ width: base * 3.6, height: base * 2.5, borderRadius: base * 0.7, background: el.provider === 'youtube' ? '#ff0033' : 'rgba(255,255,255,.18)', display: 'grid', placeItems: 'center' }}>
            <svg viewBox="0 0 24 24" width={base * 1.4} height={base * 1.4}><path d="M8 5v14l11-7z" fill="#fff" /></svg>
          </div>
        </div>
      )}
      {showImage && (
        <img src={resolveSrc(el.image!, r.exportMode)} alt="" crossOrigin="anonymous" draggable={false}
          style={{ display: 'block', objectFit: 'cover', ...(sideImage ? { width: '38%', height: '100%' } : { width: '100%', height: '55%' }) }}
          onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }} />
      )}
      <div style={{ padding: `${base * 0.8}px ${base}px`, display: 'flex', flexDirection: 'column', gap: base * 0.3, justifyContent: 'center', minWidth: 0, flex: map || video ? 'none' : 1 }}>
        <div style={{ fontWeight: 700, fontSize: base * 1.15, lineHeight: 1.2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{title}</div>
        {el.description && !map && !video && el.height > base * 7 && (
          <div style={{ fontSize: base * 0.85, lineHeight: 1.35, opacity: 0.7, overflow: 'hidden', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' }}>{el.description}</div>
        )}
        <div style={{ fontSize: base * 0.8, opacity: 0.6, display: 'flex', alignItems: 'center', gap: base * 0.35, whiteSpace: 'nowrap', overflow: 'hidden' }}>
          <svg viewBox="0 0 24 24" width={base * 0.9} height={base * 0.9} fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10" /><path d="M2 12h20M12 2a15 15 0 0 1 0 20M12 2a15 15 0 0 0 0 20" /></svg>
          {map ? (el.map?.osm ? 'OpenStreetMap' : 'Google Maps') : `${PROVIDER_NAMES[el.provider] === 'Website' ? '' : PROVIDER_NAMES[el.provider] + ' · '}${host}`}
        </div>
      </div>
    </div>
  );
  // When presenting, a card opens the link.
  if (r.interactive && /^https?:/i.test(el.sourceUrl || '')) {
    return <a href={el.sourceUrl} target="_blank" rel="noopener noreferrer" style={{ position: 'absolute', inset: 0, color: 'inherit', textDecoration: 'none' }}>{card}</a>;
  }
  return card;
}

export const EmbedContent = memo(function EmbedContent({ el }: { el: EmbedElement }) {
  const r = useRenderCtx();
  let url: string | null = null;
  try { url = new URL(el.url).protocol === 'https:' ? el.url : null; } catch { url = null; }
  if (!r.liveEmbeds || el.card || !url) return <EmbedCard el={el} />;
  const usable = r.interactive || r.activeEmbed === el.id;
  const radius = el.radius ?? 0;
  return (
    <div style={{ position: 'absolute', inset: 0, borderRadius: radius, overflow: 'hidden', background: '#eef2f7', border: el.border ? `${el.border.width}px ${el.border.style} ${el.border.color}` : undefined }}>
      <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', color: '#94a3b8', fontFamily: fontStack('Inter'), fontSize: Math.max(12, Math.min(el.width, el.height) / 14) }}>Loading {PROVIDER_NAMES[el.provider].toLowerCase()}…</div>
      <iframe
        src={url}
        title={el.title || 'Embedded content'}
        loading="lazy"
        referrerPolicy="strict-origin-when-cross-origin"
        sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-forms allow-presentation"
        allow="fullscreen; encrypted-media; picture-in-picture; clipboard-write; geolocation; autoplay"
        allowFullScreen
        style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', border: 0, pointerEvents: usable ? 'auto' : 'none' }}
      />
    </div>
  );
});
