// End-to-end smoke test with no external services.
//
// PGlite is real Postgres compiled to WebAssembly. It runs in this process and is
// exposed on a TCP port, so `scripts/migrate.js` and `src/server.js` are exercised
// unmodified, exactly as they run in development.
//
//   npm test
//
// Exits non-zero on the first failed check.

import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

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
  console.log(`  FAIL  ${name}${detail === undefined ? '' : `   ->  ${JSON.stringify(detail)}`}`);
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
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  return { status: res.status, data, setCookie: res.headers.get('set-cookie') };
}

const signup = (email, password = 'password123') =>
  call('/api/auth/register', { method: 'POST', body: { email, password, fullName: 'Test User' } });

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
  console.log(`  tables: ${tables.join(', ')}`);
  check('users table created', tables.includes('users'), tables);
  check('sessions table created', tables.includes('sessions'), tables);
  check('schema_migrations recorded the file', tables.includes('schema_migrations'), tables);
  check('no domain tables present', !tables.some((name) => name !== 'users' && name !== 'sessions' && name !== 'schema_migrations'), tables);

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
    console.log('\n[3] auth');
    check('guarded /me is 401 when signed out', (await call('/api/auth/me')).status === 401);

    const created = await signup('first@example.test');
    check('signup 201', created.status === 201, created.data);
    check('new account defaults to role user', created.data.user?.role === 'user', created.data.user);
    check('signup response omits the password hash', !('password_hash' in (created.data.user ?? {})), created.data.user);

    const cookie = created.setCookie?.split(';')[0];
    check('signup sets a session cookie', Boolean(cookie), created.setCookie);

    const me = await call('/api/auth/me', { cookie });
    check('guarded /me returns the user', me.status === 200 && me.data.user.email === 'first@example.test', me.data);

    check('duplicate signup 409', (await signup('first@example.test')).status === 409);
    check('short password 400', (await signup('short@example.test', 'short')).status === 400);

    const wrong = await call('/api/auth/login', { method: 'POST', body: { email: 'first@example.test', password: 'nope' } });
    check('wrong password 401', wrong.status === 401, wrong.data);
    check('forged cookie 401', (await call('/api/auth/me', { cookie: 'sid=not-a-real-token' })).status === 401);

    const { requireUser } = await import(`${pathToFileURL(path.join(PROJECT, 'src/auth.js')).href}?t=${Date.now()}`);
    function runGuard(guard, reqCookie) {
      return new Promise((resolve) => {
        const res = {
          statusCode: 200,
          status(code) { this.statusCode = code; return this; },
          json(body) { resolve({ code: this.statusCode, body }); return this; },
        };
        guard({ headers: reqCookie ? { cookie: reqCookie } : {} }, res, () => resolve({ code: 'next' }));
      });
    }

    check('requireUser() lets a signed-in user through', (await runGuard(requireUser(), cookie)).code === 'next');
    check('requireUser() rejects no cookie', (await runGuard(requireUser(), null)).code === 401);
    check("requireUser('admin') rejects role user", (await runGuard(requireUser('admin'), cookie)).code === 403);

    console.log('\n[4] sessions');
    const out = await call('/api/auth/logout', { method: 'POST', cookie });
    check('logout 200', out.status === 200, out.data);
    check('session rejected after logout', (await call('/api/auth/me', { cookie })).status === 401);

    const sessions = await db.query('select count(*)::int as n from sessions');
    check('logout deleted the session row', sessions.rows[0].n === 0, sessions.rows[0]);

    const again = await call('/api/auth/login', { method: 'POST', body: { email: 'first@example.test', password: 'password123' } });
    check('login after logout 200', again.status === 200, again.data);
    check('fresh cookie works', (await call('/api/auth/me', { cookie: again.setCookie?.split(';')[0] })).status === 200);

    console.log('\n[5] routes and pages');
    for (const pathname of ['/api/tickets/ABC', '/api/events', '/api/checkin', '/api/nope']) {
      check(`GET ${pathname} is 404`, (await call(pathname)).status === 404);
    }
    const indexRes = await fetch(`${APP}/`);
    const indexHtml = await indexRes.text();
    check('GET / 200', indexRes.status === 200);
    check('/ serves the React shell', indexHtml.includes('<div id="root">'), indexHtml.slice(0, 200));

    const script = indexHtml.match(/<script[^>]+src="(\/assets\/[^"]+\.js)"/)?.[1];
    check('/ references the built bundle', Boolean(script), indexHtml.slice(0, 400));
    if (script) {
      const res = await fetch(APP + script);
      check('built js 200', res.status === 200);
      check(
        'built js is javascript',
        (res.headers.get('content-type') ?? '').includes('javascript'),
        res.headers.get('content-type'),
      );
    }

    const stylesheet = indexHtml.match(/<link[^>]+href="(\/assets\/[^"]+\.css)"/)?.[1];
    check('/ references the built stylesheet', Boolean(stylesheet), indexHtml.slice(0, 400));
    if (stylesheet) {
      check('built css 200', (await fetch(APP + stylesheet)).status === 200);
    }

    check('GET /app 200 (client route)', (await fetch(`${APP}/app`)).status === 200);
    check('GET /dashboard.html 404', (await fetch(`${APP}/dashboard.html`)).status === 404);

    console.log('\n[6] database constraints');
    let duplicateEmail = null;
    try {
      await db.query("insert into users (email, password_hash, full_name) values ('first@example.test', 'x', 'x')");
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

    let nullHash = null;
    try {
      await db.query("insert into users (email, password_hash, full_name) values ('x@example.test', null, 'x')");
    } catch (err) {
      nullHash = err.message;
    }
    check('db rejects a null password hash', /not-null|null value/i.test(nullHash ?? ''), nullHash);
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
