import { Router } from 'express';
import { query } from '../db.js';
import { httpError, requireFields } from '../lib.js';
import { deliverTicketEmail } from '../mail.js';
import { openPublicSeatStream } from '../realtime.js';
import { createRegistration } from '../registrations.js';

const router = Router();

router.get('/', async (_req, res) => {
  const { rows } = await query(
    `select e.slug, e.title, e.summary, e.category, e.starts_at, e.ends_at,
            e.capacity, e.status, e.accent, v.name as venue_name, v.city as venue_city,
            (select count(*) from registrations r where r.event_id = e.id and r.status in ('confirmed', 'pending'))::int as registered
       from events e
       left join venues v on v.id = e.venue_id
      where e.status in ('published', 'live')
        and e.ends_at > now() - interval '1 day'
      order by case e.status when 'live' then 0 else 1 end, e.starts_at asc
      limit 12`,
  );

  const now = new Date();
  res.json({
    events: rows.map((event) => ({
      ...event,
      seats_remaining: Math.max(0, event.capacity - event.registered),
      registration_open: event.status !== 'completed' && new Date(event.ends_at) >= now,
    })),
  });
});

router.get('/:slug', async (req, res) => {
  const { rows } = await query(
    `select e.id as _event_id, e.slug, e.title, e.summary, e.description, e.category, e.starts_at, e.ends_at,
            e.capacity, e.status, e.accent, v.name as venue_name, v.city as venue_city,
            v.address as venue_address, v.layout_config as venue_layout,
            (select count(*) from registrations r where r.event_id = e.id and r.status in ('confirmed', 'pending'))::int as registered
       from events e
       left join venues v on v.id = e.venue_id
      where e.slug = $1 and e.status <> 'cancelled'`,
    [req.params.slug],
  );
  const row = rows[0];
  if (!row) throw httpError(404, 'Event invitation not found');

  const { rows: seatRows } = await query(
    `select seat_id from registrations
      where event_id = $1 and seat_id is not null and status in ('confirmed', 'pending')`,
    [row._event_id],
  );
  const event = { ...row };
  delete event._event_id;

  res.json({
    event: {
      ...event,
      seats_remaining: Math.max(0, event.capacity - event.registered),
      registration_open: event.status !== 'completed' && new Date(event.ends_at) >= new Date(),
    },
    takenSeats: seatRows.map((s) => s.seat_id),
  });
});

// Public, PII-free live seat-status stream for attendee invite links.
router.get('/:slug/stream', async (req, res) => {
  const { rows } = await query(
    `select id, slug from events where slug = $1 and status <> 'cancelled'`,
    [req.params.slug],
  );
  if (!rows[0]) throw httpError(404, 'Event invitation not found');
  openPublicSeatStream(rows[0].slug, req, res);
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
    seatId: body.seatId ?? null,
    seatLabel: body.seatLabel ?? null,
  });
  const { qrDataUrl, emailDelivery } = await deliverTicketEmail({ event, registration });

  res.status(201).json({
    registration,
    qrDataUrl,
    emailDelivery,
  });
});

export default router;
