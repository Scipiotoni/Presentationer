import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { UPLOAD_DIR } from './db.js';
import { authRouter, loadUser } from './auth.js';
import { designsRouter, shareRouter } from './designs.js';
import { uploadsRouter, proxyRouter } from './uploads.js';
import { assetsRouter } from './assets.js';
import { aiRouter } from './ai.js';
import { layoutsRouter } from './layouts.js';
import { modelsRouter } from './models.js';
import { embedsRouter } from './embeds.js';
import * as persist from './persist.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 8787;
const DIST = path.resolve(__dirname, '../dist');

const app = express();
app.disable('x-powered-by');
if (process.env.TRUST_PROXY !== '0') app.set('trust proxy', 1);

app.use((req, res, next) => {
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});
app.use(loadUser);

const api = express.Router();
api.use((req, res, next) => {
  // The uploads endpoint takes a raw body; everything else is JSON.
  if (req.path.startsWith('/uploads') && req.method === 'POST' && !req.path.startsWith('/uploads/import')) return next();
  express.json({ limit: '30mb' })(req, res, next);
});
api.use('/auth', authRouter);
api.use('/designs', designsRouter);
api.use('/share', shareRouter);
api.use('/uploads', uploadsRouter);
api.use('/proxy', proxyRouter);
api.use('/ai', aiRouter);
api.use('/layouts', layoutsRouter);
api.use('/models', modelsRouter);
api.use('/embed', embedsRouter);
api.use('/', assetsRouter);
api.get('/health', (_req, res) => res.json({ ok: true }));
api.use((_req, res) => res.status(404).json({ error: 'Not found' }));
app.use('/api', api);

// On hosts with an ephemeral disk, fetch uploads that are not on this instance from the backup.
app.use('/uploads', async (req, _res, next) => {
  const name = path.basename(req.path);
  if (persist.enabled && /^[\w.-]+$/.test(name) && !fs.existsSync(path.join(UPLOAD_DIR, name))) {
    const buf = await persist.loadFile(name);
    if (buf) fs.writeFileSync(path.join(UPLOAD_DIR, name), buf);
  }
  next();
});
app.use('/uploads', express.static(UPLOAD_DIR, {
  maxAge: '30d',
  immutable: true,
  setHeaders: (res, p) => {
    res.set('Access-Control-Allow-Origin', '*');
    if (p.endsWith('.svg')) res.set('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'");
  },
}));

if (fs.existsSync(DIST)) {
  app.use(express.static(DIST, { maxAge: '1h', index: false }));
  app.get(/^(?!\/api|\/uploads).*/, (req, res) => {
    // Allow the embed route to be framed anywhere; everything else only by ourselves.
    if (!req.path.startsWith('/embed/')) res.set('X-Frame-Options', 'SAMEORIGIN');
    res.sendFile(path.join(DIST, 'index.html'));
  });
}

// Error handler: JSON errors for the API.
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, _next) => {
  const status = err.status || err.statusCode || 500;
  if (status >= 500) console.error(err);
  res.status(status).json({ error: status >= 500 && !err.status ? 'Something went wrong' : err.message, ...(err.extra || {}) });
});

const server = app.listen(PORT, () => {
  console.log(`Vela Studio server listening on http://localhost:${PORT}${persist.enabled ? ' (durable backup: on)' : ''}`);
});

// Keep free-tier hosts awake so the app always opens instantly (Render sets RENDER_EXTERNAL_URL).
// KEEP_ALIVE_HOURS (e.g. "8-24" in KEEP_ALIVE_TZ) limits this to waking hours, which saves
// free-plan instance hours that are shared by all free services in a Render workspace.
const PUBLIC_URL = process.env.KEEP_ALIVE_URL || process.env.RENDER_EXTERNAL_URL;
function keepAwakeNow() {
  const win = /^(\d{1,2})-(\d{1,2})$/.exec(process.env.KEEP_ALIVE_HOURS || '');
  if (!win) return true;
  const [from, to] = [Number(win[1]), Number(win[2])];
  const hour = Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hourCycle: 'h23', timeZone: process.env.KEEP_ALIVE_TZ || 'UTC' }).format(new Date()));
  return from <= to ? hour >= from && hour < to : hour >= from || hour < to;
}
if (PUBLIC_URL && process.env.KEEP_ALIVE !== '0') {
  setInterval(() => {
    if (keepAwakeNow()) fetch(`${PUBLIC_URL.replace(/\/$/, '')}/api/health`).catch(() => undefined);
  }, 10 * 60e3).unref();
}
if (persist.enabled) {
  persist.ping();
  setInterval(persist.ping, 12 * 3600e3).unref();
}

// Flush the latest database snapshot before the host stops this instance.
let stopping = false;
for (const sig of ['SIGTERM', 'SIGINT']) {
  process.on(sig, async () => {
    if (stopping) return;
    stopping = true;
    server.close();
    try {
      await Promise.race([persist.flush(), new Promise((r) => setTimeout(r, 20000))]);
    } finally {
      process.exit(0);
    }
  });
}
