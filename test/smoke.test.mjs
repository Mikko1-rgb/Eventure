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
  app = spawn(process.execPath, ['src/server.js'], {
    cwd: PROJECT,
    env: { ...process.env, DATABASE_URL, PORT: String(APP_PORT) },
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

    const owner = await register('owner@example.test', 'Owner Person');
    check('first account is created', owner.status === 201, owner.data);
    check('first account becomes the organizer', owner.data.user?.role === 'admin', owner.data.user);
    check('signup response omits the password hash', !('password_hash' in (owner.data.user ?? {})));

    const guest = await register('guest@example.test', 'Guest Person');
    check('later accounts are plain users', guest.data.user?.role === 'user', guest.data.user);
    check('duplicate email 409', (await register('owner@example.test', 'Clone')).status === 409);
    check('short password 400', (await register('short@example.test', 'Short', 'short')).status === 400);
    check('wrong password 401', (await call('/api/auth/login', {
      method: 'POST', body: { email: 'owner@example.test', password: 'nope' },
    })).status === 401);

    console.log('\n[4] organizers only');
    check('attendee cannot list analytics', (await call('/api/analytics', { cookie: guest.cookie })).status === 403);
    check('attendee cannot create an event', (await call('/api/events', {
      method: 'POST', cookie: guest.cookie, body: { title: 'Nope', startsAt: tomorrow(1), endsAt: tomorrow(2) },
    })).status === 403);

    console.log('\n[5] venues, events and the agenda');
    const venue = await call('/api/venues', {
      method: 'POST', cookie: owner.cookie,
      body: { name: 'Test Hall', city: 'Testville', capacity: 40 },
    });
    check('create venue 201', venue.status === 201, venue.data);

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
      body: { label: 'Catering', category: 'catering', plannedCents: 100000, actualCents: 120000 },
    });
    check('add budget line 201', budget.status === 201, budget.data);

    console.log('\n[6] registration, capacity and the waitlist');
    const first = await call('/api/registrations', { method: 'POST', cookie: guest.cookie, body: { eventId } });
    check('attendee registers 201', first.status === 201, first.data);
    check('first seat is confirmed', first.data.registration?.status === 'confirmed', first.data.registration);
    const code = first.data.registration?.ticket_code;
    check('a ticket code is issued', /^EVT-[A-Z0-9]{8}$/.test(code ?? ''), code);
    check('duplicate registration 409', (await call('/api/registrations', {
      method: 'POST', cookie: guest.cookie, body: { eventId },
    })).status === 409);

    const walkIn = await call(`/api/events/${eventId}/attendees`, {
      method: 'POST', cookie: owner.cookie,
      body: { attendee_name: 'Walk In', attendee_email: 'walkin@example.test' },
    });
    check('a full room sends the next person to the waitlist', walkIn.data.attendee?.status === 'waitlisted', walkIn.data);

    console.log('\n[7] QR and attendance');
    const qr = await call(`/api/registrations/${first.data.registration.id}/qr`, { cookie: guest.cookie });
    check('ticket QR is generated', qr.status === 200 && qr.data.dataUrl?.startsWith('data:image/png;base64,'), qr.data.code);

    const scan = await call('/api/registrations/scan', { method: 'POST', cookie: owner.cookie, body: { code } });
    check('first scan checks in', scan.status === 200 && scan.data.action === 'check_in', scan.data);
    const rescan = await call('/api/registrations/scan', { method: 'POST', cookie: owner.cookie, body: { code } });
    check('second scan checks out', rescan.data.action === 'check_out', rescan.data);
    check('unknown code 404', (await call('/api/registrations/scan', {
      method: 'POST', cookie: owner.cookie, body: { code: 'EVT-NOPE1234' },
    })).status === 404);
    check('attendee cannot scan', (await call('/api/registrations/scan', {
      method: 'POST', cookie: guest.cookie, body: { code },
    })).status === 403);

    const log = await db.query('select count(*)::int as n from attendance_logs');
    check('both scans are logged', log.rows[0].n === 2, log.rows[0]);

    console.log('\n[8] cancellation promotes the waitlist');
    await call(`/api/registrations/${first.data.registration.id}/cancel`, { method: 'POST', cookie: guest.cookie });
    const attendees = await call(`/api/events/${eventId}/attendees`, { cookie: owner.cookie });
    const promoted = attendees.data.attendees.find((person) => person.attendee_name === 'Walk In');
    check('the waitlisted guest moves up', promoted?.status === 'confirmed', promoted?.status);

    const notes = await db.query('select count(*)::int as n from notifications');
    check('the queue move created a notification', notes.rows[0].n > 0, notes.rows[0]);

    console.log('\n[9] analytics and the assistant');
    const analytics = await call('/api/analytics', { cookie: owner.cookie });
    check('analytics 200', analytics.status === 200);
    check('analytics counts the registrations', analytics.data.totals?.registrations >= 1, analytics.data.totals);
    check('analytics tracks the budget', analytics.data.totals?.budget_actual === 120000, analytics.data.totals);
    check('the trend is 14 days', analytics.data.trend?.length === 14);

    const chat = await call('/api/assistant/chat', {
      method: 'POST', cookie: owner.cookie, body: { message: 'How is the budget looking?' },
    });
    check('assistant answers from the data', chat.status === 200 && chat.data.reply?.length > 20, chat.data);
    const recs = await call('/api/assistant/recommendations', { cookie: guest.cookie });
    check('recommendations are returned', Array.isArray(recs.data?.recommendations), recs.data);

    console.log('\n[10] pages and unknown routes');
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

    console.log('\n[11] database constraints');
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
  await server.stop();
  await db.close();
}

console.log(`\n${failures === 0 ? 'ALL CHECKS PASSED' : `${failures} CHECK(S) FAILED`}`);
process.exit(failures === 0 ? 0 : 1);
