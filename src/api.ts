import type Anthropic from '@anthropic-ai/sdk';
import type { Comment, Design, DesignSummary, Presence, ShareLink, Upload, User } from './lib/types';

export class ApiError extends Error {
  constructor(public status: number, message: string, public data: Record<string, unknown> = {}) {
    super(message);
  }
}

/** Share-link credentials used for designs opened through a link. */
export const shareAuth: { token: string | null; password: string | null } = { token: null, password: null };

function headers(extra: Record<string, string> = {}) {
  const h: Record<string, string> = { ...extra };
  if (shareAuth.token) h['X-Share-Token'] = shareAuth.token;
  if (shareAuth.password) h['X-Share-Password'] = encodeURIComponent(shareAuth.password);
  return h;
}

export async function api<T = unknown>(path: string, opts: { method?: string; body?: unknown; raw?: BodyInit; headers?: Record<string, string>; signal?: AbortSignal } = {}): Promise<T> {
  const init: RequestInit = { method: opts.method || (opts.body !== undefined || opts.raw ? 'POST' : 'GET'), credentials: 'same-origin', signal: opts.signal };
  if (opts.raw !== undefined) {
    init.body = opts.raw;
    init.headers = headers(opts.headers);
  } else if (opts.body !== undefined) {
    init.body = JSON.stringify(opts.body);
    init.headers = headers({ 'Content-Type': 'application/json', ...opts.headers });
  } else init.headers = headers(opts.headers);
  let res: Response;
  try {
    res = await fetch('/api' + path, init);
  } catch (e) {
    if ((e as Error)?.name === 'AbortError') throw e;
    throw new ApiError(0, 'Cannot reach the server. Check your connection.');
  }
  const text = await res.text();
  let data: Record<string, unknown> = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { error: text };
  }
  if (!res.ok) throw new ApiError(res.status, String(data.error || res.statusText), data);
  return data as T;
}

export const Auth = {
  me: () => api<{ user: User | null }>('/auth/me'),
  login: (email: string, password: string) => api<{ user: User }>('/auth/login', { body: { email, password } }),
  signup: (name: string, email: string, password: string) => api<{ user: User }>('/auth/signup', { body: { name, email, password } }),
  logout: () => api('/auth/logout', { method: 'POST', body: {} }),
  update: (patch: Partial<User> & { currentPassword?: string; newPassword?: string }) => api<{ user: User }>('/auth/me', { method: 'PATCH', body: patch }),
};

