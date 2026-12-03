import { Router } from 'express';
import { query } from '../db.js';
import { isOrganizerRole, requireUser } from '../auth.js';
import {
  feedbackForRegistration,
  feedbackSummaryForEvent,
  upsertFeedback,
  validateFeedbackInput,
} from '../feedback.js';
import { httpError, requireFields } from '../lib.js';
import { ticketQrDataUrl } from '../mail.js';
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
  const whereSql = where.length ? `where ${where.join(' and ')}` : '';
  const limit = Math.min(500, Math.max(1, Number.parseInt(req.query.limit, 10) || 500));
  const offset = Math.max(0, Number.parseInt(req.query.offset, 10) || 0);

  const [listRes, statsRes] = await Promise.all([
    query(
      `select r.*, e.title as event_title, e.starts_at
         from registrations r join events e on e.id = r.event_id
        ${whereSql}
        order by r.created_at desc
        limit $${params.length + 1} offset $${params.length + 2}`,
      [...params, limit, offset],
    ),
    query(
      `select
         count(*)::int as total,
         count(*) filter (where r.checked_in_at is not null and r.checked_out_at is null)::int as checked_in,
         count(*) filter (where r.status = 'waitlisted')::int as waitlisted
       from registrations r
       ${whereSql}`,
      params,
    ),
  ]);

  const stats = statsRes.rows[0] ?? { total: 0, checked_in: 0, waitlisted: 0 };
  res.json({
    registrations: listRes.rows,
    total: stats.total,
    checkedIn: stats.checked_in,
    waitlisted: stats.waitlisted,
  });
});

router.get('/:id', requireUser(), async (req, res) => {
  const { rows } = await query(
    `select r.*, e.title, e.slug as event_slug, e.starts_at, e.ends_at, e.status as event_status, e.category,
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
  const feedback = await feedbackForRegistration(registration.id);
  res.json({ registration, feedback });
});

router.post('/:id/feedback', requireUser(), async (req, res) => {
  const { rating, tags, comment } = validateFeedbackInput(req.body ?? {});
  const { rows } = await query('select id, event_id, user_id, status from registrations where id = $1', [req.params.id]);
  const registration = rows[0];
  if (!registration) throw httpError(404, 'Ticket not found');
  if (!isOrganizerRole(req.user.role) && registration.user_id !== req.user.id) {
    throw httpError(403, 'That ticket belongs to someone else');
  }
  if (registration.status === 'cancelled') {
    throw httpError(400, 'Cancelled registrations cannot submit feedback');
  }

  const saved = await upsertFeedback({
    eventId: registration.event_id,
    registrationId: registration.id,
    rating,
    tags,
    comment,
  });
  const summary = await feedbackSummaryForEvent(registration.event_id);

  res.status(saved.created ? 201 : 200).json({
    feedback: saved.feedback,
    feedbackSummary: {
      averageRating: summary.averageRating,
      feedbackCount: summary.count,
      count: summary.count,
    },
  });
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
    seatLabel: registration.seat_label ?? null,
    at: new Date().toISOString(),
  });

  return {
    action,
    attendeeName: registration.attendee_name,
    ticketType: registration.ticket_type,
    seatLabel: registration.seat_label ?? null,
  };
}

// A single scan decides what to do: first scan checks someone in, the next one
// checks them out again, unless `mode: 'entry'` (kiosk) is selected.
router.post('/scan', requireUser('admin'), async (req, res) => {
  const code = String(req.body?.code ?? '').trim().toUpperCase();
  if (!code) throw httpError(400, 'Scan or type a ticket code');
  const eventId = req.body?.eventId || null;
  const mode = req.body?.mode === 'entry' ? 'entry' : 'toggle';

  const { rows } = await query(
    `select r.*, e.title as event_title from registrations r
       join events e on e.id = r.event_id where upper(r.ticket_code) = $1`,
    [code],
  );
  const registration = rows[0];
  if (!registration) throw httpError(404, 'No ticket matches that code');
  if (eventId && registration.event_id !== eventId) {
    throw httpError(400, `That ticket is for ${registration.event_title}, not this event`);
  }
  if (registration.status === 'cancelled') throw httpError(400, 'That ticket was cancelled');
  if (registration.status === 'waitlisted') throw httpError(400, 'That ticket is still on the waitlist');

  const alreadyIn = Boolean(registration.checked_in_at && !registration.checked_out_at);
  if (mode === 'entry' && alreadyIn) {
    return res.json({
      action: 'already_in',
      attendeeName: registration.attendee_name,
      ticketType: registration.ticket_type,
      seatLabel: registration.seat_label ?? null,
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
  const { rows } = await query('select * from registrations where id = $1', [req.params.id]);
  if (!rows[0]) throw httpError(404, 'Attendee not found');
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
