// Serves the open-source background-removal models used by the on-device AI tools.
// They are published as GitHub release assets, which browsers can't fetch directly (no CORS),
// so the server streams them from a fixed whitelist and keeps a copy on disk.
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { DATA_DIR } from './db.js';
import { rateLimit } from './util.js';

const REMBG = 'https://github.com/danielgatis/rembg/releases/download/v0.0.0/';
// name → source. U²-Net (Apache-2.0), Silueta (U²-Net retrained, rembg, MIT), ISNet (Apache-2.0), BiRefNet (MIT).
export const MODELS = {
  silueta: REMBG + 'silueta.onnx',
  u2netp: REMBG + 'u2netp.onnx',
  'isnet-general': REMBG + 'isnet-general-use.onnx',
  'birefnet-lite': REMBG + 'BiRefNet-general-bb_swin_v1_tiny-epoch_232.onnx',
};

const CACHE_DIR = process.env.MODEL_CACHE_DIR || path.join(DATA_DIR, 'model-cache');
const CACHE_ON = process.env.MODEL_CACHE !== '0';
const downloading = new Set();

export const modelsRouter = express.Router();

modelsRouter.get('/:name', async (req, res, next) => {
  try {
    const name = req.params.name.replace(/\.onnx$/, '');
    const url = MODELS[name];
    if (!url) return res.status(404).json({ error: 'Unknown model' });
    res.set('Cache-Control', 'public, max-age=31536000, immutable');
    res.set('Content-Type', 'application/octet-stream');
    const file = path.join(CACHE_DIR, `${name}.onnx`);
    if (fs.existsSync(file)) return res.sendFile(file);
    if (!rateLimit('model:' + req.ip, 30, 3600e3)) return res.status(429).json({ error: 'Too many downloads, try again later' });

    const up = await fetch(url, { redirect: 'follow' });
    if (!up.ok || !up.body) return res.status(502).json({ error: `Could not download the model (${up.status})` });
    const total = Number(up.headers.get('content-length')) || 0;
    if (total) res.set('Content-Length', String(total));
    const body = Readable.fromWeb(up.body);
    // Save a copy while streaming it to the browser (one writer at a time).
    if (CACHE_ON && !downloading.has(name)) {
      downloading.add(name);
      fs.mkdirSync(CACHE_DIR, { recursive: true });
      const tmp = `${file}.${process.pid}.part`;
      const out = fs.createWriteStream(tmp);
      let bytes = 0;
      body.on('data', (c) => { bytes += c.length; });
      body.pipe(out);
      out.on('finish', () => {
        downloading.delete(name);
        if (!total || bytes === total) fs.rename(tmp, file, () => undefined);
        else fs.rm(tmp, { force: true }, () => undefined);
      });
      out.on('error', () => { downloading.delete(name); fs.rm(tmp, { force: true }, () => undefined); });
      body.on('error', () => out.destroy());
    }
    body.pipe(res);
    body.on('error', (e) => res.destroy(e));
  } catch (e) {
    next(e);
  }
});
