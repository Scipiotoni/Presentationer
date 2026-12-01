import { Router } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { one, all, run, now, tx, UPLOAD_DIR } from './db.js';
import { id, token, h, bad, forbidden, notFound, cleanStr, hashPassword, HttpError } from './util.js';
import { requireUser } from './auth.js';
import { getAccess, rank, resolveLink, sharePasswordFrom, linkLevel } from './access.js';
import { join, broadcast, updatePresence, presenceList } from './realtime.js';
import * as persist from './persist.js';

export const designsRouter = Router();

const AUTO_SNAPSHOT_MS = 10 * 60e3;
const MAX_AUTO_SNAPSHOTS = 60;
const LINK_ROLES = ['view', 'comment', 'edit', 'template', 'present', 'embed'];
const COLLAB_ROLES = ['view', 'comment', 'edit'];

function parseContent(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.pages)) throw bad('Invalid design content');
  if (raw.pages.length > 500) throw bad('Too many pages');
  return raw;
}

function summary(d, role) {
  return {
    id: d.id,
    title: d.title,
    width: d.width,
    height: d.height,
    kind: d.kind,
    thumbnail: d.thumbnail,
    folderId: d.folder_id,
    starred: !!d.starred,
    trashed: !!d.trashed_at,
    version: d.version,
    createdAt: d.created_at,
    updatedAt: d.updated_at,
    ownerId: d.owner_id,
    ownerName: d.owner_name,
    role,
  };
}

function linkOut(l) {
  return {
    id: l.id,
    token: l.token,
    role: l.role,
    label: l.label,
    hasPassword: !!l.password_hash,
    expiresAt: l.expires_at,
    allowDownload: !!l.allow_download,
    views: l.views,
    createdAt: l.created_at,
  };
}

export function createDesign(ownerId, { title, width, height, kind, content }) {
  const did = id();
  const t = now();
  run(
    'INSERT INTO designs (id, owner_id, title, width, height, kind, content, version, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)',
    did, ownerId, title, width, height, kind || 'design', JSON.stringify(content), 1, t, t,
  );
  return one('SELECT * FROM designs WHERE id = ?', did);
}

function snapshot(designId, version, content, authorId, label = null) {
  run('INSERT INTO design_versions (id, design_id, version, label, content, author_id, created_at) VALUES (?,?,?,?,?,?,?)',
    id(), designId, version, label, content, authorId, now());
  const autos = all('SELECT id FROM design_versions WHERE design_id = ? AND label IS NULL ORDER BY created_at DESC', designId);
  for (const v of autos.slice(MAX_AUTO_SNAPSHOTS)) run('DELETE FROM design_versions WHERE id = ?', v.id);
}

// ---------- listing & creation ----------
designsRouter.get('/', requireUser, h(async (req, res) => {
  const { filter = 'all', q = '', folder } = req.query;
  let rows;
  if (filter === 'shared') {
    rows = all(`SELECT d.*, u.name AS owner_name, c.role AS crole FROM designs d
      JOIN collaborators c ON c.design_id = d.id AND c.user_id = ?
      JOIN users u ON u.id = d.owner_id
      WHERE d.trashed_at IS NULL ORDER BY d.updated_at DESC`, req.user.id).map((d) => summary(d, d.crole));
  } else {
    let sql = `SELECT d.*, ? AS owner_name FROM designs d WHERE d.owner_id = ?`;
    const params = [req.user.name, req.user.id];
    if (filter === 'trash') sql += ' AND d.trashed_at IS NOT NULL';
    else sql += ' AND d.trashed_at IS NULL';
    if (filter === 'starred') sql += ' AND d.starred = 1';
    if (folder) { sql += ' AND d.folder_id = ?'; params.push(String(folder)); }
    sql += ' ORDER BY d.updated_at DESC';
    rows = all(sql, ...params).map((d) => summary(d, 'owner'));
  }
  const query = String(q).trim().toLowerCase();
  if (query) rows = rows.filter((r) => r.title.toLowerCase().includes(query));
  res.json({ designs: rows });
}));

designsRouter.post('/', requireUser, h(async (req, res) => {
  const content = parseContent(req.body?.content);
  const width = Math.max(16, Math.min(20000, Math.round(Number(req.body?.width) || content.width || 1920)));
  const height = Math.max(16, Math.min(20000, Math.round(Number(req.body?.height) || content.height || 1080)));
  const d = createDesign(req.user.id, {
    title: cleanStr(req.body?.title, 200) || 'Untitled design',
    width, height,
    kind: cleanStr(req.body?.kind, 40) || 'design',
    content,
  });
  res.json({ design: summary(d, 'owner') });
}));

