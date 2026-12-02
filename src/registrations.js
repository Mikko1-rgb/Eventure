import { query, withTransaction } from './db.js';
import { httpError, ticketCode, TICKET_TYPES } from './lib.js';
import { notify, notifyOrganizers, broadcastAnalytics } from './notify.js';
import { deliverTicketEmail } from './mail.js';

const REGISTRATION_STATUSES = ['pending', 'confirmed', 'waitlisted', 'cancelled'];

async function promoteNextWaitlisted(client, eventId, excludeId = null) {
  const { rows } = await client.query(
    `update registrations set status = 'confirmed'
      where id = (
        select id from registrations
         where event_id = $1
           and status = 'waitlisted'
           and ($2::uuid is null or id <> $2)
         order by created_at asc limit 1
      ) returning *`,
    [eventId, excludeId],
  );
  return rows[0] ?? null;
}

// Capacity is enforced inside a transaction so two people clicking "register"
// at the same moment cannot both take the last seat.
export async function createRegistration({
  eventId,
  userId = null,
  name,
  email,
  company = null,
  ticketType = 'general',
  status = null,
  silent = false,
}) {
  const attendeeEmail = String(email).trim().toLowerCase();
  if (status !== null && !['pending', 'confirmed', 'waitlisted'].includes(status)) {
    throw httpError(400, 'Unknown registration status');
  }

  const result = await withTransaction(async (client) => {
    const { rows: eventRows } = await client.query(
      'select id, title, capacity, status, starts_at from events where id = $1 for update',
      [eventId],
    );
    const event = eventRows[0];
    if (!event) throw httpError(404, 'Event not found');
    if (event.status === 'cancelled') throw httpError(400, 'This event was cancelled');

    const { rows: existingRows } = await client.query(
      'select * from registrations where event_id = $1 and attendee_email = $2 for update',
      [eventId, attendeeEmail],
    );
    const existing = existingRows[0] ?? null;
    if (existing && existing.status !== 'cancelled') {
      throw httpError(409, 'That email is already registered for this event');
    }

    const { rows: counts } = await client.query(
      `select count(*)::int as taken from registrations
        where event_id = $1 and status in ('confirmed', 'pending')`,
      [eventId],
    );
    const full = counts[0].taken >= event.capacity;
    const requestedStatus = status ?? (full ? 'waitlisted' : 'confirmed');
    const resolvedStatus =
      full && (requestedStatus === 'confirmed' || requestedStatus === 'pending') ? 'waitlisted' : requestedStatus;

    let inserted = null;
    for (let attempt = 0; attempt < 4 && !inserted; attempt += 1) {
      try {
        const { rows } = existing
          ? await client.query(
              `update registrations set
                 user_id = coalesce($2, user_id),
                 attendee_name = $3,
                 attendee_email = $4,
                 company = $5,
                 ticket_type = $6,
                 status = $7,
                 ticket_code = $8,
                 checked_in_at = null,
                 checked_out_at = null,
                 created_at = now()
               where id = $1
               returning *`,
              [
                existing.id,
                userId,
                String(name).trim(),
                attendeeEmail,
                company,
                ticketType,
                resolvedStatus,
                ticketCode(),
              ],
            )
          : await client.query(
              `insert into registrations
                 (event_id, user_id, attendee_name, attendee_email, company, ticket_type, status, ticket_code)
               values ($1, $2, $3, $4, $5, $6, $7, $8)
               returning *`,
              [eventId, userId, String(name).trim(), attendeeEmail, company, ticketType, resolvedStatus, ticketCode()],
            );
        inserted = rows[0];
      } catch (err) {
        if (err.code !== '23505') throw err;
      }
    }
    if (!inserted) throw httpError(500, 'Could not allocate a ticket code, try again');
    return { registration: inserted, event, reactivated: Boolean(existing) };
  });

  if (!silent) {
    if (result.registration.user_id) {
      await notify({
        userIds: [result.registration.user_id],
        eventId,
        title:
          result.registration.status === 'waitlisted'
            ? `Waitlisted for ${result.event.title}`
            : `You're registered for ${result.event.title}`,
        body:
          result.registration.status === 'waitlisted'
            ? 'The event is full. You move up automatically if a seat opens.'
            : `Your ticket code is ${result.registration.ticket_code}. Show it at the door.`,
        kind: result.registration.status === 'waitlisted' ? 'warning' : 'success',
      });
    }
    await notifyOrganizers({
      eventId,
      title: `${result.reactivated ? 'Registration reactivated' : 'New registration'}: ${result.registration.attendee_name}`,
      body: `${result.event.title} · ${result.registration.ticket_type} · ${result.registration.status}`,
      kind: 'info',
    });
    await broadcastAnalytics();
  }

  return result.registration;
}

async function releaseRegistration(registrationId, remove) {
  return withTransaction(async (client) => {
    const { rows: lookupRows } = await client.query('select event_id from registrations where id = $1', [registrationId]);
    if (!lookupRows[0]) throw httpError(404, 'Registration not found');
    await client.query('select id from events where id = $1 for update', [lookupRows[0].event_id]);

    const { rows } = await client.query('select * from registrations where id = $1 for update', [registrationId]);
    const registration = rows[0];
    if (!registration) throw httpError(404, 'Registration not found');
    if (!remove && registration.status === 'cancelled') {
      throw httpError(404, 'Registration not found or already cancelled');
    }

    if (remove) {
      await client.query('delete from registrations where id = $1', [registrationId]);
    } else {
      await client.query("update registrations set status = 'cancelled' where id = $1", [registrationId]);
    }

    const freedSeat = registration.status === 'confirmed' || registration.status === 'pending';
    const promoted = freedSeat ? await promoteNextWaitlisted(client, registration.event_id) : null;

    return {
      registration,
      cancelled: remove ? null : { ...registration, status: 'cancelled' },
      removed: remove ? registration : null,
      promoted,
    };
  });
}

