import { useEffect, useMemo, useState } from 'react';
import {
  Eye, Pencil, MessageSquare, Copy as CopyIcon, Presentation, Code2, Trash2, RefreshCw, Lock, Link2, UserPlus, Check,
  Download, FileImage, FileText, Film, FileJson, History, RotateCcw, Save, Send, CheckCircle2, X,
} from 'lucide-react';
import { Designs, type ApiError } from '../api';
import type { Comment, Design, Page, ShareLink, User } from '../lib/types';
import { Modal, Seg, Toggle, Field, Spinner, toast, Avatar } from '../ui/ui';
import { useEditor } from '../store/editor';
import { useApp } from '../store/app';
import { exportImages, exportPdf, exportVideo, exportJson, videoTimeline } from '../lib/export';
import { PageThumb } from '../render/PageView';
import { timeAgo, formatTime } from '../lib/util';
import { normalizeDesign } from '../lib/defaults';
import { SHORTCUTS } from './actions';
import { useCommentsTick, saveNow } from './sync';

// ─────────── share ───────────
const LINK_TYPES: { role: ShareLink['role']; label: string; desc: string; icon: React.ReactNode }[] = [
  { role: 'view', label: 'View link', desc: 'Anyone with the link can view and play animations', icon: <Eye size={18} /> },
  { role: 'edit', label: 'Edit link', desc: 'Anyone with the link can edit (no account needed)', icon: <Pencil size={18} /> },
  { role: 'comment', label: 'Comment link', desc: 'People can view and leave comments', icon: <MessageSquare size={18} /> },
  { role: 'present', label: 'Present link', desc: 'Opens straight into full-screen presentation', icon: <Presentation size={18} /> },
  { role: 'template', label: 'Template link', desc: 'People get their own editable copy', icon: <CopyIcon size={18} /> },
  { role: 'embed', label: 'Embed', desc: 'Put the design on any website with an iframe', icon: <Code2 size={18} /> },
];

export function linkUrl(l: ShareLink) {
  return l.role === 'embed' ? `${location.origin}/embed/${l.token}` : `${location.origin}/s/${l.token}`;
}

