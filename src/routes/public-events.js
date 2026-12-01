import { Router } from 'express';
import { query } from '../db.js';
import { httpError, requireFields } from '../lib.js';
import { deliverTicketEmail } from '../mail.js';
import { createRegistration } from '../registrations.js';

const router = Router();

router.get('/:slug', async (req, res) => {
  const { rows } = await query(
    `select e.slug, e.title, e.summary, e.description, e.category, e.starts_at, e.ends_at,
            e.capacity, e.status, e.accent, v.name as venue_name, v.city as venue_city,
            v.address as venue_address,
            (select count(*) from registrations r where r.event_id = e.id and r.status in ('confirmed', 'pending'))::int as registered
       from events e
       left join venues v on v.id = e.venue_id
      where e.slug = $1 and e.status <> 'cancelled'`,
    [req.params.slug],
  );
  const event = rows[0];
  if (!event) throw httpError(404, 'Event invitation not found');

  res.json({
    event: {
      ...event,
      seats_remaining: Math.max(0, event.capacity - event.registered),
      registration_open: event.status !== 'completed' && new Date(event.ends_at) >= new Date(),
    },
  });
});

router.post('/:slug/register', async (req, res) => {
  const body = req.body ?? {};
  requireFields(body, ['name', 'email']);
  const name = String(body.name).trim();
  const email = String(body.email).trim().toLowerCase();
  if (!name || name.length > 160) throw httpError(400, 'Enter a name up to 160 characters');
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw httpError(400, 'Enter a valid email address');
  }

  const { rows } = await query(
    `select id, title, starts_at, ends_at, status
       from events
      where slug = $1 and status <> 'cancelled'`,
    [req.params.slug],
  );
  const event = rows[0];
  if (!event) throw httpError(404, 'Event invitation not found');
  if (event.status === 'completed' || new Date(event.ends_at) < new Date()) {
    throw httpError(400, 'Registration for this event is closed');
  }

  const registration = await createRegistration({
    eventId: event.id,
    name,
    email,
  });
  const { qrDataUrl, emailDelivery } = await deliverTicketEmail({ event, registration });

  res.status(201).json({
    registration,
    qrDataUrl,
    emailDelivery,
  });
});

export default router;
