// Adding embeds: a link (Google Maps, YouTube, any website, pasted <iframe> code) or a place to map.
import { useEditor } from '../store/editor';
import type { EmbedElement } from '../lib/types';
import { extractUrl, needsResolve, toEmbed, mapEmbedUrl, mapTitle, hostOf, type MapParams, type EmbedInfo } from '../lib/embeds';
import { Embeds, type LinkInfo } from '../api';
import { uid } from '../lib/util';
import { toast } from '../ui/ui';

async function info(url: string): Promise<LinkInfo | null> {
  try { return await Embeds.info(url); } catch { return null; }
}

/** Builds the element for a link or a place name (a place name becomes a map). */
export async function embedFromText(text: string): Promise<Omit<EmbedElement, 'id' | 'x' | 'y' | 'width' | 'height' | 'rotation' | 'opacity'> & { aspect: number } | null> {
  let url = extractUrl(text);
  if (!url) {
    const q = text.trim();
    if (!q || q.length > 200) return null;
    const map: MapParams = { q };
    return { type: 'embed', provider: 'map', url: mapEmbedUrl(map), sourceUrl: `https://www.google.com/maps/search/${encodeURIComponent(q)}`, title: q, map, aspect: 4 / 3 };
  }
  let page: LinkInfo | null = null;
  if (needsResolve(url)) {
    // Short links (maps.app.goo.gl …) are followed on the server.
    page = await info(url);
    if (page?.finalUrl) url = page.finalUrl;
  }
  const known: EmbedInfo | null = toEmbed(url);
  if (known) {
    return { type: 'embed', provider: known.provider, url: known.url, sourceUrl: url, title: known.title, map: known.map, aspect: known.aspect };
  }
  // Any other website: check it allows framing and get its title / preview for the card.
  page ??= await info(url);
  const blocked = page?.embeddable === false;
  return {
    type: 'embed', provider: 'website', url: page?.finalUrl ?? url, sourceUrl: url,
    title: page?.title ?? hostOf(url), description: page?.description ?? undefined, image: page?.image ?? undefined,
    card: blocked, blocked, aspect: blocked ? 2.6 : 16 / 10,
  };
}

/** Adds an embed in the middle of the page and selects it. */
export async function insertEmbed(text: string, at?: { x: number; y: number }) {
  const st = useEditor.getState();
  if (st.readOnly) return false;
  const made = await embedFromText(text);
  if (!made) {
    toast('Paste a link (a website, Google Maps, YouTube…) or type a place to show on a map', 'error', 4000);
    return false;
  }
  const { aspect, ...data } = made;
  const d = useEditor.getState().design;
  const maxW = d.width * (made.card ? 0.5 : 0.6);
  const maxH = d.height * 0.7;
  let w = maxW;
  let h = w / aspect;
  if (h > maxH) { h = maxH; w = h * aspect; }
  let x = Math.round((at?.x ?? d.width / 2) - w / 2);
  let y = Math.round((at?.y ?? d.height / 2) - h / 2);
  // Don't bury earlier items: step down and right once for every item this one would mostly cover.
  const others = useEditor.getState().page().elements;
  const overlap = (o: { x: number; y: number; width: number; height: number }) => {
    const ix = Math.max(0, Math.min(o.x + o.width, x + w) - Math.max(o.x, x));
    const iy = Math.max(0, Math.min(o.y + o.height, y + h) - Math.max(o.y, y));
    return (ix * iy) / Math.max(1, Math.min(o.width * o.height, w * h));
  };
  const k = Math.min(10, others.filter((o) => overlap(o) > 0.5).length);
  x += k * 48;
  y += k * 48;
  const el: EmbedElement = {
    id: uid(), x, y,
    width: Math.round(w), height: Math.round(h), rotation: 0, opacity: 1, radius: made.provider === 'spotify' ? 12 : 8, ...data,
  };
  st.addElements([el]);
  toast(made.blocked
    ? `${hostOf(made.sourceUrl)} doesn't allow being shown inside other sites, so it's added as a link card (it opens the site when presenting).`
    : 'Embed added: double-click it to use it, or try it with Present.', 'info', 5000);
  return true;
}

/** Re-points an existing embed to a new link or place, keeping its position and size. */
export async function updateEmbedLink(id: string, text: string) {
  const made = await embedFromText(text);
  if (!made) { toast('That doesn\'t look like a link or a place', 'error'); return; }
  const { aspect: _a, ...data } = made;
  useEditor.getState().updateEl(id, (e) => {
    if (e.type !== 'embed') return;
    Object.assign(e, { description: undefined, image: undefined, card: undefined, blocked: undefined, map: undefined, ...data });
  });
}

export function setMap(id: string, patch: MapParams) {
  useEditor.getState().updateEl(id, (e) => {
    if (e.type !== 'embed' || !e.map) return;
    e.map = { ...e.map, ...patch };
    e.url = mapEmbedUrl(e.map);
    if (patch.q !== undefined) e.title = mapTitle(e.map);
  }, 'map');
}
