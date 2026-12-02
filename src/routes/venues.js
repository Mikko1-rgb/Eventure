import { Router } from 'express';
import { query } from '../db.js';
import { requireAdminOnly, requireUser } from '../auth.js';
import { httpError, requireFields } from '../lib.js';
import { broadcastAnalytics } from '../notify.js';

const router = Router();
const adminOnly = requireAdminOnly('Only workspace organizers can delete venues');

function nonNegativeInteger(value, label, fallback = 0) {
  if (value === undefined || value === null || value === '') return fallback;
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < 0) throw httpError(400, `${label} must be a whole number zero or more`);
  return number;
}

router.get('/', requireUser(), async (req, res) => {
  const { rows } = await query(`
    select v.*,
      (select count(*) from events e where e.venue_id = v.id)::int as event_count,
      (select count(*) from events e where e.venue_id = v.id and e.ends_at > now())::int as upcoming_count
    from venues v
    order by v.name
  `);
  res.json({ venues: rows });
});

router.post('/', requireUser('admin'), async (req, res) => {
  const body = req.body ?? {};
  requireFields(body, ['name']);
  const { rows } = await query(
    `insert into venues (name, address, city, capacity, contact_name, contact_phone, hourly_rate_cents, notes)
     values ($1, $2, $3, $4, $5, $6, $7, $8) returning *`,
    [
      String(body.name).trim(),
      body.address ?? null,
      body.city ?? null,
      nonNegativeInteger(body.capacity, 'Venue capacity'),
      body.contactName ?? null,
      body.contactPhone ?? null,
      nonNegativeInteger(body.hourlyRateCents, 'Hourly rate'),
      body.notes ?? null,
    ],
  );
  await broadcastAnalytics();
  res.status(201).json({ venue: rows[0] });
});

router.patch('/:id', requireUser('admin'), async (req, res) => {
  const body = req.body ?? {};
  const { rows } = await query(
    `update venues set
       name = coalesce($2, name),
       address = coalesce($3, address),
       city = coalesce($4, city),
       capacity = coalesce($5, capacity),
       contact_name = coalesce($6, contact_name),
       contact_phone = coalesce($7, contact_phone),
       hourly_rate_cents = coalesce($8, hourly_rate_cents),
       notes = coalesce($9, notes)
     where id = $1 returning *`,
    [
      req.params.id,
      body.name ?? null,
      body.address ?? null,
      body.city ?? null,
      body.capacity === undefined ? null : nonNegativeInteger(body.capacity, 'Venue capacity'),
      body.contactName ?? null,
      body.contactPhone ?? null,
      body.hourlyRateCents === undefined ? null : nonNegativeInteger(body.hourlyRateCents, 'Hourly rate'),
      body.notes ?? null,
    ],
  );
  if (!rows[0]) throw httpError(404, 'Venue not found');
  await broadcastAnalytics();
  res.json({ venue: rows[0] });
});

router.delete('/:id', requireUser('admin'), adminOnly, async (req, res) => {
  const { rowCount } = await query('delete from venues where id = $1', [req.params.id]);
  if (rowCount === 0) throw httpError(404, 'Venue not found');
  await broadcastAnalytics();
  res.json({ ok: true });
});

export default router;
