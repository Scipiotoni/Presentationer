// Optional durable storage for hosts with an ephemeral filesystem (e.g. Render's free plan).
// The SQLite database is snapshotted (gzip) and uploaded files are mirrored into a Supabase
// table through its REST API. On boot the latest snapshot is restored before the DB opens,
// and missing uploads are fetched on demand.
//
// Enable by setting SUPABASE_URL, SUPABASE_KEY (anon / publishable key) and PERSIST_SECRET.
// The table's row-level-security policy only allows requests carrying PERSIST_SECRET.
import fs from 'node:fs';
import zlib from 'node:zlib';

const BASE = (process.env.SUPABASE_URL || '').replace(/\/$/, '');
const KEY = process.env.SUPABASE_KEY || '';
const SECRET = process.env.PERSIST_SECRET || '';
const TABLE = process.env.PERSIST_TABLE || 'presentationer_blobs';

export const enabled = !!(BASE && KEY && SECRET);
/** Largest single upload we mirror (keeps the free 500 MB database comfortable). */
export const MAX_BLOB = Number(process.env.PERSIST_MAX_UPLOAD_MB || 25) * 1024 * 1024;

function headers(extra = {}) {
  const h = { apikey: KEY, 'x-app-secret': SECRET, ...extra };
  if (KEY.startsWith('eyJ')) h.Authorization = `Bearer ${KEY}`; // legacy JWT anon key
  return h;
}

async function request(path, init = {}, attempts = 4) {
  let lastErr;
  for (let i = 0; i < attempts; i++) {
    try {
      const r = await fetch(`${BASE}/rest/v1/${path}`, { ...init, headers: headers(init.headers) });
      if (r.ok) return r;
      lastErr = new Error(`Supabase ${r.status}: ${(await r.text()).slice(0, 300)}`);
      if (r.status < 500 && r.status !== 429) break;
    } catch (e) {
      lastErr = e;
    }
    await new Promise((res) => setTimeout(res, 500 * 2 ** i));
  }
  throw lastErr;
}

export async function getBlob(key) {
  const r = await request(`${TABLE}?key=eq.${encodeURIComponent(key)}&select=data,gz`);
  const rows = await r.json();
  if (!rows.length) return null;
  const buf = Buffer.from(rows[0].data, 'base64');
  return rows[0].gz ? zlib.gunzipSync(buf) : buf;
}

export async function putBlob(key, buf, gz = false) {
  const data = (gz ? zlib.gzipSync(buf, { level: 6 }) : buf).toString('base64');
  await request(TABLE, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify({ key, data, gz, size: buf.length, updated_at: new Date().toISOString() }),
  });
}

/** Downloads the latest database snapshot (if any) before SQLite opens the file. */
export async function restoreDb(dbFile) {
  if (!enabled) return;
  try {
    const buf = await getBlob('db');
    if (!buf) {
      console.log('[persist] no snapshot yet, starting with a fresh database');
      return;
    }
    for (const f of [dbFile, `${dbFile}-wal`, `${dbFile}-shm`]) fs.rmSync(f, { force: true });
    fs.writeFileSync(dbFile, buf);
    console.log(`[persist] restored database snapshot (${(buf.length / 1024).toFixed(0)} KB)`);
  } catch (e) {
    // Refuse to start with an empty database when the snapshot exists but cannot be read:
    // a later snapshot would overwrite the real data.
    console.error('[persist] could not restore the database snapshot', e);
    process.exit(1);
  }
}

// ─────────── debounced snapshots ───────────
let snapshotter = null;
let timer = null;
let firstDirty = 0;
let running = null;
let pending = false;

export function setSnapshotter(fn) {
  snapshotter = fn;
}

async function snapshotNow() {
  if (!enabled || !snapshotter) return;
  if (running) {
    pending = true;
    return running;
  }
  running = (async () => {
    try {
      const buf = snapshotter();
      await putBlob('db', buf, true);
    } catch (e) {
      console.error('[persist] snapshot failed, will retry', e.message);
      pending = true;
    } finally {
      running = null;
      if (pending) {
        pending = false;
        schedule(2000);
      }
    }
  })();
  return running;
}

function schedule(ms) {
  clearTimeout(timer);
  timer = setTimeout(() => {
    firstDirty = 0;
    snapshotNow();
  }, ms);
}

/** Call after every write. Snapshots 3 s after the last write, or at most every 15 s while busy. */
export function markDirty() {
  if (!enabled) return;
  const now = Date.now();
  if (!firstDirty) firstDirty = now;
  schedule(now - firstDirty > 15000 ? 0 : 3000);
}

export async function flush() {
  if (!enabled) return;
  clearTimeout(timer);
  if (running) await running;
  await snapshotNow();
}

// ─────────── uploaded files ───────────
export function saveFile(name, buf) {
  if (!enabled) return;
  putBlob(`file:${name}`, buf).catch((e) => console.error('[persist] could not store', name, e.message));
}

export async function loadFile(name) {
  if (!enabled) return null;
  try {
    return await getBlob(`file:${name}`);
  } catch {
    return null;
  }
}

/** Light request so the Supabase free project never pauses for inactivity. */
export function ping() {
  if (!enabled) return;
  request(`${TABLE}?select=key&limit=1`).catch(() => undefined);
}
