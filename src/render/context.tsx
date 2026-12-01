import { createContext, useContext } from 'react';

export interface RenderCtxValue {
  exportMode: boolean;
  playing: boolean;
  /** When set (and not playing), media elements seek to this page time (ms). */
  mediaTime?: number;
  /** Show embeds as live pages (editor canvas, presenting); otherwise as link cards. */
  liveEmbeds?: boolean;
  /** Embed the editor user is interacting with (double-clicked). */
  activeEmbed?: string | null;
  /** Presenting / viewing: embeds and link cards are usable. */
  interactive?: boolean;
}

export const RenderCtx = createContext<RenderCtxValue>({ exportMode: false, playing: false });
export const useRenderCtx = () => useContext(RenderCtx);

/** External images are routed through our proxy when exporting so canvases are not tainted. */
export function resolveSrc(src: string, exportMode: boolean) {
  if (!exportMode || !src) return src;
  if (src.startsWith('data:') || src.startsWith('blob:') || src.startsWith('/')) return src;
  try {
    const u = new URL(src, location.href);
    if (u.origin === location.origin) return src;
    return `/api/proxy?url=${encodeURIComponent(src)}`;
  } catch {
    return src;
  }
}
