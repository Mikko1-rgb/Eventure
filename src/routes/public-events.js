import { Router } from 'express';
import { query } from '../db.js';
import { httpError, rateLimit, requireFields } from '../lib.js';
import { deliverTicketEmail, isMailConfigured, ticketQrDataUrl } from '../mail.js';
import { broadcastAnalytics } from '../notify.js';
import { cancelRegistration, createRegistration, deliverWaitlistPromotion } from '../registrations.js';

const router = Router();
const publicWriteLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 40,
  message: 'Too many ticket requests. Please wait a few minutes and try again.',
});

async function waitlistPositionFor(registration) {
  if (!registration || registration.status !== 'waitlisted') return null;
  const { rows } = await query(
    `select count(*)::int as position
       from registrations
      where event_id = $1
        and status = 'waitlisted'
        and (created_at < $2 or (created_at = $2 and id <= $3))`,
    [registration.event_id, registration.created_at, registration.id],
  );
  return rows[0]?.position ?? 1;
}

router.get('/', async (_req, res) => {
  const { rows } = await query(`
    select e.slug, e.title, e.summary, e.category, e.starts_at, e.ends_at,
           e.capacity, e.status, e.accent,
           v.name as venue_name, v.city as venue_city,
           (select count(*) from registrations r where r.event_id = e.id and r.status in ('confirmed', 'pending'))::int as registered
      from events e
      left join venues v on v.id = e.venue_id
     where e.status in ('published', 'live')
       and e.ends_at > now() - interval '1 day'
     order by case when e.status = 'live' then 0 else 1 end, e.starts_at asc
     limit 30
  `);

  const now = new Date();
  res.json({
    events: rows.map((event) => ({
      ...event,
      seats_remaining: Math.max(0, event.capacity - event.registered),
      registration_open: ['published', 'live'].includes(event.status) && new Date(event.ends_at) >= now,
    })),
  });
});

router.get('/:slug', async (req, res) => {
  const { rows } = await query(
    `select e.id, e.slug, e.title, e.summary, e.description, e.category, e.starts_at, e.ends_at,
            e.capacity, e.status, e.accent, v.name as venue_name, v.city as venue_city,
            v.address as venue_address,
            (select count(*) from registrations r where r.event_id = e.id and r.status in ('confirmed', 'pending'))::int as registered
       from events e
       left join venues v on v.id = e.venue_id
      where e.slug = $1 and e.status in ('published', 'live', 'completed', 'cancelled')`,
    [req.params.slug],
  );
  const row = rows[0];
  if (!row) throw httpError(404, 'Event invitation not found');

  const { id: eventId, ...event } = row;
  const { rows: sessions } = await query(
    `select id, title, starts_at, ends_at, room, speaker
       from event_sessions
      where event_id = $1
      order by starts_at`,
    [eventId],
  );

  res.json({
    event: {
      ...event,
      seats_remaining: Math.max(0, event.capacity - event.registered),
      registration_open: ['published', 'live'].includes(event.status) && new Date(event.ends_at) >= new Date(),
    },
    sessions,
  });
});

router.post('/:slug/register', publicWriteLimiter, async (req, res) => {
  const body = req.body ?? {};
  requireFields(body, ['name', 'email']);
  const name = String(body.name).trim();
  const email = String(body.email).trim().toLowerCase();
  const company = body.company ? String(body.company).trim().slice(0, 120) || null : null;
  if (!name || name.length > 160) throw httpError(400, 'Enter a name up to 160 characters');
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw httpError(400, 'Enter a valid email address');
  }

  const { rows } = await query(
    `select id, title, starts_at, ends_at, status
       from events
      where slug = $1 and status in ('published', 'live', 'completed', 'cancelled')`,
    [req.params.slug],
  );
  const event = rows[0];
  if (!event) throw httpError(404, 'Event invitation not found');
  if (event.status === 'cancelled') throw httpError(400, 'This event was cancelled');
  if (event.status === 'completed' || new Date(event.ends_at) < new Date()) {
    throw httpError(400, 'Registration for this event is closed');
  }

  const registration = await createRegistration({
    eventId: event.id,
    name,
    email,
    company,
  });
  const [{ qrDataUrl, emailDelivery }, waitlistPosition] = await Promise.all([
    deliverTicketEmail({ event, registration }),
    waitlistPositionFor(registration),
  ]);

  res.status(201).json({
    registration,
    waitlistPosition,
    qrDataUrl,
    emailDelivery,
  });
});

