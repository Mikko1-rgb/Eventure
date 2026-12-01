import { Router } from 'express';
import { query } from '../db.js';
import { requireUser } from '../auth.js';
import { httpError } from '../lib.js';

const router = Router();

router.get('/', requireUser(), async (req, res) => {
  const [list, unread] = await Promise.all([
    query(
      `select n.*, e.title as event_title
         from notifications n left join events e on e.id = n.event_id
        where n.user_id = $1 order by n.created_at desc limit 60`,
      [req.user.id],
    ),
    query('select count(*)::int as count from notifications where user_id = $1 and read_at is null', [
      req.user.id,
    ]),
  ]);
  res.json({ notifications: list.rows, unread: unread.rows[0].count });
});

router.post('/read-all', requireUser(), async (req, res) => {
  await query('update notifications set read_at = now() where user_id = $1 and read_at is null', [req.user.id]);
  res.json({ ok: true });
});

router.patch('/:id/read', requireUser(), async (req, res) => {
  const { rows } = await query(
    `update notifications set read_at = coalesce(read_at, now())
      where id = $1 and user_id = $2 returning *`,
    [req.params.id, req.user.id],
  );
  if (!rows[0]) throw httpError(404, 'Notification not found');
  res.json({ notification: rows[0] });
});

router.delete('/:id', requireUser(), async (req, res) => {
  const { rowCount } = await query('delete from notifications where id = $1 and user_id = $2', [
    req.params.id,
    req.user.id,
  ]);
  if (rowCount === 0) throw httpError(404, 'Notification not found');
  res.json({ ok: true });
});

export default router;
