// Claude AI features: settings (connect your own API key), magic write, rewrite / translate,
// spelling & grammar check, plus free on-device image upscaling.
import { useEffect, useState } from 'react';
import { create } from 'zustand';
import { Sparkles, Wand2, Check, KeyRound, Languages, SpellCheck, Loader2, ExternalLink, Maximize2, Unplug } from 'lucide-react';
import { AI, Uploads, type AIStatus } from '../api';
import { Modal, Seg, Field, toast, MenuButton, Spinner } from '../ui/ui';
import { useEditor } from '../store/editor';
import { useApp } from '../store/app';
import type { DesignElement, ImageElement, Page } from '../lib/types';
import { walkElements } from '../lib/animation/engine';
import { textToHtml } from '../lib/util';
import { applyLayout, BUILTIN_LAYOUTS, layoutCtx } from '../lib/layouts';
import { newPage } from '../lib/defaults';
import { upscaleImage, MAX_UPSCALE_SIDE } from '../lib/upscale';
import { insertAsset } from './insert';

// ─────────── shared state ───────────
interface AIUI {
  status: AIStatus | null;
  settingsOpen: boolean;
  proofread: 'page' | 'all' | null;
  load: () => Promise<AIStatus | null>;
}
export const useAI = create<AIUI>()((set) => ({
  status: null,
  settingsOpen: false,
  proofread: null,
  load: async () => {
    try {
      const s = await AI.status();
      set({ status: s });
      return s;
    } catch {
      return null;
    }
  },
}));

/** Runs an AI action, or opens the connect dialog when no key is linked yet. */
async function needAI(): Promise<boolean> {
  if (!useApp.getState().user) {
    toast('Log in to use AI features', 'error');
    return false;
  }
  const s = useAI.getState().status ?? (await useAI.getState().load());
  if (!s?.connected) {
    useAI.setState({ settingsOpen: true });
    return false;
  }
  return true;
}

function afterCall(cached: boolean, what: string) {
  toast(cached ? `${what} (cached — no credits used)` : what);
  useAI.getState().load();
}

// ─────────── text helpers ───────────
export function htmlToPlain(html: string) {
  const withBreaks = html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(div|p|li|h\d)>/gi, '\n')
    .replace(/<[^>]+>/g, '');
  const t = document.createElement('textarea');
  t.innerHTML = withBreaks;
  return t.value.replace(/\n+$/, '');
}

function elementText(e: DesignElement): string | null {
  if (e.type === 'text') return htmlToPlain(e.html);
  if (e.type === 'shape' && e.text?.html) return htmlToPlain(e.text.html);
  return null;
}

function setElementText(e: DesignElement, text: string) {
  if (e.type === 'text') e.html = textToHtml(text);
  if (e.type === 'shape' && e.text) e.text.html = textToHtml(text);
}

function pageTexts(page: Page) {
  const out: { id: string; text: string }[] = [];
  walkElements(page.elements, (e) => {
    const t = elementText(e);
    if (t && t.trim()) out.push({ id: e.id, text: t });
  });
  return out;
}

function updateTextById(id: string, text: string) {
  useEditor.getState().commit((d) => {
    for (const p of d.pages) {
      walkElements(p.elements as DesignElement[], (e) => {
        if (e.id === id) setElementText(e, text);
      });
    }
  });
}

