import { Router } from 'express';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import dns from 'node:dns/promises';
import net from 'node:net';
import { one, all, run, now, UPLOAD_DIR } from './db.js';
import { id, h, bad, forbidden, unauthorized, notFound, cleanStr, HttpError, rateLimit } from './util.js';
import { getAccess, rank } from './access.js';
import * as persist from './persist.js';

export const uploadsRouter = Router();

const MAX_UPLOAD = 200 * 1024 * 1024;
const EXT_BY_MIME = {
  'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp', 'image/svg+xml': 'svg',
  'image/avif': 'avif', 'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov', 'audio/mpeg': 'mp3',
  'audio/wav': 'wav', 'audio/ogg': 'ogg', 'audio/mp4': 'm4a', 'font/ttf': 'ttf', 'font/otf': 'otf', 'font/woff': 'woff',
  'font/woff2': 'woff2',
};
const MIME_BY_EXT = Object.fromEntries(Object.entries(EXT_BY_MIME).map(([m, e]) => [e, m]));

function kindOf(mime) {
  if (mime.startsWith('image/')) return 'image';
  if (mime.startsWith('video/')) return 'video';
  if (mime.startsWith('audio/')) return 'audio';
  if (mime.startsWith('font/')) return 'font';
  return null;
}

function normalizeMime(mime, filename) {
  mime = String(mime || '').split(';')[0].trim().toLowerCase();
  const ext = path.extname(filename || '').slice(1).toLowerCase();
  if (!EXT_BY_MIME[mime] && MIME_BY_EXT[ext]) mime = MIME_BY_EXT[ext];
  if (mime === 'application/x-font-ttf' || mime === 'application/font-sfnt') mime = 'font/ttf';
  if (mime === 'application/font-woff') mime = 'font/woff';
  return mime;
}

function out(u) {
  return {
    id: u.id, kind: u.kind, mime: u.mime, name: u.name, url: `/uploads/${u.file}`, size: u.size,
    width: u.width, height: u.height, createdAt: u.created_at,
  };
}

/** Who is uploading: a logged-in user, or an edit-link guest uploading into a specific design. */
function uploadOwner(req) {
  const designId = cleanStr(req.headers['x-design-id'] || req.query.designId, 64) || null;
  if (req.user) return { ownerId: req.user.id, designId };
  if (designId) {
    const { role } = getAccess(req, designId, { minRole: 'edit' });
    if (rank(role) >= rank('edit')) return { ownerId: null, designId };
  }
  throw unauthorized('Log in to upload files');
}

function store(buf, mime, name, ownerId, designId, width, height) {
  const kind = kindOf(mime);
  const ext = EXT_BY_MIME[mime];
  if (!kind || !ext) throw bad('Unsupported file type. Use images, videos, audio or fonts.');
  if (mime === 'image/svg+xml') {
    const s = buf.toString('utf8');
    if (/<script|on\w+\s*=|javascript:/i.test(s)) throw bad('This SVG contains scripts and was rejected');
  }
  if (persist.enabled && buf.length > persist.MAX_BLOB) {
    throw bad(`Files up to ${Math.round(persist.MAX_BLOB / 1048576)} MB can be stored on this server`);
  }
  const uid = id();
  const file = `${uid}.${ext}`;
  fs.writeFileSync(path.join(UPLOAD_DIR, file), buf);
  persist.saveFile(file, buf);
  run(`INSERT INTO uploads (id, owner_id, design_id, kind, mime, name, file, size, width, height, created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?)`, uid, ownerId, designId, kind, mime, name.slice(0, 200), file, buf.length,
    Number(width) || null, Number(height) || null, now());
  return out(one('SELECT * FROM uploads WHERE id = ?', uid));
}

uploadsRouter.post('/', express.raw({ type: () => true, limit: MAX_UPLOAD }), h(async (req, res) => {
  const { ownerId, designId } = uploadOwner(req);
  const name = decodeURIComponent(String(req.headers['x-filename'] || 'upload'));
  const mime = normalizeMime(req.headers['content-type'], name);
  if (!Buffer.isBuffer(req.body) || !req.body.length) throw bad('Empty upload');
  res.json({ upload: store(req.body, mime, name, ownerId, designId, req.headers['x-width'], req.headers['x-height']) });
}));

uploadsRouter.get('/', h(async (req, res) => {
  if (!req.user) return res.json({ uploads: [] });
  const kind = cleanStr(req.query.kind, 20);
  const rows = kind
    ? all('SELECT * FROM uploads WHERE owner_id = ? AND kind = ? ORDER BY created_at DESC LIMIT 500', req.user.id, kind)
    : all('SELECT * FROM uploads WHERE owner_id = ? ORDER BY created_at DESC LIMIT 500', req.user.id);
  res.json({ uploads: rows.map(out) });
}));

