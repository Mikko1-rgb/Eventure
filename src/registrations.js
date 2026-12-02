import { query, withTransaction } from './db.js';
import { httpError, ticketCode } from './lib.js';
import { notify, notifyOrganizers, broadcastAnalytics } from './notify.js';
import { publish, publishSeatUpdate } from './realtime.js';
import { deliverTicketEmail } from './mail.js';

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
  seatId = null,
  seatLabel = null,
  silent = false,
}) {
  const attendeeEmail = String(email).trim().toLowerCase();
  const cleanSeatId = seatId ? String(seatId).trim().slice(0, 80) : null;
  const cleanSeatLabel = cleanSeatId ? String(seatLabel ?? seatId).trim().slice(0, 120) : null;

  const result = await withTransaction(async (client) => {
    const { rows: eventRows } = await client.query(
      'select id, slug, title, capacity, status, starts_at from events where id = $1 for update',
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
    const assignedSeatId = resolvedStatus === 'waitlisted' ? null : cleanSeatId;
    const assignedSeatLabel = resolvedStatus === 'waitlisted' ? null : cleanSeatLabel;

    if (assignedSeatId) {
      const { rows: seatTaken } = await client.query(
        `select 1 from registrations
          where event_id = $1 and seat_id = $2 and status in ('confirmed', 'pending')`,
        [eventId, assignedSeatId],
      );
      if (seatTaken.length > 0) {
        throw httpError(409, 'That seat was just taken — please pick another seat.');
      }
    }

    let inserted = null;
    for (let attempt = 0; attempt < 4 && !inserted; attempt += 1) {
      await client.query('SAVEPOINT reg_insert');
      try {
        const { rows } = await client.query(
          `insert into registrations
             (event_id, user_id, attendee_name, attendee_email, company, ticket_type, status, ticket_code, seat_id, seat_label)
           values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
           returning *`,
          [
            eventId,
            userId,
            String(name).trim(),
            attendeeEmail,
            company,
            ticketType,
            resolvedStatus,
            ticketCode(),
            assignedSeatId,
            assignedSeatLabel,
          ],
        );
        await client.query('RELEASE SAVEPOINT reg_insert');
        inserted = rows[0];
      } catch (err) {
        await client.query('ROLLBACK TO SAVEPOINT reg_insert');
        if (err.code === '23505' && /seat/i.test(String(err.constraint ?? err.message))) {
          throw httpError(409, 'That seat was just taken — please pick another seat.');
        }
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
    await notifyOrganizers({
      eventId,
      title: `New registration: ${result.registration.attendee_name}`,
      body: `${result.event.title} · ${result.registration.ticket_type} · ${result.registration.status}${result.registration.seat_label ? ` · ${result.registration.seat_label}` : ''}`,
      kind: 'info',
    });
    if (result.registration.seat_id) {
      publish('seat_booked', {
        eventId,
        slug: result.event.slug,
        seatId: result.registration.seat_id,
        seatLabel: result.registration.seat_label,
        action: 'booked',
      });
      publishSeatUpdate(result.event.slug, {
        seatId: result.registration.seat_id,
        action: 'booked',
      });
    }
    await broadcastAnalytics();
  }

  return result.registration;
}

async function releaseRegistration(registrationId, remove) {
  const outcome = await withTransaction(async (client) => {
    const { rows: lookupRows } = await client.query('select event_id from registrations where id = $1', [registrationId]);
    if (!lookupRows[0]) throw httpError(404, 'Registration not found');
    const { rows: evRows } = await client.query('select id, slug from events where id = $1 for update', [lookupRows[0].event_id]);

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
    const { rows: promoted } = freedSeat
      ? await client.query(
          `update registrations set status = 'confirmed'
            where id = (
              select id from registrations
               where event_id = $1 and status = 'waitlisted'
               order by created_at asc limit 1
            ) returning *`,
          [registration.event_id],
        )
      : { rows: [] };

    return {
      slug: evRows[0]?.slug ?? null,
      registration,
      cancelled: remove ? null : { ...registration, status: 'cancelled' },
      removed: remove ? registration : null,
      promoted: promoted[0] ?? null,
    };
  });

  if (outcome.registration?.seat_id) {
    publish('seat_booked', {
      eventId: outcome.registration.event_id,
      slug: outcome.slug,
      seatId: outcome.registration.seat_id,
      action: 'released',
    });
    publishSeatUpdate(outcome.slug, {
      seatId: outcome.registration.seat_id,
      action: 'released',
    });
  }

  return outcome;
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
