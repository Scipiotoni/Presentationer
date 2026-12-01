import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { UPLOAD_DIR } from './db.js';
import { authRouter, loadUser } from './auth.js';
import { designsRouter, shareRouter } from './designs.js';
import { uploadsRouter, proxyRouter } from './uploads.js';
import { assetsRouter } from './assets.js';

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
api.use('/', assetsRouter);
api.get('/health', (_req, res) => res.json({ ok: true }));
api.use((_req, res) => res.status(404).json({ error: 'Not found' }));
app.use('/api', api);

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

app.listen(PORT, () => {
  console.log(`Presentationer server listening on http://localhost:${PORT}`);
});
