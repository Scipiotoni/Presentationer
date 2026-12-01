import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Play, Copy, Pencil, Download, MessageSquare, Lock, Maximize } from 'lucide-react';
import { Designs, Share, shareAuth, type ApiError } from '../api';
import { useApp } from '../store/app';
import { useEditor } from '../store/editor';
import { normalizeDesign } from '../lib/defaults';
import { ensureDesignFonts } from '../lib/fonts';
import type { Design, DesignSummary, ShareLink } from '../lib/types';
import { Editor } from '../editor/Editor';
import { Player, useBoxSize, type PlayerHandle } from '../render/Player';
import { PresentMode } from './Present';
import { Spinner, toast } from '../ui/ui';
import { ExportDialog, CommentsPanel } from '../editor/dialogs';

function Centered({ children }: { children: React.ReactNode }) {
  return <div className="center-fill" style={{ minHeight: '100vh', textAlign: 'center', padding: 20 }}><div>{children}</div></div>;
}

function ErrorView({ message, login }: { message: string; login?: boolean }) {
  return (
    <Centered>
      <div style={{ fontSize: 40, marginBottom: 10 }}>🔒</div>
      <h2 style={{ margin: '0 0 8px' }}>{message}</h2>
      <div className="row" style={{ justifyContent: 'center', marginTop: 16 }}>
        <Link to="/" className="btn">Go home</Link>
        {login && <Link to={`/login?next=${encodeURIComponent(location.pathname)}`} className="btn primary">Log in</Link>}
      </div>
    </Centered>
  );
}

/** /design/:id — opens a design for editing (owner / collaborator). */
export function EditorPage() {
  const { id } = useParams();
  const [error, setError] = useState<{ msg: string; login?: boolean } | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    shareAuth.token = null;
    shareAuth.password = null;
    setReady(false);
    Designs.get(id!)
      .then((r) => {
        const design = normalizeDesign(r.content);
        ensureDesignFonts(design);
        const readOnly = r.design.role === 'view' || r.design.role === 'comment';
        useEditor.getState().load({ designId: r.design.id, title: r.design.title, role: r.design.role, design, version: r.design.version, readOnly });
        useApp.getState().loadBrand();
        document.title = `${r.design.title} · Presentationer`;
        setReady(true);
      })
      .catch((e: ApiError) => setError({ msg: e.status === 404 ? 'Design not found' : e.status === 401 || e.status === 403 ? 'You need access to open this design' : e.message, login: !useApp.getState().user }));
  }, [id]);
  if (error) return <ErrorView message={error.msg} login={error.login} />;
  if (!ready) return <Centered><Spinner size={28} /></Centered>;
  return <Editor />;
}

function PasswordPrompt({ onSubmit, error }: { onSubmit: (pw: string) => void; error?: string }) {
  const [pw, setPw] = useState('');
  return (
    <Centered>
      <form className="auth-card" style={{ margin: '0 auto' }} onSubmit={(e) => { e.preventDefault(); onSubmit(pw); }}>
        <div style={{ fontSize: 34 }}><Lock size={34} /></div>
        <h2>This design is password protected</h2>
        {error && <div className="error-box">{error}</div>}
        <input className="input" style={{ height: 42 }} type="password" autoFocus placeholder="Password" value={pw} onChange={(e) => setPw(e.target.value)} />
        <button className="btn primary lg">Open</button>
      </form>
    </Centered>
  );
}

interface Shared {
  link: { role: ShareLink['role']; level: string; allowDownload: boolean; label: string | null };
  design: DesignSummary;
  content: Design;
}

