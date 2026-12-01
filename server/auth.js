import { Router } from 'express';
import { one, run, now } from './db.js';
import { id, token, sha256, hashPassword, verifyPassword, h, bad, unauthorized, cleanStr, randomColor, rateLimit, HttpError } from './util.js';

const COOKIE = 'pt_session';
const SESSION_DAYS = 30;

function parseCookies(header = '') {
  const out = {};
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

export function publicUser(u) {
  return u ? { id: u.id, email: u.email, name: u.name, color: u.color, createdAt: u.created_at } : null;
}

/** Attaches req.user when a valid session cookie is present. */
export function loadUser(req, _res, next) {
  const t = parseCookies(req.headers.cookie)[COOKIE];
  req.user = null;
  if (t) {
    const s = one('SELECT * FROM sessions WHERE token_hash = ?', sha256(t));
    if (s && s.expires_at > now()) req.user = one('SELECT * FROM users WHERE id = ?', s.user_id);
  }
  next();
}

export function requireUser(req, _res, next) {
  if (!req.user) return next(unauthorized());
  next();
}

function startSession(req, res, userId) {
  const t = token() + token();
  const expires = now() + SESSION_DAYS * 864e5;
  run('INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?,?,?,?)', sha256(t), userId, now(), expires);
  res.cookie(COOKIE, t, {
    httpOnly: true,
    sameSite: 'lax',
    secure: req.secure,
    maxAge: SESSION_DAYS * 864e5,
    path: '/',
  });
}

const emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const authRouter = Router();

authRouter.post('/signup', h(async (req, res) => {
  if (!rateLimit('signup:' + req.ip, 20, 3600e3)) throw new HttpError(429, 'Too many attempts, try again later');
  const email = cleanStr(req.body?.email, 200).toLowerCase();
  const name = cleanStr(req.body?.name, 80) || email.split('@')[0];
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (!emailRe.test(email)) throw bad('Please enter a valid email address');
  if (password.length < 8) throw bad('Password must be at least 8 characters');
  if (one('SELECT id FROM users WHERE email = ?', email)) throw bad('An account with this email already exists');
  const uid = id();
  run('INSERT INTO users (id, email, name, password_hash, color, created_at) VALUES (?,?,?,?,?,?)', uid, email, name, hashPassword(password), randomColor(), now());
  startSession(req, res, uid);
  res.json({ user: publicUser(one('SELECT * FROM users WHERE id = ?', uid)) });
}));

authRouter.post('/login', h(async (req, res) => {
  const email = cleanStr(req.body?.email, 200).toLowerCase();
  if (!rateLimit('login:' + req.ip, 30, 15 * 60e3) || !rateLimit('login:' + email, 10, 15 * 60e3)) {
    throw new HttpError(429, 'Too many login attempts, wait a few minutes');
  }
  const u = one('SELECT * FROM users WHERE email = ?', email);
  if (!u || !verifyPassword(req.body?.password, u.password_hash)) throw bad('Wrong email or password');
  startSession(req, res, u.id);
  res.json({ user: publicUser(u) });
}));

authRouter.post('/logout', h(async (req, res) => {
  const t = parseCookies(req.headers.cookie)[COOKIE];
  if (t) run('DELETE FROM sessions WHERE token_hash = ?', sha256(t));
  res.clearCookie(COOKIE, { path: '/' });
  res.json({ ok: true });
}));

authRouter.get('/me', (req, res) => {
  res.json({ user: publicUser(req.user) });
});

authRouter.patch('/me', requireUser, h(async (req, res) => {
  const name = cleanStr(req.body?.name, 80);
  const color = cleanStr(req.body?.color, 20);
  if (name) run('UPDATE users SET name = ? WHERE id = ?', name, req.user.id);
  if (/^#[0-9a-f]{6}$/i.test(color)) run('UPDATE users SET color = ? WHERE id = ?', color, req.user.id);
  if (req.body?.newPassword) {
    if (!verifyPassword(req.body.currentPassword, req.user.password_hash)) throw bad('Current password is wrong');
    if (String(req.body.newPassword).length < 8) throw bad('Password must be at least 8 characters');
    run('UPDATE users SET password_hash = ? WHERE id = ?', hashPassword(String(req.body.newPassword)), req.user.id);
  }
  res.json({ user: publicUser(one('SELECT * FROM users WHERE id = ?', req.user.id)) });
}));

authRouter.delete('/me', requireUser, h(async (req, res) => {
  if (!verifyPassword(req.body?.password, req.user.password_hash)) throw bad('Password is wrong');
  run('DELETE FROM users WHERE id = ?', req.user.id);
  res.clearCookie(COOKIE, { path: '/' });
  res.json({ ok: true });
}));
