// UI for the on-device AI image tools (background removal and upscaling).
import { useEffect, useRef, useState } from 'react';
import { Eraser, Maximize2, Loader2, Undo2, Check, X, Zap } from 'lucide-react';
import { useEditor } from '../store/editor';
import type { ImageElement } from '../lib/types';
import { Uploads } from '../api';
import { Popover, Seg, toast } from '../ui/ui';
import { upscaleImage, MAX_UPSCALE_SIDE } from '../lib/upscale';
import { BG_MODELS, SR_MODELS, MAX_AI_UPSCALE_INPUT, aiDevice, isModelCached, removeBackground, aiUpscale, type ProgressInfo } from '../lib/imageAI';

const PREF = 'vela-bg-model';

function progressText(p: ProgressInfo | null) {
  if (!p) return '';
  if (p.stage === 'download') return p.mb && p.mb[1] ? `Downloading the AI model… ${Math.round(p.mb[0])} / ${Math.round(p.mb[1])} MB` : 'Downloading the AI model…';
  if (p.stage === 'load') return 'Starting the AI model…';
  return p.progress > 0 && p.progress < 1 ? `Working… ${Math.round(p.progress * 100)}%` : 'Working…';
}

async function replaceImage(el: ImageElement, blob: Blob, w: number, h: number, ext: string, what: string) {
  const st = useEditor.getState();
  const { upload } = await Uploads.upload(blob, `${what}-${w}x${h}.${ext}`, st.designId ?? undefined, { width: w, height: h });
  st.updateEl(el.id, (d) => {
    if (d.type !== 'image') return;
    if (!d.originalSrc) { d.originalSrc = d.src; d.originalSize = [d.naturalWidth, d.naturalHeight]; }
    d.src = upload.url;
    d.naturalWidth = w;
    d.naturalHeight = h;
  });
}

/** Runs one AI job with progress and cancel. */
function useJob() {
  const [p, setP] = useState<ProgressInfo | null>(null);
  const ctrl = useRef<AbortController | null>(null);
  useEffect(() => () => ctrl.current?.abort(), []);
  const run = async (fn: (onP: (x: ProgressInfo) => void, signal: AbortSignal) => Promise<void>) => {
    ctrl.current = new AbortController();
    setP({ stage: 'run', progress: 0 });
    try {
      await fn(setP, ctrl.current.signal);
    } catch (e) {
      const msg = (e as Error).message;
      if (msg !== 'Cancelled' && (e as Error).name !== 'AbortError') toast(msg || 'Something went wrong', 'error', 6000);
    } finally {
      setP(null);
      ctrl.current = null;
    }
  };
  return { p, busy: p !== null, run, cancel: () => ctrl.current?.abort() };
}

function Progress({ p, onCancel }: { p: ProgressInfo | null; onCancel: () => void }) {
  if (!p) return null;
  const pct = p.stage === 'download' ? p.progress : p.stage === 'run' ? p.progress : 0;
  return (
    <div className="ai-progress">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <span className="small row"><Loader2 size={13} className="spin" /> {progressText(p)}</span>
        <button className="ibtn sm" title="Cancel" onClick={onCancel}><X size={13} /></button>
      </div>
      <div className="ai-bar"><div style={{ width: `${Math.round(pct * 100)}%` }} /></div>
    </div>
  );
}

export function BgRemovePanel({ el }: { el: ImageElement }) {
  const [modelId, setModelId] = useState(() => { try { return localStorage.getItem(PREF) || 'silueta'; } catch { return 'silueta'; } });
  const [cached, setCached] = useState<Record<string, boolean>>({});
  const job = useJob();
  const model = BG_MODELS.find((m) => m.id === modelId) ?? BG_MODELS[0];
  useEffect(() => {
    Promise.all(BG_MODELS.map(async (m) => [m.id, await isModelCached(m.url)] as const)).then((r) => setCached(Object.fromEntries(r)));
  }, [job.busy]);
  const choose = (id: string) => { setModelId(id); try { localStorage.setItem(PREF, id); } catch { /* blocked */ } };
  const go = () => job.run(async (onP, signal) => {
    const out = await removeBackground(el.src, model, onP, signal);
    await replaceImage(el, out.blob, out.width, out.height, 'png', 'no-bg');
    toast('Background removed — Ctrl+Z to undo');
  });
  return (
    <div className="ai-panel">
      <div className="ai-title"><Eraser size={14} /> Remove background</div>
      <Seg block value={model.id} onChange={choose} options={BG_MODELS.map((m) => ({ value: m.id, label: <>{m.label}{cached[m.id] && <Check size={12} />}</>, title: m.hint }))} />
      <div className="small muted" style={{ margin: '6px 0 8px', lineHeight: 1.4 }}>
        {model.hint} {cached[model.id] ? 'Model downloaded.' : `First use downloads a ${model.approxMB} MB model once.`} Runs on {aiDevice()}: free, private, no credits.
      </div>
      {job.busy ? <Progress p={job.p} onCancel={job.cancel} /> : (
        <button className="btn primary block" onClick={go}><Eraser size={14} /> Remove background</button>
      )}
      {el.originalSrc && !job.busy && <RestoreButton el={el} />}
    </div>
  );
}

