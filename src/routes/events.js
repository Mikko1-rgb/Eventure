import crypto from 'node:crypto';
import { Router } from 'express';
import { query, withTransaction } from '../db.js';
import { isOrganizerRole, requireUser } from '../auth.js';
import { httpError, requireFields, parseDate, slugify, toInt, EVENT_STATUSES, BUDGET_CATEGORIES, TICKET_TYPES } from '../lib.js';
import { broadcastAnalytics, notify } from '../notify.js';
import { deliverAnnouncementEmails, deliverTicketEmail } from '../mail.js';
import { createRegistration, attendanceFor, removeRegistration, deliverWaitlistPromotion, updateRegistration } from '../registrations.js';

const router = Router();

function parseCapacity(value, label, fallback = null) {
  if (value === undefined || value === null || value === '') return fallback;
  const capacity = Number(value);
  if (!Number.isSafeInteger(capacity) || capacity < 0) {
    throw httpError(400, `${label} must be a whole number zero or more`);
  }
  return capacity;
}

const EVENT_COLUMNS = `
  e.*,
  v.name as venue_name, v.city as venue_city, v.capacity as venue_capacity,
  (select count(*) from registrations r where r.event_id = e.id and r.status <> 'cancelled')::int as registered,
  (select count(*) from registrations r where r.event_id = e.id and r.checked_in_at is not null and r.status <> 'cancelled')::int as checked_in,
  (select count(*) from registrations r where r.event_id = e.id and r.status = 'waitlisted')::int as waitlisted,
  (select coalesce(sum(b.planned_cents), 0) from budget_items b where b.event_id = e.id)::int as budget_planned,
  (select coalesce(sum(b.actual_cents), 0) from budget_items b where b.event_id = e.id)::int as budget_actual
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
  res.json({ events: rows });
});

router.get('/:id', requireUser(), async (req, res) => {
  const { rows } = await query(
    `select ${EVENT_COLUMNS} from events e left join venues v on v.id = e.venue_id where e.id = $1`,
    [req.params.id],
  );
  const event = rows[0];
  if (!event) throw httpError(404, 'Event not found');
  if (event.status === 'draft' && !isOrganizerRole(req.user.role)) throw httpError(404, 'Event not found');

  const sessionFields = isOrganizerRole(req.user.role)
    ? 'id, event_id, title, starts_at, ends_at, room, speaker, capacity, notes, created_at'
    : 'id, event_id, title, starts_at, ends_at, room, speaker, created_at';
  const [sessions, budget, mine, attendance] = await Promise.all([
    query(`select ${sessionFields} from event_sessions where event_id = $1 order by starts_at`, [event.id]),
    query('select * from budget_items where event_id = $1 order by created_at', [event.id]),
    query(
      `select * from registrations where event_id = $1 and user_id = $2 and status <> 'cancelled'
        order by created_at desc limit 1`,
      [event.id, req.user.id],
    ),
    attendanceFor(event.id),
  ]);

  res.json({
    event,
    sessions: sessions.rows,
    budget: budget.rows,
    myRegistration: mine.rows[0] ?? null,
    attendance: attendance,
  });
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
      parseCapacity(body.capacity, 'Event capacity', 100),
      EVENT_STATUSES.includes(body.status) ? body.status : 'draft',
      body.accent ?? 'indigo',
    ],
  );
  await broadcastAnalytics();
  res.status(201).json({ event: rows[0] });
});

router.post('/:id/duplicate', requireUser('admin'), async (req, res) => {
  const body = req.body ?? {};
  requireFields(body, ['title', 'startsAt', 'endsAt']);
  const title = String(body.title).trim();
  if (!title || title.length > 160) throw httpError(400, 'Enter a title up to 160 characters');
  const startsAt = parseDate(body.startsAt, 'Start');
  const endsAt = parseDate(body.endsAt, 'End');
  if (endsAt <= startsAt) throw httpError(400, 'The end has to come after the start');

  const slug = `${slugify(title)}-${crypto.randomBytes(3).toString('hex')}`;
  const result = await withTransaction(async (client) => {
    const { rows: sourceRows } = await client.query('select * from events where id = $1 for share', [req.params.id]);
    const source = sourceRows[0];
    if (!source) throw httpError(404, 'Event not found');

    const { rows } = await client.query(
      `insert into events
         (title, slug, summary, description, category, venue_id, organizer_id,
          starts_at, ends_at, capacity, status, accent)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'draft', $11)
       returning *`,
      [
        title,
        slug,
        source.summary,
        source.description,
        source.category,
        source.venue_id,
        req.user.id,
        startsAt,
        endsAt,
        source.capacity,
        source.accent,
      ],
    );
    const event = rows[0];

    const { rowCount: clonedSessions } = await client.query(
      `insert into event_sessions
         (event_id, title, starts_at, ends_at, room, speaker, capacity, notes)
       select $1,
         title,
         $2::timestamptz + (starts_at - $3::timestamptz),
         $2::timestamptz + (ends_at - $3::timestamptz),
         room, speaker, capacity, notes
       from event_sessions
       where event_id = $4`,
      [event.id, startsAt, source.starts_at, source.id],
    );
    const { rowCount: clonedBudgetItems } = await client.query(
      `insert into budget_items
         (event_id, label, category, planned_cents, actual_cents, paid, notes)
       select $1, label, category, planned_cents, 0, false, null
       from budget_items
       where event_id = $2 and planned_cents > 0`,
      [event.id, source.id],
    );

    return { event, clonedSessions, clonedBudgetItems };
  });

  await broadcastAnalytics();
  res.status(201).json(result);
});

router.patch('/:id', requireUser('admin'), async (req, res) => {
  const body = req.body ?? {};
  const hasVenueId = Object.hasOwn(body, 'venueId');
  const venueId = body.venueId || null;
  const capacity = body.capacity === undefined ? null : parseCapacity(body.capacity, 'Event capacity');

  const { event, promoted } = await withTransaction(async (client) => {
    const { rows: existingRows } = await client.query(
      'select starts_at, ends_at, capacity from events where id = $1 for update',
      [req.params.id],
    );
    const existing = existingRows[0];
    if (!existing) throw httpError(404, 'Event not found');

    const startsAt = body.startsAt === undefined ? null : parseDate(body.startsAt, 'Start');
    const endsAt = body.endsAt === undefined ? null : parseDate(body.endsAt, 'End');
    const nextStart = startsAt ?? new Date(existing.starts_at);
    const nextEnd = endsAt ?? new Date(existing.ends_at);
    if (nextEnd <= nextStart) throw httpError(400, 'The end has to come after the start');

    const { rows } = await client.query(
      `update events set
         title = coalesce($2, title),
         summary = coalesce($3, summary),
         description = coalesce($4, description),
         category = coalesce($5, category),
         venue_id = case when $12::boolean then $6::uuid else venue_id end,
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
        venueId,
        startsAt,
        endsAt,
        capacity,
        EVENT_STATUSES.includes(body.status) ? body.status : null,
        body.accent ?? null,
        hasVenueId,
      ],
    );
    const updatedEvent = rows[0];
    let newlyPromoted = [];

    if (capacity !== null && capacity > existing.capacity) {
      const { rows: countRows } = await client.query(
        `select count(*)::int as taken from registrations
          where event_id = $1 and status in ('confirmed', 'pending')`,
        [req.params.id],
      );
      const availableSeats = Math.max(0, capacity - countRows[0].taken);
      if (availableSeats > 0) {
        const { rows: promotedRows } = await client.query(
          `with next_waitlisted as (
             select id from registrations
              where event_id = $1 and status = 'waitlisted'
              order by created_at asc, id asc
              limit $2
              for update
           )
           update registrations r set status = 'confirmed'
             from next_waitlisted w
            where r.id = w.id
            returning r.*`,
          [req.params.id, availableSeats],
        );
        newlyPromoted = promotedRows.sort(
          (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime() || a.id.localeCompare(b.id),
        );
      }
    }

    return { event: updatedEvent, promoted: newlyPromoted };
  });

  const emailDeliveries = await Promise.all(promoted.map((registration) => deliverWaitlistPromotion(registration)));
  await broadcastAnalytics();
  res.json({
    event,
    promoted: promoted.length,
    promotedAttendees: promoted.map((registration) => registration.attendee_name),
    emailDeliveries,
  });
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

  const { rows: eventRows } = await query('select id, title from events where id = $1', [req.params.id]);
  const event = eventRows[0];
  if (!event) throw httpError(404, 'Event not found');

  const { rows } = await query(
    `select id, user_id, attendee_name, attendee_email, ticket_code
       from registrations
      where event_id = $1 and status in ('confirmed', 'pending')`,
    [req.params.id],
  );

  const userIds = rows.map((row) => row.user_id).filter(Boolean);
  const inAppSent = userIds.length
    ? await notify({
        userIds,
        eventId: req.params.id,
        title,
        body: body ?? null,
        kind: kind ?? 'info',
      })
    : 0;

  const delivery = await deliverAnnouncementEmails({
    event,
    recipients: rows,
    title,
    body: body ?? null,
    kind: kind ?? 'info',
  });

  res.json({
    total: delivery.total,
    sent: delivery.sent,
    failed: delivery.failed,
    configured: delivery.configured,
    message: delivery.message,
    inAppSent,
  });
});

