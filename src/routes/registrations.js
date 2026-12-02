import { Router } from 'express';
import { query } from '../db.js';
import { isOrganizerRole, requireUser } from '../auth.js';
import { httpError, requireFields, toInt } from '../lib.js';
import { ticketQrDataUrl, deliverTicketEmail } from '../mail.js';
import { broadcastAnalytics } from '../notify.js';
import { createRegistration, cancelRegistration, deliverWaitlistPromotion } from '../registrations.js';

const router = Router();

// --- participant side ------------------------------------------------------

router.get('/', requireUser(), async (req, res) => {
  const { rows } = await query(
    `select r.*, e.title, e.starts_at, e.ends_at, e.status as event_status, e.category,
            e.venue_id, v.name as venue_name, v.city as venue_city
       from registrations r
       join events e on e.id = r.event_id
       left join venues v on v.id = e.venue_id
      where r.user_id = $1 and r.status <> 'cancelled'
      order by e.starts_at desc`,
    [req.user.id],
  );
  res.json({ registrations: rows });
});

router.post('/', requireUser(), async (req, res) => {
  const body = req.body ?? {};
  requireFields(body, ['eventId']);
  const registration = await createRegistration({
    eventId: body.eventId,
    userId: req.user.id,
    name: body.name ?? req.user.full_name,
    email: body.email ?? req.user.email,
    company: body.company ?? null,
    ticketType: body.ticketType ?? 'general',
  });
  res.status(201).json({ registration });
});

router.get('/all', requireUser('admin'), async (req, res) => {
  const params = [];
  const where = [];
  if (req.query.eventId) {
    params.push(req.query.eventId);
    where.push(`r.event_id = $${params.length}`);
  }
  if (req.query.status) {
    params.push(req.query.status);
    where.push(`r.status = $${params.length}`);
  }
  if (req.query.q) {
    params.push(`%${String(req.query.q).trim()}%`);
    where.push(`(r.attendee_name ilike $${params.length} or r.attendee_email ilike $${params.length} or r.ticket_code ilike $${params.length})`);
  }

  const limit = Math.min(500, Math.max(1, toInt(req.query.limit, 100)));
  const offset = Math.max(0, toInt(req.query.offset, 0));
  const whereClause = where.length ? `where ${where.join(' and ')}` : '';

  const [listResult, summaryResult] = await Promise.all([
    query(
      `select r.*, e.title as event_title, e.starts_at
         from registrations r join events e on e.id = r.event_id
        ${whereClause}
        order by r.created_at desc
        limit $${params.length + 1} offset $${params.length + 2}`,
      [...params, limit, offset],
    ),
    query(
      `select count(*)::int as total,
              count(*) filter (where r.checked_in_at is not null and r.checked_out_at is null)::int as checked_in,
              count(*) filter (where r.status = 'waitlisted')::int as waitlisted
         from registrations r
        ${whereClause}`,
      params,
    ),
  ]);

  const summary = summaryResult.rows[0] ?? { total: 0, checked_in: 0, waitlisted: 0 };
  res.json({
    registrations: listResult.rows,
    total: summary.total,
    checkedIn: summary.checked_in,
    waitlisted: summary.waitlisted,
    limit,
    offset,
  });
});

router.get('/attendance', requireUser('admin'), async (req, res) => {
  const limit = Math.min(40, Math.max(1, toInt(req.query.limit, 8)));
  const params = [];
  const where = [];
  if (req.query.eventId) {
    params.push(req.query.eventId);
    where.push(`a.event_id = $${params.length}`);
  }
  params.push(limit);

  const { rows } = await query(
    `select a.id, a.event_id as "eventId", a.action, a.method, a.created_at as at,
            r.attendee_name as "attendeeName", r.ticket_type as "ticketType",
            e.title as "eventTitle"
       from attendance_logs a
       join registrations r on r.id = a.registration_id
       join events e on e.id = a.event_id
      ${where.length ? `where ${where.join(' and ')}` : ''}
      order by a.created_at desc
      limit $${params.length}`,
    params,
  );
  res.json({ entries: rows });
});

router.get('/:id', requireUser(), async (req, res) => {
  const { rows } = await query(
    `select r.*, e.title, e.starts_at, e.ends_at, e.status as event_status, e.category,
            v.name as venue_name, v.city as venue_city, v.address as venue_address
       from registrations r
       join events e on e.id = r.event_id
       left join venues v on v.id = e.venue_id
      where r.id = $1`,
    [req.params.id],
  );
  const registration = rows[0];
  if (!registration) throw httpError(404, 'Ticket not found');
  if (!isOrganizerRole(req.user.role) && registration.user_id !== req.user.id) {
    throw httpError(403, 'That ticket belongs to someone else');
  }
  res.json({ registration });
});

router.get('/:id/qr', requireUser(), async (req, res) => {
  const { rows } = await query('select * from registrations where id = $1', [req.params.id]);
  const registration = rows[0];
  if (!registration) throw httpError(404, 'Ticket not found');
  if (!isOrganizerRole(req.user.role) && registration.user_id !== req.user.id) {
    throw httpError(403, 'That ticket belongs to someone else');
  }
  const dataUrl = await ticketQrDataUrl(registration.ticket_code);
  res.json({ code: registration.ticket_code, dataUrl });
});

