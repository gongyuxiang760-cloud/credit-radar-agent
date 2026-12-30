import bcrypt from 'bcryptjs';
import { get, run } from '../db.js';
import { randomToken } from './crypto.js';
import { config } from '../config.js';
import { nowLocal } from './time.js';

export function publicUser(user) {
  if (!user) return null;
  const team = user.team_id ? get('SELECT name FROM teams WHERE id = ?', user.team_id) : null;
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    team_id: user.team_id,
    team_name: team?.name || '',
    title: user.title || '',
  };
}

export async function login(email, password, ip = '') {
  const user = get('SELECT * FROM users WHERE lower(email) = lower(?) AND active = 1', String(email || '').trim());
  if (!user) return { error: '账号或密码不正确' };
  const ok = await bcrypt.compare(String(password || ''), user.password_hash);
  if (!ok) return { error: '账号或密码不正确' };
  const token = randomToken();
  const expires = new Date(Date.now() + config.sessionDays * 86400000);
  const expiresLocal = new Intl.DateTimeFormat('sv-SE', {
    timeZone: config.tz, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
  }).format(expires).replace('T', ' ');
  run('INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)', token, user.id, expiresLocal);
  return { token, user: publicUser(user) };
}

export function logout(token) {
  if (token) run('DELETE FROM sessions WHERE token = ?', token);
}

export function userFromToken(token) {
  if (!token) return null;
  const row = get(
    `SELECT u.*, s.expires_at FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token = ? AND s.expires_at > ? AND u.active = 1`,
    token, nowLocal(),
  );
  return row || null;
}

export function attachUser(req, _res, next) {
  const token = req.cookies?.[config.cookieName];
  req.sessionToken = token || null;
  req.user = userFromToken(token);
  next();
}

export function requireAuth(req, res, next) {
  if (!req.user) return res.status(401).json({ error: '请先登录' });
  next();
}

export function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: '请先登录' });
    if (!roles.includes(req.user.role)) return res.status(403).json({ error: '没有权限执行该操作' });
    next();
  };
}

export function sameOriginGuard(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (req.get('sec-fetch-site') === 'cross-site') {
    return res.status(403).json({ error: '跨站请求被拒绝' });
  }
  next();
}

export function cookieOptions(req = null) {
  const forwarded = String(req?.get?.('x-forwarded-proto') || '').split(',')[0].trim();
  const isHttps = Boolean(req?.secure) || forwarded === 'https';
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: isHttps || process.env.COOKIE_SECURE === '1',
    maxAge: config.sessionDays * 86400000,
    path: '/',
  };
}
