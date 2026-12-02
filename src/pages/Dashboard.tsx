import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Home, Star, Users, Trash2, Folder, FolderPlus, Search, Plus, MoreVertical, Copy, Pencil, RotateCcw, LogOut, LayoutTemplate,
  Moon, Sun, Settings, StarOff, FolderInput, Eye, Sparkles,
} from 'lucide-react';
import { Auth, Designs } from '../api';
import { useApp } from '../store/app';
import type { DesignSummary } from '../lib/types';
import { DESIGN_PRESETS, newDesign } from '../lib/defaults';
import { TEMPLATES, type Template } from '../lib/templates';
import { PageThumb } from '../render/PageView';
import { MenuButton, Modal, Spinner, toast, Avatar, Field, useDebounced } from '../ui/ui';
import { timeAgo } from '../lib/util';
import { ensureDesignFonts } from '../lib/fonts';
import { AISettingsDialog, useAI } from '../editor/ai';

type Filter = 'all' | 'starred' | 'shared' | 'trash' | `folder:${string}` | 'templates';

export function Dashboard() {
  const user = useApp((s) => s.user)!;
  const theme = useApp((s) => s.theme);
  const setTheme = useApp((s) => s.setTheme);
  const nav = useNavigate();
  const [filter, setFilter] = useState<Filter>('all');
  const [q, setQ] = useState('');
  const dq = useDebounced(q, 250);
  const [designs, setDesigns] = useState<DesignSummary[] | null>(null);
  const [folders, setFolders] = useState<{ id: string; name: string }[]>([]);
  const [custom, setCustom] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [settings, setSettings] = useState(false);
  const [cw, setCw] = useState(1920);
  const [ch, setCh] = useState(1080);

  const load = () => {
    if (filter === 'templates') return;
    setDesigns(null);
    const f = filter.startsWith('folder:') ? 'all' : filter;
    Designs.list(f, dq, filter.startsWith('folder:') ? filter.slice(7) : undefined).then((r) => setDesigns(r.designs)).catch(() => setDesigns([]));
  };
  useEffect(load, [filter, dq]);
  const loadFolders = () => Designs.folders().then((r) => setFolders(r.folders)).catch(() => undefined);
  useEffect(() => { loadFolders(); }, []);

  const create = async (w: number, h: number, kind = 'design', title = 'Untitled design') => {
    try {
      const { design } = await Designs.create(title, newDesign(w, h), kind);
      nav(`/design/${design.id}`);
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };
  const fromTemplate = async (t: Template) => {
    const d = t.build();
    const { design } = await Designs.create(t.name, d, t.category.toLowerCase());
    nav(`/design/${design.id}`);
  };
  const logout = async () => {
    await Auth.logout();
    useApp.getState().setUser(null);
    nav('/');
  };

  const navItem = (f: Filter, icon: React.ReactNode, label: string) => (
    <button className={`nav ${filter === f ? 'on' : ''}`} onClick={() => setFilter(f)}>{icon}{label}</button>
  );

  return (
    <div className="dash">
      <aside className="dash-side">
        <div className="row" style={{ padding: '4px 8px 14px', fontWeight: 800, fontSize: 16 }}><span className="logo-mark">V</span> Vela Studio</div>
        <MenuButton className="btn grad block" items={[
          ...DESIGN_PRESETS.slice(0, 12).map((p) => ({ label: `${p.label}`, hint: `${p.width}×${p.height}`, onClick: () => create(p.width, p.height, p.kind, p.label) })),
          { sep: true },
          { label: 'Custom size…', onClick: () => setCustom(true) },
        ]}><Plus size={16} /> Create a design</MenuButton>
        <button className="btn block" style={{ marginTop: 6 }} onClick={() => setAiOpen(true)}><Sparkles size={15} /> Create with AI</button>
        <div style={{ height: 12 }} />
        {navItem('all', <Home size={17} />, 'Your designs')}
        {navItem('templates', <LayoutTemplate size={17} />, 'Templates')}
        {navItem('starred', <Star size={17} />, 'Starred')}
        {navItem('shared', <Users size={17} />, 'Shared with you')}
        {navItem('trash', <Trash2 size={17} />, 'Trash')}
        <div className="label" style={{ margin: '16px 10px 6px', display: 'flex', justifyContent: 'space-between' }}>
          Folders
          <button className="ibtn sm" title="New folder" onClick={async () => { const name = prompt('Folder name'); if (name) { await Designs.createFolder(name); loadFolders(); } }}><FolderPlus size={14} /></button>
        </div>
        {folders.map((f) => (
          <div key={f.id} className="row" style={{ gap: 0 }}>
            <button className={`nav ${filter === `folder:${f.id}` ? 'on' : ''}`} onClick={() => setFilter(`folder:${f.id}`)}><Folder size={17} />{f.name}</button>
            <MenuButton className="ibtn sm" items={[
              { label: 'Rename', icon: <Pencil size={14} />, onClick: async () => { const n = prompt('Rename folder', f.name); if (n) { await Designs.renameFolder(f.id, n); loadFolders(); } } },
              { label: 'Delete folder', icon: <Trash2 size={14} />, danger: true, onClick: async () => { await Designs.deleteFolder(f.id); loadFolders(); if (filter === `folder:${f.id}`) setFilter('all'); } },
            ]}><MoreVertical size={14} /></MenuButton>
          </div>
        ))}
        <div className="spacer" />
        <div className="row" style={{ padding: 8, borderTop: '1px solid var(--border)', marginTop: 10 }}>
          <Avatar name={user.name} color={user.color} />
          <div style={{ minWidth: 0, flex: 1 }}><b style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis' }}>{user.name}</b><span className="small muted">{user.email}</span></div>
          <MenuButton className="ibtn" placement="top" items={[
            { label: 'Account settings', icon: <Settings size={15} />, onClick: () => setSettings(true) },
            { label: 'Claude AI settings', icon: <Sparkles size={15} />, onClick: () => useAI.setState({ settingsOpen: true }) },
            { label: theme === 'dark' ? 'Light mode' : 'Dark mode', icon: theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />, onClick: () => setTheme(theme === 'dark' ? 'light' : 'dark') },
            { label: 'Log out', icon: <LogOut size={15} />, onClick: logout },
          ]}><MoreVertical size={16} /></MenuButton>
        </div>
      </aside>
      <main className="dash-main">
        {filter === 'all' && !dq && (
          <div className="hero">
            <h1>What will you design today?</h1>
            <div className="preset-row">
              {DESIGN_PRESETS.slice(0, 12).map((p) => {
                const r = p.width / p.height;
                const w = r >= 1 ? 46 : 46 * r;
                const h = r >= 1 ? 46 / r : 46;
                return (
                  <div key={p.id} className="preset-card" style={{ color: 'var(--text)' }} onClick={() => create(p.width, p.height, p.kind, p.label)}>
                    <div className="shape" style={{ width: w, height: h }} />
                    <b>{p.label}</b>
                    <small>{p.width} × {p.height}</small>
                  </div>
                );
              })}
              <div className="preset-card" style={{ color: 'var(--text)' }} onClick={() => setCustom(true)}>
                <div className="shape" style={{ width: 40, height: 40, background: 'var(--panel-3)', border: '2px dashed var(--border-strong)' }} />
                <b>Custom size</b><small>Any size</small>
              </div>
            </div>
          </div>
        )}
        {filter === 'templates' ? (
          <TemplatesGallery onPick={fromTemplate} />
        ) : (
          <>
            <div className="row" style={{ marginBottom: 16 }}>
              <h2 style={{ margin: 0, fontSize: 20, flex: 1 }}>
                {filter === 'all' ? 'Recent designs' : filter === 'starred' ? 'Starred' : filter === 'shared' ? 'Shared with you' : filter === 'trash' ? 'Trash' : folders.find((f) => `folder:${f.id}` === filter)?.name}
              </h2>
              <div className="search" style={{ width: 300 }}>
                <Search size={15} />
                <input className="input" placeholder="Search your designs" value={q} onChange={(e) => setQ(e.target.value)} />
              </div>
            </div>
            {!designs && <Spinner />}
            {designs?.length === 0 && (
              <div className="empty">
                {filter === 'all' ? <>No designs yet — pick a size above or start from a <a href="#" onClick={(e) => { e.preventDefault(); setFilter('templates'); }}>template</a>.</> : 'Nothing here.'}
              </div>
            )}
            <div className="design-grid">
              {designs?.map((d) => <DesignCard key={d.id} d={d} folders={folders} onChange={load} trash={filter === 'trash'} />)}
            </div>
          </>
        )}
      </main>
      {aiOpen && <CreateWithAI onClose={() => setAiOpen(false)} onCreate={async (prompt, presetId) => {
        const p = DESIGN_PRESETS.find((x) => x.id === presetId) ?? DESIGN_PRESETS[0];
        const title = prompt.replace(/\s+/g, ' ').trim().slice(0, 60) || 'AI design';
        try {
          const { design } = await Designs.create(title, newDesign(p.width, p.height), p.kind);
          // The editor's AI assistant picks this up and builds the design.
          sessionStorage.setItem('vela-ai-prompt', p.kind === 'presentation' ? `Create a presentation: ${prompt}` : `Create a ${p.label} design: ${prompt}`);
          nav(`/design/${design.id}?ai=1`);
        } catch (e) {
          toast((e as Error).message, 'error');
        }
      }} />}
      {custom && (
        <Modal title="Custom size" onClose={() => setCustom(false)} footer={<><button className="btn" onClick={() => setCustom(false)}>Cancel</button><button className="btn primary" onClick={() => create(cw, ch)}>Create design</button></>}>
          <div className="grid2">
            <Field label="Width (px)"><input className="input" type="number" min={16} max={20000} value={cw} onChange={(e) => setCw(Number(e.target.value))} /></Field>
            <Field label="Height (px)"><input className="input" type="number" min={16} max={20000} value={ch} onChange={(e) => setCh(Number(e.target.value))} /></Field>
          </div>
        </Modal>
      )}
      {settings && <AccountDialog onClose={() => setSettings(false)} />}
      <AISettingsDialog />
    </div>
  );
}

function DesignCard({ d, folders, onChange, trash }: { d: DesignSummary; folders: { id: string; name: string }[]; onChange: () => void; trash: boolean }) {
  const nav = useNavigate();
  const owner = d.role === 'owner';
  const act = async (fn: () => Promise<unknown>, msg?: string) => {
    try { await fn(); if (msg) toast(msg); onChange(); } catch (e) { toast((e as Error).message, 'error'); }
  };
  return (
    <div className="design-card" onClick={() => !trash && nav(`/design/${d.id}`)}>
      <div className="thumb">
        {d.thumbnail ? <img src={d.thumbnail} alt="" loading="lazy" /> : <div className="muted small">{d.width} × {d.height}</div>}
      </div>
      <div className="info">
        <b>{d.title}</b>
        <small>{d.role !== 'owner' ? `${d.ownerName} · ` : ''}Edited {timeAgo(d.updatedAt)}</small>
      </div>
      <div className="card-actions" onClick={(e) => e.stopPropagation()}>
        {owner && !trash && <button className="ibtn sm" title={d.starred ? 'Unstar' : 'Star'} onClick={() => act(() => Designs.patch(d.id, { starred: !d.starred }))}>{d.starred ? <Star size={14} fill="#f59e0b" color="#f59e0b" /> : <Star size={14} />}</button>}
        <MenuButton className="ibtn sm" items={trash ? [
          { label: 'Restore', icon: <RotateCcw size={14} />, onClick: () => act(() => Designs.patch(d.id, { trashed: false }), 'Restored') },
          { label: 'Delete forever', icon: <Trash2 size={14} />, danger: true, onClick: () => confirm('Delete this design forever?') && act(() => Designs.remove(d.id), 'Deleted') },
        ] : [
          { label: 'Open', icon: <Pencil size={14} />, onClick: () => nav(`/design/${d.id}`) },
          { label: 'View', icon: <Eye size={14} />, onClick: () => nav(`/view/${d.id}`) },
          { label: 'Make a copy', icon: <Copy size={14} />, onClick: () => act(() => Designs.duplicate(d.id), 'Copy created') },
          ...(owner ? [
            { label: 'Rename', icon: <Pencil size={14} />, onClick: () => { const t = prompt('Rename design', d.title); if (t) act(() => Designs.patch(d.id, { title: t })); } },
            { label: d.starred ? 'Unstar' : 'Star', icon: d.starred ? <StarOff size={14} /> : <Star size={14} />, onClick: () => act(() => Designs.patch(d.id, { starred: !d.starred })) },
            ...(folders.length ? [{ sep: true }, ...folders.map((f) => ({ label: `Move to ${f.name}`, icon: <FolderInput size={14} />, onClick: () => act(() => Designs.patch(d.id, { folderId: f.id }), `Moved to ${f.name}`) })), ...(d.folderId ? [{ label: 'Remove from folder', icon: <FolderInput size={14} />, onClick: () => act(() => Designs.patch(d.id, { folderId: null })) }] : [])] : []),
            { sep: true },
            { label: 'Move to trash', icon: <Trash2 size={14} />, danger: true, onClick: () => act(() => Designs.patch(d.id, { trashed: true }), 'Moved to trash') },
          ] : []),
        ]}><MoreVertical size={14} /></MenuButton>
      </div>
    </div>
  );
}

function TemplatesGallery({ onPick }: { onPick: (t: Template) => void }) {
  const [cat, setCat] = useState('All');
  const cats = ['All', ...new Set(TEMPLATES.map((t) => t.category))];
  const built = useMemo(() => Object.fromEntries(TEMPLATES.map((t) => [t.id, t.build()])), []);
  useEffect(() => { Object.values(built).forEach(ensureDesignFonts); }, [built]);
  return (
    <>
      <h2 style={{ marginTop: 0 }}>Templates</h2>
      <div className="row wrap" style={{ gap: 6, marginBottom: 16 }}>
        {cats.map((c) => <button key={c} className={`btn sm ${cat === c ? 'active' : ''}`} onClick={() => setCat(c)}>{c}</button>)}
      </div>
      <div className="design-grid">
        {TEMPLATES.filter((t) => cat === 'All' || t.category === cat).map((t) => {
          const d = built[t.id];
          return (
            <div key={t.id} className="design-card" onClick={() => onPick(t)}>
              <div className="thumb" style={{ background: 'var(--panel-2)' }}>
                <div style={{ maxHeight: '100%' }}><PageThumb design={d} page={d.pages[0]} width={d.width / d.height > 1.6 ? 240 : 140 * Math.min(1.6, d.width / d.height)} time={999999} /></div>
              </div>
              <div className="info"><b>{t.name}</b><small>{t.category} · {d.pages.length} page{d.pages.length > 1 ? 's' : ''} · {t.width}×{t.height}</small></div>
            </div>
          );
        })}
      </div>
    </>
  );
}

function AccountDialog({ onClose }: { onClose: () => void }) {
  const user = useApp((s) => s.user)!;
  const [name, setName] = useState(user.name);
  const [color, setColor] = useState(user.color);
  const [cur, setCur] = useState('');
  const [pw, setPw] = useState('');
  const save = async () => {
    try {
      const { user: u } = await Auth.update({ name, color, ...(pw ? { currentPassword: cur, newPassword: pw } : {}) });
      useApp.getState().setUser(u);
      toast('Account updated');
      onClose();
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };
  return (
    <Modal title="Account settings" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" onClick={save}>Save</button></>}>
      <Field label="Name"><input className="input" value={name} onChange={(e) => setName(e.target.value)} /></Field>
      <Field label="Colour"><input type="color" value={color} onChange={(e) => setColor(e.target.value)} /></Field>
      <Field label="Email"><span className="muted">{user.email}</span></Field>
      <div className="hr" />
      <div className="label">Change password</div>
      <Field label="Current"><input className="input" type="password" value={cur} onChange={(e) => setCur(e.target.value)} /></Field>
      <Field label="New"><input className="input" type="password" value={pw} onChange={(e) => setPw(e.target.value)} placeholder="8+ characters" /></Field>
    </Modal>
  );
}

function CreateWithAI({ onClose, onCreate }: { onClose: () => void; onCreate: (prompt: string, presetId: string) => void }) {
  const [prompt, setPrompt] = useState('');
  const [preset, setPreset] = useState('pres169');
  const [busy, setBusy] = useState(false);
  const go = async () => {
    if (!prompt.trim() || busy) return;
    setBusy(true);
    await onCreate(prompt.trim(), preset);
    setBusy(false);
  };
  return (
    <Modal title="Create with AI" icon={<Sparkles size={18} />} onClose={onClose} footer={
      <>
        <button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn primary" disabled={!prompt.trim() || busy} onClick={go}>{busy ? <Spinner size={14} /> : <Sparkles size={14} />} Create</button>
      </>
    }>
      <div className="small muted" style={{ marginBottom: 10, lineHeight: 1.45 }}>
        Describe what you need. Claude writes the content and builds the slides with layouts, photos, a theme and animations, then you can keep editing (by hand or by asking). Uses your connected Claude account.
      </div>
      <textarea className="input" rows={4} autoFocus style={{ width: '100%' }} value={prompt} onChange={(e) => setPrompt(e.target.value)}
        placeholder="e.g. A 7-slide pitch deck for a coffee subscription startup, friendly tone, warm colours"
        onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) go(); }} />
      <Field label="Format">
        <select className="select" value={preset} onChange={(e) => setPreset(e.target.value)}>
          {DESIGN_PRESETS.slice(0, 12).map((p) => <option key={p.id} value={p.id}>{p.label} ({p.width}×{p.height})</option>)}
        </select>
      </Field>
    </Modal>
  );
}