export const Designs = {
  list: (filter = 'all', q = '', folder?: string) =>
    api<{ designs: DesignSummary[] }>(`/designs?filter=${filter}&q=${encodeURIComponent(q)}${folder ? `&folder=${folder}` : ''}`),
  create: (title: string, content: Design, kind = 'design') =>
    api<{ design: DesignSummary }>('/designs', { body: { title, width: content.width, height: content.height, kind, content } }),
  get: (id: string, count = false) => api<{ design: DesignSummary; content: Design; link: { role: string; allowDownload: boolean } | null }>(`/designs/${id}${count ? '?count=1' : ''}`),
  save: (id: string, content: Design, baseVersion: number, clientId: string, title?: string) =>
    api<{ version: number; updatedAt: number }>(`/designs/${id}`, { method: 'PUT', body: { content, baseVersion, clientId, title } }),
  patch: (id: string, patch: Partial<{ title: string; starred: boolean; trashed: boolean; folderId: string | null; thumbnail: string }>) =>
    api<{ design: DesignSummary }>(`/designs/${id}`, { method: 'PATCH', body: patch }),
  remove: (id: string) => api(`/designs/${id}`, { method: 'DELETE' }),
  duplicate: (id: string, title?: string) => api<{ design: DesignSummary }>(`/designs/${id}/duplicate`, { body: { title } }),
  versions: (id: string) => api<{ versions: { id: string; version: number; label: string | null; createdAt: number; authorName: string | null }[] }>(`/designs/${id}/versions`),
  version: (id: string, vid: string) => api<{ content: Design }>(`/designs/${id}/versions/${vid}`),
  saveVersion: (id: string, label: string) => api(`/designs/${id}/versions`, { body: { label } }),
  restoreVersion: (id: string, vid: string) => api<{ version: number; content: Design }>(`/designs/${id}/versions/${vid}/restore`, { body: {} }),
  deleteVersion: (id: string, vid: string) => api(`/designs/${id}/versions/${vid}`, { method: 'DELETE' }),
  links: (id: string) => api<{ links: ShareLink[] }>(`/designs/${id}/links`),
  createLink: (id: string, body: { role: ShareLink['role']; label?: string; password?: string; expiresAt?: number | null; allowDownload?: boolean }) =>
    api<{ link: ShareLink }>(`/designs/${id}/links`, { body }),
  updateLink: (id: string, lid: string, body: Partial<{ label: string; password: string | null; expiresAt: number | null; allowDownload: boolean; regenerate: boolean }>) =>
    api<{ link: ShareLink }>(`/designs/${id}/links/${lid}`, { method: 'PATCH', body }),
  deleteLink: (id: string, lid: string) => api(`/designs/${id}/links/${lid}`, { method: 'DELETE' }),
  collaborators: (id: string) => api<{ owner: User; collaborators: (User & { role: string })[] }>(`/designs/${id}/collaborators`),
  addCollaborator: (id: string, email: string, role: string) => api(`/designs/${id}/collaborators`, { body: { email, role } }),
  removeCollaborator: (id: string, uid: string) => api(`/designs/${id}/collaborators/${uid}`, { method: 'DELETE' }),
  comments: (id: string) => api<{ comments: Comment[] }>(`/designs/${id}/comments`),
  addComment: (id: string, body: Partial<Comment> & { body: string; guestName?: string }) => api<{ id: string }>(`/designs/${id}/comments`, { body }),
  resolveComment: (id: string, cid: string, resolved: boolean) => api(`/designs/${id}/comments/${cid}`, { method: 'PATCH', body: { resolved } }),
  deleteComment: (id: string, cid: string) => api(`/designs/${id}/comments/${cid}`, { method: 'DELETE' }),
  presence: (id: string, clientId: string, pageId: string, selection: string[]) =>
    api<{ presence: Presence[] }>(`/designs/${id}/presence`, { body: { clientId, pageId, selection } }),
  folders: () => api<{ folders: { id: string; name: string }[] }>('/designs/folders/all'),
  createFolder: (name: string) => api<{ folder: { id: string; name: string } }>('/designs/folders/all', { body: { name } }),
  renameFolder: (id: string, name: string) => api(`/designs/folders/${id}`, { method: 'PATCH', body: { name } }),
  deleteFolder: (id: string) => api(`/designs/folders/${id}`, { method: 'DELETE' }),
};

export const Share = {
  open: (token: string, password?: string) =>
    api<{ link: { role: ShareLink['role']; level: string; allowDownload: boolean; label: string | null }; design: DesignSummary; content: Design }>(
      `/share/${token}${password ? `?pw=${encodeURIComponent(password)}` : ''}`,
    ),
  copy: (token: string, password?: string) =>
    api<{ design: DesignSummary }>(`/share/${token}/copy${password ? `?pw=${encodeURIComponent(password)}` : ''}`, { body: {} }),
};

export const Uploads = {
  list: (kind?: string) => api<{ uploads: Upload[] }>(`/uploads${kind ? `?kind=${kind}` : ''}`),
  upload: (file: Blob, name: string, designId?: string, size?: { width: number; height: number }) =>
    api<{ upload: Upload }>('/uploads', {
      raw: file,
      headers: {
        'Content-Type': file.type || 'application/octet-stream',
        'X-Filename': encodeURIComponent(name),
        ...(designId ? { 'X-Design-Id': designId } : {}),
        ...(size ? { 'X-Width': String(size.width), 'X-Height': String(size.height) } : {}),
      },
    }),
  importUrl: (url: string, designId?: string, name?: string) =>
    api<{ upload: Upload }>('/uploads/import', { body: { url, name }, headers: designId ? { 'X-Design-Id': designId } : {} }),
  remove: (id: string) => api(`/uploads/${id}`, { method: 'DELETE' }),
};

export interface IconItem {
  prefix: string;
  name: string;
  body: string;
  width: number;
  height: number;
  palette: boolean;
}
export interface IconSet {
  prefix: string;
  group: string;
  name: string;
  total: number;
  author: string;
  license: string;
  licenseUrl: string;
  palette: boolean;
}

