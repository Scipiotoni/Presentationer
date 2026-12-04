// Free on-device AI: a small open-source model (Qwen 2.5) running in the browser with WebLLM
// on WebGPU. Used when the site's free cloud AI isn't available. The model downloads once
// (with the user's consent) and is cached by the browser.
import { create } from 'zustand';
import type { WebWorkerMLCEngine } from '@mlc-ai/web-llm';

export const LOCAL_MODELS = [
  { id: 'Qwen2.5-3B-Instruct-q4f16_1-MLC', label: 'Standard · Qwen 2.5 3B', sizeGB: 1.9 },
  { id: 'Qwen2.5-1.5B-Instruct-q4f16_1-MLC', label: 'Light · Qwen 2.5 1.5B', sizeGB: 1.0 },
];
const PREF = 'vela-local-ai';

interface LocalPrefs { consent: boolean; model: string }
function loadPrefs(): LocalPrefs {
  try { return { consent: false, model: LOCAL_MODELS[0].id, ...JSON.parse(localStorage.getItem(PREF) ?? '{}') }; } catch { return { consent: false, model: LOCAL_MODELS[0].id }; }
}

interface LocalAIState extends LocalPrefs {
  status: 'idle' | 'loading' | 'ready' | 'error';
  progress: number;
  text: string;
  /** Pending consent question (the dialog is open while this is set). */
  asking: ((ok: boolean) => void) | null;
  setPrefs: (p: Partial<LocalPrefs>) => void;
}

export const useLocalAI = create<LocalAIState>()((set, get) => ({
  ...loadPrefs(),
  status: 'idle',
  progress: 0,
  text: '',
  asking: null,
  setPrefs: (p) => {
    set(p);
    try { localStorage.setItem(PREF, JSON.stringify({ consent: get().consent, model: get().model })); } catch { /* blocked */ }
  },
}));

export const localModelLabel = () => LOCAL_MODELS.find((m) => m.id === useLocalAI.getState().model)?.label ?? 'on-device model';

export async function webgpuSupported() {
  const nav = navigator as Navigator & { gpu?: { requestAdapter: () => Promise<unknown> } };
  if (!nav.gpu) return false;
  try { return !!(await nav.gpu.requestAdapter()); } catch { return false; }
}

/** Asks once (per browser) before downloading the model. */
export async function ensureLocalConsent(): Promise<boolean> {
  if (useLocalAI.getState().consent) return true;
  return new Promise((resolve) => useLocalAI.setState({ asking: (ok) => { useLocalAI.setState({ asking: null }); if (ok) useLocalAI.getState().setPrefs({ consent: true }); resolve(ok); } }));
}

export interface CompleteOpts { system: string; prompt: string; schema?: object; maxTokens?: number; temperature?: number }
export interface LocalLLM { complete: (o: CompleteOpts) => Promise<string> }

let engine: { id: string; p: Promise<WebWorkerMLCEngine> } | null = null;
let queue: Promise<unknown> = Promise.resolve();

async function loadEngine(): Promise<WebWorkerMLCEngine> {
  const id = useLocalAI.getState().model;
  if (engine?.id === id) return engine.p;
  const p = (async () => {
    if (!(await webgpuSupported())) throw new Error('Free on-device AI needs WebGPU: use a recent Chrome or Edge on a computer.');
    useLocalAI.setState({ status: 'loading', progress: 0, text: 'Starting…' });
    const { CreateWebWorkerMLCEngine } = await import('@mlc-ai/web-llm');
    const worker = new Worker(new URL('./localAIWorker.ts', import.meta.url), { type: 'module' });
    const e = await CreateWebWorkerMLCEngine(worker, id, {
      initProgressCallback: (r) => useLocalAI.setState({ progress: r.progress, text: r.text }),
    });
    useLocalAI.setState({ status: 'ready', progress: 1, text: '' });
    return e;
  })();
  engine = { id, p };
  p.catch((err) => { engine = null; useLocalAI.setState({ status: 'error', text: (err as Error).message }); });
  return p;
}

/** The on-device model (after consent). Throws if the user declines or the browser can't run it. */
export async function getLocalLLM(): Promise<LocalLLM> {
  // Test hook: a fake model injected by automated browser tests.
  const fake = (globalThis as { __velaFakeLLM?: LocalLLM }).__velaFakeLLM;
  if (fake) return fake;
  if (!(await ensureLocalConsent())) throw new Error('On-device AI was not started.');
  const e = await loadEngine();
  return {
    complete: (o) => {
      // One request at a time: the engine runs a single generation.
      const run = queue.then(async () => {
        const r = await e.chat.completions.create({
          messages: [{ role: 'system', content: o.system }, { role: 'user', content: o.prompt }],
          max_tokens: o.maxTokens ?? 1024,
          temperature: o.temperature ?? 0.4,
          ...(o.schema ? { response_format: { type: 'json_object' as const, schema: JSON.stringify(o.schema) } } : {}),
        });
        return r.choices[0]?.message?.content ?? '';
      });
      queue = run.catch(() => undefined);
      return run;
    },
  };
}

/** Parses JSON from a local model, tolerating stray text around it. */
export function parseJsonLoose<T>(s: string): T {
  try { return JSON.parse(s) as T; } catch {
    const m = s.match(/\{[\s\S]*\}/);
    if (m) return JSON.parse(m[0]) as T;
    throw new Error('The on-device AI returned something unreadable. Try again or rephrase.');
  }
}
