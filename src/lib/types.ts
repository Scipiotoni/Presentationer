// ───────────────────────── Design document model ─────────────────────────
export type ID = string;

export interface GradientStop {
  offset: number; // 0..1
  color: string;
}

export type Fill =
  | { type: 'none' }
  | { type: 'solid'; color: string }
  | { type: 'linear'; angle: number; stops: GradientStop[] }
  | { type: 'radial'; stops: GradientStop[]; cx: number; cy: number }
  | { type: 'conic'; angle: number; stops: GradientStop[]; cx: number; cy: number }
  | { type: 'image'; src: string; fit: 'cover' | 'contain' | 'tile'; scale?: number; opacity?: number };

export interface Stroke {
  color: string;
  width: number;
  style: 'solid' | 'dashed' | 'dotted';
}

export interface Shadow {
  x: number;
  y: number;
  blur: number;
  spread: number;
  color: string;
}

export interface Filters {
  brightness: number; // 100 = none
  contrast: number; // 100
  saturate: number; // 100
  hue: number; // deg
  blur: number; // px
  grayscale: number; // %
  sepia: number; // %
  invert: number; // %
}

export interface TextStyle {
  fontFamily: string;
  fontSize: number;
  fontWeight: number;
  italic: boolean;
  underline: boolean;
  strike: boolean;
  color: string;
  align: 'left' | 'center' | 'right' | 'justify';
  vAlign: 'top' | 'middle' | 'bottom';
  lineHeight: number;
  letterSpacing: number; // em/100 (like Canva: 0 = normal, 100 = 1em)
  transform: 'none' | 'uppercase' | 'lowercase' | 'capitalize';
  gradient?: Fill | null; // gradient / image text fill
  strokeColor?: string;
  strokeWidth?: number;
  textShadow?: Shadow | null;
  background?: { color: string; padding: number; radius: number } | null;
  curve?: number; // -100..100 (curved text, plain text only)
  list?: 'none' | 'bullet' | 'number';
}

export type AnimProp =
  | 'x' | 'y' | 'width' | 'height' | 'rotation' | 'opacity' | 'scale' | 'scaleX' | 'scaleY'
  | 'skewX' | 'skewY' | 'blur' | 'brightness' | 'saturate' | 'hue' | 'fillColor' | 'textColor' | 'radius';

export interface Keyframe {
  id: ID;
  t: number; // ms from page start
  v: number | string;
  ease: string; // easing used from this keyframe to the next
}

export type HoverEffect = 'none' | 'grow' | 'shrink' | 'lift' | 'glow' | 'dim' | 'tilt' | 'brighten' | 'pulse';

export type InteractionAction =
  | 'goToPage' | 'nextPage' | 'prevPage' | 'firstPage' | 'lastPage' | 'openUrl'
  | 'playAnimation' | 'toggleAnimation'
  | 'show' | 'hide' | 'toggle' | 'playMedia' | 'pauseMedia' | 'toggleMedia' | 'restartPage' | 'continue';

export interface Interaction {
  id: ID;
  trigger: 'click' | 'hover' | 'hoverEnd' | 'doubleClick';
  action: InteractionAction;
  target?: string; // page id / element id / animation id ("el:<id>" = all of an element's animations) / url
}

export interface ElementTiming {
  start: number; // ms – appears at
  end: number | null; // ms – disappears at (null = end of page)
}

interface BaseElement {
  id: ID;
  name?: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  opacity: number; // 0..1
  locked?: boolean;
  hidden?: boolean;
  flipX?: boolean;
  flipY?: boolean;
  blendMode?: string;
  shadow?: Shadow | null;
  filters?: Partial<Filters>;
  keyframes?: Partial<Record<AnimProp, Keyframe[]>>;
  timing?: ElementTiming | null;
  link?: { type: 'url' | 'page'; value: string } | null;
  interactions?: Interaction[];
  hover?: HoverEffect;
  morphKey?: string; // elements with the same key on consecutive pages morph into each other
  placeholder?: PlaceholderRole; // layout slot this element fills
  layoutDeco?: boolean; // decoration added by a layout (replaced when another layout is applied)
}

