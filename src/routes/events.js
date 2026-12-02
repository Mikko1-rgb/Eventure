import crypto from 'node:crypto';
import { Router } from 'express';
import { query } from '../db.js';
import { isOrganizerRole, requireUser } from '../auth.js';
import { feedbackListForEvent, feedbackSummaryForEvent } from '../feedback.js';
import {
  httpError,
  requireFields,
  parseDate,
  slugify,
  toInt,
  countSeatsInLayout,
  EVENT_STATUSES,
  BUDGET_CATEGORIES,
} from '../lib.js';
import { broadcastAnalytics, notify } from '../notify.js';
import { deliverTicketEmail } from '../mail.js';
import { createRegistration, attendanceFor, removeRegistration, deliverWaitlistPromotion } from '../registrations.js';

const router = Router();

const EVENT_COLUMNS = `
  e.*,
  v.name as venue_name, v.city as venue_city, v.capacity as venue_capacity, v.layout_config as venue_layout,
  (select count(*) from registrations r where r.event_id = e.id and r.status <> 'cancelled')::int as registered,
  (select count(*) from registrations r where r.event_id = e.id and r.checked_in_at is not null)::int as checked_in,
  (select count(*) from registrations r where r.event_id = e.id and r.status = 'waitlisted')::int as waitlisted,
  (select count(*) from registrations r where r.event_id = e.id and r.status = 'cancelled')::int as cancelled,
  (select count(*) from registrations r where r.event_id = e.id and r.seat_id is not null and r.status in ('confirmed', 'pending'))::int as seated_count,
  (select coalesce(sum(b.planned_cents), 0) from budget_items b where b.event_id = e.id)::int as budget_planned,
  (select coalesce(sum(b.actual_cents), 0) from budget_items b where b.event_id = e.id)::int as budget_actual,
  (select coalesce(sum(b.actual_cents), 0) from budget_items b where b.event_id = e.id and b.paid)::int as budget_paid
`;

router.get('/', requireUser(), async (req, res) => {
  const params = [];
  const where = [];

  if (!isOrganizerRole(req.user.role)) where.push("e.status in ('published', 'live', 'completed')");
  if (req.query.status) {
    if (!EVENT_STATUSES.includes(req.query.status)) throw httpError(400, 'Unknown status');
    params.push(req.query.status);
    where.push(`e.status = $${params.length}`);
  }
  if (req.query.category) {
    params.push(req.query.category);
    where.push(`e.category = $${params.length}`);
  }
  if (req.query.q) {
    params.push(`%${String(req.query.q).trim()}%`);
    where.push(`(e.title ilike $${params.length} or coalesce(e.summary, '') ilike $${params.length} or v.name ilike $${params.length})`);
  }
  if (req.query.scope === 'mine') {
    params.push(req.user.id);
    where.push(`exists (select 1 from registrations r2 where r2.event_id = e.id
      and r2.user_id = $${params.length} and r2.status <> 'cancelled')`);
  }

  params.push(req.user.id);
  const sql = `
    select ${EVENT_COLUMNS},
      exists (select 1 from registrations r3 where r3.event_id = e.id
        and r3.user_id = $${params.length} and r3.status <> 'cancelled') as "isRegistered"
    from events e left join venues v on v.id = e.venue_id
    ${where.length ? `where ${where.join(' and ')}` : ''}
    order by e.starts_at desc
  `;
  const { rows } = await query(sql, params);
  res.json({
    events: rows.map((row) => ({
      ...row,
      totalSeats: countSeatsInLayout(row.venue_layout),
      seatedCount: row.seated_count ?? 0,
    })),
  });
});