// ---------- folders ----------
designsRouter.get('/folders/all', requireUser, h(async (req, res) => {
  res.json({ folders: all('SELECT id, name, created_at AS createdAt FROM folders WHERE owner_id = ? ORDER BY name', req.user.id) });
}));
designsRouter.post('/folders/all', requireUser, h(async (req, res) => {
  const name = cleanStr(req.body?.name, 80) || 'New folder';
  const fid = id();
  run('INSERT INTO folders (id, owner_id, name, created_at) VALUES (?,?,?,?)', fid, req.user.id, name, now());
  res.json({ folder: { id: fid, name } });
}));
designsRouter.patch('/folders/:fid', requireUser, h(async (req, res) => {
  const name = cleanStr(req.body?.name, 80);
  if (!name) throw bad('Name required');
  run('UPDATE folders SET name = ? WHERE id = ? AND owner_id = ?', name, req.params.fid, req.user.id);
  res.json({ ok: true });
}));
designsRouter.delete('/folders/:fid', requireUser, h(async (req, res) => {
  run('DELETE FROM folders WHERE id = ? AND owner_id = ?', req.params.fid, req.user.id);
  res.json({ ok: true });
}));

// ---------- single design ----------
designsRouter.get('/:id', h(async (req, res) => {
  const { design, role, link } = getAccess(req, req.params.id, { countView: req.query.count === '1' });
  const owner = one('SELECT name FROM users WHERE id = ?', design.owner_id);
  res.json({
    design: summary({ ...design, owner_name: owner?.name }, role),
    content: JSON.parse(design.content),
    link: link ? { role: link.role, allowDownload: !!link.allow_download } : null,
  });
}));

designsRouter.put('/:id', h(async (req, res) => {
  const { design, role } = getAccess(req, req.params.id, { minRole: 'edit' });
  const content = parseContent(req.body?.content);
  const baseVersion = Number(req.body?.baseVersion);
  const clientId = cleanStr(req.body?.clientId, 64);
  if (baseVersion !== design.version) {
    // Someone else saved first: let the client merge and retry.
    throw new HttpError(409, 'Design changed on the server', {
      version: design.version,
      content: JSON.parse(design.content),
    });
  }
  const json = JSON.stringify(content);
  if (json.length > 25e6) throw bad('Design is too large');
  const t = now();
  const newVersion = design.version + 1;
  const title = cleanStr(req.body?.title, 200) || design.title;
  const width = Math.round(Number(content.width) || design.width);
  const height = Math.round(Number(content.height) || design.height);
  tx(() => {
    const last = one('SELECT created_at FROM design_versions WHERE design_id = ? ORDER BY created_at DESC LIMIT 1', design.id);
    if (!last || t - last.created_at > AUTO_SNAPSHOT_MS) snapshot(design.id, design.version, design.content, req.user?.id ?? null);
    run('UPDATE designs SET content = ?, version = ?, title = ?, width = ?, height = ?, updated_at = ? WHERE id = ?',
      json, newVersion, title, width, height, t, design.id);
  });
  broadcast(design.id, 'update', { version: newVersion, clientId, title });
  res.json({ version: newVersion, updatedAt: t, role });
}));

designsRouter.patch('/:id', h(async (req, res) => {
  const { design, role } = getAccess(req, req.params.id, { minRole: 'edit' });
  const b = req.body || {};
  if (typeof b.title === 'string' && b.title.trim()) {
    run('UPDATE designs SET title = ? WHERE id = ?', cleanStr(b.title, 200), design.id);
    broadcast(design.id, 'meta', { title: cleanStr(b.title, 200) });
  }
  if (typeof b.thumbnail === 'string' && b.thumbnail.startsWith('data:image/')) {
    const m = /^data:image\/(png|jpeg|webp);base64,(.+)$/.exec(b.thumbnail);
    if (m && m[2].length < 3e6) {
      const file = `thumb_${design.id}.${m[1] === 'jpeg' ? 'jpg' : m[1]}`;
      const buf = Buffer.from(m[2], 'base64');
      fs.writeFileSync(path.join(UPLOAD_DIR, file), buf);
      persist.saveFile(file, buf);
      run('UPDATE designs SET thumbnail = ? WHERE id = ?', `/uploads/${file}?v=${now()}`, design.id);
    }
  }
  if (role === 'owner') {
    if (typeof b.starred === 'boolean') run('UPDATE designs SET starred = ? WHERE id = ?', b.starred ? 1 : 0, design.id);
    if ('folderId' in b) {
      const f = b.folderId ? one('SELECT id FROM folders WHERE id = ? AND owner_id = ?', String(b.folderId), req.user.id) : null;
      run('UPDATE designs SET folder_id = ? WHERE id = ?', f ? f.id : null, design.id);
    }
    if (typeof b.trashed === 'boolean') run('UPDATE designs SET trashed_at = ? WHERE id = ?', b.trashed ? now() : null, design.id);
  }
  const d = one('SELECT * FROM designs WHERE id = ?', design.id);
  res.json({ design: summary(d, role) });
}));

