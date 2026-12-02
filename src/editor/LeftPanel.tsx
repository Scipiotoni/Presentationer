import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Sparkles, LayoutTemplate, Shapes, Type, Image as ImageIcon, Smile, Sticker, Wallpaper, Upload, Briefcase, Layers, PenTool, Search,
  Eye, EyeOff, Lock, Unlock, ChevronRight, ChevronDown, Trash2, Globe, X, Plus, Loader2, Highlighter, Pen, Brush, PanelsTopLeft, Save,
} from 'lucide-react';
import { useEditor, type LeftTab } from '../store/editor';
import { useApp } from '../store/app';
import { SHAPE_CATALOG, MASKS, shapeGeometry } from '../lib/shapes';
import { GRADIENT_PRESETS, BACKGROUND_PRESETS, fillToStyle } from '../lib/fill';
import { PRESET_COLORS, PALETTES } from '../lib/color';
import { Assets, Uploads, searchPhotos, featuredPhotos, searchOnlineIcons, type IconItem, type IconSet, type PhotoItem, type BrandKit } from '../api';
import { dragAsset, insertAsset, uploadFile, type Asset } from './insert';
import { useDebounced, toast, Spinner } from '../ui/ui';
import { ColorInput, Swatch } from '../ui/color';
import { FontPicker } from './FontPicker';
import { TEMPLATES, applyTemplate, type Template } from '../lib/templates';
import { PageThumb } from '../render/PageView';
import { elementLabel, imageEl, placeholderImage, newPage } from '../lib/defaults';
import { BUILTIN_LAYOUTS, applyLayout, fitElements, layoutCtx, layoutFromPage, type SavedLayout } from '../lib/layouts';
import { Layouts } from '../api';
import { MagicWrite } from './ai';
import type { DesignElement, Upload as UploadT, ShapeKind, LineCap } from '../lib/types';
import { CapPreview } from '../render/content';
import { TYPE_ICONS } from './Timeline';
import { BUTTON_STYLES, BUTTON_ACTIONS, ButtonTile, addButton } from './buttons';
import { AssistantPanel } from './AssistantPanel';
import { fontStack, loadGoogleFont, ensureDesignFonts } from '../lib/fonts';
import { safeSvg } from '../lib/html';

export const RAIL: { id: LeftTab; label: string; icon: React.ReactNode }[] = [
  { id: 'assistant', label: 'AI', icon: <Sparkles size={20} /> },
  { id: 'templates', label: 'Templates', icon: <LayoutTemplate size={20} /> },
  { id: 'layouts', label: 'Layouts', icon: <PanelsTopLeft size={20} /> },
  { id: 'elements', label: 'Elements', icon: <Shapes size={20} /> },
  { id: 'text', label: 'Text', icon: <Type size={20} /> },
  { id: 'photos', label: 'Photos', icon: <ImageIcon size={20} /> },
  { id: 'icons', label: 'Icons', icon: <Smile size={20} /> },
  { id: 'illustrations', label: 'Stickers', icon: <Sticker size={20} /> },
  { id: 'backgrounds', label: 'Backgrounds', icon: <Wallpaper size={20} /> },
  { id: 'uploads', label: 'Uploads', icon: <Upload size={20} /> },
  { id: 'embeds', label: 'Embed', icon: <Globe size={20} /> },
  { id: 'brand', label: 'Brand', icon: <Briefcase size={20} /> },
  { id: 'draw', label: 'Draw', icon: <PenTool size={20} /> },
  { id: 'layers', label: 'Layers', icon: <Layers size={20} /> },
];

const EMBED_EXAMPLES: { label: string; hint: string; sample: string }[] = [
  { label: 'Google Maps', hint: 'In Google Maps: Share → Copy link (or "Embed a map" → copy HTML)', sample: 'https://www.google.com/maps/place/Sagrada+Fam%C3%ADlia/@41.4036,2.1744,17z' },
  { label: 'YouTube', hint: 'Any video or Shorts link; a ?t= time starts it there', sample: 'https://www.youtube.com/watch?v=aqz-KE-bpKQ' },
  { label: 'Website', hint: 'Any https site. Sites that forbid framing become link cards', sample: 'https://en.wikipedia.org/wiki/Presentation' },
  { label: 'Google Slides / Docs', hint: 'Share the file as "Anyone with the link", then paste it', sample: '' },
  { label: 'Figma', hint: 'Share → Copy link', sample: '' },
  { label: 'Spotify, Vimeo, Loom, CodePen', hint: 'Paste a track, playlist, video or pen link', sample: '' },
];

function EmbedPanel() {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const go = async (t = text) => {
    if (!t.trim() || busy) return;
    setBusy(true);
    try {
      const { insertEmbed } = await import('./embedInsert');
      if (await insertEmbed(t)) setText('');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="leftpanel-body">
      <div className="small muted" style={{ marginBottom: 8, lineHeight: 1.45 }}>Show a live website, map, video or document on your page. It's fully usable when presenting and in share links.</div>
      <textarea
        className="input"
        rows={3}
        placeholder="Paste a link: Google Maps, YouTube, any website… or type a place (e.g. “Eiffel Tower”) for a map"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); go(); } }}
        style={{ width: '100%', resize: 'vertical' }}
      />
      <button className="btn primary block" style={{ marginTop: 8 }} disabled={!text.trim() || busy} onClick={() => go()}>
        {busy ? <Loader2 size={14} className="spin" /> : <Globe size={14} />} Embed
      </button>
      <div className="section-title" style={{ marginTop: 14 }}>What you can embed</div>
      {EMBED_EXAMPLES.map((x) => (
        <div key={x.label} className="embed-example">
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <b>{x.label}</b>
            {x.sample && <button className="btn sm ghost" onClick={() => go(x.sample)} disabled={busy}>Try it</button>}
          </div>
          <div className="small muted">{x.hint}</div>
        </div>
      ))}
      <div className="small muted" style={{ marginTop: 10, lineHeight: 1.45 }}>
        Tip: you can also paste a link straight onto the canvas (Ctrl+V). In the editor, double-click an embed to scroll, pan or play it. Downloads (PNG, PDF, video) show a link card instead.
      </div>
    </div>
  );
}

export function Rail() {
  const tab = useEditor((s) => s.leftTab);
  const readOnly = useEditor((s) => s.readOnly);
  if (readOnly) return null;
  return (
    <nav className="rail">
      {RAIL.map((r) => (
        <button key={r.id} className={tab === r.id ? 'on' : ''} onClick={() => useEditor.setState({ leftTab: tab === r.id ? null : r.id, tool: r.id === 'draw' ? 'draw' : useEditor.getState().tool === 'draw' ? 'select' : useEditor.getState().tool })}>
          {r.icon}
          {r.label}
        </button>
      ))}
    </nav>
  );
}