export const Assets = {
  iconSets: () => api<{ sets: IconSet[] }>('/icons/sets'),
  icons: (q: string, group: string, offset = 0, limit = 60, prefix?: string) =>
    api<{ total: number; items: IconItem[] }>(`/icons/search?q=${encodeURIComponent(q)}&group=${group}&offset=${offset}&limit=${limit}${prefix ? `&prefix=${prefix}` : ''}`),
  brand: () => api<{ brand: BrandKit }>('/brand'),
  saveBrand: (brand: BrandKit) => api<{ brand: BrandKit }>('/brand', { method: 'PUT', body: { brand } }),
};

export interface BrandKit {
  colors: string[];
  fonts: { heading: string; body: string };
  logos: { url: string; name: string }[];
  palettes: { name: string; colors: string[] }[];
}

export interface PhotoItem {
  id: string;
  thumb: string;
  url: string;
  width: number;
  height: number;
  title?: string;
  creator?: string;
  license?: string;
  source?: string;
}

/** Free photo search: Openverse (CC licensed) directly from the browser, with server fallback, then Wikimedia Commons. */
export async function searchPhotos(q: string, page = 1): Promise<{ items: PhotoItem[]; provider: string }> {
  const query = q.trim() || 'nature';
  try {
    const r = await fetch(`https://api.openverse.org/v1/images/?q=${encodeURIComponent(query)}&page=${page}&page_size=30`);
    if (r.ok) {
      const j = await r.json();
      return {
        provider: 'Openverse',
        items: (j.results || []).map((p: Record<string, unknown>) => ({
          id: 'ov_' + p.id,
          thumb: (p.thumbnail as string) || (p.url as string),
          url: p.url as string,
          width: (p.width as number) || 1200,
          height: (p.height as number) || 800,
          title: p.title as string,
          creator: p.creator as string,
          license: `${String(p.license || '').toUpperCase()} ${p.license_version || ''}`.trim(),
          source: p.foreign_landing_url as string,
        })),
      };
    }
  } catch { /* try fallbacks */ }
  try {
    const j = await api<{ items: PhotoItem[] }>(`/photos/search?q=${encodeURIComponent(query)}&page=${page}`);
    if (j.items.length) return { items: j.items, provider: 'Openverse' };
  } catch { /* fall through */ }
  try {
    const url = `https://commons.wikimedia.org/w/api.php?action=query&format=json&origin=*&generator=search&gsrsearch=${encodeURIComponent(query + ' filetype:bitmap')}&gsrnamespace=6&gsrlimit=30&gsroffset=${(page - 1) * 30}&prop=imageinfo&iiprop=url|size|extmetadata&iiurlwidth=400`;
    const r = await fetch(url);
    const j = await r.json();
    const pages = Object.values(j.query?.pages || {}) as Record<string, unknown>[];
    return {
      provider: 'Wikimedia Commons',
      items: pages
        .map((p) => {
          const ii = (p.imageinfo as Record<string, unknown>[] | undefined)?.[0];
          if (!ii) return null;
          const meta = ii.extmetadata as Record<string, { value: string }> | undefined;
          return {
            id: 'wm_' + p.pageid,
            thumb: ii.thumburl as string,
            url: ii.url as string,
            width: ii.width as number,
            height: ii.height as number,
            title: String(p.title || '').replace(/^File:/, ''),
            creator: meta?.Artist?.value?.replace(/<[^>]+>/g, ''),
            license: meta?.LicenseShortName?.value,
            source: ii.descriptionurl as string,
          };
        })
        .filter(Boolean) as PhotoItem[],
    };
  } catch {
    return { items: [], provider: 'none' };
  }
}

/** Free, curated photos from Lorem Picsum (Unsplash licence) — used for "featured" photos when no search is typed. */
export function featuredPhotos(page = 1): PhotoItem[] {
  const ids = [1015, 1016, 1018, 1019, 1020, 1021, 1022, 1023, 1024, 1025, 1027, 1028, 1029, 1031, 1035, 1036, 1037, 1038, 1039, 1040, 1041, 1042, 1043, 1044, 1045, 1047, 1048, 1049, 1050, 1051, 1052, 1053, 1054, 1055, 1056, 1057, 1058, 1059, 1060, 1061, 1062, 1063, 1064, 1065, 1066, 1067, 1068, 1069, 1070, 1071, 1072, 1073, 1074, 1075, 1076, 1077, 1078, 1079, 1080, 1081, 1082, 1083, 1084, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 52, 53, 54, 55, 56, 57, 58, 59, 60];
  return ids.slice((page - 1) * 30, page * 30).map((id) => ({
    id: 'ps_' + id,
    thumb: `https://picsum.photos/id/${id}/400/267`,
    url: `https://picsum.photos/id/${id}/1920/1280`,
    width: 1920,
    height: 1280,
    creator: 'Unsplash via Lorem Picsum',
    license: 'Unsplash License',
  }));
}