designsRouter.delete('/:id', requireUser, h(async (req, res) => {
  const { design, role } = getAccess(req, req.params.id, { minRole: 'owner' });
  if (role !== 'owner') throw forbidden();
  run('DELETE FROM designs WHERE id = ?', design.id);
  res.json({ ok: true });
}));

designsRouter.post('/:id/duplicate', requireUser, h(async (req, res) => {
  const { design } = getAccess(req, req.params.id, { minRole: 'view' });
  const d = createDesign(req.user.id, {
    title: cleanStr(req.body?.title, 200) || `${design.title} (copy)`,
    width: design.width,
    height: design.height,
    kind: design.kind,
    content: JSON.parse(design.content),
  });
  res.json({ design: summary(d, 'owner') });
}));

// ---------- versions ----------
designsRouter.get('/:id/versions', h(async (req, res) => {
  const { design } = getAccess(req, req.params.id, { minRole: 'edit' });
  const rows = all(`SELECT v.id, v.version, v.label, v.created_at AS createdAt, u.name AS authorName
    FROM design_versions v LEFT JOIN users u ON u.id = v.author_id WHERE v.design_id = ? ORDER BY v.created_at DESC`, design.id);
  res.json({ versions: rows });
}));
designsRouter.get('/:id/versions/:vid', h(async (req, res) => {
  const { design } = getAccess(req, req.params.id, { minRole: 'edit' });
  const v = one('SELECT * FROM design_versions WHERE id = ? AND design_id = ?', req.params.vid, design.id);
  if (!v) throw notFound();
  res.json({ version: { id: v.id, label: v.label, createdAt: v.created_at }, content: JSON.parse(v.content) });
}));
designsRouter.post('/:id/versions', h(async (req, res) => {
  const { design } = getAccess(req, req.params.id, { minRole: 'edit' });
  snapshot(design.id, design.version, design.content, req.user?.id ?? null, cleanStr(req.body?.label, 120) || 'Saved version');
  res.json({ ok: true });
}));
designsRouter.delete('/:id/versions/:vid', h(async (req, res) => {
  const { design } = getAccess(req, req.params.id, { minRole: 'edit' });
  run('DELETE FROM design_versions WHERE id = ? AND design_id = ?', req.params.vid, design.id);
  res.json({ ok: true });
}));
designsRouter.post('/:id/versions/:vid/restore', h(async (req, res) => {
  const { design } = getAccess(req, req.params.id, { minRole: 'edit' });
  const v = one('SELECT * FROM design_versions WHERE id = ? AND design_id = ?', req.params.vid, design.id);
  if (!v) throw notFound();
  const newVersion = design.version + 1;
  tx(() => {
    snapshot(design.id, design.version, design.content, req.user?.id ?? null, 'Before restore');
    run('UPDATE designs SET content = ?, version = ?, updated_at = ? WHERE id = ?', v.content, newVersion, now(), design.id);
  });
  broadcast(design.id, 'update', { version: newVersion, clientId: null });
  res.json({ version: newVersion, content: JSON.parse(v.content) });
}));