async function findPublicTicket(slug, email, ticketCode) {
  const normalizedEmail = String(email ?? '').trim().toLowerCase();
  const normalizedCode = String(ticketCode ?? '').trim().toUpperCase();
  const { rows } = await query(
    `select r.*, e.title as event_title, e.starts_at as event_starts_at,
            e.ends_at as event_ends_at, e.status as event_status
       from registrations r
       join events e on e.id = r.event_id
      where e.slug = $1
        and e.status in ('published', 'live', 'completed', 'cancelled')
        and r.attendee_email = $2
        and upper(r.ticket_code) = $3
        and r.status <> 'cancelled'`,
    [slug, normalizedEmail, normalizedCode],
  );
  return rows[0] ?? null;
}

router.post('/:slug/ticket/lookup', publicWriteLimiter, async (req, res) => {
  const body = req.body ?? {};
  requireFields(body, ['email', 'ticketCode']);
  const registration = await findPublicTicket(req.params.slug, body.email, body.ticketCode);
  if (!registration) throw httpError(404, 'No active ticket matches that email and ticket code');

  const [qrDataUrl, waitlistPosition] = await Promise.all([
    ticketQrDataUrl(registration.ticket_code),
    waitlistPositionFor(registration),
  ]);
  res.json({ registration, waitlistPosition, qrDataUrl });
});

router.post('/:slug/ticket/cancel', publicWriteLimiter, async (req, res) => {
  const body = req.body ?? {};
  requireFields(body, ['email', 'ticketCode']);
  const registration = await findPublicTicket(req.params.slug, body.email, body.ticketCode);
  if (!registration) throw httpError(404, 'No active ticket matches that email and ticket code');
  if (registration.checked_in_at) {
    throw httpError(400, 'Already checked in — speak with event staff to update your ticket');
  }
  if (registration.event_status === 'completed' || new Date(registration.event_ends_at) < new Date()) {
    throw httpError(400, 'This event has already ended');
  }

  const { promoted } = await cancelRegistration(registration.id);
  const emailDelivery = await deliverWaitlistPromotion(promoted);
  await broadcastAnalytics();

  res.json({
    ok: true,
    promoted: Boolean(promoted),
    emailDelivery,
  });
});

router.post('/:slug/ticket/resend', publicWriteLimiter, async (req, res) => {
  const body = req.body ?? {};
  requireFields(body, ['email']);
  const email = String(body.email).trim().toLowerCase();
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw httpError(400, 'Enter a valid email address');
  }

  if (!isMailConfigured()) {
    return res.json({
      sent: false,
      message: 'Email is not configured. Use your email and ticket code below to open your ticket.',
    });
  }

  const { rows } = await query(
    `select r.*, e.title as event_title
       from registrations r
       join events e on e.id = r.event_id
      where e.slug = $1
        and e.status in ('published', 'live', 'completed')
        and r.attendee_email = $2
        and r.status <> 'cancelled'`,
    [req.params.slug, email],
  );
  const match = rows[0];
  if (match) {
    const { emailDelivery } = await deliverTicketEmail({
      event: { id: match.event_id, title: match.event_title },
      registration: match,
    });
    if (!emailDelivery.sent) {
      return res.status(502).json({
        sent: false,
        message: 'Could not send the ticket email right now. Use your ticket code below if you have it.',
      });
    }
  }

  res.json({
    sent: true,
    message: 'If that email has an active RSVP for this event, we sent the ticket.',
  });
});

function escapeIcsText(value) {
  return String(value ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;');
}

function formatIcsDate(value) {
  return new Date(value).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

router.get('/:slug/calendar.ics', async (req, res) => {
  const { rows } = await query(
    `select e.slug, e.title, e.summary, e.description, e.starts_at, e.ends_at,
            v.name as venue_name, v.address as venue_address, v.city as venue_city
       from events e
       left join venues v on v.id = e.venue_id
      where e.slug = $1 and e.status in ('published', 'live', 'completed')`,
    [req.params.slug],
  );
  const event = rows[0];
  if (!event) throw httpError(404, 'Event invitation not found');

  const location = [event.venue_name, event.venue_address, event.venue_city].filter(Boolean).join(', ');
  const description = [event.summary, event.description].filter(Boolean).join('\n\n');
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Eventure//Event Operations//EN',
    'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    `UID:${event.slug}@eventure`,
    `DTSTAMP:${formatIcsDate(new Date())}`,
    `DTSTART:${formatIcsDate(event.starts_at)}`,
    `DTEND:${formatIcsDate(event.ends_at)}`,
    `SUMMARY:${escapeIcsText(event.title)}`,
    ...(description ? [`DESCRIPTION:${escapeIcsText(description)}`] : []),
    ...(location ? [`LOCATION:${escapeIcsText(location)}`] : []),
    'END:VEVENT',
    'END:VCALENDAR',
  ];

  res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${event.slug}.ics"`);
  res.send(`${lines.join('\r\n')}\r\n`);
});

export default router;
