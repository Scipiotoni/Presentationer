// Export pipeline: renders pages off-screen with the same renderer used by the editor and
// rasterises them (PNG / JPG / PDF / MP4 video).
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { domToCanvas, createContext, destroyContext } from 'modern-screenshot';
import type { Design, Page } from './types';
import { PageView } from '../render/PageView';
import { TransitionView } from '../render/TransitionView';
import { buildSchedule } from './animation/engine';
import { waitForFonts } from './fonts';
import { downloadBlob, safeFilename } from './util';
import { exportPageDuration, exportPageTime } from './stops';

interface Stage {
  host: HTMLDivElement;
  root: ReturnType<typeof createRoot>;
  node: () => HTMLElement;
  dispose: () => void;
}

function makeStage(design: Design): Stage {
  const host = document.createElement('div');
  host.style.cssText = `position:fixed;left:-${design.width + 1000}px;top:0;width:${design.width}px;height:${design.height}px;pointer-events:none;z-index:-1;`;
  document.body.appendChild(host);
  const root = createRoot(host);
  return {
    host,
    root,
    node: () => host.firstElementChild as HTMLElement,
    dispose: () => {
      root.unmount();
      host.remove();
    },
  };
}

async function waitImages(el: HTMLElement) {
  const imgs = [...el.querySelectorAll('img')];
  await Promise.all(imgs.map((i) => (i.complete ? Promise.resolve() : new Promise((r) => { i.onload = r; i.onerror = r; setTimeout(r, 8000); }))));
  const vids = [...el.querySelectorAll('video')];
  await Promise.all(vids.map((v) => (v.readyState >= 2 ? Promise.resolve() : new Promise((r) => { v.onloadeddata = r; v.onerror = r; setTimeout(r, 5000); }))));
}

/** Final state of a page: all click steps done, all entrance animations finished. */
export function finalTime(page: Page) {
  const s = buildSchedule(page);
  return Math.max(s.end + 50, 0);
}

export interface RasterOpts {
  scale: number;
  transparent?: boolean;
  time?: number | 'final';
}

export async function renderPageCanvas(design: Design, page: Page, opts: RasterOpts): Promise<HTMLCanvasElement> {
  await waitForFonts(design);
  const stage = makeStage(design);
  try {
    const time = opts.time === 'final' || opts.time === undefined ? finalTime(page) : opts.time;
    flushSync(() => stage.root.render(<PageView design={design} page={page} time={time} animate exportMode transparent={opts.transparent} mediaTime={time} />));
    await waitImages(stage.node());
    await new Promise((r) => requestAnimationFrame(() => r(null)));
    return await domToCanvas(stage.node(), {
      scale: opts.scale,
      backgroundColor: opts.transparent ? null : undefined,
      width: design.width,
      height: design.height,
    });
  } finally {
    stage.dispose();
  }
}

const canvasBlob = (c: HTMLCanvasElement, type: string, q?: number) =>
  new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Could not encode image'))), type, q));

export async function exportImages(design: Design, pages: Page[], title: string, format: 'png' | 'jpg' | 'webp', scale: number, transparent: boolean, onProgress: (p: number) => void) {
  const type = format === 'jpg' ? 'image/jpeg' : format === 'webp' ? 'image/webp' : 'image/png';
  const blobs: Blob[] = [];
  for (let i = 0; i < pages.length; i++) {
    const c = await renderPageCanvas(design, pages[i], { scale, transparent: transparent && format !== 'jpg' });
    blobs.push(await canvasBlob(c, type, 0.92));
    onProgress((i + 1) / pages.length);
  }
  const base = safeFilename(title);
  if (blobs.length === 1) return downloadBlob(blobs[0], `${base}.${format}`);
  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();
  blobs.forEach((b, i) => zip.file(`${base}-${String(i + 1).padStart(2, '0')}.${format}`, b));
  downloadBlob(await zip.generateAsync({ type: 'blob' }), `${base}.zip`);
}