export function LeftPanel() {
  const tab = useEditor((s) => s.leftTab);
  const readOnly = useEditor((s) => s.readOnly);
  if (!tab || readOnly) return null;
  const title = RAIL.find((r) => r.id === tab)?.label;
  return (
    <aside className="leftpanel">
      <div className="leftpanel-head">
        <h4>{title}<button className="ibtn sm" onClick={() => useEditor.setState({ leftTab: null })}><X size={15} /></button></h4>
      </div>
      {tab === 'templates' && <TemplatesPanel />}
      {tab === 'layouts' && <LayoutsPanel />}
      {tab === 'elements' && <ElementsPanel />}
      {tab === 'text' && <TextPanel />}
      {tab === 'photos' && <PhotosPanel />}
      {tab === 'icons' && <IconsPanel group="icons" />}
      {tab === 'illustrations' && <IconsPanel group="illustrations" />}
      {tab === 'backgrounds' && <BackgroundsPanel />}
      {tab === 'uploads' && <UploadsPanel />}
      {tab === 'brand' && <BrandPanel />}
      {tab === 'draw' && <DrawPanel />}
      {tab === 'embeds' && <EmbedPanel />}
      {tab === 'assistant' && <AssistantPanel />}
      {tab === 'layers' && <LayersPanel />}
    </aside>
  );
}

function AssetButton({ asset, children, className = 'asset', title, style }: { asset: Asset; children: React.ReactNode; className?: string; title?: string; style?: React.CSSProperties }) {
  return (
    <div className={className} title={title} style={style} draggable onDragStart={(e) => dragAsset(e, asset)} onClick={() => insertAsset(asset)} role="button" tabIndex={0}>
      {children}
    </div>
  );
}

function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <div className="search">
      <Search size={15} />
      <input className="input" value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} onKeyDown={(e) => e.stopPropagation()} />
    </div>
  );
}

// ─────────── templates ───────────
function TemplatesPanel() {
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('All');
  const design = useEditor((s) => s.design);
  const cats = ['All', ...new Set(TEMPLATES.map((t) => t.category))];
  const ratio = design.width / design.height;
  const list = TEMPLATES.filter((t) => (cat === 'All' || t.category === cat) && (!q || `${t.name} ${t.category} ${t.tags}`.toLowerCase().includes(q.toLowerCase())));
  // Matching aspect ratio first.
  list.sort((a, b) => Math.abs(a.width / a.height - ratio) - Math.abs(b.width / b.height - ratio));
  return (
    <>
      <div className="leftpanel-head" style={{ paddingTop: 0 }}>
        <SearchBox value={q} onChange={setQ} placeholder="Search templates" />
        <div className="row wrap" style={{ gap: 4 }}>
          {cats.map((c) => <button key={c} className={`chip ${cat === c ? 'accent' : ''}`} style={{ border: 0, cursor: 'pointer' }} onClick={() => setCat(c)}>{c}</button>)}
        </div>
      </div>
      <div className="leftpanel-body">
        <div className="asset-grid two">
          {list.map((t) => <TemplateCard key={t.id} t={t} />)}
        </div>
        <div className="small muted" style={{ marginTop: 12 }}>Templates are added after the current page and resized to fit your design. All free.</div>
      </div>
    </>
  );
}

function TemplateCard({ t }: { t: Template }) {
  const built = useMemo(() => t.build(), [t]);
  useEffect(() => { ensureDesignFonts(built); }, [built]);
  return (
    <div className="tpl-card" onClick={() => applyTemplate(t)} title={`${t.name} · ${t.width}×${t.height}`}>
      <PageThumb design={built} page={built.pages[0]} width={148} time={999999} />
      <div className="meta"><span>{t.name}</span><span className="muted">{built.pages.length > 1 ? `${built.pages.length}p` : ''}</span></div>
    </div>
  );
}