export function ShareDialog({ onClose }: { onClose: () => void }) {
  const designId = useEditor((s) => s.designId)!;
  const role = useEditor((s) => s.role);
  const user = useApp((s) => s.user);
  const [links, setLinks] = useState<ShareLink[] | null>(null);
  const [people, setPeople] = useState<{ owner: User; collaborators: (User & { role: string })[] } | null>(null);
  const [email, setEmail] = useState('');
  const [inviteRole, setInviteRole] = useState('edit');
  const [newRole, setNewRole] = useState<ShareLink['role']>('view');
  const [password, setPassword] = useState('');
  const [expiry, setExpiry] = useState('');
  const [allowDownload, setAllowDownload] = useState(true);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const refresh = () => {
    Designs.links(designId).then((r) => setLinks(r.links)).catch(() => setLinks([]));
    Designs.collaborators(designId).then(setPeople).catch(() => undefined);
  };
  useEffect(refresh, [designId]);
  const create = async () => {
    setBusy(true);
    try {
      await saveNow();
      const { link } = await Designs.createLink(designId, { role: newRole, password: password || undefined, expiresAt: expiry ? new Date(expiry).getTime() : null, allowDownload });
      setPassword('');
      refresh();
      copy(link);
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };
  const copy = (l: ShareLink) => {
    const text = l.role === 'embed' ? `<iframe src="${linkUrl(l)}" width="960" height="540" style="border:0;border-radius:12px" allow="fullscreen" allowfullscreen></iframe>` : linkUrl(l);
    navigator.clipboard?.writeText(text).then(() => toast(l.role === 'embed' ? 'Embed code copied' : 'Link copied')).catch(() => window.prompt('Copy this', text));
    setCopied(l.id);
    setTimeout(() => setCopied(null), 1500);
  };
  const invite = async () => {
    try {
      await Designs.addCollaborator(designId, email, inviteRole);
      setEmail('');
      refresh();
      toast('Collaborator added');
    } catch (e) {
      toast((e as ApiError).message, 'error');
    }
  };
  if (!user) {
    return (
      <Modal title="Share" onClose={onClose}>
        <div className="empty">Log in or create a free account to create share links.</div>
      </Modal>
    );
  }
  return (
    <Modal title="Share" onClose={onClose} size="wide" icon={<Link2 size={20} />}>
      <div className="grid2" style={{ gap: 20, alignItems: 'start' }}>
        <div>
          <div className="label">Create a link</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 10 }}>
            {LINK_TYPES.filter((t) => t.role !== 'edit' || role === 'owner').map((t) => (
              <label key={t.role} className="link-row" style={{ cursor: 'pointer', marginBottom: 0, borderColor: newRole === t.role ? 'var(--accent)' : undefined, background: newRole === t.role ? 'var(--accent-soft)' : undefined }}>
                <div className="li">{t.icon}</div>
                <div><b>{t.label}</b><div className="small muted">{t.desc}</div></div>
                <input type="radio" checked={newRole === t.role} onChange={() => setNewRole(t.role)} />
              </label>
            ))}
          </div>
          <Field label={<span className="row"><Lock size={13} /> Password</span>}><input className="input" type="password" placeholder="Optional" value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
          <Field label="Expires"><input className="input" type="date" value={expiry} onChange={(e) => setExpiry(e.target.value)} /></Field>
          <Field label="Downloads"><Toggle on={allowDownload} onChange={setAllowDownload} /> <span className="small muted">Allow download & copying</span></Field>
          <button className="btn primary block" onClick={create} disabled={busy}>{busy ? <Spinner size={14} /> : <Link2 size={15} />} Create & copy link</button>
        </div>
        <div>
          <div className="label">Active links</div>
          {!links && <Spinner />}
          {links?.length === 0 && <div className="small muted" style={{ marginBottom: 12 }}>No links yet. Links can be turned off at any time.</div>}
          {links?.map((l) => {
            const t = LINK_TYPES.find((x) => x.role === l.role)!;
            return (
              <div key={l.id} className="link-row">
                <div className="li">{t.icon}</div>
                <div style={{ minWidth: 0 }}>
                  <b>{t.label}</b>
                  <div className="small muted" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{linkUrl(l)}</div>
                  <div className="row small muted" style={{ gap: 8 }}>
                    <span>{l.views} views</span>
                    {l.hasPassword && <span className="chip"><Lock size={10} /> password</span>}
                    {l.expiresAt && <span className="chip">expires {new Date(l.expiresAt).toLocaleDateString()}</span>}
                    {!l.allowDownload && <span className="chip">no download</span>}
                  </div>
                </div>
                <div className="row" style={{ gap: 0 }}>
                  <button className="ibtn" title="Copy" onClick={() => copy(l)}>{copied === l.id ? <Check size={15} /> : <CopyIcon size={15} />}</button>
                  <button className="ibtn" title="Open" onClick={() => window.open(linkUrl(l), '_blank')}><Eye size={15} /></button>
                  <button className="ibtn" title="New URL (old one stops working)" onClick={() => Designs.updateLink(designId, l.id, { regenerate: true }).then(refresh)}><RefreshCw size={15} /></button>
                  <button className="ibtn" title="Turn off link" onClick={() => Designs.deleteLink(designId, l.id).then(refresh)}><Trash2 size={15} /></button>
                </div>
              </div>
            );
          })}
          <div className="label" style={{ marginTop: 16 }}>People</div>
          <div className="row" style={{ marginBottom: 8 }}>
            <input className="input" placeholder="Email of a Presentationer user" value={email} onChange={(e) => setEmail(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && invite()} />
            <select className="select" style={{ width: 110 }} value={inviteRole} onChange={(e) => setInviteRole(e.target.value)}>
              <option value="edit">Can edit</option><option value="comment">Can comment</option><option value="view">Can view</option>
            </select>
            <button className="btn primary" onClick={invite} disabled={!email}><UserPlus size={15} /></button>
          </div>
          {people && (
            <>
              <div className="row" style={{ padding: '6px 0' }}><Avatar name={people.owner.name} color={people.owner.color} /><span>{people.owner.name} <span className="muted small">{people.owner.email}</span></span><div className="spacer" /><span className="chip accent">Owner</span></div>
              {people.collaborators.map((c) => (
                <div key={c.id} className="row" style={{ padding: '6px 0' }}>
                  <Avatar name={c.name} color={c.color} /><span>{c.name} <span className="muted small">{c.email}</span></span><div className="spacer" />
                  <select className="select" style={{ width: 120 }} value={c.role} onChange={(e) => Designs.addCollaborator(designId, c.email, e.target.value).then(refresh)} disabled={role !== 'owner'}>
                    <option value="edit">Can edit</option><option value="comment">Can comment</option><option value="view">Can view</option>
                  </select>
                  {role === 'owner' && <button className="ibtn" onClick={() => Designs.removeCollaborator(designId, c.id).then(refresh)}><X size={15} /></button>}
                </div>
              ))}
            </>
          )}
        </div>
      </div>
    </Modal>
  );
}