/** /s/:token — resolves a share link to the right experience (view, edit, comment, present, template). */
export function SharePage({ embed = false }: { embed?: boolean }) {
  const { token } = useParams();
  const [data, setData] = useState<Shared | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [needsPw, setNeedsPw] = useState(false);
  const [pwError, setPwError] = useState('');
  const load = (pw?: string) => {
    Share.open(token!, pw)
      .then((r) => {
        shareAuth.token = token!;
        shareAuth.password = pw ?? null;
        const design = normalizeDesign(r.content);
        ensureDesignFonts(design);
        setData({ ...r, content: design });
        setNeedsPw(false);
        document.title = `${r.design.title} · Presentationer`;
      })
      .catch((e: ApiError) => {
        if (e.data?.needsPassword) {
          setNeedsPw(true);
          if (pw) setPwError('Wrong password');
        } else setError(e.message);
      });
  };
  useEffect(() => { load(); }, [token]);
  if (error) return <ErrorView message={error} />;
  if (needsPw) return <PasswordPrompt onSubmit={load} error={pwError} />;
  if (!data) return <Centered><Spinner size={28} /></Centered>;
  if (embed || data.link.role === 'embed') return <EmbedView design={data.content} title={data.design.title} />;
  if (data.link.role === 'edit') return <SharedEditor data={data} />;
  if (data.link.role === 'present') return <PresentMode design={data.content} title={data.design.title} onExit={() => location.reload()} />;
  return <Viewer design={data.content} summary={data.design} link={data.link} token={token!} />;
}

function SharedEditor({ data }: { data: Shared }) {
  const [ok, setOk] = useState(false);
  useEffect(() => {
    useEditor.getState().load({ designId: data.design.id, title: data.design.title, role: 'edit', design: data.content, version: data.design.version });
    useEditor.setState({ leftTab: 'templates' });
    setOk(true);
  }, [data]);
  return ok ? <Editor /> : null;
}

/** /view/:id — owner / collaborator viewer. */
export function ViewPage() {
  const { id } = useParams();
  const [d, setD] = useState<{ design: Design; summary: DesignSummary } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    shareAuth.token = null;
    Designs.get(id!).then((r) => {
      const design = normalizeDesign(r.content);
      ensureDesignFonts(design);
      setD({ design, summary: r.design });
    }).catch((e: ApiError) => setErr(e.message));
  }, [id]);
  if (err) return <ErrorView message={err} login />;
  if (!d) return <Centered><Spinner size={28} /></Centered>;
  return <Viewer design={d.design} summary={d.summary} link={{ role: 'view', level: 'view', allowDownload: true, label: null }} />;
}

