import { Router } from 'express';
import { query } from '../db.js';
import { hashPassword, verifyPassword, createSession, destroySession, requireUser } from '../auth.js';

const router = Router();

// The very first account to exist owns the workspace, so a fresh install has an
// organizer without a manual database edit. Every later account starts as a
// regular user; an admin promotes people from the Team page.
router.post('/register', async (req, res) => {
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

  const { rows: existingCount } = await query('select count(*)::int as count from users');
  const role = existingCount[0].count === 0 ? 'admin' : 'user';

  const { rows } = await query(
    `insert into users (email, password_hash, full_name, role)
     values ($1, $2, $3, $4)
     returning id, email, full_name, role`,
    [normalisedEmail, hashPassword(String(password)), String(fullName).trim(), role],
  );

  await createSession(res, rows[0].id);
  res.status(201).json({ user: rows[0] });
});

router.post('/login', async (req, res) => {
  const { email, password } = req.body ?? {};
  const normalisedEmail = String(email ?? '').trim().toLowerCase();

  const { rows } = await query(
    'select id, email, full_name, role, password_hash from users where email = $1',
    [normalisedEmail],
  );
  const user = rows[0];

  if (!user || !verifyPassword(String(password ?? ''), user.password_hash)) {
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