// ─────────── export ───────────
export function ExportDialog({ onClose }: { onClose: () => void }) {
  const design = useEditor((s) => s.design);
  const title = useEditor((s) => s.title);
  const pageId = useEditor((s) => s.pageId);
  const [format, setFormat] = useState<'png' | 'jpg' | 'pdf' | 'mp4' | 'json' | 'webp'>('png');
  const [range, setRange] = useState<'all' | 'current'>('all');
  const [scale, setScale] = useState(1);
  const [fps, setFps] = useState(30);
  const [transparent, setTransparent] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [label, setLabel] = useState('');
  const [cancel] = useState({ cancelled: false });
  const pages: Page[] = range === 'current' ? design.pages.filter((p) => p.id === pageId) : design.pages.filter((p) => !p.hidden);
  const videoLen = useMemo(() => videoTimeline(pages).total, [pages]);
  const maxScale = Math.min(4, 8192 / Math.max(design.width, design.height));
  const go = async () => {
    setProgress(0);
    cancel.cancelled = false;
    try {
      if (format === 'png' || format === 'jpg' || format === 'webp') await exportImages(design, pages, title, format, scale, transparent, setProgress);
      if (format === 'pdf') await exportPdf(design, pages, title, scale, setProgress);
      if (format === 'mp4') await exportVideo(design, pages, title, { fps, scale, signal: cancel, onProgress: (p, l) => { setProgress(p); setLabel(l); } });
      if (format === 'json') exportJson(design, title);
      toast('Download ready');
      onClose();
    } catch (e) {
      toast((e as Error).message || 'Export failed', 'error', 5000);
      setProgress(null);
    }
  };
  const formats = [
    { v: 'png', label: 'PNG', desc: 'Best quality image', icon: <FileImage size={18} /> },
    { v: 'jpg', label: 'JPG', desc: 'Small image file', icon: <FileImage size={18} /> },
    { v: 'pdf', label: 'PDF', desc: 'Documents & printing, keeps links', icon: <FileText size={18} /> },
    { v: 'mp4', label: 'MP4 video', desc: 'All animations & transitions', icon: <Film size={18} /> },
    { v: 'webp', label: 'WebP', desc: 'Modern web image', icon: <FileImage size={18} /> },
    { v: 'json', label: 'Project file', desc: 'Backup / move between accounts', icon: <FileJson size={18} /> },
  ] as const;
  return (
    <Modal title="Download" onClose={() => { cancel.cancelled = true; onClose(); }} icon={<Download size={20} />}
      footer={progress === null ? <><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" onClick={go}><Download size={15} /> Download</button></> : (
        <div style={{ flex: 1 }}>
          <div className="row" style={{ marginBottom: 6 }}><Spinner size={14} /><span>{label || 'Preparing…'}</span><div className="spacer" /><b>{Math.round(progress * 100)}%</b>{format === 'mp4' && <button className="btn sm" onClick={() => { cancel.cancelled = true; }}>Stop</button>}</div>
          <div style={{ height: 6, background: 'var(--panel-3)', borderRadius: 4 }}><div style={{ width: `${progress * 100}%`, height: '100%', background: 'var(--accent)', borderRadius: 4, transition: 'width .2s' }} /></div>
        </div>
      )}>
      <div className="grid3" style={{ marginBottom: 14 }}>
        {formats.map((f) => (
          <button key={f.v} className={`anim-tile ${format === f.v ? 'on' : ''}`} style={{ padding: 10, borderColor: format === f.v ? 'var(--accent)' : undefined, background: format === f.v ? 'var(--accent-soft)' : undefined }} onClick={() => setFormat(f.v)}>
            {f.icon}<b style={{ fontSize: 12.5, color: 'var(--text)' }}>{f.label}</b><span className="small muted" style={{ textAlign: 'center' }}>{f.desc}</span>
          </button>
        ))}
      </div>
      {format !== 'json' && (
        <>
          <Field label="Pages"><Seg value={range} onChange={setRange} options={[{ value: 'all', label: `All pages (${design.pages.filter((p) => !p.hidden).length})` }, { value: 'current', label: 'Current page' }]} /></Field>
          <Field label="Size">
            <input type="range" min={0.25} max={maxScale} step={0.25} value={scale} onChange={(e) => setScale(Number(e.target.value))} style={{ flex: 1, accentColor: 'var(--accent)' }} />
            <span className="small" style={{ width: 120 }}>{scale}× · {Math.round(design.width * scale)}×{Math.round(design.height * scale)}</span>
          </Field>
          {format === 'png' && <Field label="Transparent"><Toggle on={transparent} onChange={setTransparent} /> <span className="small muted">No page background</span></Field>}
          {format === 'mp4' && (
            <>
              <Field label="Frame rate"><Seg value={String(fps)} onChange={(v) => setFps(Number(v))} options={[{ value: '24', label: '24' }, { value: '30', label: '30' }, { value: '60', label: '60' }]} /></Field>
              <div className="small muted">Length {formatTime(videoLen)} — each page plays for its duration with its transitions. Rendering happens on your device; keep this tab open.</div>
            </>
          )}
          {(format === 'png' || format === 'jpg' || format === 'webp') && pages.length > 1 && <div className="small muted">Multiple pages download as a .zip.</div>}
        </>
      )}
    </Modal>
  );
}

