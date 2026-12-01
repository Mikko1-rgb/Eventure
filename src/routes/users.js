import { Router } from 'express';
import { query } from '../db.js';
import { requireUser } from '../auth.js';
import { httpError } from '../lib.js';

const router = Router();

router.get('/', requireUser('admin'), async (req, res) => {
  const { rows } = await query(`
    select u.id, u.email, u.full_name, u.role, u.created_at,
      (select count(*) from registrations r where r.user_id = u.id and r.status <> 'cancelled')::int as registrations
    from users u
    order by case u.role when 'admin' then 0 else 1 end, u.created_at
  `);
  res.json({ users: rows });
});

router.patch('/:id/role', requireUser('admin'), async (req, res) => {
  const role = req.body?.role;
  if (!['admin', 'user'].includes(role)) throw httpError(400, 'Role must be admin or user');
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

export default router;