function Viewer({ design, summary, link, token }: { design: Design; summary: DesignSummary; link: Shared['link']; token?: string }) {
  const user = useApp((s) => s.user);
  const nav = useNavigate();
  const player = useRef<PlayerHandle>(null);
  const [box, size] = useBoxSize<HTMLDivElement>();
  const [state, setState] = useState({ page: 0, step: 0, steps: 0 });
  const [present, setPresent] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [comments, setComments] = useState(false);
  const canComment = link.level === 'comment' || summary.role === 'owner' || summary.role === 'edit' || summary.role === 'comment';
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input, textarea')) return;
      if (e.key === 'ArrowRight' || e.key === ' ') { e.preventDefault(); player.current?.next(); }
      if (e.key === 'ArrowLeft') player.current?.prev();
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, []);
  const copy = async () => {
    if (!user) return nav(`/login?next=${encodeURIComponent(location.pathname)}`);
    try {
      const r = token ? await Share.copy(token, shareAuth.password ?? undefined) : await Designs.duplicate(summary.id);
      toast('Copied to your designs');
      nav(`/design/${r.design.id}`);
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };
  useEffect(() => {
    // Load the design into the editor store (read-only) so dialogs such as export & comments can use it.
    useEditor.getState().load({ designId: summary.id, title: summary.title, role: summary.role, design, version: summary.version, readOnly: true });
  }, [design, summary]);
  if (present) return <PresentMode design={design} title={summary.title} onExit={() => setPresent(false)} />;
  return (
    <div className="viewer" style={{ height: '100vh' }}>
      <div className="viewer-top">
        <Link to="/" className="logo-mark" style={{ textDecoration: 'none' }}>P</Link>
        <div style={{ minWidth: 0 }}>
          <b style={{ display: 'block', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{summary.title}</b>
          <span className="small muted">by {summary.ownerName ?? 'someone'}</span>
        </div>
        <div className="spacer" />
        {canComment && <button className="btn" onClick={() => setComments(!comments)}><MessageSquare size={15} /> Comments</button>}
        {link.allowDownload && <button className="btn" onClick={() => setExporting(true)}><Download size={15} /> Download</button>}
        {(link.role === 'template' || link.allowDownload) && <button className="btn" onClick={copy}><Copy size={15} /> {link.role === 'template' ? 'Use this template' : 'Make a copy'}</button>}
        {(summary.role === 'owner' || summary.role === 'edit') && <Link className="btn" to={`/design/${summary.id}`}><Pencil size={15} /> Edit</Link>}
        <button className="btn primary" onClick={() => setPresent(true)}><Play size={15} /> Present</button>
      </div>
      <div style={{ flex: 1, display: 'flex', minHeight: 0 }}>
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0 }}>
          <div ref={box} style={{ flex: 1, display: 'grid', placeItems: 'center', padding: 24, minHeight: 0 }} onClick={(e) => { if (!(e.target as HTMLElement).closest('[data-eid]')) player.current?.next(); }}>
            <div className="viewer-page">
              <Player ref={player} design={design} mode={design.settings.autoplay ? 'auto' : 'steps'} loop={design.settings.loop} fit={{ width: size.width - 48, height: size.height - 48 }} onChange={setState} autoAdvance={design.settings.autoplay} />
            </div>
          </div>
          <div className="row" style={{ justifyContent: 'center', padding: 12, gap: 10 }}>
            <button className="btn" onClick={() => player.current?.prev()}><ChevronLeft size={16} /></button>
            <span className="small" style={{ minWidth: 90, textAlign: 'center' }}>Page {state.page + 1} of {design.pages.length}{state.steps ? ` · ${state.step}/${state.steps}` : ''}</span>
            <button className="btn" onClick={() => player.current?.next()}><ChevronRight size={16} /></button>
            <button className="btn" title="Replay page" onClick={() => player.current?.restart()}>Replay</button>
            <button className="btn" title="Full screen" onClick={() => setPresent(true)}><Maximize size={15} /></button>
          </div>
        </div>
        {comments && <CommentsPanel onClose={() => setComments(false)} />}
      </div>
      {exporting && <ExportDialog onClose={() => setExporting(false)} />}
    </div>
  );
}

function EmbedView({ design, title }: { design: Design; title: string }) {
  const player = useRef<PlayerHandle>(null);
  const [box, size] = useBoxSize<HTMLDivElement>();
  const [state, setState] = useState({ page: 0, step: 0, steps: 0 });
  return (
    <div ref={box} style={{ position: 'fixed', inset: 0, background: '#111', display: 'grid', placeItems: 'center' }} onClick={(e) => { if (!(e.target as HTMLElement).closest('[data-eid], button')) player.current?.next(); }}>
      <Player ref={player} design={design} mode={design.settings.autoplay ? 'auto' : 'steps'} loop={design.settings.loop} fit={size} onChange={setState} autoAdvance={design.settings.autoplay} />
      <div className="present-ui show" style={{ opacity: 0.9 }}>
        <button className="ibtn" onClick={() => player.current?.prev()}><ChevronLeft size={16} /></button>
        <span>{state.page + 1} / {design.pages.length}</span>
        <button className="ibtn" onClick={() => player.current?.next()}><ChevronRight size={16} /></button>
        <a className="ibtn" href={location.href.replace('/embed/', '/s/')} target="_blank" rel="noreferrer" title={`Open “${title}”`}><Maximize size={15} /></a>
      </div>
    </div>
  );
}