export async function searchOnlineIcons(q: string, limit = 64): Promise<IconItem[]> {
  try {
    const r = await fetch(`https://api.iconify.design/search?query=${encodeURIComponent(q)}&limit=${limit}`);
    if (!r.ok) return [];
    const j = (await r.json()) as { icons: string[] };
    const byPrefix = new Map<string, string[]>();
    for (const full of j.icons || []) {
      const [prefix, name] = full.split(':');
      byPrefix.set(prefix, [...(byPrefix.get(prefix) || []), name]);
    }
    const out: IconItem[] = [];
    await Promise.all(
      [...byPrefix.entries()].map(async ([prefix, names]) => {
        const rr = await fetch(`https://api.iconify.design/${prefix}.json?icons=${names.join(',')}`);
        if (!rr.ok) return;
        const data = await rr.json();
        for (const n of names) {
          const ic = data.icons?.[n];
          if (!ic) continue;
          out.push({
            prefix,
            name: n,
            body: ic.body,
            width: ic.width || data.width || 24,
            height: ic.height || data.height || 24,
            palette: !/currentColor/.test(ic.body),
          });
        }
      }),
    );
    return out;
  } catch {
    return [];
  }
}

// ─────────── layouts ───────────
import type { SavedLayout } from './lib/layouts';
export const Layouts = {
  list: () => api<{ layouts: SavedLayout[] }>('/layouts'),
  create: (name: string, width: number, height: number, page: SavedLayout['page']) => api<{ layout: SavedLayout }>('/layouts', { body: { name, width, height, page } }),
  rename: (id: string, name: string) => api<{ layout: SavedLayout }>(`/layouts/${id}`, { method: 'PATCH', body: { name } }),
  remove: (id: string) => api(`/layouts/${id}`, { method: 'DELETE' }),
};

// ─────────── Claude AI ───────────
export interface AIStatus {
  connected: boolean;
  keyHint: string | null;
  tier: 'economy' | 'balanced' | 'best';
  tiers: Record<string, { label: string; input: number; output: number }>;
  monthlyCapUsd: number;
  usage: { month: string; requests: number; inputTokens: number; outputTokens: number; costUsd: number };
  /** Which AI the user gets: their own key, free AI services, the site's Claude allowance, or on-device AI. */
  mode?: 'own' | 'free' | 'shared' | 'local';
  shared?: { configured: boolean; available: boolean; reason: string | null; label: string; todayLeftPct: number };
  /** Free AI services (Google Gemini, Groq, ...): requests left today for this user. */
  free?: { configured: boolean; available: boolean; reason: string | null; label: string; left: number; limit: number };
}
export const AI = {
  status: () => api<AIStatus>('/ai/status'),
  connect: (apiKey: string) => api<AIStatus>('/ai/key', { body: { apiKey } }),
  disconnect: () => api<AIStatus>('/ai/key', { method: 'DELETE' }),
  settings: (patch: { tier?: string; monthlyCapUsd?: number }) => api<AIStatus>('/ai/settings', { method: 'PATCH', body: patch }),
  write: (body: { prompt: string; kind: string; tone?: string; context?: string }) =>
    api<{ text?: string; title?: string; bullets?: string[]; cached: boolean }>('/ai/write', { body }),
  rewrite: (text: string, mode: string, language?: string) => api<{ text: string; cached: boolean }>('/ai/rewrite', { body: { text, mode, language } }),
  proofread: (items: { id: string; text: string }[]) =>
    api<{ fixes: { id: string; before: string; text: string }[]; cached: boolean }>('/ai/proofread', { body: { items } }),
  /** One step of the design assistant: Claude's next message (text and tool calls). */
  agent: (messages: Anthropic.Beta.BetaMessageParam[], signal?: AbortSignal) =>
    api<{ content: Anthropic.Beta.BetaContentBlock[]; stop_reason: string | null; model: string; costUsd: number; provider?: string }>('/ai/agent', { body: { messages }, signal }),
};

export interface LinkInfo { finalUrl: string; embeddable: boolean | null; title: string | null; description: string | null; image: string | null; siteName: string | null }
export const Embeds = {
  info: (url: string) => api<LinkInfo>(`/embed/info?url=${encodeURIComponent(url)}`),
};