// --- agenda ----------------------------------------------------------------

router.post('/:id/sessions', requireUser('admin'), async (req, res) => {
  const body = req.body ?? {};
  requireFields(body, ['title', 'startsAt', 'endsAt']);
  const startsAt = parseDate(body.startsAt, 'Session start');
  const endsAt = parseDate(body.endsAt, 'Session end');
  if (endsAt <= startsAt) throw httpError(400, 'The session end has to come after its start');
  const capacity = parseCapacity(body.capacity, 'Room capacity');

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
      capacity,
      body.notes ?? null,
    ],
  );
  res.status(201).json({ session: rows[0] });
});

router.patch('/sessions/:sessionId', requireUser('admin'), async (req, res) => {
  const body = req.body ?? {};
  const { rows: existingRows } = await query('select starts_at, ends_at from event_sessions where id = $1', [
    req.params.sessionId,
  ]);
  const existing = existingRows[0];
  if (!existing) throw httpError(404, 'Session not found');

  const startsAt = body.startsAt ? parseDate(body.startsAt, 'Session start') : null;
  const endsAt = body.endsAt ? parseDate(body.endsAt, 'Session end') : null;
  const nextStart = startsAt ?? new Date(existing.starts_at);
  const nextEnd = endsAt ?? new Date(existing.ends_at);
  if (nextEnd <= nextStart) throw httpError(400, 'The session end has to come after its start');

  const hasCapacity = Object.hasOwn(body, 'capacity');
  const capacity = parseCapacity(body.capacity, 'Room capacity');

  const { rows } = await query(
    `update event_sessions set
       title = coalesce($2, title),
       starts_at = coalesce($3, starts_at),
       ends_at = coalesce($4, ends_at),
       room = coalesce($5, room),
       speaker = coalesce($6, speaker),
       capacity = case when $9::boolean then $7 else capacity end,
       notes = coalesce($8, notes)
     where id = $1 returning *`,
    [
      req.params.sessionId,
      body.title ?? null,
      startsAt,
      endsAt,
      body.room ?? null,
      body.speaker ?? null,
      capacity,
      body.notes ?? null,
      hasCapacity,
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
  const email = String(body.attendee_email).trim().toLowerCase();
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw httpError(400, 'That email does not look right');
  }
  const ticketType = body.ticket_type ?? 'general';
  if (!TICKET_TYPES.includes(ticketType)) throw httpError(400, 'Unknown ticket type');
  const { rows: eventRows } = await query('select id, title from events where id = $1', [req.params.id]);
  const event = eventRows[0];
  if (!event) throw httpError(404, 'Event not found');

  const registration = await createRegistration({
    eventId: req.params.id,
    userId: body.userId || null,
    name: body.attendee_name,
    email,
    company: body.company ?? null,
    ticketType,
    status: body.status ?? null,
  });
  const { emailDelivery } = await deliverTicketEmail({ event, registration });
  res.status(201).json({ attendee: registration, emailDelivery });
});

router.patch('/attendees/:registrationId', requireUser('admin'), async (req, res) => {
  const { attendee, previousStatus, event, promoted } = await updateRegistration(
    req.params.registrationId,
    req.body ?? {},
  );

  let emailDelivery = null;
  if (promoted) {
    emailDelivery = await deliverWaitlistPromotion(promoted);
  } else if (previousStatus === 'waitlisted' && attendee.status === 'confirmed' && event) {
    const delivered = await deliverTicketEmail({ event, registration: attendee });
    emailDelivery = delivered.emailDelivery;
  }

  await broadcastAnalytics();
  res.json({
    attendee,
    promoted: Boolean(promoted),
    promotedAttendee: promoted?.attendee_name ?? null,
    emailDelivery,
  });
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
