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
    const healthRes = await fetch(`${APP}/api/health`);
    const healthData = await healthRes.json();
    check('health endpoint confirms Postgres connectivity', healthRes.status === 200 && healthData?.ok === true && healthData?.db === 'up', healthData);
    check(
      'security headers are set without x-powered-by',
      healthRes.headers.get('x-content-type-options') === 'nosniff'
        && healthRes.headers.get('x-frame-options') === 'DENY'
        && !healthRes.headers.get('x-powered-by'),
    );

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
      body: { name: 'Test Hall', city: 'Testville', capacity: 40 },
    });
    check('create venue 201', venue.status === 201, venue.data);
    check('negative venue capacity is rejected', (await call(`/api/venues/${venue.data.venue.id}`, {
      method: 'PATCH', cookie: owner.cookie, body: { capacity: -1 },
    })).status === 400);
    check('negative venue hourly rate is rejected', (await call(`/api/venues/${venue.data.venue.id}`, {
      method: 'PATCH', cookie: owner.cookie, body: { hourlyRateCents: -1 },
    })).status === 400);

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
      body: {
        title: 'Opening talk',
        room: 'Main',
        startsAt: tomorrow(24),
        endsAt: tomorrow(25),
        capacity: 45,
        notes: 'Keep the east aisle clear.',
      },
    });
    check('add agenda slot 201', session.status === 201, session.data);
    check('negative room capacity is rejected', (await call(`/api/events/${eventId}/sessions`, {
      method: 'POST', cookie: owner.cookie,
      body: { title: 'Bad room', startsAt: tomorrow(24), endsAt: tomorrow(25), capacity: -1 },
    })).status === 400);

    const editedSession = await call(`/api/events/sessions/${session.data.session.id}`, {
      method: 'PATCH', cookie: owner.cookie,
      body: { room: 'Main Hall', speaker: 'Host', capacity: 30, notes: 'Keep the center aisle clear.' },
    });
    check('edit agenda slot updates room capacity and organizer notes',
      editedSession.status === 200
        && editedSession.data.session?.room === 'Main Hall'
        && editedSession.data.session?.capacity === 30
        && editedSession.data.session?.notes === 'Keep the center aisle clear.',
      editedSession.data);

    check('patch event rejects end before start 400', (await call(`/api/events/${staffEvent.data.event.id}`, {
      method: 'PATCH', cookie: owner.cookie,
      body: { endsAt: tomorrow(0) },
    })).status === 400);
    check('negative event capacity is rejected', (await call(`/api/events/${eventId}`, {
      method: 'PATCH', cookie: owner.cookie, body: { capacity: -1 },
    })).status === 400);

    const clearedVenue = await call(`/api/events/${staffEvent.data.event.id}`, {
      method: 'PATCH', cookie: owner.cookie,
      body: { venueId: null },
    });
    check('patch event can clear venueId to null', clearedVenue.status === 200 && clearedVenue.data.event?.venue_id === null, clearedVenue.data);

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

    const duplicateStartsAt = tomorrow(36);
    const duplicated = await call(`/api/events/${eventId}/duplicate`, {
      method: 'POST', cookie: owner.cookie,
      body: {
        title: 'Smoke Test Conference Re-run',
        startsAt: duplicateStartsAt,
        endsAt: tomorrow(42),
      },
    });
    const duplicateDetail = await call(`/api/events/${duplicated.data.event.id}`, { cookie: owner.cookie });
    const duplicateAttendees = await call(`/api/events/${duplicated.data.event.id}/attendees`, { cookie: owner.cookie });
    check('duplicate event creates a draft and carries forward setup',
      duplicated.status === 201
        && duplicated.data.event.status === 'draft'
        && duplicated.data.event.title === 'Smoke Test Conference Re-run'
        && duplicated.data.event.capacity === event.data.event.capacity
        && duplicated.data.event.venue_id === event.data.event.venue_id
        && duplicated.data.clonedSessions === 1
        && duplicateDetail.data.sessions?.length === 1
        && duplicateDetail.data.sessions[0].capacity === 30
        && duplicateDetail.data.sessions[0].notes === 'Keep the center aisle clear.'
        && Math.abs(
          new Date(duplicateDetail.data.sessions[0].starts_at).getTime() - new Date(duplicateStartsAt).getTime(),
        ) < 1000,
      duplicated.data);
    check('duplicate copies planned costs only and no attendees',
      duplicated.data.clonedBudgetItems === 1
        && duplicateDetail.data.budget?.[0]?.planned_cents === 100000
        && duplicateDetail.data.budget?.[0]?.actual_cents === 0
        && duplicateDetail.data.budget?.[0]?.paid === false
        && duplicateAttendees.data.attendees?.length === 0,
      { budget: duplicateDetail.data.budget, attendees: duplicateAttendees.data.attendees });
    check('duplicate event rejects invalid time range', (await call(`/api/events/${eventId}/duplicate`, {
      method: 'POST', cookie: owner.cookie,
      body: { title: 'Invalid Copy', startsAt: tomorrow(3), endsAt: tomorrow(2) },
    })).status === 400);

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
    check('draft event is hidden from public invitation 404', (await call(`/api/public/events/${staffEvent.data.event.slug}`)).status === 404);
    check('draft event rejects public RSVP 404', (await call(`/api/public/events/${staffEvent.data.event.slug}/register`, {
      method: 'POST', body: { name: 'Too Early', email: 'early@example.test' },
    })).status === 404);
    await call(`/api/events/${staffEvent.data.event.id}`, {
      method: 'PATCH', cookie: staff.cookie, body: { status: 'published' },
    });

    const invitation = await call(`/api/public/events/${event.data.event.slug}`);
    check('public invitation is available without an account', invitation.status === 200, invitation.data);
    check('public invitation omits internal event id', !('id' in (invitation.data.event ?? {})));
    check('public invitation includes agenda sessions', invitation.data.sessions?.some((s) => s.title === 'Opening talk'), invitation.data.sessions);
    check('public agenda omits organizer-only notes',
      !('notes' in invitation.data.sessions.find((s) => s.title === 'Opening talk')));

    const icsRes = await fetch(`${APP}/api/public/events/${event.data.event.slug}/calendar.ics`);
    const icsText = await icsRes.text();
    check(
      'public calendar .ics download returns VEVENT',
      icsRes.status === 200
        && (icsRes.headers.get('content-type') ?? '').includes('text/calendar')
        && icsText.includes('BEGIN:VEVENT')
        && icsText.includes('SUMMARY:Smoke Test Conference'),
      icsText.slice(0, 200),
    );
    check('legacy attendee registration route requires an account', (await call('/api/registrations', {
      method: 'POST', body: { eventId },
    })).status === 401);
    const first = await call(`/api/public/events/${event.data.event.slug}/register`, {
      method: 'POST',
      body: { name: 'Guest Person', email: 'guest@example.test' },
    });
    check('guest RSVP succeeds without signing in', first.status === 201, first.data);
    check('first seat is confirmed', first.data.registration?.status === 'confirmed', first.data.registration);
    const staffNotifications = await call('/api/notifications', { cookie: staff.cookie });
    check('guest registration notifies organizer staff', staffNotifications.data.notifications
      .some((notification) => notification.title === 'New registration: Guest Person'));
    const code = first.data.registration?.ticket_code;
    check('a ticket code is issued', /^EVT-[A-Z0-9]{8}$/.test(code ?? ''), code);
    check('ticket QR is returned immediately', first.data.qrDataUrl?.startsWith('data:image/png;base64,'));
    check('ticket email is sent over SMTP', first.data.emailDelivery?.sent === true, first.data.emailDelivery);
    check('SMTP received the guest ticket', smtpMessages.some((message) => message.includes('guest@example.test') && message.includes(code)));

    const lookupOk = await call(`/api/public/events/${event.data.event.slug}/ticket/lookup`, {
      method: 'POST', body: { email: 'guest@example.test', ticketCode: code },
    });
    check('guest can look up ticket with email and code', lookupOk.status === 200 && lookupOk.data.qrDataUrl?.startsWith('data:image/png;base64,'), lookupOk.data);
    check('guest ticket lookup rejects wrong code 404', (await call(`/api/public/events/${event.data.event.slug}/ticket/lookup`, {
      method: 'POST', body: { email: 'guest@example.test', ticketCode: 'EVT-WRONGCOD' },
    })).status === 404);

    const smtpCountBeforeResend = smtpMessages.length;
    const publicResend = await call(`/api/public/events/${event.data.event.slug}/ticket/resend`, {
      method: 'POST', body: { email: 'guest@example.test' },
    });
    check('guest ticket resend delivers over SMTP', publicResend.status === 200 && publicResend.data.sent === true && smtpMessages.length > smtpCountBeforeResend, publicResend.data);

    const orgResend = await call(`/api/registrations/${first.data.registration.id}/resend`, {
      method: 'POST', cookie: staff.cookie,
    });
    check('organizer can resend ticket email', orgResend.status === 200 && orgResend.data.emailDelivery?.sent === true, orgResend.data);

    const announceRes = await call(`/api/events/${eventId}/announce`, {
      method: 'POST',
      cookie: owner.cookie,
      body: { title: 'Doors open early', body: 'Arrive at 08:30 for coffee.', kind: 'info' },
    });
    check('announcement emails confirmed guests over SMTP', announceRes.status === 200 && announceRes.data.sent === 1 && smtpMessages.some((m) => m.includes('Doors open early') && m.includes('guest@example.test')), announceRes.data);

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
    check('organizer-added attendee receives a ticket email', walkIn.data.emailDelivery?.sent === true
      && smtpMessages.some((message) => message.includes('walkin@example.test')
        && message.includes(walkIn.data.attendee.ticket_code)), walkIn.data.emailDelivery);

    const capacityEvent = await call('/api/events', {
      method: 'POST', cookie: owner.cookie,
      body: {
        title: 'Capacity Increase Test',
        capacity: 1,
        status: 'published',
        startsAt: tomorrow(50),
        endsAt: tomorrow(56),
      },
    });
    const capacitySlug = capacityEvent.data.event.slug;
    const originalRsvp = await call(`/api/public/events/${capacitySlug}/register`, {
      method: 'POST', body: { name: 'Capacity Guest', email: 'capacity@example.test' },
    });
    const capacityWaitOne = await call(`/api/events/${capacityEvent.data.event.id}/attendees`, {
      method: 'POST', cookie: owner.cookie,
      body: { attendee_name: 'Capacity Wait One', attendee_email: 'capacity-one@example.test', status: 'confirmed' },
    });
    const capacityWaitTwo = await call(`/api/events/${capacityEvent.data.event.id}/attendees`, {
      method: 'POST', cookie: owner.cookie,
      body: { attendee_name: 'Capacity Wait Two', attendee_email: 'capacity-two@example.test', status: 'confirmed' },
    });
    check('organizer cannot force a confirmed attendee over capacity',
      capacityWaitOne.data.attendee?.status === 'waitlisted'
        && capacityWaitTwo.data.attendee?.status === 'waitlisted');
    const increasedCapacity = await call(`/api/events/${capacityEvent.data.event.id}`, {
      method: 'PATCH', cookie: owner.cookie, body: { capacity: 3 },
    });
    check('increasing capacity promotes the FIFO waitlist and emails tickets',
      increasedCapacity.status === 200
        && increasedCapacity.data.promoted === 2
        && increasedCapacity.data.promotedAttendees?.join(',') === 'Capacity Wait One,Capacity Wait Two'
        && increasedCapacity.data.emailDeliveries?.every((delivery) => delivery.sent)
        && smtpMessages.some((message) => message.includes('capacity-one@example.test')
          && message.includes(capacityWaitOne.data.attendee.ticket_code))
        && smtpMessages.some((message) => message.includes('capacity-two@example.test')
          && message.includes(capacityWaitTwo.data.attendee.ticket_code)),
      increasedCapacity.data);

    await call(`/api/registrations/${originalRsvp.data.registration.id}/checkin`, {
      method: 'POST', cookie: owner.cookie,
    });
    await call(`/api/registrations/${originalRsvp.data.registration.id}/cancel`, {
      method: 'POST', cookie: owner.cookie,
    });
    const reactivatedRsvp = await call(`/api/public/events/${capacitySlug}/register`, {
      method: 'POST', body: { name: 'Capacity Guest Again', email: 'capacity@example.test' },
    });
    const reactivatedRow = (await db.query(
      'select id, ticket_code, status, checked_in_at, checked_out_at from registrations where id = $1',
      [originalRsvp.data.registration.id],
    )).rows[0];
    check('cancelled guest can re-register with a fresh ticket and reset attendance',
      reactivatedRsvp.status === 201
        && reactivatedRsvp.data.registration?.id === originalRsvp.data.registration.id
        && reactivatedRow.ticket_code !== originalRsvp.data.registration.ticket_code
        && reactivatedRow.status === 'confirmed'
        && reactivatedRow.checked_in_at === null
        && reactivatedRow.checked_out_at === null,
      reactivatedRsvp.data);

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
    const deskLookup = await call(
      `/api/registrations/all?eventId=${eventId}&q=${encodeURIComponent('Guest Person')}&limit=8`,
      { cookie: staff.cookie },
    );
    check('door desk search finds guests by name within the selected event',
      deskLookup.status === 200
        && deskLookup.data.registrations?.length === 1
        && deskLookup.data.registrations[0]?.id === first.data.registration.id,
      deskLookup.data);
    const deskEmailLookup = await call(
      `/api/registrations/all?eventId=${eventId}&q=${encodeURIComponent('guest@example.test')}&limit=8`,
      { cookie: staff.cookie },
    );
    check('door desk search also finds guests by email',
      deskEmailLookup.data.registrations?.some((person) => person.id === first.data.registration.id),
      deskEmailLookup.data);
    const manualLookupCheckin = await call('/api/registrations/scan', {
      method: 'POST',
      cookie: staff.cookie,
      body: {
        code: deskLookup.data.registrations[0].ticket_code,
        method: 'manual',
        mode: 'entry',
        eventId,
      },
    });
    check('door desk can check in a searched guest without toggling checkout',
      manualLookupCheckin.status === 200 && manualLookupCheckin.data.action === 'check_in',
      manualLookupCheckin.data);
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

    const log = await db.query('select count(*)::int as n from attendance_logs where event_id = $1', [eventId]);
    check('every scan is logged', log.rows[0].n === 3, log.rows[0]);

    const feed = await call(`/api/registrations/attendance?eventId=${eventId}&limit=5`, { cookie: staff.cookie });
    check(
      'attendance feed hydrates recent scans',
      feed.status === 200
        && feed.data.entries?.length === 3
        && feed.data.entries[0]?.attendeeName === 'Guest Person',
      feed.data,
    );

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

    const waitingFour = await call(`/api/events/${eventId}/attendees`, {
      method: 'POST', cookie: owner.cookie,
      body: { attendee_name: 'Waiting Four', attendee_email: 'waiting-four@example.test' },
    });
    const guestCancel = await call(`/api/public/events/${event.data.event.slug}/ticket/cancel`, {
      method: 'POST',
      body: { email: 'waiting-three@example.test', ticketCode: waitingThree.data.attendee.ticket_code },
    });
    check('guest self-cancel succeeds and promotes waitlist', guestCancel.status === 200 && guestCancel.data.promoted === true, guestCancel.data);
    check('self-cancel promotion emails next waitlisted guest', guestCancel.data.emailDelivery?.sent === true
      && smtpMessages.some((message) => message.includes('waiting-four@example.test')
        && message.includes(waitingFour.data.attendee.ticket_code)));

    const waitingFive = await call(`/api/events/${eventId}/attendees`, {
      method: 'POST', cookie: owner.cookie,
      body: { attendee_name: 'Waiting Five', attendee_email: 'waiting-five@example.test' },
    });
    const demoteConfirmed = await call(`/api/events/attendees/${waitingFour.data.attendee.id}`, {
      method: 'PATCH', cookie: owner.cookie,
      body: { status: 'waitlisted' },
    });
    check('moving confirmed attendee to waitlist promotes next guest', demoteConfirmed.status === 200
      && demoteConfirmed.data.promoted === true
      && demoteConfirmed.data.promotedAttendee === 'Waiting Five'
      && smtpMessages.some((message) => message.includes('waiting-five@example.test')
        && message.includes(waitingFive.data.attendee.ticket_code)), demoteConfirmed.data);

    const paged = await call('/api/registrations/all?limit=2&offset=1', { cookie: owner.cookie });
    check('registrations/all supports pagination and totals', paged.status === 200
      && paged.data.registrations?.length === 2
      && paged.data.total > 2
      && paged.data.offset === 1, paged.data);

    console.log('\n[9] analytics and the assistant');
    const openInvoice = await call(`/api/events/${staffEvent.data.event.id}/budget`, {
      method: 'POST', cookie: owner.cookie,
      body: { label: 'Open deposit', category: 'venue', plannedCents: 5000, actualCents: 2500, paid: false },
    });
    const analytics = await call('/api/analytics', { cookie: owner.cookie });
    check('analytics 200', analytics.status === 200);
    check('analytics counts the registrations', analytics.data.totals?.registrations >= 1, analytics.data.totals);
    check('analytics tracks the budget', analytics.data.totals?.budget_actual === 122500, analytics.data.totals);
    check('the trend is 14 days', analytics.data.trend?.length === 14);
    check('organizer action queue flags drafts and missing venues',
      analytics.data.actionItems?.some((item) => item.kind === 'draft' && item.event_id === duplicated.data.event.id)
        && analytics.data.actionItems?.some((item) => item.kind === 'venue' && item.event_id === staffEvent.data.event.id),
      analytics.data.actionItems);
    check('organizer action queue highlights unpaid invoices',
      openInvoice.status === 201
        && analytics.data.actionItems?.some((item) => item.kind === 'unpaid'
          && item.event_id === staffEvent.data.event.id
          && item.amount_cents === 2500),
      analytics.data.actionItems);

    const chat = await call('/api/assistant/chat', {
      method: 'POST', cookie: owner.cookie, body: { message: 'How is the budget looking?' },
    });
    check('assistant answers from the data', chat.status === 200 && chat.data.reply?.length > 20, chat.data);
    const overBudgetChat = await call('/api/assistant/chat', {
      method: 'POST', cookie: owner.cookie, body: { message: 'Which event is over budget?' },
    });
    check('assistant identifies over-budget event', overBudgetChat.status === 200 && overBudgetChat.data.reply?.includes('Smoke Test Conference'), overBudgetChat.data);
    const perGuestChat = await call('/api/assistant/chat', {
      method: 'POST', cookie: owner.cookie, body: { message: 'What is our cost per guest?' },
    });
    check('assistant calculates cost per guest', perGuestChat.status === 200 && /(?:₱|PHP\s?)[0-9,]+/.test(perGuestChat.data.reply ?? ''), perGuestChat.data);
    const speakerChat = await call('/api/assistant/chat', {
      method: 'POST', cookie: owner.cookie, body: { message: 'Who is speaking on the agenda?' },
    });
    check('assistant answers agenda speaker questions', speakerChat.status === 200 && /Opening keynote|Keynote|Opening/i.test(speakerChat.data.reply ?? ''), speakerChat.data);
    const unpaidChat = await call('/api/assistant/chat', {
      method: 'POST', cookie: owner.cookie, body: { message: 'Which invoices are unpaid?' },
    });
    check('assistant answers unpaid invoice questions', unpaidChat.status === 200 && /(?:₱|PHP\s?)25|unpaid/i.test(unpaidChat.data.reply ?? ''), unpaidChat.data);
    const recs = await call('/api/assistant/recommendations', { cookie: staff.cookie });
    check(
      'recommendations endpoint responds with operational priorities and gemini status',
      Array.isArray(recs.data?.recommendations) && recs.data?.mode === 'operations' && typeof recs.data?.geminiConfigured === 'boolean',
      recs.data,
    );

    const offlineNext = await call('/api/assistant/chat', {
      method: 'POST',
      cookie: owner.cookie,
      body: { message: 'What is next on the calendar?', offlineMode: true },
    });
    check(
      'offline assistant answers next-event query from live DB',
      offlineNext.status === 200
        && offlineNext.data?.mode === 'local'
        && offlineNext.data?.offline === true
        && offlineNext.data?.reply?.includes('Smoke Test Conference'),
      offlineNext.data,
    );

    const offlineWaitlist = await call('/api/assistant/chat', {
      method: 'POST',
      cookie: owner.cookie,
      body: { message: 'Which events have a waitlist?', offlineMode: true },
    });
    check(
      'offline assistant reports live waitlist status',
      offlineWaitlist.status === 200
        && offlineWaitlist.data?.mode === 'local'
        && offlineWaitlist.data?.reply?.includes('Smoke Test Conference'),
      offlineWaitlist.data,
    );

    const offlineAttendee = await call('/api/assistant/chat', {
      method: 'POST',
      cookie: owner.cookie,
      body: { message: 'Find attendee Waiting Five', offlineMode: true },
    });
    check(
      'offline assistant returns attendee ticket confirm card from live DB',
      offlineAttendee.status === 200
        && offlineAttendee.data?.action?.type === 'attendee_ticket'
        && offlineAttendee.data?.action?.display?.attendeeName === 'Waiting Five'
        && offlineAttendee.data?.action?.display?.ticketCode === waitingFive.data.attendee.ticket_code,
      offlineAttendee.data,
    );

    const offlineDraft = await call('/api/assistant/chat', {
      method: 'POST',
      cookie: owner.cookie,
      body: { message: 'Create a draft event "Offline Demo Summit" next Friday for 35 seats', offlineMode: true },
    });
    const draftConfirm = offlineDraft.data?.action?.endpoint
      ? await call(offlineDraft.data.action.endpoint, {
          method: offlineDraft.data.action.method,
          cookie: owner.cookie,
          body: offlineDraft.data.action.payload,
        })
      : null;
    check(
      'offline assistant builds a valid draft-event confirm card that persists cleanly',
      offlineDraft.status === 200
        && offlineDraft.data?.mode === 'local'
        && offlineDraft.data?.action?.type === 'create_event'
        && offlineDraft.data?.action?.payload?.title === 'Offline Demo Summit'
        && offlineDraft.data?.action?.payload?.capacity === 35
        && draftConfirm?.status === 201
        && draftConfirm?.data?.event?.status === 'draft',
      { draft: offlineDraft.data, confirm: draftConfirm?.data },
    );

    const offlineBudgetCard = await call('/api/assistant/chat', {
      method: 'POST',
      cookie: owner.cookie,
      body: { message: 'Add ₱15,000 for AV to Smoke Test Conference', offlineMode: true },
    });
    check(
      'offline assistant builds a valid budget-item confirm card',
      offlineBudgetCard.status === 200
        && offlineBudgetCard.data?.action?.type === 'add_budget_item'
        && offlineBudgetCard.data?.action?.payload?.plannedCents === 1500000
        && offlineBudgetCard.data?.action?.payload?.category === 'av',
      offlineBudgetCard.data,
    );

    console.log('\n[9b] audit hardening checks');
    check('invalid UUID returns 400 instead of 500', (await call('/api/events/not-a-uuid', { cookie: owner.cookie })).status === 400);

    const publicDirectory = await call('/api/public/events');
    check(
      'public discovery lists published events without internal ids',
      publicDirectory.status === 200
        && Array.isArray(publicDirectory.data?.events)
        && publicDirectory.data.events.some((item) => item.slug === event.data.event.slug)
        && publicDirectory.data.events.every((item) => item.id === undefined),
      publicDirectory.data,
    );

    check(
      'manual waitlist promotion cannot exceed event capacity',
      (await call(`/api/events/attendees/${waitingFour.data.attendee.id}`, {
        method: 'PATCH', cookie: owner.cookie, body: { status: 'confirmed' },
      })).status === 400,
    );

    const checkedInCancelAttempt = await call(`/api/registrations/scan`, {
      method: 'POST', cookie: owner.cookie, body: { code: waitingFive.data.attendee.ticket_code, mode: 'entry' },
    });
    check('checked-in guest cannot self-cancel via public link',
      checkedInCancelAttempt.status === 200
        && (await call(`/api/public/events/${event.data.event.slug}/ticket/cancel`, {
          method: 'POST',
          body: { email: 'waiting-five@example.test', ticketCode: waitingFive.data.attendee.ticket_code },
        })).status === 400,
    );

    const tempStaff = await call('/api/users', {
      method: 'POST', cookie: owner.cookie,
      body: { email: 'temp-crew@example.test', password: 'password123', fullName: 'Temp Crew', role: 'staff' },
    });
    check('organizer cannot delete own account 400', (await call(`/api/users/${owner.data.user.id}`, {
      method: 'DELETE', cookie: owner.cookie,
    })).status === 400);
    check('organizer can remove a team member',
      tempStaff.status === 201
        && (await call(`/api/users/${tempStaff.data.user.id}`, {
          method: 'DELETE', cookie: owner.cookie,
        })).status === 200,
    );

    check('staff cannot delete events 403', (await call(`/api/events/${staffEvent.data.event.id}`, {
      method: 'DELETE', cookie: staff.cookie,
    })).status === 403);
    check('staff cannot delete venues 403', (await call(`/api/venues/${venue.data.venue.id}`, {
      method: 'DELETE', cookie: staff.cookie,
    })).status === 403);
    check('staff cannot modify budgets 403', (await call(`/api/events/${eventId}/budget`, {
      method: 'POST', cookie: staff.cookie, body: { label: 'Sneaky', plannedCents: 100 },
    })).status === 403);
    check('staff cannot send announcements 403', (await call(`/api/events/${eventId}/announce`, {
      method: 'POST', cookie: staff.cookie, body: { title: 'Unauthorized blast' },
    })).status === 403);

    check('overlapping venue booking is rejected 409', (await call('/api/events', {
      method: 'POST', cookie: owner.cookie,
      body: {
        title: 'Double Booked Event',
        venueId: venue.data.venue.id,
        startsAt: tomorrow(25),
        endsAt: tomorrow(27),
      },
    })).status === 409);

    check('overlapping agenda room slot is rejected 409', (await call(`/api/events/${eventId}/sessions`, {
      method: 'POST', cookie: owner.cookie,
      body: {
        title: 'Conflicting Talk',
        room: 'Main Hall',
        startsAt: tomorrow(24),
        endsAt: tomorrow(25),
      },
    })).status === 409);

    const editedAttendee = await call(`/api/events/attendees/${waitingFive.data.attendee.id}`, {
      method: 'PATCH', cookie: owner.cookie,
      body: { attendee_name: 'Waiting Five Edited', company: 'Eventure Labs', ticket_type: 'vip' },
    });
    check(
      'organizer can edit attendee details without re-issuing ticket',
      editedAttendee.status === 200
        && editedAttendee.data.attendee?.attendee_name === 'Waiting Five Edited'
        && editedAttendee.data.attendee?.company === 'Eventure Labs'
        && editedAttendee.data.attendee?.ticket_type === 'vip'
        && editedAttendee.data.attendee?.ticket_code === waitingFive.data.attendee.ticket_code,
      editedAttendee.data,
    );

    const targetedAnnouncement = await call(`/api/events/${eventId}/announce`, {
      method: 'POST', cookie: owner.cookie,
      body: { title: 'Waitlist update', body: 'We may open a second date.', audience: 'waitlisted', kind: 'info' },
    });
    const eventAfterAnnounce = await call(`/api/events/${eventId}`, { cookie: owner.cookie });
    check(
      'announcements support audience targeting and persist history',
      targetedAnnouncement.status === 200
        && targetedAnnouncement.data.audience === 'waitlisted'
        && targetedAnnouncement.data.announcement?.title === 'Waitlist update'
        && eventAfterAnnounce.data.announcements?.some((a) => a.title === 'Waitlist update' && a.audience === 'waitlisted'),
      { targeted: targetedAnnouncement.data, history: eventAfterAnnounce.data?.announcements },
    );

    const cancelEventTest = await call(`/api/events/${staffEvent.data.event.id}`, {
      method: 'PATCH', cookie: owner.cookie, body: { status: 'cancelled' },
    });
    const cancelledPublic = await call(`/api/public/events/${staffEvent.data.event.slug}`);
    check(
      'cancelled event shows cancelled notice publicly with RSVP closed',
      cancelEventTest.status === 200
        && cancelledPublic.status === 200
        && cancelledPublic.data.event?.status === 'cancelled'
        && cancelledPublic.data.event?.registration_open === false,
      cancelledPublic.data,
    );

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
