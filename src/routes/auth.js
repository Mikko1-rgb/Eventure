import { Router } from 'express';
import { query } from '../db.js';
import { hashPassword, verifyPassword, createSession, destroySession, requireUser } from '../auth.js';
import { rateLimit } from '../lib.js';

const router = Router();
const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 25, message: 'Too many sign-in attempts. Wait a few minutes and try again.' });

// The first account owns the workspace; once initialized, public registration
// closes and new team members are added by an organizer from the Team page.
router.get('/setup', async (_req, res) => {
  const [{ rows: countRows }, { rows: demoRows }] = await Promise.all([
    query("select count(*)::int as count from users where role in ('admin', 'staff')"),
    query(
      `select email, role from users
        where email in ('demo@eventure.app', 'organizer@gather.test')
          and role in ('admin', 'staff')
        order by case email when 'demo@eventure.app' then 0 else 1 end
        limit 1`,
    ),
  ]);
  const demoEmail = demoRows[0]?.email ?? null;
  res.json({
    open: countRows[0].count === 0,
    demoAccountAvailable: Boolean(demoEmail),
    demoEmail,
  });
});

router.post('/register', authLimiter, async (req, res) => {
  const { rows: existingCount } = await query(
    "select count(*)::int as count from users where role in ('admin', 'staff')",
  );
  if (existingCount[0].count > 0) {
    return res.status(403).json({ error: 'Open registration is closed. Ask an organizer to add your account.' });
  }

  const { email, password, fullName } = req.body ?? {};

  if (!email || !password || !fullName) {
    return res.status(400).json({ error: 'Name, email and password are all required' });
  }
  if (String(password).length < 8) {
    return res.status(400).json({ error: 'Password must be at least 8 characters' });
  }

  const normalisedEmail = String(email).trim().toLowerCase();
  const { rows: existing } = await query('select 1 from users where email = $1', [normalisedEmail]);
  if (existing.length > 0) {
    return res.status(409).json({ error: 'That email is already registered' });
  }

  const { rows } = await query(
    `insert into users (email, password_hash, full_name, role)
     values ($1, $2, $3, 'admin')
     returning id, email, full_name, role`,
    [normalisedEmail, hashPassword(String(password)), String(fullName).trim()],
  );

  await createSession(res, rows[0].id);
  res.status(201).json({ user: rows[0] });
});

router.post('/login', authLimiter, async (req, res) => {
  const { email, password } = req.body ?? {};
  const normalisedEmail = String(email ?? '').trim().toLowerCase();

  const { rows } = await query(
    'select id, email, full_name, role, password_hash from users where email = $1',
    [normalisedEmail],
  );
  const user = rows[0];

  if (!user || !['admin', 'staff'].includes(user.role) || !verifyPassword(String(password ?? ''), user.password_hash)) {
    return res.status(401).json({ error: 'Wrong email or password' });
  }

  await createSession(res, user.id);
  res.json({ user: { id: user.id, email: user.email, full_name: user.full_name, role: user.role } });
});

router.post('/logout', async (req, res) => {
  await destroySession(req, res);
  res.json({ ok: true });
});

// Guarded on purpose: this is the pattern to copy. Signed out gets 401, so the
// page knows to send the reader back to the sign-in form.
router.get('/me', requireUser(), (req, res) => {
  res.json({ user: req.user });
});

export default router;
