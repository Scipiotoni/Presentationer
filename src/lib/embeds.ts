// Turns pasted links (Google Maps, YouTube, websites, …) into embeddable URLs.

export type EmbedProvider = 'map' | 'youtube' | 'vimeo' | 'spotify' | 'loom' | 'figma' | 'google' | 'codepen' | 'website';

export interface MapParams {
  /** Search text or place name. */
  q?: string;
  ll?: [number, number];
  z?: number;
  /** 'k' = satellite. */
  t?: 'm' | 'k';
  saddr?: string;
  daddr?: string;
  /** Use an OpenStreetMap embed instead of Google Maps. */
  osm?: boolean;
}

export interface EmbedInfo {
  provider: EmbedProvider;
  /** URL loaded in the frame. */
  url: string;
  title: string;
  map?: MapParams;
  /** Preferred width / height. */
  aspect: number;
}

export const PROVIDER_LABEL: Record<EmbedProvider, string> = {
  map: 'Map', youtube: 'YouTube', vimeo: 'Vimeo', spotify: 'Spotify', loom: 'Loom', figma: 'Figma', google: 'Google', codepen: 'CodePen', website: 'Website',
};

/** Finds a link in pasted text: a URL, a bare domain, or the src of pasted <iframe> code. */
export function extractUrl(input: string): string | null {
  const t = input.trim();
  const src = t.match(/<iframe[^>]*\ssrc=["']([^"']+)["']/i)?.[1];
  let s = (src ?? t).replace(/&amp;/g, '&');
  if (/^\/\//.test(s)) s = 'https:' + s;
  if (!/^https?:\/\//i.test(s)) {
    if (/^(www\.)?[a-z0-9-]+(\.[a-z0-9-]+)+(\/\S*)?$/i.test(s) && !/\s/.test(s)) s = 'https://' + s;
    else return null;
  }
  try {
    const u = new URL(s);
    if (u.protocol === 'http:') u.protocol = 'https:';
    return u.href;
  } catch {
    return null;
  }
}

/** Short links that have to be followed (on the server) before they can be read. */
export function needsResolve(url: string) {
  try {
    const u = new URL(url);
    return /^(maps\.app\.goo\.gl|goo\.gl|g\.co|maps\.google\.[a-z.]+)$/i.test(u.hostname) && !(u.hostname.startsWith('maps.google') && u.searchParams.get('q'));
  } catch {
    return false;
  }
}

const isGoogleHost = (h: string) => /(^|\.)google\.[a-z]{2,3}(\.[a-z]{2})?$/i.test(h);
const dec = (s: string) => { try { return decodeURIComponent(s.replace(/\+/g, ' ')); } catch { return s; } };

export function parseGoogleMaps(u: URL): MapParams | null {
  const host = u.hostname;
  if (!((isGoogleHost(host) && (u.pathname.startsWith('/maps') || host.startsWith('maps.'))))) return null;
  const m: MapParams = {};
  const q = u.searchParams.get('q') ?? u.searchParams.get('query') ?? u.searchParams.get('daddr') ?? u.searchParams.get('destination');
  if (q) m.q = q;
  if (u.searchParams.get('saddr') || u.searchParams.get('origin')) m.saddr = u.searchParams.get('saddr') ?? u.searchParams.get('origin') ?? undefined;
  if (m.saddr && q) m.daddr = q;
  const segs = u.pathname.split('/').filter(Boolean);
  const i = segs.indexOf('maps');
  const rest = segs.slice(i + 1);
  if (rest[0] === 'place' && rest[1]) m.q = dec(rest[1]);
  if (rest[0] === 'search' && rest[1] && !rest[1].startsWith('@')) m.q = dec(rest[1]);
  if (rest[0] === 'dir') {
    const stops = rest.slice(1).filter((s) => !s.startsWith('@') && !s.startsWith('data=') && !s.startsWith('am='));
    if (stops.length >= 2) { m.saddr = dec(stops[0]); m.daddr = dec(stops[stops.length - 1]); }
    else if (stops.length === 1) m.daddr = dec(stops[0]);
  }
  const at = u.pathname.match(/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?),(\d+(?:\.\d+)?)([zm])/);
  if (at) {
    m.ll = [Number(at[1]), Number(at[2])];
    if (at[4] === 'z') m.z = Math.round(Number(at[3]));
    else { m.t = 'k'; m.z = Math.max(3, Math.min(20, Math.round(Math.log2(40075016 / Number(at[3])) - 1))); }
  }
  if (/!1e3/.test(u.pathname + u.search)) m.t = 'k';
  const z = Number(u.searchParams.get('z'));
  if (z) m.z = z;
  if (u.searchParams.get('t') === 'k' || u.searchParams.get('t') === 'h') m.t = 'k';
  if (!m.q && !m.ll && !m.daddr && u.searchParams.get('ll')) {
    const [a, b] = u.searchParams.get('ll')!.split(',').map(Number);
    if (Number.isFinite(a) && Number.isFinite(b)) m.ll = [a, b];
  }
  return m.q || m.ll || m.daddr ? m : null;
}