export type PlaceholderRole = 'title' | 'subtitle' | 'body' | 'image' | 'caption' | 'number';

export type ShapeKind =
  | 'rect' | 'roundRect' | 'ellipse' | 'triangle' | 'rightTriangle' | 'diamond' | 'pentagon' | 'hexagon'
  | 'octagon' | 'polygon' | 'star' | 'star4' | 'star6' | 'burst' | 'heart' | 'arrowRight' | 'arrowLeft' | 'arrowUp'
  | 'arrowDown' | 'arrowDouble' | 'chevron' | 'parallelogram' | 'trapezoid' | 'cross' | 'ring' | 'speech'
  | 'speechRound' | 'cloud' | 'moon' | 'lightning' | 'blob1' | 'blob2' | 'blob3' | 'semicircle' | 'quarter'
  | 'pie' | 'arch' | 'cylinder' | 'cube' | 'tag' | 'banner' | 'ribbon' | 'plaque' | 'shield' | 'drop' | 'wave'
  | 'frame' | 'bracket' | 'flower' | 'gear' | 'squircle' | 'teardrop' | 'leaf' | 'check' | 'xmark';

export interface TextElement extends BaseElement {
  type: 'text';
  html: string;
  style: TextStyle;
  autoHeight?: boolean;
}

export interface ShapeElement extends BaseElement {
  type: 'shape';
  shape: ShapeKind;
  fill: Fill;
  stroke: Stroke | null;
  params: { radius?: number; points?: number; inner?: number; sides?: number; ratio?: number };
  text?: { html: string; style: TextStyle } | null;
}

export type MaskKind =
  | 'none' | 'circle' | 'rounded' | 'triangle' | 'diamond' | 'hexagon' | 'star' | 'heart' | 'blob1' | 'blob2'
  | 'arch' | 'pentagon' | 'squircle' | 'drop' | 'flower';

export interface ImageCrop {
  zoom: number; // >= 1
  x: number; // 0..1 focal position
  y: number; // 0..1
}

export interface ImageElement extends BaseElement {
  type: 'image';
  src: string;
  naturalWidth: number;
  naturalHeight: number;
  crop: ImageCrop;
  mask: MaskKind;
  radius?: number;
  border?: Stroke | null;
  credit?: string;
  /** The image before an AI edit (background removal / upscaling), so it can be restored. */
  originalSrc?: string;
  originalSize?: [number, number];
}

export interface VideoElement extends BaseElement {
  type: 'video';
  src: string;
  naturalWidth: number;
  naturalHeight: number;
  crop: ImageCrop;
  mask: MaskKind;
  radius?: number;
  loop: boolean;
  muted: boolean;
  autoplay: boolean;
  volume: number;
  trimStart: number; // seconds
  trimEnd: number | null;
}

export interface IconElement extends BaseElement {
  type: 'icon';
  body: string; // inner svg markup
  vbWidth: number;
  vbHeight: number;
  color: string;
  multicolor: boolean;
  source?: string;
}

export type LineCap =
  | 'none' | 'arrow' | 'arrowWide' | 'triangle' | 'triangleOpen' | 'stealth' | 'harpoon' | 'doubleArrow'
  | 'circle' | 'circleOpen' | 'dot' | 'square' | 'squareOpen' | 'diamond' | 'diamondOpen'
  | 'bar' | 'cross' | 'tail' | 'dots' | 'round';

export type LinePointType = 'sharp' | 'round' | 'smooth';

/** A point on a multi-point line, as a fraction (0..1) of the line's box. */
export interface LinePoint {
  x: number;
  y: number;
  type: LinePointType;
  /** Smoothness (smooth points) or corner rounding (round points), 0..1. */
  amount?: number;
}