// ─────────── settings dialog ───────────
export function AISettingsDialog() {
  const open = useAI((s) => s.settingsOpen);
  const status = useAI((s) => s.status);
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { if (open) useAI.getState().load(); }, [open]);
  if (!open) return null;
  const close = () => useAI.setState({ settingsOpen: false });
  const connect = async () => {
    setBusy(true);
    setError('');
    try {
      const s = await AI.connect(key.trim());
      useAI.setState({ status: s });
      setKey('');
      toast('Claude connected');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const update = async (patch: { tier?: string; monthlyCapUsd?: number }) => {
    try { useAI.setState({ status: await AI.settings(patch) }); } catch (e) { toast((e as Error).message, 'error'); }
  };
  const tierInfo = status?.tiers[status.tier];
  return (
    <Modal title="Claude AI" onClose={close} icon={<Sparkles size={20} />}>
      {!status ? <Spinner /> : !status.connected ? (
        <div>
          <p style={{ marginTop: 0, lineHeight: 1.5 }}>
            Connect your Claude account with an <b>Anthropic API key</b> to use the AI assistant, Magic write, Rewrite, Translate and Spelling &amp; grammar fixes.
            You pay Anthropic directly for what you use. With the default Economy model a typical request costs a tiny fraction of a cent.
          </p>
          <ol style={{ paddingLeft: 18, lineHeight: 1.6, marginTop: 0 }}>
            <li>Open <a href="https://platform.claude.com/settings/keys" target="_blank" rel="noreferrer">platform.claude.com → API keys <ExternalLink size={12} /></a> and create a key.</li>
            <li>Add credit in <a href="https://platform.claude.com/settings/billing" target="_blank" rel="noreferrer">Settings → Billing <ExternalLink size={12} /></a> (in the same organization as the key). Without credit, requests are refused.</li>
            <li>Paste it here. It is stored encrypted and only used for your requests.</li>
          </ol>
          <div className="small muted" style={{ marginBottom: 10 }}>A Claude.ai chat subscription (Pro / Max) can't be used by other apps — API keys are billed separately, pay-as-you-go.</div>
          {error && <div className="error-box" style={{ marginBottom: 8 }}>{error}</div>}
          <div className="row">
            <input className="input" type="password" placeholder="sk-ant-…" value={key} onChange={(e) => setKey(e.target.value)} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') connect(); }} autoFocus />
            <button className="btn primary" onClick={connect} disabled={busy || !key.trim()}>{busy ? <Loader2 size={15} className="spin" /> : <KeyRound size={15} />} Connect</button>
          </div>
        </div>
      ) : (
        <div>
          <div className="row" style={{ marginBottom: 14 }}>
            <span className="chip accent"><Check size={12} /> Connected</span>
            <span className="small muted">{status.keyHint}</span>
            <div className="spacer" />
            <button className="btn sm" onClick={async () => useAI.setState({ status: await AI.disconnect() })}><Unplug size={13} /> Disconnect</button>
          </div>
          <div className="label">Model</div>
          <Seg block value={status.tier} onChange={(tier) => update({ tier })} options={[
            { value: 'economy', label: 'Economy' }, { value: 'balanced', label: 'Balanced' }, { value: 'best', label: 'Best' },
          ]} />
          <div className="small muted" style={{ margin: '6px 0 14px' }}>
            {tierInfo?.label} — ${tierInfo?.input} / ${tierInfo?.output} per million input / output tokens.
            {status.tier === 'economy' ? ' Cheapest; ideal for spelling and short copy.' : ' Higher quality writing, costs more.'}
          </div>
          <Field label="Monthly budget">
            <input className="input" type="number" min={0} max={1000} step={0.5} defaultValue={status.monthlyCapUsd} style={{ width: 100 }} onBlur={(e) => update({ monthlyCapUsd: Number(e.target.value) })} onKeyDown={(e) => e.stopPropagation()} />
            <span className="small muted">USD — AI stops when reached</span>
          </Field>
          <div className="label" style={{ marginTop: 12 }}>This month</div>
          <div className="grid3" style={{ gap: 8 }}>
            <div className="comment"><b style={{ fontSize: 18 }}>{status.usage.requests}</b><div className="small muted">requests</div></div>
            <div className="comment"><b style={{ fontSize: 18 }}>{(status.usage.inputTokens + status.usage.outputTokens).toLocaleString()}</b><div className="small muted">tokens</div></div>
            <div className="comment"><b style={{ fontSize: 18 }}>${status.usage.costUsd.toFixed(4)}</b><div className="small muted">estimated cost</div></div>
          </div>
          <div className="small muted" style={{ marginTop: 10, lineHeight: 1.5 }}>
            Saving credits: only plain text is sent, a whole page is proofread in a single request, repeated identical requests are free (cached for 24 h), and the Economy model runs without extended thinking. Image upscaling runs on your device and never uses credits.
          </div>
        </div>
      )}
    </Modal>
  );
}

// ─────────── proofreading ───────────
export function ProofreadDialog() {
  const scope = useAI((s) => s.proofread);
  const [state, setState] = useState<{ loading: boolean; fixes: { id: string; before: string; text: string; on: boolean }[]; error?: string }>({ loading: true, fixes: [] });
  useEffect(() => {
    if (!scope) return;
    let alive = true;
    setState({ loading: true, fixes: [] });
    const st = useEditor.getState();
    const pages = scope === 'all' ? st.design.pages : [st.page()];
    const items = pages.flatMap(pageTexts);
    AI.proofread(items)
      .then((r) => {
        if (!alive) return;
        setState({ loading: false, fixes: r.fixes.map((f) => ({ ...f, on: true })) });
        useAI.getState().load();
      })
      .catch((e) => alive && setState({ loading: false, fixes: [], error: (e as Error).message }));
    return () => { alive = false; };
  }, [scope]);
  if (!scope) return null;
  const close = () => useAI.setState({ proofread: null });
  const apply = () => {
    const chosen = state.fixes.filter((f) => f.on);
    useEditor.getState().commit((d) => {
      for (const p of d.pages) {
        walkElements(p.elements as DesignElement[], (e) => {
          const f = chosen.find((x) => x.id === e.id);
          if (f) setElementText(e, f.text);
        });
      }
    });
    toast(`Applied ${chosen.length} correction${chosen.length === 1 ? '' : 's'} (undo with Ctrl+Z)`);
    close();
  };
  return (
    <Modal title={scope === 'all' ? 'Check spelling — all pages' : 'Check spelling — this page'} onClose={close} icon={<SpellCheck size={20} />} size="wide"
      footer={!state.loading && state.fixes.length > 0 ? <><button className="btn" onClick={close}>Cancel</button><button className="btn primary" onClick={apply}><Check size={15} /> Apply selected</button></> : undefined}>
      {state.loading && <div className="row"><Spinner /> Checking with Claude…</div>}
      {state.error && <div className="error-box">{state.error}</div>}
      {!state.loading && !state.error && state.fixes.length === 0 && <div className="empty"><Check size={34} /><div>No spelling or grammar mistakes found.</div></div>}
      {state.fixes.map((f, i) => (
        <label key={f.id} className="comment" style={{ display: 'grid', gridTemplateColumns: '24px 1fr 1fr', gap: 10, cursor: 'pointer' }}>
          <input type="checkbox" checked={f.on} onChange={() => setState((s) => ({ ...s, fixes: s.fixes.map((x, j) => (j === i ? { ...x, on: !x.on } : x)) }))} />
          <div style={{ whiteSpace: 'pre-wrap', textDecoration: 'line-through', opacity: 0.6 }}>{f.before}</div>
          <div style={{ whiteSpace: 'pre-wrap', fontWeight: 500 }}>{f.text}</div>
        </label>
      ))}
      {state.fixes.length > 0 && <div className="small muted">Inline formatting (e.g. a single bold word) is reset in corrected texts; element styles are kept.</div>}
    </Modal>
  );
}

// ─────────── text tools in the inspector ───────────
const LANGS = ['English', 'Spanish', 'French', 'German', 'Italian', 'Portuguese', 'Catalan', 'Dutch', 'Polish', 'Japanese', 'Chinese', 'Korean', 'Arabic', 'Hindi'];

export function AITextTools({ els }: { els: DesignElement[] }) {
  const [busy, setBusy] = useState(false);
  const targets = els.filter((e) => elementText(e)?.trim());
  if (!targets.length) return null;
  const run = async (label: string, fn: () => Promise<boolean>) => {
    if (busy || !(await needAI())) return;
    setBusy(true);
    try {
      const cached = await fn();
      afterCall(cached, label);
    } catch (e) {
      toast((e as Error).message, 'error', 5000);
    } finally {
      setBusy(false);
    }
  };
  const fix = () => run('Spelling checked', async () => {
    const r = await AI.proofread(targets.map((e) => ({ id: e.id, text: elementText(e)! })));
    r.fixes.forEach((f) => updateTextById(f.id, f.text));
    if (!r.fixes.length) toast('No mistakes found');
    return r.cached;
  });
  const rewrite = (mode: string, language?: string) => run(language ? `Translated to ${language}` : 'Rewritten', async () => {
    let cached = true;
    for (const e of targets) {
      const r = await AI.rewrite(elementText(e)!, mode, language);
      cached = cached && r.cached;
      updateTextById(e.id, r.text);
    }
    return cached;
  });
  return (
    <div className="row wrap" style={{ gap: 4, margin: '8px 0 2px' }}>
      <span className="small muted row" style={{ gap: 4, width: '100%' }}><Sparkles size={13} /> Claude AI {busy && <Loader2 size={13} className="spin" />}</span>
      <button className="btn sm" disabled={busy} onClick={fix} title="Fix spelling, grammar and punctuation"><SpellCheck size={13} /> Fix spelling</button>
      <MenuButton className="btn sm" items={[
        { label: 'Shorter', onClick: () => rewrite('shorter') },
        { label: 'Longer', onClick: () => rewrite('longer') },
        { label: 'More formal', onClick: () => rewrite('formal') },
        { label: 'More casual', onClick: () => rewrite('casual') },
        { label: 'More fun', onClick: () => rewrite('fun') },
        { label: 'Simpler', onClick: () => rewrite('simpler') },
        { label: 'More persuasive', onClick: () => rewrite('persuasive') },
        { label: 'Continue writing', onClick: () => rewrite('continue') },
      ]}><Wand2 size={13} /> Rewrite</MenuButton>
      <MenuButton className="btn sm" items={LANGS.map((l) => ({ label: l, onClick: () => rewrite('translate', l) }))}><Languages size={13} /> Translate</MenuButton>
    </div>
  );
}

// ─────────── magic write (left panel) ───────────
const KINDS = [
  { v: 'heading', label: 'Heading' }, { v: 'subheading', label: 'Subheading' }, { v: 'paragraph', label: 'Paragraph' },
  { v: 'bullets', label: 'Bullet points' }, { v: 'slide', label: 'Whole slide' }, { v: 'caption', label: 'Social caption' },
  { v: 'cta', label: 'Button text' }, { v: 'quote', label: 'Quote' },
];

export function MagicWrite() {
  const [prompt, setPrompt] = useState('');
  const [kind, setKind] = useState('heading');
  const [tone, setTone] = useState('friendly and professional');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ text?: string; title?: string; bullets?: string[] } | null>(null);
  const generate = async () => {
    if (!prompt.trim() || !(await needAI())) return;
    setBusy(true);
    try {
      const context = pageTexts(useEditor.getState().page()).map((t) => t.text).join('\n').slice(0, 1500);
      const r = await AI.write({ prompt, kind, tone, context });
      setResult(r);
      useAI.getState().load();
      if (r.cached) toast('From cache — no credits used');
    } catch (e) {
      toast((e as Error).message, 'error', 5000);
    } finally {
      setBusy(false);
    }
  };
  const insert = () => {
    if (!result) return;
    if (result.title) {
      // A whole slide: new page with the "Title & content" layout filled in.
      const st = useEditor.getState();
      const page = newPage({ background: st.page().background });
      const ctx = layoutCtx(st.design.width, st.design.height, page.background, useApp.getState().brand);
      const els = BUILTIN_LAYOUTS.find((l) => l.id === 'titleContent')!.build(ctx);
      setElementText(els[0], result.title);
      setElementText(els[2], (result.bullets ?? []).join('\n'));
      st.addPage(st.pageId, applyLayout(page, els));
      return;
    }
    const text = result.text ?? '';
    const sizes: Record<string, number> = { heading: 96, subheading: 56, cta: 48, quote: 60 };
    insertAsset({ kind: 'text', text, style: { fontSize: sizes[kind] ?? 36, fontWeight: kind === 'heading' ? 800 : 400, list: kind === 'bullets' ? 'bullet' : 'none' }, width: kind === 'heading' || kind === 'subheading' ? 1000 : 800 });
  };
  return (
    <div style={{ padding: 10, border: '1px solid var(--border)', borderRadius: 10, marginBottom: 12, background: 'var(--panel-2)' }}>
      <div className="row" style={{ fontWeight: 700, marginBottom: 6 }}><Sparkles size={15} color="var(--accent)" /> Magic write <span className="chip" style={{ marginLeft: 'auto' }}>Claude</span></div>
      <textarea className="input" rows={2} placeholder="e.g. Launch of our eco-friendly sneakers" value={prompt} onChange={(e) => setPrompt(e.target.value)} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) generate(); }} />
      <div className="grid2" style={{ margin: '6px 0' }}>
        <select className="select" value={kind} onChange={(e) => setKind(e.target.value)}>{KINDS.map((k) => <option key={k.v} value={k.v}>{k.label}</option>)}</select>
        <select className="select" value={tone} onChange={(e) => setTone(e.target.value)}>
          {['friendly and professional', 'bold and energetic', 'formal', 'playful', 'inspiring', 'minimal and elegant'].map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
      </div>
      <button className="btn primary block" onClick={generate} disabled={busy || !prompt.trim()}>{busy ? <Loader2 size={15} className="spin" /> : <Wand2 size={15} />} Write it</button>
      {result && (
        <div className="comment" style={{ marginTop: 8, marginBottom: 0 }}>
          {result.title ? (
            <><b>{result.title}</b><ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>{result.bullets?.map((b, i) => <li key={i}>{b}</li>)}</ul></>
          ) : <div style={{ whiteSpace: 'pre-wrap' }}>{result.text}</div>}
          <div className="row" style={{ marginTop: 8 }}>
            <button className="btn sm primary" onClick={insert}>{result.title ? 'Add as new slide' : 'Insert'}</button>
            <button className="btn sm" onClick={generate} disabled={busy}>Try again</button>
          </div>
        </div>
      )}
    </div>
  );
}