function RestoreButton({ el }: { el: ImageElement }) {
  return (
    <button className="btn sm ghost block" style={{ marginTop: 6 }} onClick={() => useEditor.getState().updateEl(el.id, (d) => {
      if (d.type !== 'image' || !d.originalSrc) return;
      d.src = d.originalSrc;
      if (d.originalSize) [d.naturalWidth, d.naturalHeight] = d.originalSize;
      d.originalSrc = undefined;
      d.originalSize = undefined;
    })}><Undo2 size={13} /> Restore the original image</button>
  );
}

export function UpscalePanel({ el }: { el: ImageElement }) {
  const job = useJob();
  const long = Math.max(el.naturalWidth, el.naturalHeight);
  const ai = (factor: 2 | 4) => job.run(async (onP, signal) => {
    const model = SR_MODELS.find((m) => m.scale === factor)!;
    try {
      const out = await aiUpscale(el.src, model, onP, signal);
      await replaceImage(el, out.blob, out.width, out.height, out.type, `ai-upscaled-${factor}x`);
      toast(`AI upscaled to ${out.width}×${out.height}`);
    } catch (e) {
      if ((e as Error).message === 'Cancelled' || (e as Error).name === 'AbortError') throw e;
      // The AI model couldn't be used here: fall back to the fast upscaler so the user still gets a result.
      onP({ stage: 'run', progress: 0 });
      const out = await upscaleImage(el.src, factor, (x) => onP({ stage: 'run', progress: x }));
      await replaceImage(el, out.blob, out.width, out.height, out.type, `upscaled-${factor}x`);
      toast(`The AI model wasn't available (${(e as Error).message}). Used the fast upscaler instead.`, 'info', 6000);
    }
  });
  const fast = (factor: number) => job.run(async (onP) => {
    const out = await upscaleImage(el.src, factor, (x) => onP({ stage: 'run', progress: x }));
    await replaceImage(el, out.blob, out.width, out.height, out.type, `upscaled-${factor}x`);
    toast(`Upscaled to ${out.width}×${out.height}`);
  });
  const aiOk = (f: number) => long <= MAX_AI_UPSCALE_INPUT && long * f <= MAX_UPSCALE_SIDE;
  const fastOk = long * 1.05 < MAX_UPSCALE_SIDE;
  return (
    <div className="ai-panel">
      <div className="ai-title"><Maximize2 size={14} /> Upscale <span className="muted small" style={{ fontWeight: 400 }}>· now {el.naturalWidth}×{el.naturalHeight}</span></div>
      {job.busy ? <Progress p={job.p} onCancel={job.cancel} /> : (
        <>
          <div className="grid2" style={{ marginBottom: 6 }}>
            <button className="btn sm" disabled={!aiOk(2)} onClick={() => ai(2)} title="Swin2SR AI model: rebuilds detail (≈4 MB download once)">✨ AI 2×</button>
            <button className="btn sm" disabled={!aiOk(4)} onClick={() => ai(4)} title="Swin2SR real-world AI model: also cleans up blur and JPEG noise (≈17 MB download once)">✨ AI 4×</button>
            <button className="btn sm" disabled={!fastOk} onClick={() => fast(2)} title="Instant: smooth resize + sharpening"><Zap size={12} /> Fast 2×</button>
            <button className="btn sm" disabled={!fastOk} onClick={() => fast(4)} title="Instant: smooth resize + sharpening"><Zap size={12} /> Fast 4×</button>
          </div>
          <div className="small muted" style={{ lineHeight: 1.4 }}>
            AI upscaling rebuilds detail on {aiDevice()} (images up to {MAX_AI_UPSCALE_INPUT}px; it can take a minute). Fast is instant. Both are free, up to {MAX_UPSCALE_SIDE}px.
          </div>
        </>
      )}
      {el.originalSrc && !job.busy && <RestoreButton el={el} />}
    </div>
  );
}

/** Inspector block for images. */
export function ImageAISection({ el }: { el: ImageElement }) {
  return (
    <div style={{ marginTop: 10 }}>
      <BgRemovePanel el={el} />
      <UpscalePanel el={el} />
    </div>
  );
}

/** Floating-toolbar buttons for images. */
export function ImageAIButtons({ el }: { el: ImageElement }) {
  const [open, setOpen] = useState<null | { kind: 'bg' | 'up'; anchor: HTMLElement }>(null);
  return (
    <>
      <button className={`tb-btn ${open?.kind === 'bg' ? 'on' : ''}`} title="Remove the background with on-device AI" onClick={(e) => setOpen(open?.kind === 'bg' ? null : { kind: 'bg', anchor: e.currentTarget })}><Eraser size={15} /><span>BG remover</span></button>
      <button className={`tb-btn ${open?.kind === 'up' ? 'on' : ''}`} title="Upscale with on-device AI" onClick={(e) => setOpen(open?.kind === 'up' ? null : { kind: 'up', anchor: e.currentTarget })}><Maximize2 size={15} /><span>Upscale</span></button>
      {open && (
        <Popover anchor={open.anchor} onClose={() => setOpen(null)} width={300}>
          {open.kind === 'bg' ? <BgRemovePanel el={el} /> : <UpscalePanel el={el} />}
        </Popover>
      )}
    </>
  );
}