export function parseOsm(u: URL): MapParams | null {
  if (!/(^|\.)openstreetmap\.org$/i.test(u.hostname)) return null;
  const hash = u.hash.match(/map=(\d+)\/(-?\d+(?:\.\d+)?)\/(-?\d+(?:\.\d+)?)/);
  const mlat = Number(u.searchParams.get('mlat'));
  const mlon = Number(u.searchParams.get('mlon'));
  if (hash) return { osm: true, z: Number(hash[1]), ll: [Number(hash[2]), Number(hash[3])] };
  if (mlat && mlon) return { osm: true, z: 15, ll: [mlat, mlon] };
  return null;
}

/** The URL that shows a map in a frame (Google Maps needs no API key in this form). */
export function mapEmbedUrl(m: MapParams): string {
  if (m.osm && m.ll) {
    const z = m.z ?? 15;
    const dLon = (360 / 2 ** z) * 1.6;
    const dLat = dLon * 0.6 * Math.cos((m.ll[0] * Math.PI) / 180);
    const [lat, lon] = m.ll;
    return `https://www.openstreetmap.org/export/embed.html?bbox=${(lon - dLon).toFixed(5)},${(lat - dLat).toFixed(5)},${(lon + dLon).toFixed(5)},${(lat + dLat).toFixed(5)}&layer=mapnik&marker=${lat},${lon}`;
  }
  const p = new URLSearchParams();
  if (m.daddr) {
    if (m.saddr) p.set('saddr', m.saddr);
    p.set('daddr', m.daddr);
  } else {
    p.set('q', m.q ?? (m.ll ? `${m.ll[0]},${m.ll[1]}` : ''));
  }
  if (m.z) p.set('z', String(Math.round(m.z)));
  if (m.t === 'k') p.set('t', 'k');
  p.set('output', 'embed');
  return `https://maps.google.com/maps?${p.toString()}`;
}

export function mapTitle(m: MapParams) {
  if (m.daddr) return m.saddr ? `${m.saddr} → ${m.daddr}` : `Directions to ${m.daddr}`;
  if (m.q) return m.q;
  return m.ll ? `${m.ll[0].toFixed(4)}, ${m.ll[1].toFixed(4)}` : 'Map';
}

function ytTime(t: string | null) {
  if (!t) return 0;
  if (/^\d+$/.test(t)) return Number(t);
  const m = t.match(/(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?/);
  return m ? Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0) : 0;
}

