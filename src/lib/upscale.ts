// On-device image upscaling: step-wise high-quality resampling followed by an unsharp mask.
// Runs entirely in the browser, so it is free and uses no AI credits.
import { resolveSrc } from '../render/context';

export const MAX_UPSCALE_SIDE = 4096;

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not load the image'));
    img.src = resolveSrc(src, true);
  });
}

const tick = () => new Promise((r) => setTimeout(r, 0));

/** Sharpens in place: out = original + amount × (original − 3×3 blur). */
async function unsharp(ctx: CanvasRenderingContext2D, w: number, h: number, amount: number, onProgress?: (p: number) => void) {
  const img = ctx.getImageData(0, 0, w, h);
  const src = img.data;
  const out = new Uint8ClampedArray(src);
  const row = w * 4;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * row + x * 4;
      for (let c = 0; c < 3; c++) {
        const k = i + c;
        const blur = (src[k - row - 4] + 2 * src[k - row] + src[k - row + 4] + 2 * src[k - 4] + 4 * src[k] + 2 * src[k + 4] + src[k + row - 4] + 2 * src[k + row] + src[k + row + 4]) / 16;
        out[k] = src[k] + amount * (src[k] - blur);
      }
    }
    if (y % 256 === 0) {
      onProgress?.(y / h);
      await tick();
    }
  }
  img.data.set(out);
  ctx.putImageData(img, 0, 0);
}

function hasTransparency(ctx: CanvasRenderingContext2D, w: number, h: number) {
  const step = Math.max(1, Math.floor((w * h) / 40000));
  const d = ctx.getImageData(0, 0, w, h).data;
  for (let i = 3; i < d.length; i += 4 * step) if (d[i] < 250) return true;
  return false;
}

export async function upscaleImage(src: string, factor: number, onProgress?: (p: number) => void) {
  const img = await loadImage(src);
  const nw = img.naturalWidth;
  const nh = img.naturalHeight;
  const scale = Math.min(factor, MAX_UPSCALE_SIDE / Math.max(nw, nh));
  if (scale <= 1.01) throw new Error(`This image is already ${nw}×${nh} — the maximum is ${MAX_UPSCALE_SIDE}px.`);
  const tw = Math.round(nw * scale);
  const th = Math.round(nh * scale);
  // Double the size in steps: each step uses the browser's high-quality filter.
  let cur: HTMLCanvasElement | HTMLImageElement = img;
  let cw = nw;
  let ch = nh;
  while (cw < tw) {
    const nwStep = Math.min(tw, cw * 2);
    const nhStep = Math.min(th, Math.round(ch * (nwStep / cw)));
    const c = document.createElement('canvas');
    c.width = nwStep;
    c.height = nhStep;
    const g = c.getContext('2d')!;
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = 'high';
    g.drawImage(cur, 0, 0, nwStep, nhStep);
    cur = c;
    cw = nwStep;
    ch = nhStep;
    await tick();
  }
  const canvas = cur as HTMLCanvasElement;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  await unsharp(ctx, canvas.width, canvas.height, scale >= 3 ? 0.9 : 0.6, onProgress);
  const png = hasTransparency(ctx, canvas.width, canvas.height);
  const blob = await new Promise<Blob>((res, rej) =>
    canvas.toBlob((b) => (b ? res(b) : rej(new Error('Could not encode the image'))), png ? 'image/png' : 'image/jpeg', 0.93),
  );
  return { blob, width: canvas.width, height: canvas.height, type: png ? 'png' : 'jpg' };
}
