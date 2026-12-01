// On-device AI image tools: background removal (U²-Net / Silueta, BiRefNet) and super-resolution upscaling (Swin2SR).
// Models run in the browser with ONNX Runtime (WebGPU when available, otherwise WebAssembly), so they are
// free and use no AI credits. Model files are downloaded once and kept in the browser's cache.
import type * as ORT from 'onnxruntime-web';
import { resolveSrc } from '../render/context';
import { MAX_UPSCALE_SIDE } from './upscale';

type Ort = typeof ORT;
let ortP: Promise<Ort> | null = null;
const hasWebGPU = () => typeof navigator !== 'undefined' && 'gpu' in navigator;

async function ort(): Promise<Ort> {
  ortP ??= import('onnxruntime-web/webgpu').then((m) => {
    m.env.wasm.numThreads = globalThis.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 2) : 1;
    return m as unknown as Ort;
  });
  return ortP;
}

export interface ProgressInfo {
  stage: 'download' | 'load' | 'run';
  /** 0..1 */
  progress: number;
  /** Megabytes downloaded / total, while downloading. */
  mb?: [number, number];
}
type OnProgress = (p: ProgressInfo) => void;

// ─────────── model files ───────────
const CACHE = 'vela-ai-models-v1';

async function fetchModel(url: string, onProgress?: OnProgress, signal?: AbortSignal): Promise<Uint8Array> {
  let cache: Cache | null = null;
  try { cache = await caches.open(CACHE); } catch { /* no Cache Storage (private mode) */ }
  const hit = await cache?.match(url).catch(() => undefined);
  if (hit) return new Uint8Array(await hit.arrayBuffer());
  const r = await fetch(url, { signal });
  if (!r.ok || !r.body) throw new Error(`Could not download the AI model (${r.status}).`);
  const total = Number(r.headers.get('content-length')) || 0;
  const reader = r.body.getReader();
  const chunks: Uint8Array[] = [];
  let loaded = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    loaded += value.length;
    onProgress?.({ stage: 'download', progress: total ? loaded / total : 0, mb: [loaded / 1e6, total / 1e6] });
  }
  const buf = new Uint8Array(loaded);
  let off = 0;
  for (const c of chunks) { buf.set(c, off); off += c.length; }
  try { await cache?.put(url, new Response(buf, { headers: { 'Content-Type': 'application/octet-stream' } })); } catch { /* quota */ }
  return buf;
}

export async function isModelCached(url: string) {
  try { return !!(await (await caches.open(CACHE)).match(url)); } catch { return false; }
}

const sessions = new Map<string, Promise<ORT.InferenceSession>>();

async function session(url: string, onProgress?: OnProgress, signal?: AbortSignal) {
  let p = sessions.get(url);
  if (!p) {
    p = (async () => {
      const [o, bytes] = await Promise.all([ort(), fetchModel(url, onProgress, signal)]);
      onProgress?.({ stage: 'load', progress: 0 });
      const providers = hasWebGPU() ? ['webgpu', 'wasm'] : ['wasm'];
      try {
        return await o.InferenceSession.create(bytes, { executionProviders: providers, graphOptimizationLevel: 'all' });
      } catch (e) {
        if (providers.length > 1) return o.InferenceSession.create(bytes, { executionProviders: ['wasm'] });
        throw e;
      }
    })();
    sessions.set(url, p);
    p.catch(() => sessions.delete(url));
  }
  return p;
}

// ─────────── images ───────────
export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not load the image'));
    img.src = resolveSrc(src, true);
  });
}

function canvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