// ---------- share links ----------
designsRouter.get('/:id/links', h(async (req, res) => {
  const { design } = getAccess(req, req.params.id, { minRole: 'edit' });
  res.json({ links: all('SELECT * FROM share_links WHERE design_id = ? ORDER BY created_at', design.id).map(linkOut) });
}));
designsRouter.post('/:id/links', requireUser, h(async (req, res) => {
  const { design, role } = getAccess(req, req.params.id, { minRole: 'edit' });
  const linkRole = String(req.body?.role || 'view');
  if (!LINK_ROLES.includes(linkRole)) throw bad('Unknown link type');
  if (linkRole === 'edit' && role !== 'owner') throw forbidden('Only the owner can create edit links');
  const lid = id();
  const expiresAt = req.body?.expiresAt ? Number(req.body.expiresAt) : null;
  run(`INSERT INTO share_links (id, token, design_id, role, label, password_hash, expires_at, allow_download, created_by, created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?)`,
    lid, token(), design.id, linkRole, cleanStr(req.body?.label, 80) || null,
    req.body?.password ? hashPassword(String(req.body.password)) : null,
    expiresAt && expiresAt > now() ? expiresAt : null,
    req.body?.allowDownload === false ? 0 : 1, req.user.id, now());
  res.json({ link: linkOut(one('SELECT * FROM share_links WHERE id = ?', lid)) });
}));
designsRouter.patch('/:id/links/:lid', requireUser, h(async (req, res) => {
  const { design } = getAccess(req, req.params.id, { minRole: 'edit' });
  const l = one('SELECT * FROM share_links WHERE id = ? AND design_id = ?', req.params.lid, design.id);
  if (!l) throw notFound();
  const b = req.body || {};
  if ('label' in b) run('UPDATE share_links SET label = ? WHERE id = ?', cleanStr(b.label, 80) || null, l.id);
  if ('password' in b) run('UPDATE share_links SET password_hash = ? WHERE id = ?', b.password ? hashPassword(String(b.password)) : null, l.id);
  if ('expiresAt' in b) run('UPDATE share_links SET expires_at = ? WHERE id = ?', b.expiresAt ? Number(b.expiresAt) : null, l.id);
  if ('allowDownload' in b) run('UPDATE share_links SET allow_download = ? WHERE id = ?', b.allowDownload ? 1 : 0, l.id);
  if (b.regenerate) run('UPDATE share_links SET token = ? WHERE id = ?', token(), l.id);
  res.json({ link: linkOut(one('SELECT * FROM share_links WHERE id = ?', l.id)) });
}));
designsRouter.delete('/:id/links/:lid', requireUser, h(async (req, res) => {
  const { design } = getAccess(req, req.params.id, { minRole: 'edit' });
  run('DELETE FROM share_links WHERE id = ? AND design_id = ?', req.params.lid, design.id);
  res.json({ ok: true });
}));

// ---------- collaborators ----------
designsRouter.get('/:id/collaborators', h(async (req, res) => {
  const { design } = getAccess(req, req.params.id, { minRole: 'view' });
  const owner = one('SELECT id, name, email, color FROM users WHERE id = ?', design.owner_id);
  const rows = all(`SELECT u.id, u.name, u.email, u.color, c.role FROM collaborators c JOIN users u ON u.id = c.user_id
    WHERE c.design_id = ? ORDER BY c.created_at`, design.id);
  res.json({ owner, collaborators: rows });
}));
designsRouter.post('/:id/collaborators', requireUser, h(async (req, res) => {
  const { design, role } = getAccess(req, req.params.id, { minRole: 'edit' });
  const email = cleanStr(req.body?.email, 200).toLowerCase();
  const crole = String(req.body?.role || 'edit');
  if (!COLLAB_ROLES.includes(crole)) throw bad('Unknown role');
  if (crole === 'edit' && role !== 'owner' && rank(role) < rank('edit')) throw forbidden();
  const u = one('SELECT id, name, email, color FROM users WHERE email = ?', email);
  if (!u) throw bad('No Presentationer account uses that email yet. Send them a share link instead.');
  if (u.id === design.owner_id) throw bad('That person already owns this design');
  run(`INSERT INTO collaborators (design_id, user_id, role, created_at) VALUES (?,?,?,?)
    ON CONFLICT(design_id, user_id) DO UPDATE SET role = excluded.role`, design.id, u.id, crole, now());
  res.json({ collaborator: { ...u, role: crole } });
}));
designsRouter.delete('/:id/collaborators/:uid', requireUser, h(async (req, res) => {
  const { design, role } = getAccess(req, req.params.id, { minRole: 'view' });
  if (role !== 'owner' && req.params.uid !== req.user.id) throw forbidden();
  run('DELETE FROM collaborators WHERE design_id = ? AND user_id = ?', design.id, req.params.uid);
  res.json({ ok: true });
}));