// ─────────── version history ───────────
export function HistoryDialog({ onClose }: { onClose: () => void }) {
  const designId = useEditor((s) => s.designId)!;
  const [list, setList] = useState<{ id: string; label: string | null; createdAt: number; authorName: string | null }[] | null>(null);
  const [preview, setPreview] = useState<{ id: string; design: Design } | null>(null);
  const [label, setLabel] = useState('');
  const refresh = () => Designs.versions(designId).then((r) => setList(r.versions)).catch(() => setList([]));
  useEffect(() => { refresh(); }, [designId]);
  const open = async (id: string) => {
    const r = await Designs.version(designId, id);
    setPreview({ id, design: normalizeDesign(r.content) });
  };
  const restore = async (id: string) => {
    await saveNow();
    const r = await Designs.restoreVersion(designId, id);
    const d = normalizeDesign(r.content);
    const st = useEditor.getState();
    st.replaceDesign(d, { history: true });
    useEditor.setState({ base: d, version: r.version, dirty: false, saveState: 'saved' });
    toast('Version restored (you can undo)');
    onClose();
  };
  return (
    <Modal title="Version history" onClose={onClose} size="wide" icon={<History size={20} />}>
      <div className="row" style={{ marginBottom: 12 }}>
        <input className="input" placeholder="Name this version (e.g. “Sent to client”)" value={label} onChange={(e) => setLabel(e.target.value)} />
        <button className="btn primary" onClick={async () => { await saveNow(); await Designs.saveVersion(designId, label || 'Saved version'); setLabel(''); refresh(); toast('Version saved'); }}><Save size={15} /> Save version</button>
      </div>
      <div className="grid2" style={{ gap: 16, alignItems: 'start' }}>
        <div style={{ maxHeight: 420, overflow: 'auto' }}>
          {!list && <Spinner />}
          {list?.length === 0 && <div className="small muted">Versions are saved automatically every 10 minutes while you edit.</div>}
          {list?.map((v) => (
            <div key={v.id} className={`anim-item ${preview?.id === v.id ? 'on' : ''}`} onClick={() => open(v.id)}>
              <History size={14} className="muted" />
              <span className="name"><b>{v.label ?? 'Autosave'}</b> <span className="muted small">· {timeAgo(v.createdAt)}{v.authorName ? ` · ${v.authorName}` : ''}</span></span>
              <button className="ibtn sm" title="Delete" onClick={(e) => { e.stopPropagation(); Designs.deleteVersion(designId, v.id).then(refresh); }}><Trash2 size={13} /></button>
            </div>
          ))}
        </div>
        <div>
          {preview ? (
            <>
              <div style={{ borderRadius: 8, overflow: 'hidden', border: '1px solid var(--border)' }}>
                <PageThumb design={preview.design} page={preview.design.pages[0]} width={380} time={999999} />
              </div>
              <div className="small muted" style={{ margin: '6px 0 10px' }}>{preview.design.pages.length} pages · {preview.design.width}×{preview.design.height}</div>
              <button className="btn primary" onClick={() => restore(preview.id)}><RotateCcw size={15} /> Restore this version</button>
            </>
          ) : <div className="empty">Select a version to preview it.</div>}
        </div>
      </div>
    </Modal>
  );
}

export function ShortcutsDialog({ onClose }: { onClose: () => void }) {
  return (
    <Modal title="Keyboard shortcuts" onClose={onClose}>
      {SHORTCUTS.map(([k, d]) => (
        <div key={k} className="row" style={{ padding: '6px 0', borderBottom: '1px solid var(--border)' }}>
          <span style={{ flex: 1 }}>{d}</span><span className="kbd">{k}</span>
        </div>
      ))}
    </Modal>
  );
}

