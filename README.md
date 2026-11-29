# Node + Postgres starter

Working infrastructure for a server-rendered Node app: Express 5, Postgres through `pg`,
cookie sessions, plain HTML pages that call a JSON API, and Bootstrap 5.3 for the UI.
No ORM, no build step, no framework.

It contains no domain model on purpose. Every table beyond accounts and sessions is yours to
design.

## Requirements

- Node 20+
- Postgres 14+

## Setup

```bash
createdb app_dev
cp .env.example .env      # then edit DATABASE_URL
npm install
npm run migrate
npm start                 # http://127.0.0.1:3000
```

Open the root page and create an account. `npm run dev` restarts on file changes.

## What is included

| Piece | Where | Notes |
|---|---|---|
| Accounts | `migrations/001_init.sql` | `users` and `sessions` only |
| Migrations | `scripts/migrate.js` | applies each `migrations/*.sql` once, recorded in `schema_migrations` |
| Passwords | `src/auth.js` | scrypt, salted per account |
| Sessions | `src/auth.js` | 32-byte token in an httpOnly cookie; only its SHA-256 hash is stored; 12-hour expiry |
| Guard | `src/auth.js` | `requireUser()` and `requireUser('admin')` middleware |
| Database | `src/db.js` | `query()` and `withTransaction()` on a shared pool |
| Config | `src/env.js` | reads `.env` with no dependency |
| Pages | `public/` | `app.css`, `js/api.js`, the sign-in page and one authenticated page |
| UI | `public/app.css` + Bootstrap 5.3 | full component set, themed dark; served at `/vendor/bootstrap` |

## UI

Bootstrap 5.3 supplies the components. `src/server.js` serves the installed package at
`/vendor/bootstrap`, so there is no CDN call, no build step, and no vendored copy to keep in
sync — `npm install` is the only setup. Pages opt into the dark theme with
`<html data-bs-theme="dark">` and load two stylesheets, framework first:

```html
<link rel="stylesheet" href="/vendor/bootstrap/css/bootstrap.min.css">
<link rel="stylesheet" href="/app.css">
```

`public/app.css` is not a component library of its own. It only sets the palette, radii and the
few page shapes by overriding Bootstrap's CSS variables, so changing `:root` there re-themes
every component at once. Available out of the box: forms, cards, tables, badges, alerts, modals,
dropdowns, toasts, navs, spinners, offcanvas.

Interactive components need the bundle, which both pages already load last. It is a classic
script that defines a global, not an ES module:

```html
<script src="/vendor/bootstrap/js/bootstrap.bundle.min.js"></script>
```

```js
new bootstrap.Modal(document.getElementById('confirm')).show();
bootstrap.Toast.getOrCreateInstance(document.getElementById('saved')).show();
```

A modal and a toast, copy-paste ready:

```html
<div class="modal fade" id="confirm" tabindex="-1" aria-hidden="true">
  <div class="modal-dialog modal-dialog-centered">
    <div class="modal-content">
      <div class="modal-header">
        <h2 class="modal-title h5">Delete this?</h2>
        <button class="btn-close" data-bs-dismiss="modal" aria-label="Close"></button>
      </div>
      <div class="modal-body">This cannot be undone.</div>
      <div class="modal-footer">
        <button class="btn btn-outline-secondary" data-bs-dismiss="modal">Cancel</button>
        <button class="btn btn-danger">Delete</button>
      </div>
    </div>
  </div>
</div>

<div class="toast-container position-fixed bottom-0 end-0 p-3">
  <div id="saved" class="toast" role="status"><div class="toast-body">Saved.</div></div>
</div>
```

Component reference: <https://getbootstrap.com/docs/5.3/components/>.

## Roles

`users.role` defaults to `user` and has no check constraint — the set of roles is a product
decision, so define it when you know it. `requireUser('admin')` already rejects anyone else.
To promote an account:

```sql
update users set role = 'admin' where email = 'you@example.com';
```

## Adding your first resource

1. Write `migrations/002_your_thing.sql`.
2. Add `src/routes/yourThing.js` using `Router()`, `requireUser()` and `query()` from `../db.js`.
3. Mount it in `src/server.js` beside `/api/auth`.
4. Add a page in `public/` that calls it through `api()` from `/js/api.js`.

Anything that counts, caps or allocates needs a lock — a plain read-then-write will race:

```js
import { withTransaction } from '../db.js';

await withTransaction(async (client) => {
  const { rows } = await client.query('select capacity from things where id = $1 for update', [id]);
  // count, compare, insert — all on the same client, inside this transaction
});
```

## Tests

```bash
npm test
```

`test/smoke.test.mjs` boots PGlite (real Postgres compiled to WebAssembly) inside the test
process, exposes it on a TCP port, then runs `scripts/migrate.js` and `src/server.js` against it
unmodified. It checks the migration, sign-up, sign-in, the session guard, sign-out and the
database constraints. No Postgres install and no running server needed.

If port `55433` or `3134` is taken, set `TEST_PG_PORT` and `TEST_APP_PORT`.

## Deliberately not included

No domain tables, no seed data, no demo accounts, no realtime, no email, no deployment config.
Each of those is a decision you get to make, and the schema should follow from it rather than
from a template.
