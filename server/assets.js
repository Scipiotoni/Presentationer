// Free asset library: ~50k open-source icons/illustrations/logos bundled offline,
// searchable server-side, plus a proxy for free photo search (Openverse, Wikimedia).
import { Router } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { one, run, now } from './db.js';
import { h, bad, cleanStr, unauthorized } from './util.js';

const require = createRequire(import.meta.url);

export const SETS = [
  // group: icons (single color, recolorable)
  { prefix: 'lucide', group: 'icons' },
  { prefix: 'tabler', group: 'icons' },
  { prefix: 'ph', group: 'icons' },
  { prefix: 'mdi', group: 'icons' },
  { prefix: 'carbon', group: 'icons' },
  { prefix: 'fa6-solid', group: 'icons' },
  { prefix: 'icon-park', group: 'icons' },
  { prefix: 'game-icons', group: 'icons' },
  { prefix: 'healthicons', group: 'icons' },
  // group: illustrations / stickers (multi color)
  { prefix: 'fluent-emoji-flat', group: 'illustrations' },
  { prefix: 'streamline-plump-color', group: 'illustrations' },
  { prefix: 'streamline-ultimate-color', group: 'illustrations' },
  { prefix: 'streamline-emojis', group: 'illustrations' },
  { prefix: 'flat-color-icons', group: 'illustrations' },
  { prefix: 'circle-flags', group: 'illustrations' },
  // group: logos
  { prefix: 'logos', group: 'logos' },
  { prefix: 'simple-icons', group: 'logos' },
  { prefix: 'fa6-brands', group: 'logos' },
];

function pkgDir(prefix) {
  return path.dirname(require.resolve(`@iconify-json/${prefix}/package.json`));
}

const setInfo = new Map();
for (const s of SETS) {
  try {
    const info = JSON.parse(fs.readFileSync(path.join(pkgDir(s.prefix), 'info.json'), 'utf8'));
    setInfo.set(s.prefix, {
      ...s,
      name: info.name,
      total: info.total,
      author: info.author?.name,
      license: info.license?.title,
      licenseUrl: info.license?.url,
      palette: !!info.palette,
      samples: info.samples || [],
    });
  } catch {
    // Set not installed: skip silently.
  }
}

// ---- lazy loading with a small LRU for full icon bodies ----
const loaded = new Map(); // prefix -> parsed json
function loadSet(prefix) {
  let j = loaded.get(prefix);
  if (j) {
    loaded.delete(prefix);
    loaded.set(prefix, j);
    return j;
  }
  j = JSON.parse(fs.readFileSync(path.join(pkgDir(prefix), 'icons.json'), 'utf8'));
  loaded.set(prefix, j);
  while (loaded.size > 8) loaded.delete(loaded.keys().next().value);
  return j;
}

// Search index: [{prefix, name, words, cat}] built once on first use.
let index = null;
function buildIndex() {
  if (index) return index;
  index = [];
  for (const prefix of setInfo.keys()) {
    const j = loadSet(prefix);
    let cats = {};
    try {
      const meta = JSON.parse(fs.readFileSync(path.join(pkgDir(prefix), 'metadata.json'), 'utf8'));
      for (const [cat, names] of Object.entries(meta.categories || {})) for (const n of names) cats[n] = cat.toLowerCase();
    } catch { /* no metadata */ }
    // Phosphor and similar sets ship weight variants: only index the base names to reduce duplicates.
    const skipSuffix = prefix === 'ph' ? /-(thin|light|bold|duotone)$/ : null;
    for (const name of Object.keys(j.icons)) {
      if (skipSuffix && skipSuffix.test(name)) continue;
      if (j.icons[name].hidden) continue;
      index.push({ prefix, name, words: name.split(/[-_]/), cat: cats[name] || '' });
    }
  }
  return index;
}

function iconOut(prefix, name) {
  const j = loadSet(prefix);
  let icon = j.icons[name];
  let realName = name;
  if (!icon && j.aliases?.[name]) {
    realName = j.aliases[name].parent;
    icon = j.icons[realName];
  }
  if (!icon) return null;
  return {
    prefix,
    name,
    body: icon.body,
    width: icon.width || j.width || 16,
    height: icon.height || j.height || 16,
    palette: setInfo.get(prefix)?.palette || false,
  };
}

const SYNONYMS = {
  person: ['user', 'people', 'man', 'woman'], people: ['users', 'person', 'group'], money: ['cash', 'dollar', 'coin', 'currency'],
  happy: ['smile', 'grin', 'joy'], sad: ['cry', 'frown'], love: ['heart'], home: ['house'], mail: ['email', 'envelope'],
  phone: ['call', 'mobile'], car: ['vehicle', 'auto'], chart: ['graph', 'analytics'], idea: ['bulb', 'lightbulb'],
  time: ['clock', 'watch'], cat: ['kitten'], dog: ['puppy'], food: ['meal', 'restaurant', 'pizza'],
  delete: ['trash', 'bin'], settings: ['gear', 'cog'], success: ['check', 'tick'], star: ['favorite'],
};