/** Known services. Returns null for other websites (which may or may not allow framing). */
export function toEmbed(raw: string): EmbedInfo | null {
  let u: URL;
  try { u = new URL(raw); } catch { return null; }
  const host = u.hostname.replace(/^www\./, '').toLowerCase();
  const path = u.pathname;

  // Maps
  if (isGoogleHost(u.hostname) && path.startsWith('/maps/embed')) return { provider: 'map', url: u.href, title: 'Map', aspect: 4 / 3 };
  const gm = parseGoogleMaps(u);
  if (gm) return { provider: 'map', url: mapEmbedUrl(gm), title: mapTitle(gm), map: gm, aspect: 4 / 3 };
  const osm = parseOsm(u);
  if (osm) return { provider: 'map', url: mapEmbedUrl(osm), title: 'Map', map: osm, aspect: 4 / 3 };

  // Video
  let yt: string | null = null;
  let short = false;
  if (host === 'youtu.be') yt = path.slice(1).split('/')[0];
  else if (/(^|\.)youtube(-nocookie)?\.com$/.test(host)) {
    if (path === '/watch') yt = u.searchParams.get('v');
    else {
      const m = path.match(/^\/(embed|shorts|live|v)\/([\w-]{6,})/);
      if (m) { yt = m[2]; short = m[1] === 'shorts'; }
    }
  }
  if (yt && /^[\w-]{6,}$/.test(yt)) {
    const start = ytTime(u.searchParams.get('t') ?? u.searchParams.get('start'));
    return { provider: 'youtube', url: `https://www.youtube-nocookie.com/embed/${yt}?rel=0${start ? `&start=${start}` : ''}`, title: 'YouTube video', aspect: short ? 9 / 16 : 16 / 9 };
  }
  if (host === 'vimeo.com' || host === 'player.vimeo.com') {
    const m = path.match(/(?:\/video)?\/(\d+)(?:\/([\da-f]+))?/);
    if (m) return { provider: 'vimeo', url: `https://player.vimeo.com/video/${m[1]}${m[2] ? `?h=${m[2]}` : ''}`, title: 'Vimeo video', aspect: 16 / 9 };
  }
  if (host === 'loom.com') {
    const m = path.match(/\/(share|embed)\/([\da-f]+)/);
    if (m) return { provider: 'loom', url: `https://www.loom.com/embed/${m[2]}`, title: 'Loom video', aspect: 16 / 9 };
  }
  // Audio
  if (host === 'open.spotify.com') {
    const m = path.match(/^\/(?:intl-[a-z-]+\/)?(?:embed\/)?(track|album|playlist|episode|show|artist)\/([A-Za-z0-9]+)/);
    if (m) return { provider: 'spotify', url: `https://open.spotify.com/embed/${m[1]}/${m[2]}`, title: 'Spotify', aspect: m[1] === 'track' || m[1] === 'episode' ? 4.2 : 1.2 };
  }
  // Design & docs
  if (host === 'figma.com' && /^\/(file|design|proto|board|slides)\//.test(path)) {
    return { provider: 'figma', url: `https://www.figma.com/embed?embed_host=share&url=${encodeURIComponent(u.href)}`, title: 'Figma file', aspect: 16 / 10 };
  }
  if (host === 'docs.google.com') {
    const m = path.match(/^\/(document|spreadsheets|presentation|forms)\/d\/(e\/)?([\w-]+)/);
    if (m) {
      const kind = m[1];
      const id = (m[2] ?? '') + m[3];
      const url = kind === 'presentation' ? `https://docs.google.com/presentation/d/${id}/embed`
        : kind === 'forms' ? `https://docs.google.com/forms/d/${id}/viewform?embedded=true`
          : `https://docs.google.com/${kind}/d/${id}/preview`;
      const title = { document: 'Google Doc', spreadsheets: 'Google Sheet', presentation: 'Google Slides', forms: 'Google Form' }[kind] ?? 'Google file';
      return { provider: 'google', url, title, aspect: kind === 'presentation' ? 16 / 9.6 : 3 / 4 };
    }
  }
  if (host === 'drive.google.com') {
    const m = path.match(/\/file\/d\/([\w-]+)/);
    if (m) return { provider: 'google', url: `https://drive.google.com/file/d/${m[1]}/preview`, title: 'Google Drive file', aspect: 4 / 3 };
  }
  if (host === 'codepen.io') {
    const m = path.match(/^\/([\w-]+)\/(?:pen|embed)\/([\w]+)/);
    if (m) return { provider: 'codepen', url: `https://codepen.io/${m[1]}/embed/${m[2]}?default-tab=result`, title: 'CodePen', aspect: 16 / 10 };
  }
  return null;
}

/** Only https pages may be loaded in a frame. */
export function safeEmbedUrl(url: string | undefined) {
  if (!url) return null;
  try {
    const u = new URL(url);
    return u.protocol === 'https:' ? u.href : null;
  } catch {
    return null;
  }
}

export const hostOf = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return url; } };