export async function updateRegistration(registrationId, body = {}) {
  let name = null;
  if (body.attendee_name !== undefined) {
    name = String(body.attendee_name ?? '').trim();
    if (!name || name.length > 160) throw httpError(400, 'Enter a name up to 160 characters');
  }

  let email = null;
  if (body.attendee_email !== undefined) {
    email = String(body.attendee_email ?? '').trim().toLowerCase();
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw httpError(400, 'Enter a valid email address');
    }
  }

  let ticketType = null;
  if (body.ticket_type !== undefined) {
    if (!TICKET_TYPES.includes(body.ticket_type)) throw httpError(400, 'Unknown ticket type');
    ticketType = body.ticket_type;
  }

  let status = null;
  if (body.status !== undefined) {
    if (!REGISTRATION_STATUSES.includes(body.status)) throw httpError(400, 'Unknown registration status');
    status = body.status;
  }

  const hasCompany = Object.hasOwn(body, 'company');
  const company = hasCompany ? String(body.company ?? '').trim() || null : null;

  return withTransaction(async (client) => {
    const { rows: lookupRows } = await client.query('select event_id from registrations where id = $1', [registrationId]);
    if (!lookupRows[0]) throw httpError(404, 'Attendee not found');

    const { rows: eventRows } = await client.query('select id, title, capacity, status from events where id = $1 for update', [
      lookupRows[0].event_id,
    ]);
    const event = eventRows[0];

    const { rows: existingRows } = await client.query('select * from registrations where id = $1 for update', [
      registrationId,
    ]);
    const previous = existingRows[0];
    if (!previous) throw httpError(404, 'Attendee not found');

    const heldSeat = previous.status === 'confirmed' || previous.status === 'pending';
    const nextStatus = status ?? previous.status;
    const claimingSeat = !heldSeat && (nextStatus === 'confirmed' || nextStatus === 'pending');

    if (claimingSeat) {
      if (event?.status === 'cancelled') throw httpError(400, 'This event was cancelled');
      const { rows: countRows } = await client.query(
        `select count(*)::int as taken from registrations
          where event_id = $1 and status in ('confirmed', 'pending')`,
        [previous.event_id],
      );
      if (countRows[0].taken >= event.capacity) {
        throw httpError(400, 'Event is at capacity — increase capacity or cancel another seat first');
      }
    }

    let updated;
    try {
      const { rows } = await client.query(
        `update registrations set
           attendee_name = coalesce($2, attendee_name),
           attendee_email = coalesce($3, attendee_email),
           company = case when $4::boolean then $5 else company end,
           ticket_type = coalesce($6, ticket_type),
           status = coalesce($7, status)
         where id = $1 returning *`,
        [registrationId, name, email, hasCompany, company, ticketType, status],
      );
      updated = rows[0];
    } catch (err) {
      if (err.code === '23505') throw httpError(409, 'That email is already registered for this event');
      throw err;
    }

    const releasedSeat = updated.status === 'waitlisted' || updated.status === 'cancelled';
    const promoted = heldSeat && releasedSeat ? await promoteNextWaitlisted(client, previous.event_id, registrationId) : null;

    return { attendee: updated, previousStatus: previous.status, event, promoted };
  });
}

// Only releasing a seat held by a confirmed or pending registration advances the queue.
export async function cancelRegistration(registrationId) {
  const { cancelled, promoted } = await releaseRegistration(registrationId, false);
  return { cancelled, promoted };
}

export async function removeRegistration(registrationId) {
  const { removed, promoted } = await releaseRegistration(registrationId, true);
  return { removed, promoted };
}

export async function deliverWaitlistPromotion(promoted) {
  if (!promoted) return null;

  const { rows } = await query('select id, title from events where id = $1', [promoted.event_id]);
  const event = rows[0] ?? { id: promoted.event_id, title: 'your event' };

  if (promoted.user_id) {
    await notify({
      userIds: [promoted.user_id],
      eventId: promoted.event_id,
      title: 'A seat opened up',
      body: `You moved off the waitlist and your ticket is confirmed. Code ${promoted.ticket_code}.`,
      kind: 'success',
    });
  }
  await notifyOrganizers({
    eventId: promoted.event_id,
    title: `Waitlist promoted: ${promoted.attendee_name}`,
    body: `${event.title} · a seat opened (${promoted.ticket_code}).`,
    kind: 'success',
  });
  const delivered = await deliverTicketEmail({ event, registration: promoted });
  return delivered.emailDelivery;
}

export async function attendanceFor(eventId) {
  const { rows } = await query(
    `select a.id, a.action, a.method, a.created_at, r.attendee_name, r.ticket_type, r.ticket_code
       from attendance_logs a join registrations r on r.id = a.registration_id
      where a.event_id = $1 order by a.created_at desc limit 40`,
    [eventId],
  );
  return rows;
}