// ─────────── comments ───────────
export function CommentsPanel({ onClose }: { onClose: () => void }) {
  const designId = useEditor((s) => s.designId);
  const pageId = useEditor((s) => s.pageId);
  const pages = useEditor((s) => s.design.pages);
  const selection = useEditor((s) => s.selection);
  const user = useApp((s) => s.user);
  const tick = useCommentsTick((s) => s.n);
  const [list, setList] = useState<Comment[]>([]);
  const [body, setBody] = useState('');
  const [guest, setGuest] = useState(() => localStorage.getItem('pt-guest-name') || '');
  const [showResolved, setShowResolved] = useState(false);
  const [reply, setReply] = useState<Record<string, string>>({});
  const refresh = () => { if (designId) Designs.comments(designId).then((r) => setList(r.comments)).catch(() => undefined); };
  useEffect(() => { refresh(); }, [designId, tick]);
  if (!designId) return null;
  const post = async (text: string, parentId?: string) => {
    if (!text.trim()) return;
    if (!user && guest) localStorage.setItem('pt-guest-name', guest);
    await Designs.addComment(designId, { body: text, pageId: parentId ? undefined : pageId, elementId: parentId ? undefined : selection[0], parentId, guestName: guest || undefined });
    refresh();
  };
  const roots = list.filter((c) => !c.parentId && (showResolved || !c.resolved));
  return (
    <aside className="inspector" style={{ width: 320 }}>
      <div className="inspector-tabs" style={{ alignItems: 'center', paddingBottom: 8 }}>
        <b style={{ flex: 1, paddingLeft: 4 }}><MessageSquare size={14} /> Comments</b>
        <label className="row small">Resolved <Toggle on={showResolved} onChange={setShowResolved} /></label>
        <button className="ibtn sm" onClick={onClose}><X size={15} /></button>
      </div>
      <div className="inspector-body">
        <div style={{ margin: '10px 0' }}>
          {!user && <input className="input" placeholder="Your name" value={guest} onChange={(e) => setGuest(e.target.value)} style={{ marginBottom: 6 }} onKeyDown={(e) => e.stopPropagation()} />}
          <textarea className="input" rows={3} placeholder={selection.length ? 'Comment on the selected element…' : 'Comment on this page…'} value={body} onChange={(e) => setBody(e.target.value)} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { post(body); setBody(''); } }} />
          <button className="btn primary sm" style={{ marginTop: 6 }} onClick={() => { post(body); setBody(''); }}><Send size={13} /> Post</button>
        </div>
        {roots.length === 0 && <div className="empty">No comments yet.</div>}
        {roots.map((c) => {
          const pIdx = pages.findIndex((p) => p.id === c.pageId);
          return (
            <div key={c.id} className={`comment ${c.resolved ? 'resolved' : ''}`}>
              <div className="row" style={{ marginBottom: 6 }}>
                <Avatar name={c.authorName} color={c.authorColor} size={24} />
                <b>{c.authorName}</b><span className="small muted">{timeAgo(c.createdAt)}</span>
                <div className="spacer" />
                <button className="ibtn sm" title={c.resolved ? 'Reopen' : 'Resolve'} onClick={() => Designs.resolveComment(designId, c.id, !c.resolved).then(refresh)}><CheckCircle2 size={14} color={c.resolved ? 'var(--success)' : undefined} /></button>
                <button className="ibtn sm" title="Delete" onClick={() => Designs.deleteComment(designId, c.id).then(refresh).catch((e) => toast(e.message, 'error'))}><Trash2 size={13} /></button>
              </div>
              <div style={{ whiteSpace: 'pre-wrap', lineHeight: 1.45 }}>{c.body}</div>
              {pIdx >= 0 && <button className="chip" style={{ border: 0, cursor: 'pointer', marginTop: 6 }} onClick={() => { useEditor.getState().setPage(c.pageId!); if (c.elementId) useEditor.getState().select([c.elementId]); }}>Page {pIdx + 1}{c.elementId ? ' · element' : ''}</button>}
              {list.filter((r) => r.parentId === c.id).map((r) => (
                <div key={r.id} style={{ marginTop: 8, paddingLeft: 10, borderLeft: '2px solid var(--border)' }}>
                  <div className="small"><b>{r.authorName}</b> <span className="muted">{timeAgo(r.createdAt)}</span></div>
                  <div style={{ whiteSpace: 'pre-wrap' }}>{r.body}</div>
                </div>
              ))}
              <div className="row" style={{ marginTop: 8 }}>
                <input className="input" style={{ height: 28 }} placeholder="Reply…" value={reply[c.id] ?? ''} onChange={(e) => setReply({ ...reply, [c.id]: e.target.value })} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') { post(reply[c.id] ?? '', c.id); setReply({ ...reply, [c.id]: '' }); } }} />
              </div>
            </div>
          );
        })}
      </div>
    </aside>
  );
}
