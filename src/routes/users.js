import { Router } from 'express';
import { query } from '../db.js';
import { hashPassword, requireUser } from '../auth.js';
import { httpError } from '../lib.js';

const router = Router();

function requireAdminOnly(req, _res, next) {
  if (req.user?.role !== 'admin') {
    return next(httpError(403, 'Only organizers can manage team accounts'));
  }
  return next();
}

router.get('/', requireUser('admin'), requireAdminOnly, async (_req, res) => {
  const { rows } = await query(`
    select u.id, u.email, u.full_name, u.role, u.created_at,
      (select count(*) from registrations r where r.user_id = u.id and r.status <> 'cancelled')::int as registrations
    from users u
    where u.role in ('admin', 'staff')
    order by case u.role when 'admin' then 0 else 1 end, u.created_at
  `);
  res.json({ users: rows });
});

router.post('/', requireUser('admin'), requireAdminOnly, async (req, res) => {
  const { email, password, fullName, role = 'staff' } = req.body ?? {};
  if (!email || !password || !fullName) {
    throw httpError(400, 'Name, email and password are all required');
  }
  if (String(password).length < 8) {
    throw httpError(400, 'Password must be at least 8 characters');
  }
  if (!['admin', 'staff'].includes(role)) {
    throw httpError(400, 'Role must be admin or staff');
  }

  const normalisedEmail = String(email).trim().toLowerCase();
  const { rows: existing } = await query('select 1 from users where email = $1', [normalisedEmail]);
  if (existing.length > 0) {
    throw httpError(409, 'That email is already registered');
  }

  const { rows } = await query(
    `insert into users (email, password_hash, full_name, role)
     values ($1, $2, $3, $4)
     returning id, email, full_name, role, created_at`,
    [normalisedEmail, hashPassword(String(password)), String(fullName).trim(), role],
  );
  res.status(201).json({ user: rows[0] });
});

router.patch('/:id/role', requireUser('admin'), requireAdminOnly, async (req, res) => {
  const role = req.body?.role;
  if (!['admin', 'staff'].includes(role)) throw httpError(400, 'Role must be admin or staff');
  if (req.params.id === req.user.id && role !== 'admin') {
    throw httpError(400, 'You cannot remove your own admin access');
  }

  const { rows } = await query('update users set role = $2 where id = $1 returning id, email, full_name, role', [
    req.params.id,
    role,
  ]);
  if (!rows[0]) throw httpError(404, 'Account not found');
  res.json({ user: rows[0] });
});

router.delete('/:id', requireUser('admin'), requireAdminOnly, async (req, res) => {
  if (req.params.id === req.user.id) {
    throw httpError(400, 'You cannot remove your own account');
  }
  const { rowCount } = await query("delete from users where id = $1 and role in ('admin', 'staff')", [req.params.id]);
  if (rowCount === 0) throw httpError(404, 'Account not found');
  res.json({ ok: true });
});

export default router;