router.get('/:id', requireUser(), async (req, res) => {
  const { rows } = await query(
    `select ${EVENT_COLUMNS} from events e left join venues v on v.id = e.venue_id where e.id = $1`,
    [req.params.id],
  );
  const event = rows[0];
  if (!event) throw httpError(404, 'Event not found');
  if (event.status === 'draft' && !isOrganizerRole(req.user.role)) throw httpError(404, 'Event not found');

  const organizer = isOrganizerRole(req.user.role);
  const [sessions, budget, mine, attendance, seats, feedbackSummary, feedback] = await Promise.all([
    query('select * from event_sessions where event_id = $1 order by starts_at', [event.id]),
    query('select * from budget_items where event_id = $1 order by created_at', [event.id]),
    query(
      `select * from registrations where event_id = $1 and user_id = $2 and status <> 'cancelled'
        order by created_at desc limit 1`,
      [event.id, req.user.id],
    ),
    attendanceFor(event.id),
    organizer
      ? query(
          `select id, seat_id, seat_label, attendee_name, attendee_email, ticket_code, ticket_type, status, checked_in_at
             from registrations
            where event_id = $1 and seat_id is not null and status in ('confirmed', 'pending')
            order by created_at asc`,
          [event.id],
        )
      : Promise.resolve({ rows: [] }),
    feedbackSummaryForEvent(event.id),
    organizer ? feedbackListForEvent(event.id) : Promise.resolve([]),
  ]);

  const totalSeats = countSeatsInLayout(event.venue_layout);
  const seatAssignments = seats.rows.map((r) => ({
    seatId: r.seat_id,
    seatLabel: r.seat_label || r.seat_id,
    registrationId: r.id,
    attendeeName: r.attendee_name,
    attendeeEmail: r.attendee_email,
    ticketCode: r.ticket_code,
    ticketType: r.ticket_type,
    status: r.checked_in_at ? 'checked_in' : r.status,
    checkedInAt: r.checked_in_at ?? null,
  }));
  const seatedCount = event.seated_count ?? seatAssignments.length;

  res.json({
    event: {
      ...event,
      totalSeats,
      seatedCount,
    },
    venueLayout: event.venue_layout ?? null,
    totalSeats,
    seatedCount,
    seatAssignments,
    feedbackSummary,
    feedback,
    sessions: sessions.rows,
    budget: budget.rows,
    myRegistration: mine.rows[0] ?? null,
    attendance: attendance,
  });
});

router.get('/:id/feedback', requireUser('admin'), async (req, res) => {
  const { rows } = await query('select id from events where id = $1', [req.params.id]);
  if (!rows[0]) throw httpError(404, 'Event not found');
  const [feedbackSummary, feedback] = await Promise.all([
    feedbackSummaryForEvent(req.params.id),
    feedbackListForEvent(req.params.id),
  ]);
  res.json({ feedbackSummary, feedback });
});

router.post('/', requireUser('admin'), async (req, res) => {
  const body = req.body ?? {};
  requireFields(body, ['title', 'startsAt', 'endsAt']);
  const startsAt = parseDate(body.startsAt, 'Start');
  const endsAt = parseDate(body.endsAt, 'End');
  if (endsAt <= startsAt) throw httpError(400, 'The end has to come after the start');

  const slug = `${slugify(body.title)}-${crypto.randomBytes(3).toString('hex')}`;
  const { rows } = await query(
    `insert into events
       (title, slug, summary, description, category, venue_id, organizer_id,
        starts_at, ends_at, capacity, status, accent)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
     returning *`,
    [
      String(body.title).trim(),
      slug,
      body.summary ?? null,
      body.description ?? null,
      body.category ?? 'conference',
      body.venueId || null,
      req.user.id,
      startsAt,
      endsAt,
      toInt(body.capacity, 100),
      EVENT_STATUSES.includes(body.status) ? body.status : 'draft',
      body.accent ?? 'indigo',
    ],
  );
  await broadcastAnalytics();
  res.status(201).json({ event: rows[0] });
});

router.patch('/:id', requireUser('admin'), async (req, res) => {
  const body = req.body ?? {};
  const startsAt = body.startsAt === undefined ? null : parseDate(body.startsAt, 'Start');
  const endsAt = body.endsAt === undefined ? null : parseDate(body.endsAt, 'End');

  const { rows } = await query(
    `update events set
       title = coalesce($2, title),
       summary = coalesce($3, summary),
       description = coalesce($4, description),
       category = coalesce($5, category),
       venue_id = coalesce($6, venue_id),
       starts_at = coalesce($7, starts_at),
       ends_at = coalesce($8, ends_at),
       capacity = coalesce($9, capacity),
       status = coalesce($10, status),
       accent = coalesce($11, accent),
       updated_at = now()
     where id = $1 returning *`,
    [
      req.params.id,
      body.title ?? null,
      body.summary ?? null,
      body.description ?? null,
      body.category ?? null,
      body.venueId || null,
      startsAt,
      endsAt,
      body.capacity === undefined ? null : toInt(body.capacity, 0),
      EVENT_STATUSES.includes(body.status) ? body.status : null,
      body.accent ?? null,
    ],
  );
  if (!rows[0]) throw httpError(404, 'Event not found');
  await broadcastAnalytics();
  res.json({ event: rows[0] });
});

router.delete('/:id', requireUser('admin'), async (req, res) => {
  const { rowCount } = await query('delete from events where id = $1', [req.params.id]);
  if (rowCount === 0) throw httpError(404, 'Event not found');
  await broadcastAnalytics();
  res.json({ ok: true });
});