export interface LineElement extends BaseElement {
  type: 'line';
  /** When set, the line runs through these points instead of straight across its box. */
  points?: LinePoint[];
  /** Type given to newly added points. */
  bend?: LinePointType;
  stroke: Stroke;
  startCap: LineCap;
  endCap: LineCap;
  /** Size of each end, relative to the line weight (default 1). */
  startSize?: number;
  endSize?: number;
  curve: number; // -1..1 bend amount
  lineCap: 'butt' | 'round' | 'square';
}

export interface PathElement extends BaseElement {
  type: 'path';
  d: string; // in viewbox coordinates
  vbWidth: number;
  vbHeight: number;
  fill: Fill;
  stroke: Stroke | null;
  lineCap?: 'butt' | 'round' | 'square';
}

export type ChartType = 'bar' | 'hbar' | 'stacked' | 'line' | 'area' | 'pie' | 'donut' | 'radar' | 'progress';

export interface ChartSeries {
  name: string;
  color: string;
  values: number[];
}

export interface ChartElement extends BaseElement {
  type: 'chart';
  chartType: ChartType;
  labels: string[];
  series: ChartSeries[];
  options: {
    legend: boolean;
    grid: boolean;
    values: boolean;
    axisLabels: boolean;
    smooth: boolean;
    fontFamily: string;
    fontSize: number;
    textColor: string;
    gridColor: string;
    barRadius: number;
    donutHole: number; // 0..0.9
    growIn: boolean; // animate bars/lines on page start
    title?: string;
  };
}

export interface TableElement extends BaseElement {
  type: 'table';
  cells: string[][]; // [row][col] html
  colWidths: number[]; // relative weights
  rowHeights: number[]; // relative weights
  style: {
    fontFamily: string;
    fontSize: number;
    color: string;
    align: 'left' | 'center' | 'right';
    headerRow: boolean;
    headerFill: string;
    headerColor: string;
    fill: string;
    altFill: string | null;
    borderColor: string;
    borderWidth: number;
    padding: number;
    radius: number;
  };
}

export interface QRElement extends BaseElement {
  type: 'qr';
  value: string;
  fg: string;
  bg: string;
}

export interface GroupElement extends BaseElement {
  type: 'group';
  children: DesignElement[];
}

/** A website, map, video or document shown in a frame. */
export interface EmbedElement extends BaseElement {
  type: 'embed';
  /** Page loaded in the frame (https only). */
  url: string;
  /** The link as the user gave it (opened by "Open" and link cards). */
  sourceUrl: string;
  provider: 'map' | 'youtube' | 'vimeo' | 'spotify' | 'loom' | 'figma' | 'google' | 'codepen' | 'website';
  title?: string;
  description?: string;
  /** Preview image for the link card. */
  image?: string;
  /** Show a link card instead of the live page (always the case in exports and thumbnails). */
  card?: boolean;
  /** The site refuses to be shown in frames. */
  blocked?: boolean;
  map?: { q?: string; ll?: [number, number]; z?: number; t?: 'm' | 'k'; saddr?: string; daddr?: string; osm?: boolean };
  radius?: number;
  border?: Stroke | null;
}

export type DesignElement =
  | TextElement | ShapeElement | ImageElement | VideoElement | IconElement | LineElement | PathElement
  | ChartElement | TableElement | QRElement | GroupElement | EmbedElement;

export type ElementType = DesignElement['type'];

// ───────────────────────── Animations ─────────────────────────
export type AnimKind = 'entrance' | 'emphasis' | 'exit' | 'motion';
export type AnimStart = 'onClick' | 'withPrevious' | 'afterPrevious' | 'onTrigger';
export type Direction = 'left' | 'right' | 'up' | 'down' | 'upLeft' | 'upRight' | 'downLeft' | 'downRight' | 'in' | 'out';

