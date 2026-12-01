// Link info for embeds: follows short links (e.g. maps.app.goo.gl) and checks whether a website
// allows being shown in a frame, plus its title / description / preview image for link cards.
import express from 'express';
import { assertPublicUrl } from './uploads.js';
import { rateLimit, cleanStr, HttpError, h } from './util.js';

export const embedsRouter = express.Router();

const cache = new Map(); // url → { at, data }
const TTL = 6 * 3600e3;

/** Reads the page's <head> (first ~400 KB at most). */
async function readHead(r, max = 400 * 1024) {
  if (!r.body) return '';
  const reader = r.body.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    size += value.length;
    const text = Buffer.concat(chunks).toString('utf8');
    if (size >= max || /<\/head>/i.test(text)) { reader.cancel().catch(() => undefined); break; }
  }
  return Buffer.concat(chunks).toString('utf8');
}

const decodeEntities = (s) => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#(\d+);/g, (_m, n) => String.fromCharCode(Number(n)));

function meta(html, names) {
  for (const n of names) {
    const re = new RegExp(`<meta[^>]+(?:property|name)=["']${n}["'][^>]*>`, 'i');
    const tag = html.match(re)?.[0];
    const content = tag?.match(/content=["']([^"']*)["']/i)?.[1];
    if (content) return decodeEntities(content).trim();
  }
  return null;
}

/** Whether the response lets other sites show it in a frame. */
export function frameable(headers, ourHost) {
  const xfo = (headers.get('x-frame-options') || '').toLowerCase();
  if (xfo.includes('deny') || xfo.includes('sameorigin')) return false;
  const csp = headers.get('content-security-policy') || '';
  const fa = csp.split(';').map((d) => d.trim()).find((d) => d.toLowerCase().startsWith('frame-ancestors'));
  if (fa) {
    const srcs = fa.split(/\s+/).slice(1).map((s) => s.toLowerCase());
    if (srcs.includes('*')) return true;
    if (srcs.includes("'none'")) return false;
    if (!ourHost) return false;
    return srcs.some((src) => {
      if (src === 'https:') return true;
      const host = src.replace(/^https?:\/\//, '').replace(/[:/].*$/, '');
      return host === ourHost || (host.startsWith('*.') && ourHost.endsWith(host.slice(1)));
    });
  }
  return true;
}

embedsRouter.get('/info', h(async (req, res) => {
  const raw = cleanStr(req.query.url, 4000);
  if (!raw) throw new HttpError(400, 'Missing url');
  const hit = cache.get(raw);
  if (hit && Date.now() - hit.at < TTL) return res.json(hit.data);
  if (!rateLimit('embed:' + req.ip, 120, 3600e3)) throw new HttpError(429, 'Too many link checks, try again later');
  let u = await assertPublicUrl(raw);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 10000);
  let data = { finalUrl: u.toString(), embeddable: null, title: null, description: null, image: null, siteName: null };
  try {
    let r;
    for (let hop = 0; hop < 6; hop++) {
      r = await fetch(u, {
        signal: ctrl.signal,
        redirect: 'manual',
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; VelaStudio/1.0; +link preview)', Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.5' },
      });
      const loc = r.headers.get('location');
      if (r.status >= 300 && r.status < 400 && loc) {
        u = await assertPublicUrl(new URL(loc, u).toString());
        continue;
      }
      break;
    }
    data.finalUrl = u.toString();
    if (r && r.ok) {
      data.embeddable = frameable(r.headers, req.get('host')?.split(':')[0]);
      if ((r.headers.get('content-type') || '').includes('html')) {
        const html = await readHead(r);
        const titleTag = decodeEntities(html.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1]?.trim() ?? '');
        data.title = meta(html, ['og:title', 'twitter:title']) ?? (titleTag || null);
        data.description = meta(html, ['og:description', 'description', 'twitter:description']);
        const img = meta(html, ['og:image', 'twitter:image']);
        if (img) { try { data.image = new URL(img, u).toString(); } catch { /* ignore */ } }
        data.siteName = meta(html, ['og:site_name']);
      } else {
        r.body?.cancel().catch(() => undefined);
      }
    }
  } catch {
    // Unreachable from the server: let the browser try the embed.
  } finally {
    clearTimeout(timer);
  }
  for (const k of ['title', 'description', 'siteName']) if (data[k]) data[k] = String(data[k]).slice(0, k === 'description' ? 300 : 160);
  cache.set(raw, { at: Date.now(), data });
  if (cache.size > 2000) cache.delete(cache.keys().next().value);
  res.json(data);
}));
