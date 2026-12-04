import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Undo2, Redo2, Play, Share2, Download, Cloud, CloudOff, Loader2, Check, Menu as MenuIcon, Plus, Copy, Trash2, EyeOff, Eye,
  Clock, StickyNote, MessageSquare, History, FileJson, Upload as UploadIcon, Keyboard, Moon, Sun, FilePlus, Sparkles, Home,
  ChevronDown, MonitorPlay, Film, PanelRightOpen,
} from 'lucide-react';
import { useEditor } from '../store/editor';
import { useApp } from '../store/app';
import { Stage } from './Stage';
import { Inspector } from './Inspector';
import { Rail, LeftPanel } from './LeftPanel';
import { Timeline, usePlayback } from './Timeline';
import { ShareDialog, ExportDialog, HistoryDialog, ShortcutsDialog, CommentsPanel } from './dialogs';
import { useShortcuts } from './actions';
import { useAutosave, useRealtime, saveNow } from './sync';
import { PageThumb } from '../render/PageView';
import { PresentMode } from '../pages/Present';
import { AIMenu, AISettingsDialog, ProofreadDialog } from './ai';
import { MenuButton, Avatar, Popover, Menu, toast } from '../ui/ui';
import { useLayout } from '../store/layout';
import { Resizer, RowResizer, WorkspaceMenu } from './workspace';
import { TestStage } from './TestStage';
import { ContextToolbar } from './ContextToolbar';
import { LocalAIDialog } from './LocalAIDialog';
import { Designs } from '../api';
import { normalizeDesign, newDesign } from '../lib/defaults';
import { formatTime } from '../lib/util';

function SaveIndicator() {
  const s = useEditor((x) => x.saveState);
  const readOnly = useEditor((x) => x.readOnly);
  if (readOnly) return <span className="save-state"><Eye size={14} /> View only</span>;
  if (s === 'saving') return <span className="save-state"><Loader2 size={14} className="spin" /> Saving…</span>;
  if (s === 'unsaved') return <span className="save-state"><Cloud size={14} /> Unsaved</span>;
  if (s === 'offline') return <span className="save-state" style={{ color: 'var(--warn)' }}><CloudOff size={14} /> Offline — will retry</span>;
  if (s === 'error') return <span className="save-state" style={{ color: 'var(--danger)' }}><CloudOff size={14} /> Save failed — retrying</span>;
  return <span className="save-state"><Check size={14} /> Saved</span>;
}