router.post('/:id/resend', requireUser('admin'), async (req, res) => {
  const { rows } = await query(
    `select r.*, e.title as event_title
       from registrations r
       join events e on e.id = r.event_id
      where r.id = $1`,
    [req.params.id],
  );
  const registration = rows[0];
  if (!registration) throw httpError(404, 'Ticket not found');
  if (registration.status === 'cancelled') throw httpError(400, 'Cancelled tickets cannot be emailed');

  const { emailDelivery } = await deliverTicketEmail({
    event: { id: registration.event_id, title: registration.event_title },
    registration,
  });
  res.json({ emailDelivery });
});

router.post('/:id/cancel', requireUser(), async (req, res) => {
  const { rows } = await query('select * from registrations where id = $1', [req.params.id]);
  const registration = rows[0];
  if (!registration) throw httpError(404, 'Ticket not found');
  if (!isOrganizerRole(req.user.role) && registration.user_id !== req.user.id) {
    throw httpError(403, 'That ticket belongs to someone else');
  }
  const { promoted } = await cancelRegistration(registration.id);
  const promotedEmailDelivery = await deliverWaitlistPromotion(promoted);
  await broadcastAnalytics();
  res.json({
    ok: true,
    promoted: Boolean(promoted),
    promotedAttendee: promoted?.attendee_name ?? null,
    emailDelivery: promotedEmailDelivery,
  });
});

// --- door staff ------------------------------------------------------------

async function recordAttendance({ registration, action, method, userId }) {
  const checkedInAt = action === 'check_in' ? new Date() : registration.checked_in_at;
  const checkedOutAt = action === 'check_out' ? new Date() : null;

  await query(
    `update registrations set
       checked_in_at = coalesce($2, checked_in_at),
       checked_out_at = $3
     where id = $1`,
    [registration.id, checkedInAt, checkedOutAt],
  );
  await query(
    `insert into attendance_logs (event_id, registration_id, action, method, recorded_by)
     values ($1, $2, $3, $4, $5)`,
    [registration.event_id, registration.id, action, method, userId],
  );

  await broadcastAnalytics({
    eventId: registration.event_id,
    action,
    method,
    attendeeName: registration.attendee_name,
    ticketType: registration.ticket_type,
    at: new Date().toISOString(),
  });

  return { action, attendeeName: registration.attendee_name, ticketType: registration.ticket_type };
}

// A single scan decides what to do: first scan checks someone in, the next one
// checks them out again, unless `mode: 'entry'` (kiosk) is selected.
router.post('/scan', requireUser('admin'), async (req, res) => {
  const code = String(req.body?.code ?? '').trim().toUpperCase();
  if (!code) throw httpError(400, 'Scan or type a ticket code');
  const eventId = req.body?.eventId || null;
  const mode = req.body?.mode === 'entry' ? 'entry' : 'toggle';

  const { rows } = await query(
    `select r.*, e.title as event_title, e.status as event_status from registrations r
       join events e on e.id = r.event_id where upper(r.ticket_code) = $1`,
    [code],
  );
  const registration = rows[0];
  if (!registration) throw httpError(404, 'No ticket matches that code');
  if (eventId && registration.event_id !== eventId) {
    throw httpError(400, `That ticket is for ${registration.event_title}, not this event`);
  }
  if (registration.event_status === 'cancelled') throw httpError(400, 'This event was cancelled');
  if (registration.status === 'cancelled') throw httpError(400, 'That ticket was cancelled');
  if (registration.status === 'waitlisted') throw httpError(400, 'That ticket is still on the waitlist');

  const alreadyIn = Boolean(registration.checked_in_at && !registration.checked_out_at);
  if (mode === 'entry' && alreadyIn) {
    return res.json({
      action: 'already_in',
      attendeeName: registration.attendee_name,
      ticketType: registration.ticket_type,
      eventTitle: registration.event_title,
    });
  }

  const action = alreadyIn ? 'check_out' : 'check_in';
  const result = await recordAttendance({
    registration,
    action,
    method: req.body?.method === 'manual' ? 'manual' : 'qr',
    userId: req.user.id,
  });
  res.json({ ...result, eventTitle: registration.event_title });
});

router.post('/:id/checkin', requireUser('admin'), async (req, res) => {
  const { rows } = await query(
    `select r.*, e.status as event_status from registrations r
       join events e on e.id = r.event_id where r.id = $1`,
    [req.params.id],
  );
  if (!rows[0]) throw httpError(404, 'Attendee not found');
  if (rows[0].event_status === 'cancelled') throw httpError(400, 'This event was cancelled');
  if (rows[0].status === 'cancelled') throw httpError(400, 'That ticket was cancelled');
  if (rows[0].status === 'waitlisted') throw httpError(400, 'That ticket is still on the waitlist');
  const result = await recordAttendance({ registration: rows[0], action: 'check_in', method: 'manual', userId: req.user.id });
  res.json(result);
});

router.post('/:id/checkout', requireUser('admin'), async (req, res) => {
  const { rows } = await query('select * from registrations where id = $1', [req.params.id]);
  if (!rows[0]) throw httpError(404, 'Attendee not found');
  if (!rows[0].checked_in_at) throw httpError(400, 'That attendee has not checked in yet');
  if (rows[0].checked_out_at) throw httpError(400, 'That attendee has already checked out');
  const result = await recordAttendance({ registration: rows[0], action: 'check_out', method: 'manual', userId: req.user.id });
  res.json(result);
});

export default router;