// --- announcements ---------------------------------------------------------

router.post('/:id/announce', requireUser('admin'), async (req, res) => {
  const { title, body, kind } = req.body ?? {};
  requireFields(req.body ?? {}, ['title']);
  const { rows } = await query(
    `select distinct user_id from registrations
      where event_id = $1 and user_id is not null and status in ('confirmed', 'pending')`,
    [req.params.id],
  );
  const sent = await notify({
    userIds: rows.map((row) => row.user_id),
    eventId: req.params.id,
    title,
    body: body ?? null,
    kind: kind ?? 'info',
  });
  res.json({ sent });
});

// --- agenda ----------------------------------------------------------------

router.post('/:id/sessions', requireUser('admin'), async (req, res) => {
  const body = req.body ?? {};
  requireFields(body, ['title', 'startsAt', 'endsAt']);
  const startsAt = parseDate(body.startsAt, 'Session start');
  const endsAt = parseDate(body.endsAt, 'Session end');
  if (endsAt <= startsAt) throw httpError(400, 'The session end has to come after its start');

  const { rows } = await query(
    `insert into event_sessions (event_id, title, starts_at, ends_at, room, speaker, capacity, notes)
     values ($1, $2, $3, $4, $5, $6, $7, $8) returning *`,
    [
      req.params.id,
      String(body.title).trim(),
      startsAt,
      endsAt,
      body.room ?? null,
      body.speaker ?? null,
      body.capacity === undefined || body.capacity === null || body.capacity === '' ? null : toInt(body.capacity, null),
      body.notes ?? null,
    ],
  );
  res.status(201).json({ session: rows[0] });
});

router.patch('/sessions/:sessionId', requireUser('admin'), async (req, res) => {
  const body = req.body ?? {};
  const { rows } = await query(
    `update event_sessions set
       title = coalesce($2, title),
       starts_at = coalesce($3, starts_at),
       ends_at = coalesce($4, ends_at),
       room = coalesce($5, room),
       speaker = coalesce($6, speaker),
       capacity = coalesce($7, capacity),
       notes = coalesce($8, notes)
     where id = $1 returning *`,
    [
      req.params.sessionId,
      body.title ?? null,
      body.startsAt ? parseDate(body.startsAt, 'Session start') : null,
      body.endsAt ? parseDate(body.endsAt, 'Session end') : null,
      body.room ?? null,
      body.speaker ?? null,
      body.capacity === undefined || body.capacity === '' ? null : toInt(body.capacity, null),
      body.notes ?? null,
    ],
  );
  if (!rows[0]) throw httpError(404, 'Session not found');
  res.json({ session: rows[0] });
});

router.delete('/sessions/:sessionId', requireUser('admin'), async (req, res) => {
  const { rowCount } = await query('delete from event_sessions where id = $1', [req.params.sessionId]);
  if (rowCount === 0) throw httpError(404, 'Session not found');
  res.json({ ok: true });
});

// --- budget ----------------------------------------------------------------

function parseBudgetCategory(value) {
  if (value === undefined || value === null || value === '') return null;
  if (!BUDGET_CATEGORIES.includes(value)) throw httpError(400, 'Unknown budget category');
  return value;
}

function parseBudgetCents(value, label) {
  if (value === undefined || value === null || value === '') return null;
  const cents = toInt(value, -1);
  if (cents < 0) throw httpError(400, `${label} must be zero or more`);
  return cents;
}

router.post('/:id/budget', requireUser('admin'), async (req, res) => {
  const body = req.body ?? {};
  const label = String(body.label ?? '').trim();
  if (!label) throw httpError(400, 'Missing required field: label');
  const category = parseBudgetCategory(body.category) ?? 'other';
  const plannedCents = parseBudgetCents(body.plannedCents, 'Planned amount') ?? 0;
  const actualCents = parseBudgetCents(body.actualCents, 'Actual amount') ?? 0;
  const notes = String(body.notes ?? '').trim() || null;

  const { rows } = await query(
    `insert into budget_items (event_id, label, category, planned_cents, actual_cents, paid, notes)
     values ($1, $2, $3, $4, $5, $6, $7) returning *`,
    [req.params.id, label, category, plannedCents, actualCents, Boolean(body.paid), notes],
  );
  await broadcastAnalytics();
  res.status(201).json({ item: rows[0] });
});