function TopBar({ onPresent, onShare, onExport, onHistory, onShortcuts, onComments }: {
  onPresent: (opts?: { fromStart?: boolean; autoplay?: boolean }) => void; onShare: () => void; onExport: () => void; onHistory: () => void; onShortcuts: () => void; onComments: () => void;
}) {
  const title = useEditor((s) => s.title);
  const designId = useEditor((s) => s.designId);
  const canUndo = useEditor((s) => s.past.length > 0);
  const canRedo = useEditor((s) => s.future.length > 0);
  const presence = useEditor((s) => s.presence);
  const clientId = useEditor((s) => s.clientId);
  const readOnly = useEditor((s) => s.readOnly);
  const role = useEditor((s) => s.role);
  const user = useApp((s) => s.user);
  const theme = useApp((s) => s.theme);
  const setTheme = useApp((s) => s.setTheme);
  const nav = useNavigate();
  const st = useEditor.getState();
  const fileInput = useRef<HTMLInputElement>(null);
  const others = presence.filter((p) => p.clientId !== clientId);

  const importJson = async (f: File) => {
    try {
      const j = JSON.parse(await f.text());
      const d = normalizeDesign(j.design ?? j);
      st.replaceDesign(d, { history: true, markDirty: true });
      toast('Design imported (undo to revert)');
    } catch {
      toast('That file is not a Vela Studio project', 'error');
    }
  };

  return (
    <header className="topbar">
      <Link to="/" className="logo" title="Home"><span className="logo-mark">V</span></Link>
      <MenuButton className="btn ghost" items={() => [
        { label: 'Home', icon: <Home size={15} />, onClick: () => nav('/') },
        { label: 'New design', icon: <FilePlus size={15} />, onClick: async () => { const { design } = await Designs.create('Untitled design', newDesign(st.design.width, st.design.height)); nav(`/design/${design.id}`); }, disabled: !user },
        { label: 'Make a copy', icon: <Copy size={15} />, onClick: async () => { await saveNow(); const { design } = await Designs.duplicate(designId!); nav(`/design/${design.id}`); toast('Copy created'); }, disabled: !user || !designId },
        { sep: true },
        { label: 'Version history', icon: <History size={15} />, onClick: onHistory, disabled: !designId || readOnly },
        { label: 'Import project file…', icon: <UploadIcon size={15} />, onClick: () => fileInput.current?.click(), disabled: readOnly },
        { label: 'Download project file', icon: <FileJson size={15} />, onClick: () => import('../lib/export').then((m) => m.exportJson(st.design, title)) },
        { sep: true },
        { label: 'Keyboard shortcuts', icon: <Keyboard size={15} />, hint: '?', onClick: onShortcuts },
        { label: theme === 'dark' ? 'Light mode' : 'Dark mode', icon: theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />, onClick: () => setTheme(theme === 'dark' ? 'light' : 'dark') },
      ]}><MenuIcon size={16} /> File</MenuButton>
      <input ref={fileInput} type="file" accept=".json,application/json" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) importJson(f); e.target.value = ''; }} />
      <button className="ibtn" title="Undo (Ctrl+Z)" disabled={!canUndo || readOnly} onClick={() => st.undo()}><Undo2 size={17} /></button>
      <button className="ibtn" title="Redo (Ctrl+Shift+Z)" disabled={!canRedo || readOnly} onClick={() => st.redo()}><Redo2 size={17} /></button>
      <input
        className="title-input"
        value={title}
        readOnly={readOnly}
        onChange={(e) => useEditor.setState({ title: e.target.value })}
        onBlur={() => designId && !readOnly && Designs.patch(designId, { title: useEditor.getState().title }).catch(() => undefined)}
        onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
      />
      <SaveIndicator />
      <div className="spacer" />
      {others.length > 0 && (
        <div className="avatars" title={others.map((p) => p.name).join(', ')}>
          {others.slice(0, 5).map((p) => <Avatar key={p.clientId} name={p.name} color={p.color} />)}
          {others.length > 5 && <div className="avatar" style={{ background: '#64748b' }}>+{others.length - 5}</div>}
        </div>
      )}
      <WorkspaceMenu />
      {designId && <button className="ibtn" title="Comments" onClick={onComments}><MessageSquare size={17} /></button>}
      <AIMenu />
      <button className="btn" title="Play this page's animations (K)" onClick={() => st.set({ timelineOpen: true, playing: !st.playing, playhead: st.playing ? st.playhead : 0 })}><Sparkles size={15} /> Preview</button>
      <div className="row" style={{ gap: 0 }}>
        <button className="btn" style={{ borderTopRightRadius: 0, borderBottomRightRadius: 0 }} onClick={() => onPresent()} title="Present (Ctrl+Enter)"><Play size={15} /> Present</button>
        <MenuButton className="btn" title="More presenting options" items={[
          { label: 'Present from current page', icon: <Play size={15} />, onClick: () => onPresent() },
          { label: 'Present from start', icon: <MonitorPlay size={15} />, onClick: () => onPresent({ fromStart: true }) },
          { label: 'Autoplay (like a video)', icon: <Film size={15} />, onClick: () => onPresent({ fromStart: true, autoplay: true }) },
        ]}><ChevronDown size={14} /></MenuButton>
      </div>
      {role !== 'view' && <button className="btn" onClick={onExport}><Download size={15} /> Download</button>}
      {user && designId && <button className="btn grad" onClick={onShare}><Share2 size={15} /> Share</button>}
      {user ? <Avatar name={user.name} color={user.color} size={32} /> : <Link to="/login" className="btn">Log in</Link>}
    </header>
  );
}