export async function exportPdf(design: Design, pages: Page[], title: string, scale: number, onProgress: (p: number) => void) {
  const { jsPDF } = await import('jspdf');
  const landscape = design.width >= design.height;
  const pdf = new jsPDF({ orientation: landscape ? 'landscape' : 'portrait', unit: 'px', format: [design.width, design.height], hotfixes: ['px_scaling'], compress: true });
  for (let i = 0; i < pages.length; i++) {
    const c = await renderPageCanvas(design, pages[i], { scale });
    const data = c.toDataURL('image/jpeg', 0.93);
    if (i > 0) pdf.addPage([design.width, design.height], landscape ? 'landscape' : 'portrait');
    pdf.addImage(data, 'JPEG', 0, 0, design.width, design.height, undefined, 'FAST');
    // Clickable links on top of the raster image.
    for (const el of pages[i].elements) {
      if (el.link?.type === 'url') pdf.link(el.x, el.y, el.width, el.height, { url: el.link.value });
      else if (el.type === 'embed' && /^https?:/i.test(el.sourceUrl)) pdf.link(el.x, el.y, el.width, el.height, { url: el.sourceUrl });
    }
    onProgress((i + 1) / pages.length);
  }
  pdf.save(`${safeFilename(title)}.pdf`);
}

export function exportJson(design: Design, title: string) {
  downloadBlob(new Blob([JSON.stringify({ format: 'presentationer', version: 1, title, design }, null, 2)], { type: 'application/json' }), `${safeFilename(title)}.vela.json`);
}

// ─────────── video ───────────
export interface VideoOpts {
  fps: number;
  scale: number;
  onProgress: (p: number, label: string) => void;
  signal?: { cancelled: boolean };
}

/** Builds the global timeline: which page / transition is visible at each moment. */
export function videoTimeline(pages: Page[]) {
  const segs: { page: Page; prev: Page | null; start: number; duration: number }[] = [];
  let t = 0;
  pages.forEach((p, i) => {
    // Pause points can't wait for a key press in a video file: each one freezes for its "hold" time instead.
    const duration = exportPageDuration(p);
    segs.push({ page: p, prev: i > 0 ? pages[i - 1] : null, start: t, duration });
    t += duration;
  });
  return { segs, total: t };
}

