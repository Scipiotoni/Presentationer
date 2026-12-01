// Custom page layouts saved to a user's account.
import { Router } from 'express';
import { one, all, run, now } from './db.js';
import { id, h, bad, notFound, cleanStr } from './util.js';
import { requireUser } from './auth.js';

export const layoutsRouter = Router();
layoutsRouter.use(requireUser);

const out = (r) => ({ id: r.id, name: r.name, width: r.width, height: r.height, page: JSON.parse(r.page), createdAt: r.created_at });

layoutsRouter.get('/', (req, res) => {
  res.json({ layouts: all('SELECT * FROM layouts WHERE owner_id = ? ORDER BY created_at DESC LIMIT 200', req.user.id).map(out) });
});

layoutsRouter.post('/', h(async (req, res) => {
  const page = req.body?.page;
  if (!page || typeof page !== 'object' || !Array.isArray(page.elements)) throw bad('Invalid layout');
  const json = JSON.stringify(page);
  if (json.length > 3e6) throw bad('Layout is too large (remove big embedded images)');
  const width = Math.round(Number(req.body?.width) || 0);
  const height = Math.round(Number(req.body?.height) || 0);
  if (width < 16 || height < 16) throw bad('Invalid size');
  const lid = id();
  run('INSERT INTO layouts (id, owner_id, name, width, height, page, created_at) VALUES (?,?,?,?,?,?,?)',
    lid, req.user.id, cleanStr(req.body?.name, 80) || 'My layout', width, height, json, now());
  res.json({ layout: out(one('SELECT * FROM layouts WHERE id = ?', lid)) });
}));

layoutsRouter.patch('/:id', h(async (req, res) => {
  const l = one('SELECT * FROM layouts WHERE id = ? AND owner_id = ?', req.params.id, req.user.id);
  if (!l) throw notFound();
  const name = cleanStr(req.body?.name, 80);
  if (name) run('UPDATE layouts SET name = ? WHERE id = ?', name, l.id);
  res.json({ layout: out(one('SELECT * FROM layouts WHERE id = ?', l.id)) });
}));

layoutsRouter.delete('/:id', h(async (req, res) => {
  run('DELETE FROM layouts WHERE id = ? AND owner_id = ?', req.params.id, req.user.id);
  res.json({ ok: true });
}));