router.patch('/budget/:itemId', requireUser('admin'), async (req, res) => {
  const body = req.body ?? {};
  let label = null;
  if (body.label !== undefined) {
    label = String(body.label ?? '').trim();
    if (!label) throw httpError(400, 'Label cannot be empty');
  }
  const category = parseBudgetCategory(body.category);
  const plannedCents = parseBudgetCents(body.plannedCents, 'Planned amount');
  const actualCents = parseBudgetCents(body.actualCents, 'Actual amount');
  const hasNotes = Object.hasOwn(body, 'notes');
  const notes = hasNotes ? String(body.notes ?? '').trim() || null : null;

  const { rows } = await query(
    `update budget_items set
       label = coalesce($2, label),
       category = coalesce($3, category),
       planned_cents = coalesce($4, planned_cents),
       actual_cents = coalesce($5, actual_cents),
       paid = coalesce($6, paid),
       notes = case when $7::boolean then $8 else notes end
     where id = $1 returning *`,
    [
      req.params.itemId,
      label,
      category,
      plannedCents,
      actualCents,
      typeof body.paid === 'boolean' ? body.paid : null,
      hasNotes,
      notes,
    ],
  );
  if (!rows[0]) throw httpError(404, 'Budget line not found');
  await broadcastAnalytics();
  res.json({ item: rows[0] });
});

router.delete('/budget/:itemId', requireUser('admin'), async (req, res) => {
  const { rowCount } = await query('delete from budget_items where id = $1', [req.params.itemId]);
  if (rowCount === 0) throw httpError(404, 'Budget line not found');
  await broadcastAnalytics();
  res.json({ ok: true });
});

// --- attendees -------------------------------------------------------------

router.get('/:id/attendees', requireUser('admin'), async (req, res) => {
  const params = [req.params.id];
  let filter = '';
  if (req.query.status) {
    params.push(req.query.status);
    filter += ` and status = $${params.length}`;
  }
  if (req.query.q) {
    params.push(`%${String(req.query.q).trim()}%`);
    filter += ` and (attendee_name ilike $${params.length} or attendee_email ilike $${params.length})`;
  }
  const { rows } = await query(
    `select * from registrations where event_id = $1${filter}
      order by checked_in_at desc nulls last, created_at desc`,
    params,
  );
  res.json({ attendees: rows });
});

router.post('/:id/attendees', requireUser('admin'), async (req, res) => {
  const body = req.body ?? {};
  requireFields(body, ['attendee_name', 'attendee_email']);
  if (!String(body.attendee_email).includes('@')) throw httpError(400, 'That email does not look right');
  const registration = await createRegistration({
    eventId: req.params.id,
    userId: body.userId || null,
    name: body.attendee_name,
    email: body.attendee_email,
    company: body.company ?? null,
    ticketType: body.ticket_type ?? 'general',
    status: body.status ?? null,
  });
  res.status(201).json({ attendee: registration });
});

router.patch('/attendees/:registrationId', requireUser('admin'), async (req, res) => {
  const body = req.body ?? {};
  const { rows: existingRows } = await query('select status from registrations where id = $1', [
    req.params.registrationId,
  ]);
  const previousStatus = existingRows[0]?.status ?? null;

  const { rows } = await query(
    `update registrations set
       attendee_name = coalesce($2, attendee_name),
       attendee_email = coalesce($3, attendee_email),
       company = coalesce($4, company),
       ticket_type = coalesce($5, ticket_type),
       status = coalesce($6, status)
     where id = $1 returning *`,
    [
      req.params.registrationId,
      body.attendee_name ?? null,
      body.attendee_email ? String(body.attendee_email).trim().toLowerCase() : null,
      body.company ?? null,
      body.ticket_type ?? null,
      body.status ?? null,
    ],
  );
  if (!rows[0]) throw httpError(404, 'Attendee not found');

  if (previousStatus === 'waitlisted' && rows[0].status === 'confirmed') {
    const { rows: eventRows } = await query('select id, title from events where id = $1', [rows[0].event_id]);
    if (eventRows[0]) {
      await deliverTicketEmail({ event: eventRows[0], registration: rows[0] });
    }
  }

  await broadcastAnalytics();
  res.json({ attendee: rows[0] });
});

router.delete('/attendees/:registrationId', requireUser('admin'), async (req, res) => {
  const { promoted } = await removeRegistration(req.params.registrationId);
  const emailDelivery = await deliverWaitlistPromotion(promoted);
  await broadcastAnalytics();
  res.json({
    ok: true,
    promoted: Boolean(promoted),
    promotedAttendee: promoted?.attendee_name ?? null,
    emailDelivery,
  });
});

export default router;
