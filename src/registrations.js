import { query, withTransaction } from './db.js';
import { httpError, ticketCode } from './lib.js';
import { notify, notifyAdmins, broadcastAnalytics } from './notify.js';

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

  const result = await withTransaction(async (client) => {
    const { rows: eventRows } = await client.query(
      'select id, title, capacity, status, starts_at from events where id = $1 for update',
      [eventId],
    );
    const event = eventRows[0];
    if (!event) throw httpError(404, 'Event not found');
    if (event.status === 'cancelled') throw httpError(400, 'This event was cancelled');

    const { rows: existing } = await client.query(
      'select id from registrations where event_id = $1 and attendee_email = $2',
      [eventId, attendeeEmail],
    );
    if (existing.length > 0) throw httpError(409, 'That email is already registered for this event');

    const { rows: counts } = await client.query(
      `select count(*)::int as taken from registrations
        where event_id = $1 and status in ('confirmed', 'pending')`,
      [eventId],
    );
    const full = counts[0].taken >= event.capacity;
    const resolvedStatus = status ?? (full ? 'waitlisted' : 'confirmed');

    let inserted = null;
    for (let attempt = 0; attempt < 4 && !inserted; attempt += 1) {
      try {
        const { rows } = await client.query(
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
    return { registration: inserted, event };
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
    await notifyAdmins({
      eventId,
      title: `New registration: ${result.registration.attendee_name}`,
      body: `${result.event.title} · ${result.registration.ticket_type} · ${result.registration.status}`,
      kind: 'info',
    });
    await broadcastAnalytics();
  }

  return result.registration;
}

// Cancelling frees a seat, so the longest-waiting person moves up.
export async function cancelRegistration(registrationId) {
  return withTransaction(async (client) => {
    const { rows } = await client.query(
      `update registrations set status = 'cancelled'
        where id = $1 and status <> 'cancelled' returning *`,
      [registrationId],
    );
    const cancelled = rows[0];
    if (!cancelled) throw httpError(404, 'Registration not found or already cancelled');

    const { rows: promoted } = await client.query(
      `update registrations set status = 'confirmed'
        where id = (
          select id from registrations
           where event_id = $1 and status = 'waitlisted'
           order by created_at asc limit 1
        ) returning *`,
      [cancelled.event_id],
    );

    return { cancelled, promoted: promoted[0] ?? null };
  });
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