export interface MotionPath {
  points: { x: number; y: number }[]; // offsets relative to the element position; first point is 0,0
  smooth: boolean;
  orient: boolean;
  closed?: boolean;
}

export interface Animation {
  id: ID;
  elementId: ID;
  kind: AnimKind;
  effect: string;
  start: AnimStart;
  delay: number; // ms
  duration: number; // ms per iteration
  easing: string;
  direction?: Direction;
  amount?: number; // effect intensity (distance px, scale factor, degrees…)
  repeat: number; // iterations; 0 = forever
  yoyo?: boolean;
  textMode?: 'whole' | 'line' | 'word' | 'letter';
  stagger?: number; // ms between text units
  path?: MotionPath;
  disabled?: boolean; // kept but skipped everywhere (editor, presenting, exports)
}

/** A pause point on a page's timeline: playback freezes here until a key press / click. */
export interface PageStop {
  id: ID;
  t: number; // ms from page start
  label?: string;
  hold?: number; // ms the exported video holds this frame (0 = no pause in exports)
}

export type TransitionType =
  | 'none' | 'fade' | 'fadeBlack' | 'slide' | 'push' | 'cover' | 'reveal' | 'zoom' | 'zoomOut' | 'flip' | 'cube'
  | 'wipe' | 'iris' | 'blur' | 'rotate' | 'morph' | 'split' | 'stack' | 'glitch';

export interface Transition {
  type: TransitionType;
  duration: number;
  easing: string;
  direction: 'left' | 'right' | 'up' | 'down';
}

export interface Page {
  id: ID;
  name?: string;
  background: Fill;
  elements: DesignElement[];
  animations: Animation[];
  duration: number; // ms
  transition: Transition;
  notes: string;
  hidden?: boolean;
  advance?: 'click' | 'auto'; // presentation: wait for click or auto advance after duration
  stops?: PageStop[];
}

export interface CustomFont {
  family: string;
  url: string;
}

export interface DesignSettings {
  snap: boolean;
  grid: boolean;
  gridSize: number;
  loop: boolean; // loop when auto-playing
  autoplay: boolean; // viewer auto-plays pages
  showControls: boolean; // viewer shows nav controls
}

export interface Design {
  v: 1;
  width: number;
  height: number;
  pages: Page[];
  fonts: CustomFont[];
  palette: string[];
  settings: DesignSettings;
}

// ───────────────────────── Server DTOs ─────────────────────────
export type Role = 'owner' | 'edit' | 'comment' | 'view' | 'none';

export interface User {
  id: string;
  email: string;
  name: string;
  color: string;
}

export interface DesignSummary {
  id: string;
  title: string;
  width: number;
  height: number;
  kind: string;
  thumbnail: string | null;
  folderId: string | null;
  starred: boolean;
  trashed: boolean;
  version: number;
  createdAt: number;
  updatedAt: number;
  ownerId: string;
  ownerName?: string;
  role: Role;
}

export interface ShareLink {
  id: string;
  token: string;
  role: 'view' | 'comment' | 'edit' | 'template' | 'present' | 'embed';
  label: string | null;
  hasPassword: boolean;
  expiresAt: number | null;
  allowDownload: boolean;
  views: number;
  createdAt: number;
}

export interface Upload {
  id: string;
  kind: 'image' | 'video' | 'audio' | 'font';
  mime: string;
  name: string;
  url: string;
  size: number;
  width: number | null;
  height: number | null;
  createdAt: number;
}

export interface Comment {
  id: string;
  pageId: string | null;
  elementId: string | null;
  parentId: string | null;
  authorId: string | null;
  authorName: string;
  authorColor: string;
  body: string;
  x: number | null;
  y: number | null;
  resolved: boolean;
  createdAt: number;
}

export interface Presence {
  clientId: string;
  userId: string | null;
  name: string;
  color: string;
  role: string;
  pageId: string | null;
  selection: string[];
}
