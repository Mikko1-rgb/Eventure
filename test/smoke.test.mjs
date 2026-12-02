// End-to-end smoke test with no external services.
//
// PGlite is real Postgres compiled to WebAssembly. It runs in this process and is
// exposed on a TCP port, so `scripts/migrate.js` and `src/server.js` are exercised
// unmodified, exactly as they run in development.
//
//   npm test
//
// Exits non-zero on the first failed suite.

import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PROJECT = path.resolve(HERE, '..');

const PG_PORT = Number(process.env.TEST_PG_PORT ?? 55433);
const APP_PORT = Number(process.env.TEST_APP_PORT ?? 3134);
const APP = `http://127.0.0.1:${APP_PORT}`;
const DATABASE_URL = `postgres://postgres:postgres@127.0.0.1:${PG_PORT}/postgres`;

process.env.DATABASE_URL = DATABASE_URL;

let failures = 0;
const smtpMessages = [];
let smtpServer = null;
let smtpRejectNext = false;

function check(name, ok, detail) {
  if (ok) {
    console.log(`  PASS  ${name}`);
    return;
  }
  failures += 1;
  console.log(`  FAIL  ${name}${detail === undefined ? '' : `   ->  ${JSON.stringify(detail).slice(0, 300)}`}`);
}

function runNode(args) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, args, {
      cwd: PROJECT,
      env: { ...process.env, DATABASE_URL },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let out = '';
    child.stdout.on('data', (chunk) => { out += chunk; });
    child.stderr.on('data', (chunk) => { out += chunk; });
    child.on('close', (code) => resolve({ code, out }));
  });
}

function startSmtpServer() {
  const server = createServer((socket) => {
    let pending = '';
    let data = '';
    let inData = false;
    socket.write('220 local.test ESMTP\r\n');
    socket.on('data', (chunk) => {
      pending += chunk.toString();
      let end;
      while ((end = pending.indexOf('\r\n')) !== -1) {
        const line = pending.slice(0, end);
        pending = pending.slice(end + 2);
        if (inData) {
          if (line === '.') {
            if (smtpRejectNext) {
              smtpRejectNext = false;
              socket.write('554 Test delivery failure\r\n');
            } else {
              smtpMessages.push(data);
              socket.write('250 Message accepted\r\n');
            }
            data = '';
            inData = false;
          } else {
            data += `${line.startsWith('..') ? line.slice(1) : line}\r\n`;
          }
          continue;
        }

        const command = line.split(' ')[0].toUpperCase();
        if (command === 'EHLO') socket.write('250-local.test\r\n250 SIZE 5242880\r\n');
        else if (command === 'HELO' || command === 'MAIL' || command === 'RCPT') socket.write('250 OK\r\n');
        else if (command === 'DATA') {
          inData = true;
          socket.write('354 End data with <CR><LF>.<CR><LF>\r\n');
        } else if (command === 'QUIT') {
          socket.write('221 Bye\r\n');
          socket.end();
        } else socket.write('250 OK\r\n');
      }
    });
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      server.removeListener('error', reject);
      resolve(server);
    });
  });
}