// ─────────── on-device upscaling ───────────
export function UpscaleTools({ el }: { el: ImageElement }) {
  const [progress, setProgress] = useState<number | null>(null);
  const longSide = Math.max(el.naturalWidth, el.naturalHeight);
  const go = async (factor: number) => {
    setProgress(0);
    try {
      const out = await upscaleImage(el.src, factor, setProgress);
      const st = useEditor.getState();
      const { upload } = await Uploads.upload(out.blob, `upscaled-${out.width}x${out.height}.${out.type}`, st.designId ?? undefined, { width: out.width, height: out.height });
      st.updateEl(el.id, (d) => {
        if (d.type !== 'image') return;
        d.src = upload.url;
        d.naturalWidth = out.width;
        d.naturalHeight = out.height;
      });
      toast(`Upscaled to ${out.width}×${out.height}`);
    } catch (e) {
      toast((e as Error).message || 'Upscaling failed', 'error', 5000);
    } finally {
      setProgress(null);
    }
  };
  return (
    <div style={{ marginTop: 10 }}>
      <div className="label">Upscale</div>
      <div className="row">
        <button className="btn sm" disabled={progress !== null || longSide * 1.05 >= MAX_UPSCALE_SIDE} onClick={() => go(2)}><Maximize2 size={13} /> 2×</button>
        <button className="btn sm" disabled={progress !== null || longSide * 1.05 >= MAX_UPSCALE_SIDE} onClick={() => go(4)}><Maximize2 size={13} /> 4×</button>
        {progress !== null && <span className="small muted row"><Loader2 size={13} className="spin" /> {Math.round(progress * 100)}%</span>}
      </div>
      <div className="small muted" style={{ marginTop: 4 }}>Currently {el.naturalWidth}×{el.naturalHeight}. Runs on your device — free, no AI credits (up to {MAX_UPSCALE_SIDE}px).</div>
    </div>
  );
}

/** Editor top-bar menu with every AI action. */
export function AIMenu() {
  const user = useApp((s) => s.user);
  if (!user) return null;
  return (
    <MenuButton className="btn" title="Claude AI tools" items={[
      { label: 'AI assistant: create or edit the design', icon: <Sparkles size={15} />, onClick: () => useEditor.setState({ leftTab: 'assistant' }) },
      { label: 'Magic write', icon: <Wand2 size={15} />, onClick: () => useEditor.setState({ leftTab: 'text' }) },
      { label: 'Check spelling — this page', icon: <SpellCheck size={15} />, onClick: async () => { if (await needAI()) useAI.setState({ proofread: 'page' }); } },
      { label: 'Check spelling — all pages', icon: <SpellCheck size={15} />, onClick: async () => { if (await needAI()) useAI.setState({ proofread: 'all' }); } },
      { sep: true },
      { label: 'AI settings & usage', icon: <KeyRound size={15} />, onClick: () => useAI.setState({ settingsOpen: true }) },
    ]}><Sparkles size={15} /> AI</MenuButton>
  );
}