const toBlob = (c: HTMLCanvasElement, type = 'image/png', q?: number) =>
  new Promise<Blob>((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not encode the image'))), type, q));

const frame = () => new Promise((r) => requestAnimationFrame(() => r(null)));

// ─────────── background removal ───────────
export interface BgModel {
  id: string;
  label: string;
  hint: string;
  url: string;
  approxMB: number;
  size: number;
  mean: [number, number, number];
  std: [number, number, number];
  /** Divide by the image's brightest value instead of 255 (as U²-Net was trained). */
  maxNorm?: boolean;
  sigmoid?: boolean;
}

export const BG_MODELS: BgModel[] = [
  {
    id: 'silueta', label: 'Fast', hint: 'Good for most photos. Quick, small download.', url: '/api/models/silueta', approxMB: 44, size: 320,
    mean: [0.485, 0.456, 0.406], std: [0.229, 0.224, 0.225], maxNorm: true,
  },
  {
    id: 'birefnet-lite', label: 'Best quality', hint: 'Sharper edges, hair and fine detail. Larger download, slower without a GPU.', url: '/api/models/birefnet-lite', approxMB: 224, size: 1024,
    mean: [0.485, 0.456, 0.406], std: [0.229, 0.224, 0.225], sigmoid: true,
  },
];

/** Returns a PNG with the background made transparent, at the image's original size. */
export async function removeBackground(src: string, model: BgModel, onProgress?: OnProgress, signal?: AbortSignal) {
  const [img, s] = await Promise.all([loadImage(src), session(model.url, onProgress, signal)]);
  onProgress?.({ stage: 'run', progress: 0 });
  await frame();
  const o = await ort();
  const meta = (s as unknown as { inputMetadata?: { shape?: (number | string)[] }[] }).inputMetadata?.[0]?.shape;
  const S = typeof meta?.[2] === 'number' ? (meta[2] as number) : model.size;
  const W = typeof meta?.[3] === 'number' ? (meta[3] as number) : model.size;
  // Model input: the image squashed to S×W, normalised, channels first.
  const c = canvas(W, S);
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.imageSmoothingQuality = 'high';
  g.drawImage(img, 0, 0, W, S);
  const px = g.getImageData(0, 0, W, S).data;
  let max = 255;
  if (model.maxNorm) {
    max = 1;
    for (let i = 0; i < px.length; i += 4) max = Math.max(max, px[i], px[i + 1], px[i + 2]);
  }
  const n = W * S;
  const input = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) {
    for (let ch = 0; ch < 3; ch++) input[ch * n + i] = (px[i * 4 + ch] / max - model.mean[ch]) / model.std[ch];
  }
  const feeds = { [s.inputNames[0]]: new o.Tensor('float32', input, [1, 3, S, W]) };
  const out = await s.run(feeds);
  const pred = out[s.outputNames[0]].data as Float32Array;
  onProgress?.({ stage: 'run', progress: 0.7 });
  // Mask: (sigmoid) then stretch to 0..1.
  const m = new Float32Array(n);
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0; i < n; i++) {
    const v = model.sigmoid ? 1 / (1 + Math.exp(-pred[i])) : pred[i];
    m[i] = v;
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  const range = hi - lo || 1;
  const maskSmall = canvas(W, S);
  const mg = maskSmall.getContext('2d')!;
  const md = mg.createImageData(W, S);
  for (let i = 0; i < n; i++) {
    const a = Math.round(((m[i] - lo) / range) * 255);
    md.data[i * 4] = md.data[i * 4 + 1] = md.data[i * 4 + 2] = 255;
    md.data[i * 4 + 3] = a;
  }
  mg.putImageData(md, 0, 0);
  // Scale the mask to the photo and keep only the foreground.
  const w = img.naturalWidth;
  const h = img.naturalHeight;
  const result = canvas(w, h);
  const rg = result.getContext('2d')!;
  rg.imageSmoothingQuality = 'high';
  rg.drawImage(maskSmall, 0, 0, w, h);
  rg.globalCompositeOperation = 'source-in';
  rg.drawImage(img, 0, 0, w, h);
  onProgress?.({ stage: 'run', progress: 1 });
  return { blob: await toBlob(result), width: w, height: h };
}

// ─────────── AI upscaling ───────────
export interface SrModel { id: string; label: string; url: string; scale: number; approxMB: number }

const HF = 'https://huggingface.co';
export const SR_MODELS: SrModel[] = [
  { id: 'swin2sr-x2', label: 'AI 2×', url: `${HF}/Xenova/swin2SR-classical-sr-x2-64/resolve/main/onnx/model.onnx`, scale: 2, approxMB: 4 },
  { id: 'swin2sr-x4', label: 'AI 4×', url: `${HF}/Xenova/swin2SR-realworld-sr-x4-64-bsrgan-psnr/resolve/main/onnx/model.onnx`, scale: 4, approxMB: 17 },
];

/** Largest source the AI upscaler takes (bigger images use the fast upscaler). */
export const MAX_AI_UPSCALE_INPUT = 1600;

/** Super-resolution in overlapping tiles (Swin2SR). Alpha is scaled separately with a smooth filter. */
export async function aiUpscale(src: string, model: SrModel, onProgress?: OnProgress, signal?: AbortSignal) {
  const [img, s] = await Promise.all([loadImage(src), session(model.url, onProgress, signal)]);
  const o = await ort();
  const w = img.naturalWidth;
  const h = img.naturalHeight;
  if (Math.max(w, h) > MAX_AI_UPSCALE_INPUT) throw new Error(`AI upscaling takes images up to ${MAX_AI_UPSCALE_INPUT}px — use the fast upscaler for this one.`);
  const scale = model.scale;
  if (Math.max(w, h) * scale > MAX_UPSCALE_SIDE) throw new Error(`The result would be larger than ${MAX_UPSCALE_SIDE}px.`);
  const srcC = canvas(w, h);
  const sg = srcC.getContext('2d', { willReadFrequently: true })!;
  sg.drawImage(img, 0, 0);
  const all = sg.getImageData(0, 0, w, h).data;
  const out = canvas(w * scale, h * scale);
  const og = out.getContext('2d')!;
  const T = 128; // tile
  const M = 12; // overlap margin
  const tiles: [number, number][] = [];
  for (let y = 0; y < h; y += T) for (let x = 0; x < w; x += T) tiles.push([x, y]);
  let done = 0;
  for (const [tx, ty] of tiles) {
    if (signal?.aborted) throw new Error('Cancelled');
    const x0 = Math.max(0, tx - M);
    const y0 = Math.max(0, ty - M);
    const x1 = Math.min(w, tx + T + M);
    const y1 = Math.min(h, ty + T + M);
    const tw = x1 - x0;
    const th = y1 - y0;
    // Pad to a multiple of 8 (the model's window) by repeating the edge.
    const pw = Math.ceil(tw / 8) * 8;
    const ph = Math.ceil(th / 8) * 8;
    const n = pw * ph;
    const input = new Float32Array(3 * n);
    for (let yy = 0; yy < ph; yy++) {
      const sy = y0 + Math.min(yy, th - 1);
      for (let xx = 0; xx < pw; xx++) {
        const sx = x0 + Math.min(xx, tw - 1);
        const si = (sy * w + sx) * 4;
        const di = yy * pw + xx;
        input[di] = all[si] / 255;
        input[n + di] = all[si + 1] / 255;
        input[2 * n + di] = all[si + 2] / 255;
      }
    }
    const res = await s.run({ [s.inputNames[0]]: new o.Tensor('float32', input, [1, 3, ph, pw]) });
    const t = res[s.outputNames[0]];
    const oh = t.dims[2] as number;
    const ow = t.dims[3] as number;
    const d = t.data as Float32Array;
    const on = ow * oh;
    // Keep only the tile's own area (drop the overlap) and paint it.
    const cx = (tx - x0) * scale;
    const cy = (ty - y0) * scale;
    const cw = Math.min(T, w - tx) * scale;
    const ch = Math.min(T, h - ty) * scale;
    const part = og.createImageData(cw, ch);
    for (let yy = 0; yy < ch; yy++) {
      for (let xx = 0; xx < cw; xx++) {
        const si = (cy + yy) * ow + (cx + xx);
        const di = (yy * cw + xx) * 4;
        part.data[di] = Math.round(Math.min(1, Math.max(0, d[si])) * 255);
        part.data[di + 1] = Math.round(Math.min(1, Math.max(0, d[on + si])) * 255);
        part.data[di + 2] = Math.round(Math.min(1, Math.max(0, d[2 * on + si])) * 255);
        part.data[di + 3] = 255;
      }
    }
    og.putImageData(part, tx * scale, ty * scale);
    done++;
    onProgress?.({ stage: 'run', progress: done / tiles.length });
    await frame();
  }
  // Transparent images: bring the alpha channel across with a smooth resize.
  let transparent = false;
  for (let i = 3; i < all.length; i += 16) if (all[i] < 250) { transparent = true; break; }
  if (transparent) {
    const a = canvas(w * scale, h * scale);
    const ag = a.getContext('2d')!;
    ag.imageSmoothingQuality = 'high';
    ag.drawImage(img, 0, 0, w * scale, h * scale);
    og.globalCompositeOperation = 'destination-in';
    og.drawImage(a, 0, 0);
  }
  const type = transparent ? 'image/png' : 'image/jpeg';
  return { blob: await toBlob(out, type, 0.93), width: w * scale, height: h * scale, type: transparent ? 'png' : 'jpg' };
}

export const aiDevice = () => (hasWebGPU() ? 'your graphics card (WebGPU)' : 'your processor');
