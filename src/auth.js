import crypto from 'node:crypto';
import { query } from './db.js';

const SESSION_COOKIE = 'sid';
const SESSION_TTL_MS = 1000 * 60 * 60 * 12;
const ORGANIZER_ROLES = ['admin', 'staff'];

export function isOrganizerRole(role) {
  return ORGANIZER_ROLES.includes(role);
}

// --- passwords -------------------------------------------------------------

export function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 64);
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
}

export function verifyPassword(password, stored) {
  const [scheme, saltHex, hashHex] = String(stored ?? '').split('$');
  if (scheme !== 'scrypt' || !saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, 'hex');
  const actual = crypto.scryptSync(password, Buffer.from(saltHex, 'hex'), expected.length);
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

// --- sessions --------------------------------------------------------------

const hashToken = (token) => crypto.createHash('sha256').update(token).digest('hex');

export async function createSession(res, userId) {
  const token = crypto.randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  await query('delete from sessions where expires_at <= now()');
  await query(
    'insert into sessions (token_hash, user_id, expires_at) values ($1, $2, $3)',
    [hashToken(token), userId, expiresAt],
  );
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_TTL_MS,
    secure: process.env.COOKIE_SECURE === 'true',
  });
}

export async function destroySession(req, res) {
  const token = readSessionToken(req);
  if (token) await query('delete from sessions where token_hash = $1', [hashToken(token)]);
  res.clearCookie(SESSION_COOKIE, { path: '/' });
}

export function readSessionToken(req) {
  const header = req.headers.cookie ?? '';
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index === -1) continue;
    if (part.slice(0, index).trim() !== SESSION_COOKIE) continue;
    return decodeURIComponent(part.slice(index + 1).trim());
  }
  return null;
}

export async function currentUser(req) {
  const token = readSessionToken(req);
  if (!token) return null;
  const { rows } = await query(
    `select u.id, u.email, u.full_name, u.role
       from sessions s
       join users u on u.id = s.user_id
      where s.token_hash = $1
        and s.expires_at > now()`,
    [hashToken(token)],
  );
  return isOrganizerRole(rows[0]?.role) ? rows[0] : null;
}

// --- guards ----------------------------------------------------------------

export function requireUser(...roles) {
  return async (req, res, next) => {
    try {
      const user = await currentUser(req);
      if (!user) return res.status(401).json({ error: 'Sign in to continue' });
      if (roles.length > 0 && !roles.includes(user.role) && !(roles.includes('admin') && user.role === 'staff')) {
        return res.status(403).json({ error: 'Your account is not allowed to do that' });
      }
      req.user = user;
      return next();
    } catch (err) {
      return next(err);
    }
  };
}

// Strict organizer-only guard for destructive, financial, team, and broadcast actions.
export function requireAdminOnly(message = 'Only workspace organizers can do that') {
  return (req, res, next) => {
    if (req.user?.role !== 'admin') {
      return res.status(403).json({ error: message });
    }
    return next();
  };
}