export async function exportVideo(design: Design, pages: Page[], title: string, opts: VideoOpts) {
  if (typeof VideoEncoder === 'undefined') throw new Error('Video export needs a browser with WebCodecs (Chrome, Edge or Safari 16.4+).');
  await waitForFonts(design);
  const w = Math.round((design.width * opts.scale) / 2) * 2;
  const h = Math.round((design.height * opts.scale) / 2) * 2;
  const pixels = w * h;
  const level = pixels > 2228224 ? '640033' : pixels > 921600 ? '640028' : '64001f';
  const bitrate = Math.min(40e6, pixels * opts.fps * 0.12);
  const avc = { codec: `avc1.${level}`, width: w, height: h, bitrate, framerate: opts.fps };
  const vp9 = { codec: 'vp09.00.40.08', width: w, height: h, bitrate, framerate: opts.fps };
  const useMp4 = (await VideoEncoder.isConfigSupported(avc).catch(() => ({ supported: false }))).supported;
  if (!useMp4 && !(await VideoEncoder.isConfigSupported(vp9).catch(() => ({ supported: false }))).supported) {
    throw new Error('Your browser cannot encode video. Try Chrome or Edge.');
  }
  let addChunk: (c: EncodedVideoChunk, m?: EncodedVideoChunkMetadata) => void;
  let finish: () => Blob;
  if (useMp4) {
    const { Muxer, ArrayBufferTarget } = await import('mp4-muxer');
    const muxer = new Muxer({ target: new ArrayBufferTarget(), video: { codec: 'avc', width: w, height: h, frameRate: opts.fps }, fastStart: 'in-memory' });
    addChunk = (c, m) => muxer.addVideoChunk(c, m);
    finish = () => { muxer.finalize(); return new Blob([muxer.target.buffer], { type: 'video/mp4' }); };
  } else {
    const { Muxer, ArrayBufferTarget } = await import('webm-muxer');
    const muxer = new Muxer({ target: new ArrayBufferTarget(), video: { codec: 'V_VP9', width: w, height: h, frameRate: opts.fps } });
    addChunk = (c, m) => muxer.addVideoChunk(c, m);
    finish = () => { muxer.finalize(); return new Blob([muxer.target.buffer], { type: 'video/webm' }); };
  }
  let encError: Error | null = null;
  const encoder = new VideoEncoder({
    output: (chunk, meta) => addChunk(chunk, meta),
    error: (e) => { encError = e as Error; },
  });
  encoder.configure(useMp4 ? avc : vp9);

  const { segs, total } = videoTimeline(pages);
  const frameCount = Math.max(1, Math.ceil((total / 1000) * opts.fps));
  const stage = makeStage(design);
  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  const g = out.getContext('2d')!;
  let ctx: Awaited<ReturnType<typeof createContext>> | null = null;
  let lastKey = '';
  try {
    for (let f = 0; f < frameCount; f++) {
      if (opts.signal?.cancelled) throw new Error('Export cancelled');
      if (encError) throw encError;
      const t = (f / opts.fps) * 1000;
      const seg = segs.find((s) => t >= s.start && t < s.start + s.duration) ?? segs[segs.length - 1];
      const local = exportPageTime(seg.page, t - seg.start);
      const tr = seg.page.transition;
      const inTransition = seg.prev && tr.type !== 'none' && local < tr.duration;
      flushSync(() => stage.root.render(
        inTransition ? (
          <TransitionView design={design} from={seg.prev!} to={seg.page} fromTime={seg.prev!.duration} toTime={local} progress={local / tr.duration} transition={tr} exportMode />
        ) : (
          <PageView design={design} page={seg.page} time={local} animate exportMode mediaTime={local} />
        ),
      ));
      const key = `${seg.page.id}-${inTransition ? 't' : 'p'}`;
      if (key !== lastKey) {
        // New page (or transition): rebuild the capture context so fonts & images are embedded once per page.
        if (ctx) destroyContext(ctx);
        await waitImages(stage.node());
        ctx = await createContext(stage.node(), { scale: opts.scale, width: design.width, height: design.height });
        lastKey = key;
      }
      const c = await domToCanvas(ctx!);
      g.clearRect(0, 0, w, h);
      g.drawImage(c, 0, 0, w, h);
      const frame = new VideoFrame(out, { timestamp: Math.round((f * 1e6) / opts.fps), duration: Math.round(1e6 / opts.fps) });
      encoder.encode(frame, { keyFrame: f % (opts.fps * 2) === 0 });
      frame.close();
      while (encoder.encodeQueueSize > 8) await new Promise((r) => setTimeout(r, 5));
      opts.onProgress((f + 1) / frameCount, `Rendering frame ${f + 1} of ${frameCount}`);
    }
    await encoder.flush();
    downloadBlob(finish(), `${safeFilename(title)}.${useMp4 ? 'mp4' : 'webm'}`);
  } finally {
    if (ctx) destroyContext(ctx);
    stage.dispose();
    if (encoder.state !== 'closed') encoder.close();
  }
}

/** Small PNG data URL of the first page, used for dashboard thumbnails. */
export async function makeThumbnail(design: Design): Promise<string | null> {
  try {
    const scale = Math.min(1, 480 / Math.max(design.width, design.height));
    const c = await renderPageCanvas(design, design.pages[0], { scale });
    return c.toDataURL('image/jpeg', 0.82);
  } catch {
    return null;
  }
}