function search(q, group, prefix) {
  const idx = buildIndex();
  const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
  const pool = idx.filter((e) => (!prefix || e.prefix === prefix) && (!group || group === 'all' || setInfo.get(e.prefix)?.group === group));
  if (!terms.length) return pool;
  const scored = [];
  for (const e of pool) {
    let score = 0;
    let all = true;
    for (const t of terms) {
      const alts = [t, ...(SYNONYMS[t] || [])];
      let best = 0;
      for (const a of alts) {
        const w = a === t ? 1 : 0.6;
        if (e.name === a) best = Math.max(best, 10 * w);
        else if (e.words.includes(a)) best = Math.max(best, 6 * w);
        else if (e.words.some((x) => x.startsWith(a))) best = Math.max(best, 3 * w);
        else if (e.name.includes(a)) best = Math.max(best, 1.5 * w);
        else if (e.cat.includes(a)) best = Math.max(best, 1 * w);
      }
      if (!best) { all = false; break; }
      score += best;
    }
    if (all) scored.push([score - e.words.length * 0.1, e]);
  }
  scored.sort((a, b) => b[0] - a[0]);
  return scored.map((s) => s[1]);
}

function featured(group, prefix) {
  // Interleave samples + first icons of each set so the browse view looks varied.
  const prefixes = [...setInfo.values()].filter((s) => (!prefix || s.prefix === prefix) && (!group || group === 'all' || s.group === group));
  const lists = prefixes.map((s) => {
    const j = loadSet(s.prefix);
    const names = [...new Set([...(s.samples || []), ...Object.keys(j.icons)])].filter((n) => !(s.prefix === 'ph' && /-(thin|light|bold|duotone)$/.test(n)));
    return names.map((name) => ({ prefix: s.prefix, name }));
  });
  if (prefix) return lists[0] || [];
  const out = [];
  const max = Math.max(0, ...lists.map((l) => l.length));
  for (let i = 0; i < max && out.length < 3000; i++) for (const l of lists) if (l[i]) out.push(l[i]);
  return out;
}

export const assetsRouter = Router();

assetsRouter.get('/icons/sets', (_req, res) => {
  res.json({ sets: [...setInfo.values()].map(({ samples, ...s }) => s) });
});

assetsRouter.get('/icons/search', h(async (req, res) => {
  const q = cleanStr(req.query.q, 100);
  const group = cleanStr(req.query.group, 20) || 'all';
  const prefix = cleanStr(req.query.prefix, 40) || null;
  if (prefix && !setInfo.has(prefix)) throw bad('Unknown icon set');
  const offset = Math.max(0, Number(req.query.offset) || 0);
  const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 60));
  const results = q ? search(q, group, prefix) : featured(group, prefix);
  const items = results.slice(offset, offset + limit).map((e) => iconOut(e.prefix, e.name)).filter(Boolean);
  res.set('Cache-Control', 'public, max-age=3600');
  res.json({ total: results.length, items });
}));

assetsRouter.get('/icons/svg/:prefix/:name', h(async (req, res) => {
  if (!setInfo.has(req.params.prefix)) throw bad('Unknown icon set');
  const ic = iconOut(req.params.prefix, req.params.name.replace(/\.svg$/, ''));
  if (!ic) return res.status(404).end();
  res.set({ 'Content-Type': 'image/svg+xml', 'Cache-Control': 'public, max-age=604800' });
  res.send(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${ic.width} ${ic.height}" width="${ic.width}" height="${ic.height}">${ic.body}</svg>`);
}));

// ---- free photos (server-side fallback when the browser cannot call the providers directly) ----
assetsRouter.get('/photos/search', h(async (req, res) => {
  const q = cleanStr(req.query.q, 100) || 'nature';
  const page = Math.max(1, Math.min(50, Number(req.query.page) || 1));
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 12000);
  try {
    const r = await fetch(`https://api.openverse.org/v1/images/?q=${encodeURIComponent(q)}&page=${page}&page_size=30&license_type=all-cc`, {
      signal: ctrl.signal,
      headers: { 'User-Agent': 'Presentationer/1.0' },
    });
    if (!r.ok) throw new Error('openverse ' + r.status);
    const j = await r.json();
    res.set('Cache-Control', 'public, max-age=3600');
    res.json({
      provider: 'openverse',
      total: j.result_count,
      items: (j.results || []).map((p) => ({
        id: 'ov_' + p.id, thumb: p.thumbnail || p.url, url: p.url, width: p.width, height: p.height,
        title: p.title, creator: p.creator, license: `${p.license?.toUpperCase?.() || ''} ${p.license_version || ''}`.trim(),
        source: p.foreign_landing_url,
      })),
    });
  } catch {
    res.status(502).json({ error: 'Photo search is unavailable from the server right now', items: [] });
  } finally {
    clearTimeout(timer);
  }
}));

// ---- brand kit ----
const DEFAULT_BRAND = { colors: ['#7c3aed', '#0f172a', '#f8fafc', '#f59e0b', '#10b981'], fonts: { heading: 'Poppins', body: 'Inter' }, logos: [], palettes: [] };
assetsRouter.get('/brand', (req, res) => {
  if (!req.user) return res.json({ brand: DEFAULT_BRAND });
  const row = one('SELECT data FROM brand_kits WHERE user_id = ?', req.user.id);
  res.json({ brand: row ? JSON.parse(row.data) : DEFAULT_BRAND });
});
assetsRouter.put('/brand', h(async (req, res) => {
  if (!req.user) throw unauthorized();
  const b = req.body?.brand;
  if (!b || typeof b !== 'object') throw bad('Invalid brand kit');
  const json = JSON.stringify(b);
  if (json.length > 200_000) throw bad('Brand kit too large');
  run(`INSERT INTO brand_kits (user_id, data, updated_at) VALUES (?,?,?)
    ON CONFLICT(user_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`, req.user.id, json, now());
  res.json({ brand: b });
}));

// Warm the index in the background so the first search is fast.
setTimeout(() => { try { buildIndex(); } catch (e) { console.error('icon index failed', e); } }, 500).unref();