async function call(pathname, { method = 'GET', body, cookie } = {}) {
  const headers = {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (cookie) headers.cookie = cookie;
  const res = await fetch(APP + pathname, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let data;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  return { status: res.status, data, setCookie: res.headers.get('set-cookie') };
}

async function register(email, fullName, password = 'password123') {
  const res = await call('/api/auth/register', { method: 'POST', body: { email, password, fullName } });
  return { ...res, cookie: res.setCookie?.split(';')[0] };
}

const tomorrow = (hours) => new Date(Date.now() + hours * 3600000).toISOString();

// --- boot the engine -------------------------------------------------------

const db = await PGlite.create();
const server = new PGLiteSocketServer({ db, host: '127.0.0.1', port: PG_PORT, maxConnections: 16 });

try {
  await server.start();
} catch (err) {
  console.error(`Could not start PGlite on port ${PG_PORT}: ${err.message}`);
  console.error('Another process may be using it. Set TEST_PG_PORT to a free port.');
  await db.close();
  process.exit(1);
}

let app = null;

try {
  console.log('\n[1] migration');
  const migrate = await runNode(['scripts/migrate.js']);
  console.log(`  ${migrate.out.trim().split('\n').join('\n  ')}`);
  check('migrate exits 0', migrate.code === 0, migrate.out);

  const tables = (await db.query(
    "select table_name from information_schema.tables where table_schema = 'public' order by 1",
  )).rows.map((row) => row.table_name);
  const expected = [
    'attendance_logs',
    'budget_items',
    'event_sessions',
    'events',
    'notifications',
    'registrations',
    'sessions',
    'users',
    'venues',
  ];
  check('every domain table exists', expected.every((name) => tables.includes(name)), tables);

  console.log('\n[2] app server');
  smtpServer = await startSmtpServer();
  const smtpPort = smtpServer.address().port;
  app = spawn(process.execPath, ['src/server.js'], {
    cwd: PROJECT,
    env: {
      ...process.env,
      DATABASE_URL,
      PORT: String(APP_PORT),
      GEMINI_API_KEY: '',
      SMTP_HOST: '127.0.0.1',
      SMTP_PORT: String(smtpPort),
      SMTP_FROM: 'tickets@example.test',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let appLog = '';
  app.stdout.on('data', (chunk) => { appLog += chunk; });
  app.stderr.on('data', (chunk) => { appLog += chunk; });

  let ready = false;
  for (let attempt = 0; attempt < 60 && !ready; attempt += 1) {
    try {
      await fetch(`${APP}/`);
      ready = true;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }
  check('server answers', ready, appLog);

  if (!ready) {
    console.log(appLog);
  } else {
    console.log('\n[3] accounts');
    check('guarded /me is 401 when signed out', (await call('/api/auth/me')).status === 401);
    check('initial workspace setup is open', (await call('/api/auth/setup')).data?.open === true);
    check('short password 400', (await register('short@example.test', 'Short', 'short')).status === 400);

    const owner = await register('owner@example.test', 'Owner Person');
    check('first account is created', owner.status === 201, owner.data);
    check('first account becomes the organizer', owner.data.user?.role === 'admin', owner.data.user);
    check('signup response omits the password hash', !('password_hash' in (owner.data.user ?? {})));
    check('workspace setup closes after first organizer', (await call('/api/auth/setup')).data?.open === false);
    check('public signup is locked after initialization 403', (await register('stranger@example.test', 'Stranger')).status === 403);

    const createdStaff = await call('/api/users', {
      method: 'POST',
      cookie: owner.cookie,
      body: { email: 'staff@example.test', password: 'password123', fullName: 'Staff Person', role: 'staff' },
    });
    check('organizer can add staff via /api/users 201', createdStaff.status === 201 && createdStaff.data.user?.role === 'staff', createdStaff.data);
    check('duplicate team email 409', (await call('/api/users', {
      method: 'POST', cookie: owner.cookie,
      body: { email: 'owner@example.test', password: 'password123', fullName: 'Clone' },
    })).status === 409);

    const staffLogin = await call('/api/auth/login', {
      method: 'POST', body: { email: 'staff@example.test', password: 'password123' },
    });
    const staff = { ...staffLogin, cookie: staffLogin.setCookie?.split(';')[0] };
    check('added staff can sign in', staff.status === 200 && Boolean(staff.cookie), staff.data);
    check('wrong password 401', (await call('/api/auth/login', {
      method: 'POST', body: { email: 'owner@example.test', password: 'nope' },
    })).status === 401);

    console.log('\n[4] organizer/staff access');
    check('staff cannot manage team accounts 403', (await call('/api/users', { cookie: staff.cookie })).status === 403);
    check('staff can access organizer analytics', (await call('/api/analytics', { cookie: staff.cookie })).status === 200);
    const staffEvent = await call('/api/events', {
      method: 'POST', cookie: staff.cookie,
      body: { title: 'Staff Event', startsAt: tomorrow(1), endsAt: tomorrow(2) },
    });
    check('staff can create an event', staffEvent.status === 201, staffEvent.data);

    console.log('\n[5] venues, events and the agenda');
    const venue = await call('/api/venues', {
      method: 'POST', cookie: owner.cookie,
      body: {
        name: 'Test Hall',
        city: 'Testville',
        capacity: 40,
        layoutConfig: {
          modelUrl: '',
          roomWidth: 20,
          roomDepth: 16,
          items: [
            { id: 'st-1', type: 'stage', x: 0, z: -6, rotation: 0, label: 'Stage', width: 8, depth: 2.5 },
            { id: 'r-a', type: 'chair_row', x: 0, z: 0, rotation: 0, label: 'A', seatCount: 6, rowCount: 2, spacing: 0.9, tier: 'standard' },
          ],
        },
      },
    });
    check('create venue 201', venue.status === 201, venue.data);
    check(
      'venue layout_config persists on create',
      Array.isArray(venue.data.venue?.layout_config?.items) && venue.data.venue.layout_config.items.length === 2,
      venue.data.venue?.layout_config,
    );
    const venuesRead = await call('/api/venues', { cookie: owner.cookie });
    const foundVenue = venuesRead.data?.venues?.find((v) => v.id === venue.data.venue?.id);
    check(
      'venue layout_config reads back from GET /api/venues',
      foundVenue?.layout_config?.items?.[1]?.label === 'A',
      foundVenue?.layout_config,
    );
    const modelsRes = await call('/api/venues/models', { cookie: owner.cookie });
    check('venue models endpoint responds 200', modelsRes.status === 200 && Array.isArray(modelsRes.data?.models), modelsRes.data);

    const event = await call('/api/events', {
      method: 'POST', cookie: owner.cookie,
      body: {
        title: 'Smoke Test Conference',
        summary: 'created by the test',
        category: 'conference',
        venueId: venue.data.venue.id,
        capacity: 1,
        status: 'published',
        startsAt: tomorrow(24),
        endsAt: tomorrow(30),
      },
    });
    check('create event 201', event.status === 201 && Boolean(event.data.event?.id), event.data);
    check('event gets a unique slug', Boolean(event.data.event?.slug), event.data.event?.slug);
    const eventId = event.data.event.id;

    check('event without dates 400', (await call('/api/events', {
      method: 'POST', cookie: owner.cookie, body: { title: 'Undated' },
    })).status === 400);

    const session = await call(`/api/events/${eventId}/sessions`, {
      method: 'POST', cookie: owner.cookie,
      body: { title: 'Opening talk', room: 'Main', startsAt: tomorrow(24), endsAt: tomorrow(25) },
    });
    check('add agenda slot 201', session.status === 201, session.data);

    const budget = await call(`/api/events/${eventId}/budget`, {
      method: 'POST', cookie: owner.cookie,
      body: { label: 'Catering', category: 'catering', plannedCents: 100000, actualCents: 100000, notes: 'Estimate' },
    });
    check('add budget line 201', budget.status === 201, budget.data);

    const budgetId = budget.data.item?.id;
    const budgetEdit = await call(`/api/events/budget/${budgetId}`, {
      method: 'PATCH', cookie: owner.cookie,
      body: { actualCents: 120000, paid: true, notes: 'Invoice #42' },
    });
    check(
      'edit budget line updates actual, paid and notes',
      budgetEdit.status === 200
        && budgetEdit.data.item?.actual_cents === 120000
        && budgetEdit.data.item?.paid === true
        && budgetEdit.data.item?.notes === 'Invoice #42',
      budgetEdit.data,
    );

    const clearedNote = await call(`/api/events/budget/${budgetId}`, {
      method: 'PATCH', cookie: owner.cookie,
      body: { notes: null },
    });
    check('edit budget line can clear notes', clearedNote.status === 200 && clearedNote.data.item?.notes === null, clearedNote.data);

    check('negative budget amount 400', (await call(`/api/events/${eventId}/budget`, {
      method: 'POST', cookie: owner.cookie,
      body: { label: 'Bad', category: 'other', plannedCents: -100 },
    })).status === 400);
    check('unknown budget category 400', (await call(`/api/events/${eventId}/budget`, {
      method: 'POST', cookie: owner.cookie,
      body: { label: 'Bad cat', category: 'magic', plannedCents: 100 },
    })).status === 400);

    const tempBudget = await call(`/api/events/${eventId}/budget`, {
      method: 'POST', cookie: owner.cookie,
      body: { label: 'Temporary', category: 'other', plannedCents: 500, actualCents: 500 },
    });
    check('delete budget line 200', (await call(`/api/events/budget/${tempBudget.data.item.id}`, {
      method: 'DELETE', cookie: owner.cookie,
    })).status === 200);

    console.log('\n[6] registration, capacity and the waitlist');
    const invitation = await call(`/api/public/events/${event.data.event.slug}`);
    check('public invitation is available without an account', invitation.status === 200, invitation.data);
    check('public invitation omits internal event id', !('id' in (invitation.data.event ?? {})));
    check('legacy attendee registration route requires an account', (await call('/api/registrations', {
      method: 'POST', body: { eventId },
    })).status === 401);
    const first = await call(`/api/public/events/${event.data.event.slug}/register`, {
      method: 'POST',
      body: { name: 'Guest Person', email: 'guest@example.test', seatId: 'row-A-1', seatLabel: 'Row A · Seat 1' },
    });
    check('guest RSVP succeeds without signing in', first.status === 201, first.data);
    check('first seat is confirmed', first.data.registration?.status === 'confirmed', first.data.registration);
    check('booked seat is stamped on registration', first.data.registration?.seat_id === 'row-A-1' && first.data.registration?.seat_label === 'Row A · Seat 1', first.data.registration);
    const afterBook = await call(`/api/public/events/${event.data.event.slug}`);
    check('takenSeats includes booked seat without PII', Array.isArray(afterBook.data?.takenSeats) && afterBook.data.takenSeats.includes('row-A-1'), afterBook.data);

    // Verify concurrent/duplicate seat booking returns 409 Conflict on a multi-seat event
    const seatedEvent = await call('/api/events', {
      method: 'POST', cookie: owner.cookie,
      body: { title: 'Seated Demo', venueId: venue.data.venue.id, capacity: 10, status: 'published', startsAt: tomorrow(36), endsAt: tomorrow(40) },
    });
    const seatOne = await call(`/api/public/events/${seatedEvent.data.event.slug}/register`, {
      method: 'POST',
      body: { name: 'Seat Alpha', email: 'seat-alpha@example.test', seatId: 'row-A-2', seatLabel: 'Row A · Seat 2' },
    });
    check('first guest claims seat row-A-2', seatOne.status === 201 && seatOne.data.registration?.seat_id === 'row-A-2', seatOne.data);
    const seatConflict = await call(`/api/public/events/${seatedEvent.data.event.slug}/register`, {
      method: 'POST',
      body: { name: 'Seat Beta', email: 'seat-beta@example.test', seatId: 'row-A-2', seatLabel: 'Row A · Seat 2' },
    });
    check('double-booking the same seat returns 409 Conflict', seatConflict.status === 409, seatConflict.data);
    const seatedEventDetail = await call(`/api/events/${seatedEvent.data.event.id}`, { cookie: owner.cookie });
    check(
      'organizer GET /api/events/:id returns real seatAssignments, seatedCount & totalSeats',
      seatedEventDetail.status === 200
        && seatedEventDetail.data.seatedCount === 1
        && seatedEventDetail.data.totalSeats === 12
        && Array.isArray(seatedEventDetail.data.seatAssignments)
        && seatedEventDetail.data.seatAssignments[0]?.seatId === 'row-A-2'
        && seatedEventDetail.data.seatAssignments[0]?.attendeeName === 'Seat Alpha',
      seatedEventDetail.data,
    );

    // Attendee Event Feedback: 404 on unknown ticket/email, 201 create, 200 upsert update, accurate organizer summary
    const invalidFeedback = await call(`/api/public/events/${seatedEvent.data.event.slug}/feedback`, {
      method: 'POST',
      body: { ticketCode: 'EVT-NOTFOUND', rating: 5, comment: 'Should reject' },
    });
    check('feedback with invalid ticket/email returns 404', invalidFeedback.status === 404, invalidFeedback.data);

    const createdFeedback = await call(`/api/public/events/${seatedEvent.data.event.slug}/feedback`, {
      method: 'POST',
      body: {
        ticketCode: seatOne.data.registration.ticket_code,
        rating: 4,
        tags: ['Smooth Check-In', 'Great Venue'],
        comment: 'Loved the 3D seat booking flow.',
      },
    });
    check(
      'valid attendee feedback submits cleanly (201)',
      createdFeedback.status === 201 && createdFeedback.data.feedback?.rating === 4 && createdFeedback.data.feedbackSummary?.count === 1,
      createdFeedback.data,
    );

    const updatedFeedback = await call(`/api/public/events/${seatedEvent.data.event.slug}/feedback`, {
      method: 'POST',
      body: {
        email: 'seat-alpha@example.test',
        rating: 5,
        tags: ['Great Venue', 'Would Attend Again'],
        comment: 'Updated to 5 stars after the keynote!',
      },
    });
    check(
      'updating feedback upserts cleanly without duplicates (200)',
      updatedFeedback.status === 200
        && updatedFeedback.data.feedback?.rating === 5
        && updatedFeedback.data.feedbackSummary?.count === 1
        && updatedFeedback.data.feedbackSummary?.averageRating === 5,
      updatedFeedback.data,
    );

    const orgFeedbackView = await call(`/api/events/${seatedEvent.data.event.id}`, { cookie: owner.cookie });
    check(
      'organizer event endpoint returns accurate average rating and feedback comment',
      orgFeedbackView.status === 200
        && orgFeedbackView.data.feedbackSummary?.averageRating === 5
        && orgFeedbackView.data.feedbackSummary?.count === 1
        && orgFeedbackView.data.feedback?.length === 1
        && orgFeedbackView.data.feedback[0]?.comment === 'Updated to 5 stars after the keynote!',
      orgFeedbackView.data.feedbackSummary,
    );

    const ticketFeedbackGet = await call(`/api/registrations/${seatOne.data.registration.id}`, { cookie: owner.cookie });
    check(
      'GET /api/registrations/:id returns saved attendee feedback',
      ticketFeedbackGet.status === 200 && ticketFeedbackGet.data.feedback?.rating === 5,
      ticketFeedbackGet.data.feedback,
    );
    const ticketFeedbackPost = await call(`/api/registrations/${seatOne.data.registration.id}/feedback`, {
      method: 'POST',
      cookie: owner.cookie,
      body: { rating: 4, tags: ['Well Organized'], comment: 'Updated directly from ticket pass.' },
    });
    check(
      'POST /api/registrations/:id/feedback updates feedback cleanly (200)',
      ticketFeedbackPost.status === 200 && ticketFeedbackPost.data.feedback?.rating === 4,
      ticketFeedbackPost.data,
    );
    const staffNotifications = await call('/api/notifications', { cookie: staff.cookie });
    check('guest registration notifies organizer staff', staffNotifications.data.notifications
      .some((notification) => notification.title === 'New registration: Guest Person'));
    const code = first.data.registration?.ticket_code;
    check('a ticket code is issued', /^EVT-[A-Z0-9]{8}$/.test(code ?? ''), code);
    check('ticket QR is returned immediately', first.data.qrDataUrl?.startsWith('data:image/png;base64,'));
    check('ticket email is sent over SMTP', first.data.emailDelivery?.sent === true, first.data.emailDelivery);
    check('SMTP received the guest ticket', smtpMessages.some((message) => message.includes('guest@example.test') && message.includes(code)));
    smtpRejectNext = true;
    const mailFailure = await call(`/api/public/events/${staffEvent.data.event.slug}/register`, {
      method: 'POST',
      body: { name: 'No Email Guest', email: 'no-email@example.test' },
    });
    check('RSVP succeeds when SMTP rejects delivery', mailFailure.status === 201, mailFailure.data);
    check('failed delivery is reported and ticket remains visible', mailFailure.data.emailDelivery?.sent === false
      && mailFailure.data.qrDataUrl?.startsWith('data:image/png;base64,'));
    check('duplicate guest email is rejected', (await call(`/api/public/events/${event.data.event.slug}/register`, {
      method: 'POST', body: { name: 'Guest Person', email: 'guest@example.test' },
    })).status === 409);

    const walkIn = await call(`/api/events/${eventId}/attendees`, {
      method: 'POST', cookie: owner.cookie,
      body: { attendee_name: 'Walk In', attendee_email: 'walkin@example.test' },
    });
    check('a full room sends the next person to the waitlist', walkIn.data.attendee?.status === 'waitlisted', walkIn.data);

    console.log('\n[7] QR and attendance');
    const qr = await call(`/api/registrations/${first.data.registration.id}/qr`, { cookie: staff.cookie });
    check('ticket QR is generated', qr.status === 200 && qr.data.dataUrl?.startsWith('data:image/png;base64,'), qr.data.code);

    const scan = await call('/api/registrations/scan', { method: 'POST', cookie: owner.cookie, body: { code } });
    check('first scan checks in', scan.status === 200 && scan.data.action === 'check_in', scan.data);
    const rescan = await call('/api/registrations/scan', { method: 'POST', cookie: owner.cookie, body: { code } });
    check('second scan checks out', rescan.data.action === 'check_out', rescan.data);
    check('checkout timestamp is saved', (await db.query(
      'select checked_out_at from registrations where id = $1',
      [first.data.registration.id],
    )).rows[0].checked_out_at !== null);
    check('an already checked-out attendee cannot check out again', (await call(
      `/api/registrations/${first.data.registration.id}/checkout`,
      { method: 'POST', cookie: owner.cookie },
    )).status === 400);
    check('unknown code 404', (await call('/api/registrations/scan', {
      method: 'POST', cookie: owner.cookie, body: { code: 'EVT-NOPE1234' },
    })).status === 404);
    check('staff can scan attendee tickets', (await call('/api/registrations/scan', {
      method: 'POST', cookie: staff.cookie, body: { code },
    })).status === 200);
    const kioskRescan = await call('/api/registrations/scan', {
      method: 'POST', cookie: owner.cookie, body: { code, mode: 'entry' },
    });
    check('kiosk entry mode does not check out an already checked-in guest', kioskRescan.status === 200 && kioskRescan.data.action === 'already_in', kioskRescan.data);
    check('waitlisted ticket cannot scan in', (await call('/api/registrations/scan', {
      method: 'POST', cookie: owner.cookie, body: { code: walkIn.data.attendee.ticket_code },
    })).status === 400);
    check('ticket from another event is rejected when eventId is scoped', (await call('/api/registrations/scan', {
      method: 'POST', cookie: owner.cookie, body: { code, eventId: staffEvent.data.event.id },
    })).status === 400);

    const log = await db.query('select count(*)::int as n from attendance_logs');
    check('every scan is logged', log.rows[0].n === 3, log.rows[0]);

    console.log('\n[8] cancellation promotes the waitlist');
    check('waitlisted attendee cannot be manually checked in', (await call(`/api/registrations/${walkIn.data.attendee.id}/checkin`, {
      method: 'POST', cookie: staff.cookie,
    })).status === 400);
    const cancelRes = await call(`/api/registrations/${first.data.registration.id}/cancel`, {
      method: 'POST', cookie: staff.cookie,
    });
    const attendees = await call(`/api/events/${eventId}/attendees`, { cookie: owner.cookie });
    const promoted = attendees.data.attendees.find((person) => person.attendee_name === 'Walk In');
    check('the waitlisted guest moves up', promoted?.status === 'confirmed', promoted?.status);
    check(
      'promoted guest receives a ticket email over SMTP',
      cancelRes.data?.emailDelivery?.sent === true
        && smtpMessages.some((message) => message.includes('walkin@example.test') && message.includes(promoted.ticket_code)),
      cancelRes.data,
    );

    const waitingOne = await call(`/api/events/${eventId}/attendees`, {
      method: 'POST', cookie: owner.cookie,
      body: { attendee_name: 'Waiting One', attendee_email: 'waiting-one@example.test' },
    });
    const waitingTwo = await call(`/api/events/${eventId}/attendees`, {
      method: 'POST', cookie: owner.cookie,
      body: { attendee_name: 'Waiting Two', attendee_email: 'waiting-two@example.test' },
    });
    const removedWaitlisted = await call(`/api/events/attendees/${waitingOne.data.attendee.id}`, {
      method: 'DELETE', cookie: owner.cookie,
    });
    check('removing a waitlisted guest does not promote another guest', !removedWaitlisted.data.promoted);
    const cancelledWaitlisted = await call(`/api/registrations/${waitingTwo.data.attendee.id}/cancel`, {
      method: 'POST', cookie: owner.cookie,
    });
    check('cancelling a waitlisted guest does not promote another guest', !cancelledWaitlisted.data.promoted);

    const waitingThree = await call(`/api/events/${eventId}/attendees`, {
      method: 'POST', cookie: owner.cookie,
      body: { attendee_name: 'Waiting Three', attendee_email: 'waiting-three@example.test' },
    });
    const removedConfirmed = await call(`/api/events/attendees/${promoted.id}`, {
      method: 'DELETE', cookie: owner.cookie,
    });
    check('removing a confirmed attendee promotes the next waitlisted guest', removedConfirmed.data.promoted
      && removedConfirmed.data.promotedAttendee === 'Waiting Three');
    check('removed attendee promotion email is sent over SMTP', removedConfirmed.data.emailDelivery?.sent === true
      && smtpMessages.some((message) => message.includes('waiting-three@example.test')
        && message.includes(waitingThree.data.attendee.ticket_code)));

    const notes = await db.query('select count(*)::int as n from notifications');
    check('the queue move created a notification', notes.rows[0].n > 0, notes.rows[0]);

    console.log('\n[9] analytics and the assistant');
    const analytics = await call('/api/analytics', { cookie: owner.cookie });
    check('analytics 200', analytics.status === 200);
    check('analytics counts the registrations', analytics.data.totals?.registrations >= 1, analytics.data.totals);
    check('analytics tracks the budget', analytics.data.totals?.budget_actual === 120000, analytics.data.totals);
    check('the trend is 14 days', analytics.data.trend?.length === 14);

    const aiStatus = await call('/api/assistant/status', { cookie: owner.cookie });
    check('assistant status reports offline local mode without key', aiStatus.status === 200 && aiStatus.data?.mode === 'local', aiStatus.data);
    const chat = await call('/api/assistant/chat', {
      method: 'POST', cookie: owner.cookie, body: { message: 'How is the budget looking?' },
    });
    check('assistant answers from the data', chat.status === 200 && chat.data.source === 'local' && chat.data.reply?.length > 20, chat.data);
    const seatChat = await call('/api/assistant/chat', {
      method: 'POST', cookie: owner.cookie, body: { message: 'How many 3D seats are picked?' },
    });
    check('offline assistant reports live 3D seat counts', seatChat.status === 200 && seatChat.data.source === 'local' && /3D seats/i.test(seatChat.data.reply ?? ''), seatChat.data);
    const attendeeChat = await call('/api/assistant/chat', {
      method: 'POST', cookie: owner.cookie, body: { message: 'Find attendee Seat Alpha' },
    });
    check('offline assistant looks up attendees from Postgres', attendeeChat.status === 200 && attendeeChat.data.reply?.includes('Seat Alpha'), attendeeChat.data);
    const overBudgetChat = await call('/api/assistant/chat', {
      method: 'POST', cookie: owner.cookie, body: { message: 'Which event is over budget?' },
    });
    check('assistant identifies over-budget event', overBudgetChat.status === 200 && overBudgetChat.data.reply?.includes('Smoke Test Conference'), overBudgetChat.data);
    const perGuestChat = await call('/api/assistant/chat', {
      method: 'POST', cookie: owner.cookie, body: { message: 'What is our cost per guest?' },
    });
    check('assistant calculates cost per guest', perGuestChat.status === 200 && /\$[0-9,]+/.test(perGuestChat.data.reply ?? ''), perGuestChat.data);
    const recs = await call('/api/assistant/recommendations', { cookie: staff.cookie });
    check('recommendations endpoint responds for organizer accounts', Array.isArray(recs.data?.recommendations), recs.data);

    console.log('\n[10] existing attendee access is disabled without deleting history');
    const linkedTicket = await call('/api/registrations', {
      method: 'POST', cookie: staff.cookie, body: { eventId },
    });
    check('organizer registration history exists', linkedTicket.status === 201, linkedTicket.data);
    await db.query("update users set role = 'user' where id = $1", [staff.data.user.id]);
    check('legacy attendee login is disabled', (await call('/api/auth/login', {
      method: 'POST', body: { email: 'staff@example.test', password: 'password123' },
    })).status === 401);
    check('legacy attendee session is invalidated', (await call('/api/auth/me', { cookie: staff.cookie })).status === 401);
    const history = await db.query('select count(*)::int as n from registrations where user_id = $1', [staff.data.user.id]);
    check('legacy attendee ticket history is preserved', history.rows[0].n === 1, history.rows[0]);

    console.log('\n[11] pages and unknown routes');
    const indexRes = await fetch(`${APP}/`);
    const indexHtml = await indexRes.text();
    check('GET / 200', indexRes.status === 200);
    check('/ serves the React shell', indexHtml.includes('<div id="root">'));
    const script = indexHtml.match(/<script[^>]+src="(\/assets\/[^"]+\.js)"/)?.[1];
    check('/ references the built bundle', Boolean(script), indexHtml.slice(0, 400));
    if (script) {
      const res = await fetch(APP + script);
      check('built js 200', res.status === 200);
      check('built js is javascript', (res.headers.get('content-type') ?? '').includes('javascript'));
    }
    check('GET /app 200 (client route)', (await fetch(`${APP}/app`)).status === 200);
    check('GET /dashboard.html 404', (await fetch(`${APP}/dashboard.html`)).status === 404);
    check('unknown API endpoint 404', (await call('/api/nope')).status === 404);

    console.log('\n[12] database constraints');
    let duplicateEmail = null;
    try {
      await db.query("insert into users (email, password_hash, full_name) values ('owner@example.test', 'x', 'x')");
    } catch (err) {
      duplicateEmail = err.message;
    }
    check('db rejects a duplicate email', /unique|duplicate/i.test(duplicateEmail ?? ''), duplicateEmail);

    let orphanSession = null;
    try {
      await db.query("insert into sessions (token_hash, user_id, expires_at) values ('t', gen_random_uuid(), now())");
    } catch (err) {
      orphanSession = err.message;
    }
    check('db rejects a session for a missing user', /foreign key|violates/i.test(orphanSession ?? ''), orphanSession);

    let badStatus = null;
    try {
      await db.query(
        `insert into events (title, slug, starts_at, ends_at, status)
         values ('x', 'x-bad', now(), now(), 'nonsense')`,
      );
    } catch (err) {
      badStatus = err.message;
    }
    check('db rejects an unknown event status', /check constraint|violates/i.test(badStatus ?? ''), badStatus);
  }
} finally {
  if (app) {
    app.kill();
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  if (smtpServer) await new Promise((resolve) => smtpServer.close(resolve));
  await server.stop();
  await db.close();
}

console.log(`\n${failures === 0 ? 'ALL CHECKS PASSED' : `${failures} CHECK(S) FAILED`}`);
process.exit(failures === 0 ? 0 : 1);