/** Page thumbnails with reordering and a context menu: a strip under the canvas or a column beside it. */
function PageList({ vertical }: { vertical: boolean }) {
  const pages = useEditor((s) => s.design.pages);
  const design = useEditor((s) => s.design);
  const pageId = useEditor((s) => s.pageId);
  const readOnly = useEditor((s) => s.readOnly);
  const size = useLayout((s) => s.layout.pagesSize);
  const st = useEditor.getState();
  const [drag, setDrag] = useState<number | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; id: string } | null>(null);
  const ratio = design.width / design.height;
  // Bottom strip: size is the thumbnail height. Side column: size is the thumbnail width.
  const thumbW = vertical ? size : Math.min(size * 2.4, size * ratio);
  const thumbH = thumbW / ratio;
  return (
    <>
      <div className={vertical ? 'pages-col' : 'pages-strip'}>
        {pages.map((p, i) => (
          <div key={p.id} className="page-item">
            {vertical && <span className="page-num">{i + 1}</span>}
            <div
              className={`page-thumb ${p.id === pageId ? 'on' : ''}`}
              style={{ width: thumbW, height: thumbH }}
              onClick={() => st.setPage(p.id)}
              onContextMenu={(e) => { e.preventDefault(); setMenu({ x: e.clientX, y: e.clientY, id: p.id }); }}
              draggable={!readOnly}
              onDragStart={() => setDrag(i)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={() => { if (drag !== null && drag !== i) st.movePage(drag, i); setDrag(null); }}
              title={`Page ${i + 1}${p.name ? ` · ${p.name}` : ''} · ${formatTime(p.duration)}`}
            >
              <div style={{ borderRadius: 7, overflow: 'hidden' }}><PageThumb design={design} page={p} width={thumbW} time={999999} /></div>
              {!vertical && <span className="num-badge">{i + 1}</span>}
              {p.animations.length > 0 && <span className="anim-badge" title="Has animations"><Sparkles size={10} /></span>}
              {p.hidden && <div className="hidden-badge"><EyeOff size={16} /></div>}
            </div>
          </div>
        ))}
        {!readOnly && <button className="add-page" style={vertical ? { width: thumbW, height: Math.max(36, thumbH * 0.5) } : { height: Math.max(36, thumbH) }} title="Add page (N)" onClick={() => st.addPage(pageId)}><Plus size={20} /></button>}
      </div>
      {menu && (
        <Popover anchor={{ x: menu.x, y: menu.y - 160 }} onClose={() => setMenu(null)}>
          <Menu onClose={() => setMenu(null)} items={[
            { label: 'Add page after', icon: <Plus size={15} />, onClick: () => st.addPage(menu.id) },
            { label: 'New page with layout…', icon: <Plus size={15} />, onClick: () => st.set({ leftTab: 'layouts' }) },
            { label: 'Duplicate page', icon: <Copy size={15} />, onClick: () => st.duplicatePage(menu.id) },
            { label: pages.find((p) => p.id === menu.id)?.hidden ? 'Show page' : 'Hide page', icon: <EyeOff size={15} />, onClick: () => st.commit((d) => { const p = d.pages.find((x) => x.id === menu.id); if (p) p.hidden = !p.hidden; }) },
            { label: 'Delete page', icon: <Trash2 size={15} />, danger: true, disabled: pages.length <= 1, onClick: () => st.deletePage(menu.id) },
          ]} />
        </Popover>
      )}
    </>
  );
}

/** PowerPoint-style column of pages beside the canvas. */
function PagesSide() {
  const mirrored = useLayout((s) => s.layout.mirrored);
  return (
    <>
      {mirrored && <Resizer prop="pagesSize" dir={-1} edge="left" title="Drag to resize the page list" />}
      <aside className="pages-side">
        <PageList vertical />
      </aside>
      {!mirrored && <Resizer prop="pagesSize" dir={1} edge="right" title="Drag to resize the page list" />}
    </>
  );
}

function PagesBar() {
  const pages = useEditor((s) => s.design.pages);
  const pageId = useEditor((s) => s.pageId);
  const timelineOpen = useEditor((s) => s.timelineOpen);
  const notesOpen = useEditor((s) => s.notesOpen);
  const readOnly = useEditor((s) => s.readOnly);
  const layout = useLayout((s) => s.layout);
  const st = useEditor.getState();
  const page = pages.find((p) => p.id === pageId) ?? pages[0];
  const strip = layout.pagesPos === 'bottom';
  return (
    <div className="bottom">
      {timelineOpen && <Timeline />}
      {notesOpen && (
        <div className="notes">
          <textarea className="input" placeholder="Speaker notes for this page (shown in presenter view)…" value={page.notes} readOnly={readOnly} onChange={(e) => st.updatePage((p) => { p.notes = e.target.value; }, 'notes')} onKeyDown={(e) => e.stopPropagation()} />
        </div>
      )}
      <div className={`pagebar ${strip ? '' : 'slim'}`} style={strip ? { height: layout.pagesSize + (layout.compact ? 30 : 40) } : undefined}>
        {strip && <RowResizer prop="pagesSize" title="Drag to resize the page thumbnails" />}
        <div className="row" style={{ flexDirection: strip ? 'column' : 'row', gap: 2 }}>
          <button className={`ibtn ${timelineOpen ? 'active' : ''}`} title="Timeline & keyframes" onClick={() => st.set({ timelineOpen: !timelineOpen, playing: false })}><Clock size={17} /></button>
          <button className={`ibtn ${notesOpen ? 'active' : ''}`} title="Speaker notes" onClick={() => st.set({ notesOpen: !notesOpen })}><StickyNote size={17} /></button>
        </div>
        {strip ? <PageList vertical={false} /> : <div className="spacer" />}
        <span className="small muted" style={{ whiteSpace: 'nowrap' }}>{pages.indexOf(page) + 1} / {pages.length}</span>
      </div>
    </div>
  );
}

