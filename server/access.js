import { one, run, now } from './db.js';
import { verifyPassword, forbidden, notFound, HttpError } from './util.js';

export const ROLE_RANK = { none: 0, view: 1, present: 1, template: 1, comment: 2, edit: 3, owner: 4 };
export const rank = (r) => ROLE_RANK[r] ?? 0;

/** Base capability level of a link role ("present"/"template" are view links with extras). */
export const linkLevel = (role) => (role === 'edit' ? 'edit' : role === 'comment' ? 'comment' : 'view');

export function shareTokenFrom(req) {
  return req.headers['x-share-token'] || req.query.token || null;
}
export function sharePasswordFrom(req) {
  const raw = req.headers['x-share-password'] || req.query.pw;
  return raw ? decodeURIComponent(String(raw)) : null;
}

/** Validates a share link token. Throws on expired / wrong password. */
export function resolveLink(tokenValue, password, { countView = false } = {}) {
  if (!tokenValue) return null;
  const link = one('SELECT * FROM share_links WHERE token = ?', String(tokenValue));
  if (!link) throw notFound('This link does not exist or was turned off');
  if (link.expires_at && link.expires_at < now()) throw new HttpError(410, 'This link has expired');
  if (link.password_hash && !verifyPassword(password || '', link.password_hash)) {
    throw new HttpError(401, 'This link is password protected', { needsPassword: true });
  }
  if (countView) run('UPDATE share_links SET views = views + 1 WHERE id = ?', link.id);
  return link;
}

/**
 * Returns { design, role, link } for the current request, where role is the best
 * access the requester has (owner / collaborator / share link).
 */
export function getAccess(req, designId, { minRole = 'view', countView = false } = {}) {
  const design = one('SELECT * FROM designs WHERE id = ?', designId);
  if (!design) throw notFound('Design not found');
  let role = 'none';
  let link = null;
  if (req.user) {
    if (design.owner_id === req.user.id) role = 'owner';
    else {
      const c = one('SELECT role FROM collaborators WHERE design_id = ? AND user_id = ?', designId, req.user.id);
      if (c) role = c.role;
    }
  }
  const t = shareTokenFrom(req);
  if (t && rank(role) < rank('edit')) {
    const l = resolveLink(t, sharePasswordFrom(req), { countView });
    if (l && l.design_id === designId) {
      link = l;
      const lvl = linkLevel(l.role);
      if (rank(lvl) > rank(role)) role = lvl;
    }
  }
  if (rank(role) < rank(minRole)) throw forbidden();
  if (design.trashed_at && role !== 'owner') throw notFound('Design not found');
  return { design, role, link };
}