uploadsRouter.patch('/:id', h(async (req, res) => {
  if (!req.user) throw unauthorized();
  const u = one('SELECT * FROM uploads WHERE id = ?', req.params.id);
  if (!u || u.owner_id !== req.user.id) throw notFound();
  if (req.body?.width) run('UPDATE uploads SET width = ?, height = ? WHERE id = ?', Number(req.body.width) || null, Number(req.body.height) || null, u.id);
  if (req.body?.name) run('UPDATE uploads SET name = ? WHERE id = ?', cleanStr(req.body.name, 200), u.id);
  res.json({ upload: out(one('SELECT * FROM uploads WHERE id = ?', u.id)) });
}));

uploadsRouter.delete('/:id', h(async (req, res) => {
  if (!req.user) throw unauthorized();
  const u = one('SELECT * FROM uploads WHERE id = ?', req.params.id);
  if (!u || u.owner_id !== req.user.id) throw notFound();
  run('DELETE FROM uploads WHERE id = ?', u.id);
  // Keep the file on disk: designs (and copies made from share links) may still reference it.
  res.json({ ok: true });
}));

// ---------- remote fetching (import from URL / CORS proxy for exports) ----------
function isPrivateIp(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  const v = ip.toLowerCase();
  return v === '::1' || v === '::' || v.startsWith('fc') || v.startsWith('fd') || v.startsWith('fe80') || v.startsWith('::ffff:');
}

export async function assertPublicUrl(rawUrl) {
  let u;
  try { u = new URL(rawUrl); } catch { throw bad('Invalid URL'); }
  if (!['http:', 'https:'].includes(u.protocol)) throw bad('Only http(s) URLs are allowed');
  const host = u.hostname.replace(/^\[|\]$/g, '');
  const addrs = net.isIP(host) ? [host] : (await dns.lookup(host, { all: true }).catch(() => [])).map((a) => a.address);
  if (!addrs.length) throw bad('Could not resolve that address');
  if (addrs.some(isPrivateIp)) throw forbidden('That address is not allowed');
  return u;
}

/** Fetches a public URL with SSRF protection (every redirect hop is re-validated) and a size cap. */
async function safeFetch(rawUrl, maxBytes = 30 * 1024 * 1024) {
  let u = await assertPublicUrl(rawUrl);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);
  try {
    let r;
    for (let hop = 0; hop < 5; hop++) {
      r = await fetch(u, { signal: ctrl.signal, redirect: 'manual', headers: { 'User-Agent': 'VelaStudio/1.0 (+asset import)' } });
      if (r.status >= 300 && r.status < 400 && r.headers.get('location')) {
        u = await assertPublicUrl(new URL(r.headers.get('location'), u).toString());
        continue;
      }
      break;
    }
    if (!r || !r.ok) throw new HttpError(502, `Remote server answered ${r ? r.status : 'nothing'}`);
    const len = Number(r.headers.get('content-length') || 0);
    if (len > maxBytes) throw bad('File is too large');
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length > maxBytes) throw bad('File is too large');
    return { buf, mime: r.headers.get('content-type') || '', finalUrl: u.toString() };
  } catch (e) {
    if (e instanceof HttpError) throw e;
    throw new HttpError(502, 'Could not download that file');
  } finally {
    clearTimeout(timer);
  }
}

uploadsRouter.post('/import', express.json(), h(async (req, res) => {
  const { ownerId, designId } = uploadOwner(req);
  if (!rateLimit('import:' + req.ip, 120, 60e3)) throw new HttpError(429, 'Too many imports, slow down');
  const url = cleanStr(req.body?.url, 4000);
  const { buf, mime, finalUrl } = await safeFetch(url);
  const name = cleanStr(req.body?.name, 200) || decodeURIComponent(path.basename(new URL(finalUrl).pathname)) || 'image';
  const m = normalizeMime(mime, name);
  res.json({ upload: store(buf, m, name, ownerId, designId, req.body?.width, req.body?.height) });
}));

const proxyCache = new Map();
export const proxyRouter = Router();
proxyRouter.get('/', h(async (req, res) => {
  if (!rateLimit('proxy:' + req.ip, 600, 60e3)) throw new HttpError(429, 'Too many requests');
  const url = cleanStr(req.query.url, 4000);
  let hit = proxyCache.get(url);
  if (!hit) {
    const { buf, mime } = await safeFetch(url, 25 * 1024 * 1024);
    const m = String(mime).split(';')[0];
    if (!/^(image|video|font)\//.test(m) && !/^(text\/css|application\/(font|x-font|octet-stream))/.test(m)) throw bad('Only media can be proxied');
    hit = { buf, mime: m };
    proxyCache.set(url, hit);
    if (proxyCache.size > 200) proxyCache.delete(proxyCache.keys().next().value);
  }
  res.set({ 'Content-Type': hit.mime, 'Cache-Control': 'public, max-age=86400', 'Access-Control-Allow-Origin': '*' });
  res.send(hit.buf);
}));