export function Editor() {
  const designId = useEditor((s) => s.designId);
  const commentsOpen = useEditor((s) => s.commentsOpen);
  const [dialog, setDialog] = useState<null | 'share' | 'export' | 'history' | 'shortcuts'>(null);
  const [present, setPresent] = useState<null | { start: number; autoplay: boolean }>(null);
  usePlayback();
  useAutosave();
  // Opened from "Create with AI": show the assistant, which starts building.
  useEffect(() => {
    if (new URLSearchParams(location.search).get('ai')) {
      useEditor.setState({ leftTab: 'assistant' });
      history.replaceState(null, '', location.pathname);
    }
  }, []);
  useRealtime(designId);

  const onPresent = useCallback((opts: { fromStart?: boolean; autoplay?: boolean } = {}) => {
    const st = useEditor.getState();
    st.set({ playing: false, editingTextId: null });
    const idx = opts.fromStart ? 0 : st.design.pages.findIndex((p) => p.id === st.pageId);
    setPresent({ start: Math.max(0, idx), autoplay: !!opts.autoplay });
  }, []);
  const shortcutOpts = useMemo(() => ({ onPresent: () => onPresent(), onSave: () => { saveNow().then((ok) => ok && toast('Saved')); }, onShortcuts: () => setDialog('shortcuts') }), [onPresent]);
  useShortcuts(shortcutOpts);
  const design = useEditor((s) => s.design);
  const title = useEditor((s) => s.title);
  const layout = useLayout((s) => s.layout);
  const leftOpen = useEditor((s) => !!s.leftTab && !s.readOnly);
  const readOnly = useEditor((s) => s.readOnly);
  const testMode = useEditor((s) => s.testMode);
  const inspectorOpen = useEditor((s) => s.inspectorOpen);
  const m = layout.mirrored;
  // Canva-style: the properties panel only shows when a toolbar button opens it.
  const showProps = !layout.autoHideInspector || inspectorOpen || commentsOpen;

  const tools = (
    <>
      {!m && <Rail />}
      {!m && <LeftPanel />}
      {leftOpen && <Resizer prop="leftWidth" dir={m ? -1 : 1} edge={m ? 'left' : 'right'} title="Drag to resize the tools panel" />}
      {m && <LeftPanel />}
      {m && <Rail />}
    </>
  );
  const props = !showProps ? null : (
    <>
      {!readOnly && m && (commentsOpen ? <CommentsPanel onClose={() => useEditor.setState({ commentsOpen: false })} /> : <Inspector />)}
      {!readOnly && <Resizer prop="rightWidth" dir={m ? 1 : -1} edge={m ? 'right' : 'left'} title="Drag to resize the properties panel" />}
      {!readOnly && !m && (commentsOpen ? <CommentsPanel onClose={() => useEditor.setState({ commentsOpen: false })} /> : <Inspector />)}
      {readOnly && commentsOpen && <CommentsPanel onClose={() => useEditor.setState({ commentsOpen: false })} />}
    </>
  );
  const canvas = (
    <div className="canvas-col">
      {layout.floatingToolbar && !testMode && !readOnly && <ContextToolbar />}
      {testMode ? <TestStage /> : <Stage />}
      {layout.autoHideInspector && !showProps && !readOnly && (
        <button className="open-props" title="Show all settings" onClick={() => useEditor.setState({ inspectorOpen: true })}><PanelRightOpen size={16} /></button>
      )}
    </div>
  );
  const side = layout.pagesPos === 'side' ? <PagesSide /> : null;

  return (
    <div
      className={`editor ${layout.compact ? 'compact' : ''} ${layout.railLabels ? '' : 'rail-icons'} ${m ? 'mirrored' : ''}`}
      style={{ ['--left-w' as string]: `${layout.leftWidth}px`, ['--right-w' as string]: `${layout.rightWidth}px`, ['--side-w' as string]: `${layout.pagesSize + 34}px` }}
    >
      <TopBar
        onPresent={onPresent}
        onShare={() => setDialog('share')}
        onExport={() => setDialog('export')}
        onHistory={() => setDialog('history')}
        onShortcuts={() => setDialog('shortcuts')}
        onComments={() => useEditor.setState({ commentsOpen: !commentsOpen })}
      />
      <div className="workspace">
        {m ? <>{props}{side}{canvas}{tools}</> : <>{tools}{side}{canvas}{props}</>}
      </div>
      <PagesBar />
      {dialog === 'share' && <ShareDialog onClose={() => setDialog(null)} />}
      {dialog === 'export' && <ExportDialog onClose={() => setDialog(null)} />}
      {dialog === 'history' && <HistoryDialog onClose={() => setDialog(null)} />}
      {dialog === 'shortcuts' && <ShortcutsDialog onClose={() => setDialog(null)} />}
      <AISettingsDialog />
      <LocalAIDialog />
      <ProofreadDialog />
      {present && <PresentMode design={design} title={title} startPage={present.start} autoplay={present.autoplay} onExit={() => setPresent(null)} />}
    </div>
  );
}