// ─────────── layouts ───────────
function LayoutsPanel() {
  const design = useEditor((s) => s.design);
  const page = useEditor((s) => s.page());
  const user = useApp((s) => s.user);
  const brand = useApp((s) => s.brand);
  const [saved, setSaved] = useState<SavedLayout[] | null>(null);
  const W = design.width;
  const H = design.height;
  const ctx = useMemo(() => layoutCtx(W, H, page.background, brand), [W, H, page.background, brand]);
  const builtins = useMemo(() => BUILTIN_LAYOUTS.map((l) => ({ ...l, els: l.build(ctx) })), [ctx]);
  const refresh = () => { if (user) Layouts.list().then((r) => setSaved(r.layouts)).catch(() => setSaved([])); };
  useEffect(refresh, [user]);
  const st = useEditor.getState();
  const applyHere = (els: DesignElement[], anims: SavedLayout['page']['animations'] = [], bg?: SavedLayout['page']['background']) => {
    const cur = st.page();
    const next = applyLayout(cur, els, anims, bg);
    st.commit((d) => {
      const i = d.pages.findIndex((p) => p.id === cur.id);
      if (i >= 0) d.pages[i] = next as never;
    });
    st.select([]);
  };
  const addNew = (els: DesignElement[], anims: SavedLayout['page']['animations'] = [], bg?: SavedLayout['page']['background']) => {
    st.addPage(st.pageId, applyLayout(newPage({ background: bg ?? st.page().background }), els, anims, bg));
  };
  const customEls = (l: SavedLayout) => fitElements(l.page.elements, l.width, l.height, W, H);
  const saveCurrent = async () => {
    const name = prompt('Name this layout', page.name || 'My layout');
    if (!name) return;
    try {
      await Layouts.create(name, W, H, layoutFromPage(st.page()));
      toast('Layout saved to your account');
      refresh();
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };
  const thumb = (els: DesignElement[], bg = page.background) => (
    <PageThumb design={design} page={{ ...newPage(), background: bg, elements: els }} width={148} time={999999} />
  );
  return (
    <div className="leftpanel-body">
      <div className="small muted" style={{ marginBottom: 8 }}>Click to apply to this page — your text and images move into the new places. Use + to add a new page with the layout.</div>
      {user && <button className="btn block" style={{ marginBottom: 6 }} onClick={saveCurrent}><Save size={14} /> Save this page as a layout</button>}
      {saved && saved.length > 0 && (
        <>
          <div className="section-title">Your layouts</div>
          <div className="asset-grid two">
            {saved.map((l) => (
              <div key={l.id} className="tpl-card" style={{ position: 'relative' }} onClick={() => applyHere(customEls(l), l.page.animations, l.page.background)} title={l.name}>
                {thumb(customEls(l), l.page.background)}
                <div className="meta"><span>{l.name}</span></div>
                <div className="row" style={{ position: 'absolute', top: 4, right: 4, gap: 2 }}>
                  <button className="ibtn sm" style={{ background: 'var(--panel)' }} title="Add as new page" onClick={(e) => { e.stopPropagation(); addNew(customEls(l), l.page.animations, l.page.background); }}><Plus size={13} /></button>
                  <button className="ibtn sm" style={{ background: 'var(--panel)' }} title="Delete layout" onClick={(e) => { e.stopPropagation(); if (confirm(`Delete layout “${l.name}”?`)) Layouts.remove(l.id).then(refresh); }}><Trash2 size={13} /></button>
                </div>
              </div>
            ))}
          </div>
        </>
      )}
      <div className="section-title">Layouts</div>
      <div className="asset-grid two">
        {builtins.map((l) => (
          <div key={l.id} className="tpl-card" style={{ position: 'relative' }} onClick={() => applyHere(l.els)} title={l.name}>
            {thumb(l.els)}
            <div className="meta"><span>{l.name}</span></div>
            <button className="ibtn sm" style={{ position: 'absolute', top: 4, right: 4, background: 'var(--panel)' }} title="Add as new page" onClick={(e) => { e.stopPropagation(); addNew(l.els); }}><Plus size={13} /></button>
          </div>
        ))}
      </div>
      <div className="small muted" style={{ marginTop: 10 }}>Tip: in the Design tab, set an element's “Layout slot” (title, body, image…) before saving your own layout.</div>
    </div>
  );
}

// ─────────── elements ───────────
function ShapeTile({ kind, params, ratio, label }: { kind: ShapeKind; params?: Record<string, number>; ratio?: number; label: string }) {
  const w = 40 * Math.min(1.6, ratio ?? 1);
  const h = 40 / Math.max(1, (ratio ?? 1) / 1.6);
  return (
    <AssetButton asset={{ kind: 'shape', shape: kind, params, ratio }} title={label}>
      <svg viewBox={`-4 -4 ${w + 8} ${h + 8}`}><path d={shapeGeometry(kind, w, h, params).d} fill="var(--text-2)" fillRule="evenodd" /></svg>
    </AssetButton>
  );
}

function ButtonsSection() {
  const [styleId, setStyleId] = useState('pill');
  const style = BUTTON_STYLES.find((b) => b.id === styleId) ?? BUTTON_STYLES[0];
  return (
    <div className="buttons-section">
      <div className="section-title">Buttons</div>
      <div className="small muted" style={{ margin: '-2px 0 6px' }}>1. Pick a style</div>
      <div className="btn-tiles">
        {BUTTON_STYLES.map((b) => (
          <div key={b.id} className={`btn-tile-wrap ${b.id === styleId ? 'on' : ''}`}>
            <ButtonTile style={b} onClick={() => setStyleId(b.id)} />
          </div>
        ))}
      </div>
      <div className="small muted" style={{ margin: '8px 0 6px' }}>2. Click what the button does to add it</div>
      <div className="action-chips">
        {BUTTON_ACTIONS.map((a) => (
          <button key={a.id} className="chip" title={a.hint} onClick={() => addButton(style, a)}>{a.label}</button>
        ))}
      </div>
      <div className="small muted" style={{ marginTop: 6 }}>Any element can act as a button: select it and open the <b>Interact</b> tab.</div>
    </div>
  );
}

function ElementsPanel() {
  const [q, setQ] = useState('');
  const dq = useDebounced(q, 300);
  const [results, setResults] = useState<IconItem[]>([]);
  useEffect(() => {
    if (!dq) return setResults([]);
    Assets.icons(dq, 'all', 0, 48).then((r) => setResults(r.items)).catch(() => setResults([]));
  }, [dq]);
  return (
    <>
      <div className="leftpanel-head" style={{ paddingTop: 0 }}>
        <SearchBox value={q} onChange={setQ} placeholder="Search 50,000+ graphics" />
      </div>
      <div className="leftpanel-body">
        {dq ? (
          <div className="asset-grid">{results.map((it) => <IconTile key={it.prefix + it.name} it={it} />)}</div>
        ) : (
          <>
            <ButtonsSection />
            {SHAPE_CATALOG.map((g) => (
              <div key={g.group}>
                <div className="section-title">{g.group}</div>
                <div className="asset-grid">
                  {g.items.map((it, i) => <ShapeTile key={i} kind={it.kind} params={it.params as Record<string, number>} ratio={it.ratio} label={it.label} />)}
                </div>
              </div>
            ))}
            <div className="section-title">Lines & arrows</div>
            <div className="asset-grid">
              {[
                { label: 'Line', a: { kind: 'line' } },
                { label: 'Dashed', a: { kind: 'line', style: 'dashed' } },
                { label: 'Dotted', a: { kind: 'line', style: 'dotted' } },
                { label: 'Arrow', a: { kind: 'line', endCap: 'arrow' } },
                { label: 'Triangle arrow', a: { kind: 'line', endCap: 'triangle' } },
                { label: 'Double arrow', a: { kind: 'line', startCap: 'triangle', endCap: 'triangle' } },
                { label: 'Curved arrow', a: { kind: 'line', endCap: 'triangle', curve: 0.35 } },
                { label: 'Connector', a: { kind: 'line', startCap: 'circle', endCap: 'circle' } },
                { label: 'Sharp arrow', a: { kind: 'line', startCap: 'tail', endCap: 'stealth' } },
                { label: 'Open arrow', a: { kind: 'line', startCap: 'circleOpen', endCap: 'triangleOpen' } },
                { label: 'Dotted end', a: { kind: 'line', endCap: 'dots' } },
                { label: 'Double chevron', a: { kind: 'line', endCap: 'doubleArrow' } },
              ].map((l) => (
                <AssetButton key={l.label} asset={l.a as Asset} title={l.label}>
                  {['Sharp arrow', 'Open arrow', 'Dotted end', 'Double chevron'].includes(l.label) ? (
                    <span style={{ display: 'flex', color: 'var(--text-2)' }}>
                      <CapPreview cap={(l.a as { startCap?: LineCap }).startCap ?? 'none'} flip width={26} />
                      <CapPreview cap={(l.a as { endCap?: LineCap }).endCap ?? 'none'} width={26} />
                    </span>
                  ) : <svg viewBox="0 0 40 40">
                    <path d={(l.a as { curve?: number }).curve ? 'M4 28 Q20 6 36 28' : 'M4 20 L36 20'} stroke="var(--text-2)" strokeWidth={3} fill="none" strokeDasharray={(l.a as { style?: string }).style === 'dashed' ? '6 4' : (l.a as { style?: string }).style === 'dotted' ? '0 5' : undefined} strokeLinecap="round" />
                    {(l.a as { endCap?: string }).endCap && <path d={(l.a as { curve?: number }).curve ? 'M30 20 L36 28 L27 30 Z' : 'M30 14 L37 20 L30 26 Z'} fill="var(--text-2)" />}
                    {(l.a as { startCap?: string }).startCap && <path d="M10 14 L3 20 L10 26 Z" fill="var(--text-2)" />}
                  </svg>}
                </AssetButton>
              ))}
            </div>
            <div className="section-title">Frames (drop photos in)</div>
            <div className="asset-grid">
              {MASKS.filter((m) => m.kind !== 'none').map((m) => (
                <div
                  key={m.kind}
                  className="asset"
                  title={`${m.label} frame`}
                  role="button"
                  onClick={() => {
                    const st = useEditor.getState();
                    const s = Math.min(st.design.width, st.design.height) * 0.4;
                    const el = imageEl(placeholderImage(), (st.design.width - s) / 2, (st.design.height - s) / 2, s, s, 800, 800);
                    el.mask = m.kind;
                    el.name = `${m.label} frame`;
                    st.addElements([el]);
                    toast('Drag a photo onto the frame to fill it');
                  }}
                >
                  <svg viewBox="0 0 40 40"><path d={shapeGeometry(m.kind === 'circle' ? 'ellipse' : m.kind === 'rounded' ? 'roundRect' : (m.kind as ShapeKind), 40, 40, { radius: 8 }).d} fill="var(--panel-3)" stroke="var(--text-3)" strokeDasharray="3 2" /></svg>
                </div>
              ))}
            </div>
            <div className="section-title">Charts</div>
            <div className="asset-grid">
              {(['bar', 'hbar', 'stacked', 'line', 'area', 'pie', 'donut', 'radar', 'progress'] as const).map((c) => (
                <AssetButton key={c} asset={{ kind: 'chart', chartType: c }} title={c}>
                  <ChartGlyph type={c} />
                </AssetButton>
              ))}
            </div>
            <div className="section-title">Tables</div>
            <div className="asset-grid">
              {[[3, 3], [4, 3], [5, 4], [6, 2]].map(([r, c]) => (
                <AssetButton key={`${r}x${c}`} asset={{ kind: 'table', rows: r, cols: c }} title={`${r}×${c} table`}>
                  <svg viewBox="0 0 40 40">
                    <rect x="4" y="6" width="32" height="28" rx="3" fill="none" stroke="var(--text-2)" strokeWidth="2" />
                    <rect x="4" y="6" width="32" height={28 / r} rx="3" fill="var(--accent)" opacity=".6" />
                    {Array.from({ length: r - 1 }, (_, i) => <line key={'r' + i} x1="4" x2="36" y1={6 + (28 / r) * (i + 1)} y2={6 + (28 / r) * (i + 1)} stroke="var(--text-3)" />)}
                    {Array.from({ length: c - 1 }, (_, i) => <line key={'c' + i} y1="6" y2="34" x1={4 + (32 / c) * (i + 1)} x2={4 + (32 / c) * (i + 1)} stroke="var(--text-3)" />)}
                  </svg>
                  <span className="asset-label">{r}×{c}</span>
                </AssetButton>
              ))}
              <AssetButton asset={{ kind: 'qr' }} title="QR code">
                <svg viewBox="0 0 40 40"><path d="M6 6h11v11H6zM23 6h11v11H23zM6 23h11v11H6zM9 9v5h5V9zM26 9v5h5V9zM9 26v5h5v-5zM23 23h4v4h-4zM30 23h4v4h-4zM23 30h4v4h-4zM27 27h3v3h-3zM30 30h4v4h-4z" fill="var(--text-2)" /></svg>
                <span className="asset-label">QR</span>
              </AssetButton>
            </div>
            <QuickStickers />
          </>
        )}
      </div>
    </>
  );
}

export { placeholderImage };

function ChartGlyph({ type }: { type: string }) {
  const c = 'var(--accent)';
  const c2 = '#ec4899';
  switch (type) {
    case 'bar': return <svg viewBox="0 0 40 40"><rect x="6" y="18" width="6" height="16" fill={c} /><rect x="16" y="10" width="6" height="24" fill={c2} /><rect x="26" y="22" width="6" height="12" fill={c} /></svg>;
    case 'hbar': return <svg viewBox="0 0 40 40"><rect x="6" y="7" width="22" height="6" fill={c} /><rect x="6" y="17" width="28" height="6" fill={c2} /><rect x="6" y="27" width="14" height="6" fill={c} /></svg>;
    case 'stacked': return <svg viewBox="0 0 40 40"><rect x="8" y="20" width="8" height="14" fill={c} /><rect x="8" y="12" width="8" height="8" fill={c2} /><rect x="22" y="16" width="8" height="18" fill={c} /><rect x="22" y="6" width="8" height="10" fill={c2} /></svg>;
    case 'line': return <svg viewBox="0 0 40 40"><polyline points="5,30 14,20 22,24 35,8" fill="none" stroke={c} strokeWidth="3" /></svg>;
    case 'area': return <svg viewBox="0 0 40 40"><polygon points="5,34 5,26 14,16 22,22 35,8 35,34" fill={c} opacity=".5" /><polyline points="5,26 14,16 22,22 35,8" fill="none" stroke={c} strokeWidth="2.5" /></svg>;
    case 'pie': return <svg viewBox="0 0 40 40"><circle cx="20" cy="20" r="14" fill={c} /><path d="M20 20 L20 6 A14 14 0 0 1 33 25 Z" fill={c2} /></svg>;
    case 'donut': return <svg viewBox="0 0 40 40"><circle cx="20" cy="20" r="11" fill="none" stroke={c} strokeWidth="7" /><path d="M20 9 A11 11 0 0 1 31 20" fill="none" stroke={c2} strokeWidth="7" /></svg>;
    case 'radar': return <svg viewBox="0 0 40 40"><polygon points="20,5 34,16 29,33 11,33 6,16" fill="none" stroke="var(--text-3)" /><polygon points="20,11 29,17 25,28 14,27 11,18" fill={c} opacity=".6" /></svg>;
    default: return <svg viewBox="0 0 40 40"><circle cx="20" cy="20" r="13" fill="none" stroke="var(--panel-3)" strokeWidth="5" /><path d="M20 7 A13 13 0 1 1 8 25" fill="none" stroke={c} strokeWidth="5" strokeLinecap="round" /></svg>;
  }
}

function QuickStickers() {
  const [items, setItems] = useState<IconItem[]>([]);
  useEffect(() => {
    Assets.icons('', 'illustrations', 0, 24, 'fluent-emoji-flat').then((r) => setItems(r.items)).catch(() => undefined);
  }, []);
  if (!items.length) return null;
  return (
    <>
      <div className="section-title">Stickers <button onClick={() => useEditor.setState({ leftTab: 'illustrations' })}>See all</button></div>
      <div className="asset-grid">{items.map((it) => <IconTile key={it.name} it={it} />)}</div>
    </>
  );
}

// ─────────── text ───────────
const TEXT_PRESETS: { label: string; text: string; style: Record<string, unknown>; width?: number }[] = [
  { label: 'Add a heading', text: 'Add a heading', style: { fontSize: 96, fontWeight: 800, fontFamily: 'Poppins' }, width: 900 },
  { label: 'Add a subheading', text: 'Add a subheading', style: { fontSize: 56, fontWeight: 600, fontFamily: 'Poppins' }, width: 800 },
  { label: 'Add body text', text: 'Add a little bit of body text', style: { fontSize: 32, fontWeight: 400, fontFamily: 'Inter' }, width: 700 },
];

const COMBOS: { name: string; items: { text: string; style: Record<string, unknown>; dy: number }[]; preview: React.CSSProperties }[] = [
  { name: 'Bold launch', preview: { fontFamily: 'Anton', fontSize: 22, textTransform: 'uppercase' }, items: [
    { text: 'BIG LAUNCH', style: { fontFamily: 'Anton', fontSize: 140, color: '#111827', align: 'center' }, dy: 0 },
    { text: 'Coming this spring', style: { fontFamily: 'Inter', fontSize: 40, fontWeight: 500, color: '#6b7280', align: 'center', letterSpacing: 20 }, dy: 190 },
  ] },
  { name: 'Elegant', preview: { fontFamily: 'Playfair Display', fontSize: 20, fontStyle: 'italic' }, items: [
    { text: 'Simply elegant', style: { fontFamily: 'Playfair Display', fontSize: 110, italic: true, color: '#1f2937', align: 'center' }, dy: 0 },
    { text: 'EST. 2026 · MADE WITH LOVE', style: { fontFamily: 'Montserrat', fontSize: 28, fontWeight: 500, color: '#9a7b4f', align: 'center', letterSpacing: 40 }, dy: 160 },
  ] },
  { name: 'Script & sans', preview: { fontFamily: 'Pacifico', fontSize: 20 }, items: [
    { text: 'Summer', style: { fontFamily: 'Pacifico', fontSize: 150, color: '#ec4899', align: 'center' }, dy: 0 },
    { text: 'SALE UP TO 50% OFF', style: { fontFamily: 'Poppins', fontSize: 44, fontWeight: 800, color: '#111827', align: 'center', letterSpacing: 10 }, dy: 230 },
  ] },
  { name: 'Neon night', preview: { fontFamily: 'Monoton', fontSize: 18, color: '#ec4899' }, items: [
    { text: 'NEON', style: { fontFamily: 'Monoton', fontSize: 160, color: '#f0abfc', align: 'center', textShadow: { x: 0, y: 0, blur: 24, spread: 0, color: '#ec4899' } }, dy: 0 },
    { text: 'open all night', style: { fontFamily: 'Dancing Script', fontSize: 64, color: '#67e8f9', align: 'center', textShadow: { x: 0, y: 0, blur: 16, spread: 0, color: '#06b6d4' } }, dy: 200 },
  ] },
  { name: 'Quote', preview: { fontFamily: 'DM Serif Display', fontSize: 18 }, items: [
    { text: '“Design is intelligence made visible.”', style: { fontFamily: 'DM Serif Display', fontSize: 72, color: '#111827', align: 'center' }, dy: 0 },
    { text: '— Alina Wheeler', style: { fontFamily: 'Inter', fontSize: 32, color: '#6b7280', align: 'center' }, dy: 200 },
  ] },
  { name: 'Retro', preview: { fontFamily: 'Bungee Shade', fontSize: 18, color: '#f97316' }, items: [
    { text: 'RETRO', style: { fontFamily: 'Bungee Shade', fontSize: 150, color: '#f97316', align: 'center' }, dy: 0 },
    { text: 'GAME NIGHT', style: { fontFamily: 'Press Start 2P', fontSize: 36, color: '#1e1b4b', align: 'center' }, dy: 190 },
  ] },
  { name: 'Gradient title', preview: { fontFamily: 'Unbounded', fontSize: 18, background: 'linear-gradient(90deg,#7c3aed,#ec4899)', WebkitBackgroundClip: 'text', color: 'transparent' }, items: [
    { text: 'Future Forward', style: { fontFamily: 'Unbounded', fontSize: 100, fontWeight: 800, align: 'center', gradient: { type: 'linear', angle: 90, stops: [{ offset: 0, color: '#7c3aed' }, { offset: 1, color: '#ec4899' }] } }, dy: 0 },
    { text: 'Annual innovation summit', style: { fontFamily: 'Inter', fontSize: 36, color: '#475569', align: 'center' }, dy: 150 },
  ] },
  { name: 'Highlight', preview: { fontFamily: 'Poppins', fontSize: 18, fontWeight: 800, background: '#fde047', padding: '0 4px' }, items: [
    { text: 'Key takeaway', style: { fontFamily: 'Poppins', fontSize: 80, fontWeight: 800, color: '#111827', align: 'center', background: { color: '#fde047', padding: 18, radius: 10 } }, dy: 0 },
  ] },
];

function TextPanel() {
  const custom = useEditor((s) => s.design.fonts);
  const brand = useApp((s) => s.brand);
  useEffect(() => { COMBOS.forEach((c) => c.items.forEach((i) => loadGoogleFont(String(i.style.fontFamily)))); ['Poppins', 'Anton', 'Playfair Display', 'Pacifico', 'Monoton', 'DM Serif Display', 'Bungee Shade', 'Unbounded', 'Dancing Script', 'Press Start 2P'].forEach(loadGoogleFont); }, []);
  return (
    <div className="leftpanel-body">
      <MagicWrite />
      <button className="btn primary block" style={{ marginBottom: 10 }} onClick={() => insertAsset({ kind: 'text', text: 'Your text here', style: { fontSize: 56 } })}><Type size={15} /> Add a text box</button>
      {TEXT_PRESETS.map((p) => (
        <div key={p.label} className="text-preset" draggable onDragStart={(e) => dragAsset(e, { kind: 'text', text: p.text, style: p.style, width: p.width })} onClick={() => insertAsset({ kind: 'text', text: p.text, style: p.style, width: p.width })}>
          <span style={{ fontFamily: fontStack(String(p.style.fontFamily)), fontSize: Number(p.style.fontSize) / 4.2, fontWeight: Number(p.style.fontWeight) }}>{p.label}</span>
        </div>
      ))}
      {brand && (
        <>
          <div className="section-title">Brand fonts</div>
          <div className="text-preset" onClick={() => insertAsset({ kind: 'text', text: 'Brand heading', style: { fontFamily: brand.fonts.heading, fontSize: 90, fontWeight: 700 } })}><span style={{ fontFamily: fontStack(brand.fonts.heading), fontSize: 20, fontWeight: 700 }}>Brand heading</span></div>
          <div className="text-preset" onClick={() => insertAsset({ kind: 'text', text: 'Brand body text', style: { fontFamily: brand.fonts.body, fontSize: 32 } })}><span style={{ fontFamily: fontStack(brand.fonts.body), fontSize: 14 }}>Brand body text</span></div>
        </>
      )}
      {custom.length > 0 && (
        <>
          <div className="section-title">Your uploaded fonts</div>
          {custom.map((f) => (
            <div key={f.family} className="text-preset" onClick={() => insertAsset({ kind: 'text', text: f.family, style: { fontFamily: f.family, fontSize: 72 } })}><span style={{ fontFamily: `"${f.family}"`, fontSize: 18 }}>{f.family}</span></div>
          ))}
        </>
      )}
      <div className="section-title">Font combinations</div>
      <div className="asset-grid two">
        {COMBOS.map((c) => (
          <div key={c.name} className="asset" style={{ aspectRatio: '1.4', cursor: 'grab' }} draggable onDragStart={(e) => dragAsset(e, { kind: 'textCombo', items: c.items as never })} onClick={() => insertAsset({ kind: 'textCombo', items: c.items as never })}>
            <span style={{ ...c.preview, textAlign: 'center', lineHeight: 1.1 }}>{c.items[0].text.replace(/“|”/g, '').slice(0, 14)}</span>
            <span className="asset-label">{c.name}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

// ─────────── photos ───────────
function PhotosPanel() {
  const [q, setQ] = useState('');
  const dq = useDebounced(q, 400);
  const [items, setItems] = useState<PhotoItem[]>(featuredPhotos(1));
  const [provider, setProvider] = useState('Lorem Picsum (Unsplash)');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    setPage(1);
    if (!dq) {
      setItems(featuredPhotos(1));
      setProvider('Lorem Picsum (Unsplash)');
      return;
    }
    setLoading(true);
    searchPhotos(dq, 1).then((r) => { setItems(r.items); setProvider(r.provider); }).finally(() => setLoading(false));
  }, [dq]);
  const more = async () => {
    const next = page + 1;
    setPage(next);
    if (!dq) return setItems((x) => [...x, ...featuredPhotos(next)]);
    setLoading(true);
    const r = await searchPhotos(dq, next);
    setItems((x) => [...x, ...r.items]);
    setLoading(false);
  };
  return (
    <>
      <div className="leftpanel-head" style={{ paddingTop: 0 }}>
        <SearchBox value={q} onChange={setQ} placeholder="Search millions of free photos" />
        <div className="row wrap" style={{ gap: 4 }}>
          {['nature', 'business', 'people', 'abstract', 'city', 'food', 'technology', 'travel', 'space', 'animals'].map((t) => (
            <button key={t} className="chip" style={{ border: 0, cursor: 'pointer' }} onClick={() => setQ(t)}>{t}</button>
          ))}
        </div>
      </div>
      <div className="leftpanel-body">
        {loading && !items.length ? <div className="center-fill" style={{ height: 120 }}><Spinner /></div> : null}
        {!loading && !items.length && <div className="empty">No photos found. Try another word — or you may be offline.</div>}
        <div className="masonry">
          {items.map((p) => (
            <div key={p.id} draggable onDragStart={(e) => dragAsset(e, { kind: 'photo', url: p.url, width: p.width, height: p.height, credit: [p.creator, p.license].filter(Boolean).join(' · ') })} onClick={() => insertAsset({ kind: 'photo', url: p.url, width: p.width, height: p.height, credit: [p.creator, p.license].filter(Boolean).join(' · ') })}>
              <img src={p.thumb} alt={p.title ?? ''} loading="lazy" style={{ aspectRatio: `${p.width} / ${p.height}` }} />
              <div className="credit">{p.creator ?? ''}{p.license ? ` · ${p.license}` : ''}</div>
            </div>
          ))}
        </div>
        {items.length > 0 && <button className="btn block" onClick={more} disabled={loading}>{loading ? <Loader2 size={14} className="spin" /> : null} Load more</button>}
        <div className="small muted" style={{ marginTop: 10 }}>Free photos from {provider}. Creative Commons and Unsplash-licensed works — credit appears on hover and is saved with the image.</div>
      </div>
    </>
  );
}

// ─────────── icons / illustrations ───────────
function IconTile({ it }: { it: IconItem }) {
  const asset: Asset = { kind: 'icon', body: it.body, width: it.width, height: it.height, palette: it.palette, source: `${it.prefix}:${it.name}` };
  return (
    <AssetButton asset={asset} title={`${it.name} (${it.prefix})`}>
      <svg viewBox={`0 0 ${it.width} ${it.height}`} style={{ color: 'var(--text)' }} dangerouslySetInnerHTML={{ __html: safeSvg(it.body) }} />
    </AssetButton>
  );
}

function IconsPanel({ group }: { group: 'icons' | 'illustrations' }) {
  const [q, setQ] = useState('');
  const dq = useDebounced(q, 300);
  const [prefix, setPrefix] = useState('');
  const [sets, setSets] = useState<IconSet[]>([]);
  const [items, setItems] = useState<IconItem[]>([]);
  const [total, setTotal] = useState(0);
  const [online, setOnline] = useState<IconItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [logos, setLogos] = useState(false);
  const g = logos ? 'logos' : group;
  useEffect(() => { Assets.iconSets().then((r) => setSets(r.sets)).catch(() => undefined); }, []);
  useEffect(() => {
    setLoading(true);
    setOnline([]);
    Assets.icons(dq, g, 0, 96, prefix || undefined)
      .then((r) => { setItems(r.items); setTotal(r.total); })
      .catch(() => { setItems([]); setTotal(0); })
      .finally(() => setLoading(false));
  }, [dq, g, prefix]);
  const more = async () => {
    const r = await Assets.icons(dq, g, items.length, 96, prefix || undefined);
    setItems((x) => [...x, ...r.items]);
  };
  const groupSets = sets.filter((s) => s.group === g);
  const totalAll = groupSets.reduce((a, s) => a + s.total, 0);
  return (
    <>
      <div className="leftpanel-head" style={{ paddingTop: 0 }}>
        <SearchBox value={q} onChange={setQ} placeholder={group === 'icons' ? `Search ${totalAll ? totalAll.toLocaleString() : ''} icons` : `Search ${totalAll ? totalAll.toLocaleString() : ''} stickers`} />
        <div className="row">
          <select className="select" value={prefix} onChange={(e) => setPrefix(e.target.value)}>
            <option value="">All collections</option>
            {groupSets.map((s) => <option key={s.prefix} value={s.prefix}>{s.name} ({s.total.toLocaleString()})</option>)}
          </select>
          {group === 'icons' && <button className={`btn sm ${logos ? 'active' : ''}`} onClick={() => { setLogos(!logos); setPrefix(''); }}>Logos</button>}
        </div>
      </div>
      <div className="leftpanel-body">
        {loading && !items.length && <div className="center-fill" style={{ height: 120 }}><Spinner /></div>}
        <div className={`asset-grid ${group === 'illustrations' ? '' : ''}`}>{items.map((it) => <IconTile key={it.prefix + it.name} it={it} />)}</div>
        {items.length < total && <button className="btn block" style={{ marginTop: 8 }} onClick={more}>Load more ({(total - items.length).toLocaleString()} more)</button>}
        {dq && (
          <>
            <div className="section-title">More from the web <button onClick={() => searchOnlineIcons(dq).then(setOnline)}><Globe size={12} /> Search 200k+ online</button></div>
            {online.length > 0 && <div className="asset-grid">{online.map((it) => <IconTile key={it.prefix + it.name} it={it} />)}</div>}
          </>
        )}
        {!loading && !items.length && <div className="empty">Nothing found for “{dq}”.</div>}
        <div className="small muted" style={{ marginTop: 12 }}>
          All open-source &amp; free for commercial use.{' '}
          {prefix && groupSets.find((s) => s.prefix === prefix) && <>Licence: <a href={groupSets.find((s) => s.prefix === prefix)!.licenseUrl} target="_blank" rel="noreferrer">{groupSets.find((s) => s.prefix === prefix)!.license}</a> by {groupSets.find((s) => s.prefix === prefix)!.author}.</>}
          {!prefix && ' Some collections (CC BY) ask for attribution — pick a collection to see its licence.'}
        </div>
      </div>
    </>
  );
}

// ─────────── backgrounds ───────────
function BackgroundsPanel() {
  const st = useEditor.getState();
  const setBg = (fill: Asset & { kind: 'background' }) => insertAsset(fill);
  return (
    <div className="leftpanel-body">
      <div className="section-title">Colours</div>
      <div className="row wrap" style={{ gap: 6 }}>
        {PRESET_COLORS.map((c) => <Swatch key={c} color={c} size="lg" onClick={() => setBg({ kind: 'background', fill: { type: 'solid', color: c } })} />)}
        <ColorInput size="lg" value={st.page().background.type === 'solid' ? (st.page().background as { color: string }).color : '#ffffff'} onChange={(c) => st.updatePage((p) => { p.background = { type: 'solid', color: c }; }, 'bg')} title="Custom colour" />
      </div>
      <div className="section-title">Gradients</div>
      <div className="asset-grid">
        {GRADIENT_PRESETS.map((g, i) => <div key={i} className="asset" style={{ ...fillToStyle(g), cursor: 'pointer' }} onClick={() => setBg({ kind: 'background', fill: g })} />)}
      </div>
      <div className="section-title">Patterns & meshes</div>
      <div className="asset-grid three">
        {BACKGROUND_PRESETS.map((b) => <div key={b.label} className="asset" title={b.label} style={{ ...fillToStyle(b.fill), backgroundSize: b.fill.type === 'image' && b.fill.fit === 'tile' ? '24px' : 'cover', cursor: 'pointer' }} onClick={() => setBg({ kind: 'background', fill: b.fill })} />)}
      </div>
      <div className="section-title">Palettes</div>
      {PALETTES.map((p) => (
        <div key={p.name} className="row" style={{ gap: 4, marginBottom: 6 }}>
          <span className="small muted" style={{ width: 70 }}>{p.name}</span>
          {p.colors.map((c) => <Swatch key={c} color={c} size="sm" onClick={() => setBg({ kind: 'background', fill: { type: 'solid', color: c } })} />)}
        </div>
      ))}
      <div className="section-title">Photo backgrounds</div>
      <div className="asset-grid two">
        {featuredPhotos(1).slice(0, 10).map((p) => (
          <div key={p.id} className="asset photo" style={{ cursor: 'pointer' }} onClick={() => setBg({ kind: 'background', fill: { type: 'image', src: p.url, fit: 'cover' } })}>
            <img src={p.thumb} alt="" loading="lazy" />
          </div>
        ))}
      </div>
      <div className="small muted" style={{ marginTop: 8 }}>Tip: right-click any image → “Set image as background”.</div>
    </div>
  );
}

// ─────────── uploads ───────────
function UploadsPanel() {
  const user = useApp((s) => s.user);
  const [list, setList] = useState<UploadT[]>([]);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const refresh = () => Uploads.list().then((r) => setList(r.uploads)).catch(() => undefined);
  useEffect(() => { refresh(); }, []);
  const onFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy(true);
    try {
      for (const f of [...files]) {
        const u = await uploadFile(f);
        if (u.kind === 'image') insertAsset({ kind: 'photo', url: u.url, width: u.width, height: u.height });
        else if (u.kind === 'video') insertAsset({ kind: 'video', url: u.url, width: u.width, height: u.height });
      }
      refresh();
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="leftpanel-body">
      <input ref={input} type="file" multiple hidden accept="image/*,video/*,.ttf,.otf,.woff,.woff2,audio/*" onChange={(e) => { onFiles(e.target.files); e.target.value = ''; }} />
      <button className="btn primary block lg" onClick={() => input.current?.click()} disabled={busy}>{busy ? <Loader2 size={16} className="spin" /> : <Upload size={16} />} Upload files</button>
      <div className="small muted" style={{ margin: '8px 0 12px' }}>Images, videos and fonts (TTF/OTF/WOFF). You can also drag files onto the canvas or paste images. Unlimited & free.</div>
      {!user && <div className="small muted">Log in to see your upload library.</div>}
      <div className="asset-grid three">
        {list.filter((u) => u.kind === 'image' || u.kind === 'video').map((u) => (
          <div key={u.id} className="asset photo" style={{ height: 88, cursor: 'grab' }} draggable
            onDragStart={(e) => dragAsset(e, u.kind === 'image' ? { kind: 'photo', url: u.url, width: u.width ?? 800, height: u.height ?? 600 } : { kind: 'video', url: u.url, width: u.width ?? 1280, height: u.height ?? 720 })}
            onClick={() => insertAsset(u.kind === 'image' ? { kind: 'photo', url: u.url, width: u.width ?? 800, height: u.height ?? 600 } : { kind: 'video', url: u.url, width: u.width ?? 1280, height: u.height ?? 720 })}
            title={u.name}
          >
            {u.kind === 'image' ? <img src={u.url} alt="" loading="lazy" /> : <video src={u.url} muted style={{ width: '100%', height: '100%', objectFit: 'cover' }} />}
            <button className="ibtn sm" style={{ position: 'absolute', top: 2, right: 2, background: 'var(--panel)' }} title="Remove from library" onClick={(e) => { e.stopPropagation(); Uploads.remove(u.id).then(refresh); }}><Trash2 size={12} /></button>
          </div>
        ))}
      </div>
      {list.some((u) => u.kind === 'font') && (
        <>
          <div className="section-title">Fonts</div>
          {list.filter((u) => u.kind === 'font').map((u) => (
            <div key={u.id} className="text-preset" onClick={() => {
              const family = u.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ');
              const st = useEditor.getState();
              st.commit((d) => { if (!d.fonts.some((f) => f.family === family)) d.fonts.push({ family, url: u.url }); });
              insertAsset({ kind: 'text', text: family, style: { fontFamily: family, fontSize: 72 } });
            }}>{u.name}</div>
          ))}
        </>
      )}
    </div>
  );
}

// ─────────── brand kit ───────────
function BrandPanel() {
  const brand = useApp((s) => s.brand);
  const save = useApp((s) => s.saveBrand);
  const user = useApp((s) => s.user);
  const [local, setLocal] = useState<BrandKit | null>(brand);
  const logoInput = useRef<HTMLInputElement>(null);
  useEffect(() => { setLocal(brand); }, [brand]);
  useEffect(() => { useApp.getState().loadBrand(); }, []);
  if (!local) return <div className="leftpanel-body"><Spinner /></div>;
  const update = (b: BrandKit) => { setLocal(b); if (user) save(b).catch(() => toast('Could not save brand kit', 'error')); };
  return (
    <div className="leftpanel-body">
      <div className="small muted" style={{ marginBottom: 10 }}>Your brand kit is free and follows you across every design.</div>
      <div className="section-title">Brand colours</div>
      <div className="row wrap" style={{ gap: 6 }}>
        {local.colors.map((c, i) => (
          <div key={i} style={{ position: 'relative' }}>
            <ColorInput size="lg" value={c} onChange={(nc) => update({ ...local, colors: local.colors.map((x, j) => (j === i ? nc : x)) })} />
          </div>
        ))}
        <button className="swatch lg" style={{ display: 'grid', placeItems: 'center', background: 'var(--panel-2)' }} onClick={() => update({ ...local, colors: [...local.colors, '#7c3aed'] })}><Plus size={16} /></button>
        {local.colors.length > 0 && <button className="ibtn" title="Remove last colour" onClick={() => update({ ...local, colors: local.colors.slice(0, -1) })}><Trash2 size={14} /></button>}
      </div>
      <div className="small muted" style={{ marginTop: 6 }}>Click a brand colour while elements are selected to apply it:</div>
      <div className="row wrap" style={{ gap: 4, marginTop: 6 }}>
        {local.colors.map((c, i) => <Swatch key={i} color={c} onClick={() => applyColor(c)} />)}
      </div>
      <div className="section-title">Brand fonts</div>
      <div className="label">Headings</div>
      <FontPicker value={local.fonts.heading} onChange={(heading) => update({ ...local, fonts: { ...local.fonts, heading } })} />
      <div className="label" style={{ marginTop: 8 }}>Body</div>
      <FontPicker value={local.fonts.body} onChange={(body) => update({ ...local, fonts: { ...local.fonts, body } })} />
      <div className="section-title">Logos</div>
      <input ref={logoInput} type="file" hidden accept="image/*" onChange={async (e) => {
        const f = e.target.files?.[0];
        if (!f) return;
        const u = await uploadFile(f);
        update({ ...local, logos: [...local.logos, { url: u.url, name: f.name }] });
        e.target.value = '';
      }} />
      <div className="asset-grid three">
        {local.logos.map((l, i) => (
          <div key={i} className="asset" onClick={() => insertAsset({ kind: 'photo', url: l.url, width: 600, height: 600 })} style={{ cursor: 'pointer' }}>
            <img src={l.url} alt={l.name} style={{ maxWidth: '100%', maxHeight: '100%' }} />
          </div>
        ))}
        <button className="asset" style={{ cursor: 'pointer', border: '1.5px dashed var(--border-strong)' }} onClick={() => logoInput.current?.click()}><Plus size={18} /></button>
      </div>
      <div className="section-title">Apply brand to this page</div>
      <button className="btn block" onClick={() => applyBrandFonts(local)}>Use brand fonts on all text</button>
    </div>
  );
}

function applyColor(c: string) {
  const st = useEditor.getState();
  if (!st.selection.length) {
    st.updatePage((p) => { p.background = { type: 'solid', color: c }; });
    return;
  }
  st.updateEls(st.selection, (e) => {
    if (e.type === 'text') e.style.color = c;
    if (e.type === 'shape' || e.type === 'path') e.fill = { type: 'solid', color: c };
    if (e.type === 'icon') e.color = c;
    if (e.type === 'line') e.stroke.color = c;
  });
}

function applyBrandFonts(b: BrandKit) {
  const st = useEditor.getState();
  st.updatePage((p) => {
    const walk = (els: DesignElement[]) => {
      for (const e of els) {
        if (e.type === 'text') e.style.fontFamily = e.style.fontSize >= 48 ? b.fonts.heading : b.fonts.body;
        if (e.type === 'group') walk(e.children);
      }
    };
    walk(p.elements as DesignElement[]);
  });
}

// ─────────── draw ───────────
function DrawPanel() {
  const draw = useEditor((s) => s.draw);
  const tool = useEditor((s) => s.tool);
  const st = useEditor.getState();
  const set = (p: Partial<typeof draw>) => st.set({ draw: { ...draw, ...p }, tool: 'draw' });
  return (
    <div className="leftpanel-body">
      <div className="small muted" style={{ marginBottom: 10 }}>Draw freely on the page. Each stroke becomes a vector you can move, recolour and animate.</div>
      <div className="grid3" style={{ marginBottom: 12 }}>
        <button className={`btn ${draw.mode === 'pen' ? 'active' : ''}`} onClick={() => set({ mode: 'pen', width: 6 })}><Pen size={15} /> Pen</button>
        <button className={`btn ${draw.mode === 'marker' ? 'active' : ''}`} onClick={() => set({ mode: 'marker', width: 16 })}><Brush size={15} /> Marker</button>
        <button className={`btn ${draw.mode === 'highlighter' ? 'active' : ''}`} onClick={() => set({ mode: 'highlighter', width: 14 })}><Highlighter size={15} /> Highlight</button>
      </div>
      <div className="label">Colour</div>
      <div className="row wrap" style={{ gap: 5, marginBottom: 12 }}>
        {['#111827', '#ffffff', '#ef4444', '#f59e0b', '#fde047', '#10b981', '#3b82f6', '#7c3aed', '#ec4899'].map((c) => <Swatch key={c} color={c} selected={draw.color === c} onClick={() => set({ color: c })} />)}
        <ColorInput value={draw.color} onChange={(color) => set({ color })} />
      </div>
      <div className="label">Thickness · {draw.width}px</div>
      <input type="range" min={1} max={80} value={draw.width} onChange={(e) => set({ width: Number(e.target.value) })} style={{ width: '100%', accentColor: 'var(--accent)' }} />
      <button className={`btn block ${tool === 'draw' ? 'primary' : ''}`} style={{ marginTop: 14 }} onClick={() => st.set({ tool: tool === 'draw' ? 'select' : 'draw' })}>{tool === 'draw' ? 'Stop drawing (Esc)' : 'Start drawing'}</button>
      <div className="small muted" style={{ marginTop: 10 }}>Tip: add a “Wipe” or “Line by line” animation to a drawing for a hand-drawn reveal.</div>
    </div>
  );
}

// ─────────── layers ───────────
function LayersPanel() {
  const page = useEditor((s) => s.page());
  const selection = useEditor((s) => s.selection);
  const [drag, setDrag] = useState<string | null>(null);
  const st = useEditor.getState();
  const rows = [...page.elements].reverse();
  return (
    <div className="leftpanel-body">
      <div className="small muted" style={{ marginBottom: 8 }}>Top of the list is in front. Drag to reorder, double-click to rename.</div>
      {rows.length === 0 && <div className="empty">This page is empty.</div>}
      {rows.map((el) => (
        <LayerRow key={el.id} el={el} depth={0} selection={selection}
          onDragStart={() => setDrag(el.id)}
          onDrop={() => {
            if (!drag || drag === el.id) return;
            st.updatePage((p) => {
              const from = p.elements.findIndex((e) => e.id === drag);
              const to = p.elements.findIndex((e) => e.id === el.id);
              if (from < 0 || to < 0) return;
              const [m] = p.elements.splice(from, 1);
              p.elements.splice(to, 0, m);
            });
            setDrag(null);
          }}
        />
      ))}
    </div>
  );
}

function LayerRow({ el, depth, selection, onDragStart, onDrop }: { el: DesignElement; depth: number; selection: string[]; onDragStart?: () => void; onDrop?: () => void }) {
  const st = useEditor.getState();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const sel = selection.includes(el.id);
  return (
    <>
      <div
        className={`anim-item ${sel ? 'on' : ''}`}
        style={{ marginLeft: depth * 16, opacity: el.hidden ? 0.5 : 1 }}
        draggable={depth === 0}
        onDragStart={onDragStart}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => { e.preventDefault(); onDrop?.(); }}
        onClick={(e) => { if (depth > 0) { const parent = st.page().elements.find((p) => p.type === 'group' && p.children.some((c) => c.id === el.id)); st.set({ enteredGroup: parent?.id ?? null }); } st.select([el.id], e.shiftKey); }}
        onMouseEnter={() => st.set({ hoverId: el.id })}
        onMouseLeave={() => st.set({ hoverId: null })}
      >
        {el.type === 'group' ? (
          <button className="ibtn sm" style={{ width: 18, height: 18 }} onClick={(e) => { e.stopPropagation(); setOpen(!open); }}>{open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}</button>
        ) : <span style={{ width: 18 }} />}
        <span className="muted">{TYPE_ICONS[el.type]}</span>
        {editing ? (
          <input className="input" autoFocus defaultValue={el.name ?? elementLabel(el)} style={{ height: 24 }} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} onBlur={(e) => { st.updateEl(el.id, (x) => { x.name = e.target.value || undefined; }); setEditing(false); }} onClick={(e) => e.stopPropagation()} />
        ) : (
          <span className="name" onDoubleClick={() => setEditing(true)}>{elementLabel(el)}</span>
        )}
        <button className="ibtn sm" title={el.locked ? 'Unlock' : 'Lock'} onClick={(e) => { e.stopPropagation(); st.updateEl(el.id, (x) => { x.locked = !x.locked; }); }}>{el.locked ? <Lock size={12} /> : <Unlock size={12} className="muted" />}</button>
        <button className="ibtn sm" title={el.hidden ? 'Show' : 'Hide'} onClick={(e) => { e.stopPropagation(); st.updateEl(el.id, (x) => { x.hidden = !x.hidden; }); }}>{el.hidden ? <EyeOff size={12} /> : <Eye size={12} className="muted" />}</button>
      </div>
      {open && el.type === 'group' && [...el.children].reverse().map((c) => <LayerRow key={c.id} el={c} depth={depth + 1} selection={selection} />)}
    </>
  );
}