// ---------- comments ----------
designsRouter.get('/:id/comments', h(async (req, res) => {
  const { design } = getAccess(req, req.params.id, { minRole: 'view' });
  const rows = all(`SELECT c.*, u.color AS author_color FROM comments c LEFT JOIN users u ON u.id = c.author_id
    WHERE c.design_id = ? ORDER BY c.created_at`, design.id);
  res.json({
    comments: rows.map((c) => ({
      id: c.id, pageId: c.page_id, elementId: c.element_id, parentId: c.parent_id, authorId: c.author_id,
      authorName: c.author_name, authorColor: c.author_color || '#64748b', body: c.body, x: c.x, y: c.y,
      resolved: !!c.resolved, createdAt: c.created_at,
    })),
  });
}));
designsRouter.post('/:id/comments', h(async (req, res) => {
  const { design } = getAccess(req, req.params.id, { minRole: 'comment' });
  const body = cleanStr(req.body?.body, 4000);
  if (!body) throw bad('Comment is empty');
  const cid = id();
  const name = req.user?.name || cleanStr(req.body?.guestName, 60) || 'Guest';
  run(`INSERT INTO comments (id, design_id, page_id, element_id, parent_id, author_id, author_name, body, x, y, created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?)`, cid, design.id, cleanStr(req.body?.pageId, 64) || null, cleanStr(req.body?.elementId, 64) || null,
    cleanStr(req.body?.parentId, 64) || null, req.user?.id ?? null, name, body,
    Number.isFinite(req.body?.x) ? req.body.x : null, Number.isFinite(req.body?.y) ? req.body.y : null, now());
  broadcast(design.id, 'comments', { changed: cid });
  res.json({ id: cid });
}));
designsRouter.patch('/:id/comments/:cid', h(async (req, res) => {
  const { design } = getAccess(req, req.params.id, { minRole: 'comment' });
  if (typeof req.body?.resolved === 'boolean') {
    run('UPDATE comments SET resolved = ? WHERE id = ? AND design_id = ?', req.body.resolved ? 1 : 0, req.params.cid, design.id);
  }
  broadcast(design.id, 'comments', { changed: req.params.cid });
  res.json({ ok: true });
}));
designsRouter.delete('/:id/comments/:cid', h(async (req, res) => {
  const { design, role } = getAccess(req, req.params.id, { minRole: 'comment' });
  const c = one('SELECT * FROM comments WHERE id = ? AND design_id = ?', req.params.cid, design.id);
  if (!c) throw notFound();
  if (role !== 'owner' && (!req.user || c.author_id !== req.user.id)) throw forbidden('You can only delete your own comments');
  run('DELETE FROM comments WHERE (id = ? OR parent_id = ?) AND design_id = ?', c.id, c.id, design.id);
  broadcast(design.id, 'comments', { changed: c.id });
  res.json({ ok: true });
}));

// ---------- realtime ----------
designsRouter.get('/:id/events', h(async (req, res) => {
  const { design, role } = getAccess(req, req.params.id, { minRole: 'view' });
  const clientId = cleanStr(req.query.clientId, 64) || id();
  join(design.id, {
    clientId,
    res,
    role,
    userId: req.user?.id ?? null,
    name: req.user?.name || cleanStr(req.query.name, 60) || 'Guest',
    color: req.user?.color || '#64748b',
    pageId: null,
    selection: [],
  });
}));
designsRouter.post('/:id/presence', h(async (req, res) => {
  const { design } = getAccess(req, req.params.id, { minRole: 'view' });
  updatePresence(design.id, cleanStr(req.body?.clientId, 64), req.body || {});
  res.json({ ok: true, presence: presenceList(design.id) });
}));

// ---------- public share-link resolution ----------
export const shareRouter = Router();

shareRouter.get('/:token', h(async (req, res) => {
  let link;
  try {
    link = resolveLink(req.params.token, sharePasswordFrom(req), { countView: true });
  } catch (e) {
    if (e.extra?.needsPassword) return res.status(401).json({ error: e.message, needsPassword: true });
    throw e;
  }
  const design = one('SELECT d.*, u.name AS owner_name FROM designs d JOIN users u ON u.id = d.owner_id WHERE d.id = ?', link.design_id);
  if (!design || design.trashed_at) throw notFound('This design is no longer available');
  res.json({
    link: { role: link.role, level: linkLevel(link.role), allowDownload: !!link.allow_download, label: link.label },
    design: summary(design, linkLevel(link.role)),
    content: JSON.parse(design.content),
  });
}));

shareRouter.post('/:token/copy', requireUser, h(async (req, res) => {
  const link = resolveLink(req.params.token, sharePasswordFrom(req));
  const design = one('SELECT * FROM designs WHERE id = ?', link.design_id);
  if (!design || design.trashed_at) throw notFound('This design is no longer available');
  if (!['template', 'edit'].includes(link.role) && !link.allow_download) throw forbidden('Copying is turned off for this link');
  const d = createDesign(req.user.id, {
    title: design.title,
    width: design.width,
    height: design.height,
    kind: design.kind,
    content: JSON.parse(design.content),
  });
  res.json({ design: summary(d, 'owner') });
}));
