# Node + Postgres starter

Working infrastructure for a full-stack app: Express 5, Postgres through `pg`, cookie sessions,
and a React front end built with Vite, Tailwind CSS 4 and shadcn/ui. No ORM, no domain model —
every table beyond accounts and sessions is yours to design.

## Requirements

- Node 20+
- Postgres 14+

## Setup

```bash
createdb app_dev
cp .env.example .env      # then edit DATABASE_URL
npm install
npm run migrate
npm run build             # compiles client/ into public/
npm start                 # http://127.0.0.1:3000
```

Open the root page and create an account.

## Development

```bash
npm run dev               # http://127.0.0.1:5173
```

That runs two processes: Express on port 3000 (the API) and Vite on port 5173 (the pages, with
hot reload). Vite forwards `/api` to Express, so the app is one origin to the browser. Use
`npm run dev:api` and `npm run dev:web` to run them separately, and `npm run build` before
`npm start` to serve the production bundle from Express.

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
| API | `src/routes/auth.js` | sign up, sign in, sign out, and a guarded `/me` |
| Pages | `client/src` | React 19, routed by `react-router-dom` |
| UI | `client/src/components/ui` | shadcn/ui components, themed in `client/src/index.css` |

## UI

shadcn/ui components are source files in `client/src/components/ui`, not a dependency you import
from a package. Included: `button`, `input`, `label`, `card`, `tabs`, `alert` and `sonner`
(toasts). Icons come from `lucide-react`.

Add any other component from the shadcn registry:

```bash
npx shadcn@latest add dialog
```

`components.json` and `jsconfig.json` already point the CLI at `client/src`, so new files land
beside the existing ones and import through the `@/` alias.

Two rules keep the theme coherent:

- **Colours and radii live in `client/src/index.css`.** The `:root` block defines the design
  tokens; `@theme inline` maps them to Tailwind utilities such as `bg-card` and
  `text-muted-foreground`. Change a token there and every component follows.
- **`className` is merged, not appended in order.** Components pass it through `cn()` from
  `client/src/lib/utils.js`, so `<Card className="max-w-sm">` wins over the component's own
  classes. Use utilities for layout; leave variants to the component's `variant` prop.

```jsx
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { toast } from 'sonner';

<Card>
  <CardHeader>
    <CardTitle>Saved</CardTitle>
  </CardHeader>
  <CardContent>
    <Button onClick={() => toast.success('It worked')}>Show a toast</Button>
  </CardContent>
</Card>
```

`<Toaster />` is mounted once in `client/src/main.jsx`, outside the routes, so a toast survives
navigation. There is no `tailwind.config.js` — Tailwind 4 is configured from `index.css` — and
the app is dark-only, with `class="dark"` on `<html>`.

Component reference: <https://ui.shadcn.com/docs/components>.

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
4. Add a page in `client/src/pages`, a route for it in `client/src/App.jsx`, and call the API
   through `api()` from `@/lib/api`.

Anything that counts, caps or allocates needs a lock — a plain read-then-write will race:

```js
import { withTransaction } from '../db.js';

await withTransaction(async (client) => {
  const { rows } = await client.query('select capacity from things where id = $1 for update', [id]);
  // count, compare, insert — all on the same client, inside this transaction
});
```

## Linting

```bash
npm run lint
```

ESLint 9's flat config lives in `eslint.config.js`. It covers `client/`, `src/`, `scripts/` and
`test/`, follows the recommended rules, and adds the React hooks rules to `client/`:

- `react-hooks/rules-of-hooks` — a hook called conditionally, in a loop, or after an early return.
- `react-hooks/exhaustive-deps` — a `useEffect`/`useMemo`/`useCallback` list missing a value it
  reads, which is the usual cause of a value that never updates.

Both are errors, so a pull request that mixes them up goes red. If a dependency really must be
left out, disable that one line with a comment saying why rather than weakening the rule:

```js
// eslint-disable-next-line react-hooks/exhaustive-deps -- reconnect only when the room changes
useEffect(() => connect(room), [room]);
```

`no-unused-vars` treats a leading underscore as deliberate (`(_req, res)`), and `public/` is
ignored because it is generated.

`.githooks/pre-push` runs `npm run lint` and aborts the push when it fails. `npm install` turns
it on for a clone through the `prepare` script (`git config core.hooksPath .githooks`);
`git push --no-verify` skips it. Treat it as a courtesy, not enforcement — GitHub only enforces
required status checks on private repositories on a paid plan, so if the gate has to be real,
make the repository public (branch protection is free there) or move it to a Team or Enterprise
organization; a GitHub Education account gives student teams that for free.

## Tests

```bash
npm test
```

`npm test` builds the client first (the `pretest` script), then runs `test/smoke.test.mjs`.
That test boots PGlite (real Postgres compiled to WebAssembly) inside the test process, exposes
it on a TCP port, then runs `scripts/migrate.js` and `src/server.js` against it unmodified. It
checks the migration, sign-up, sign-in, the session guard, sign-out, the database constraints,
and that Express serves the built bundle and the client routes. No Postgres install and no
running server needed.

If port `55433` or `3134` is taken, set `TEST_PG_PORT` and `TEST_APP_PORT`.

## Continuous integration

`.github/workflows/ci.yml` runs on every pull request and every push to `main`:

| Job | What it proves |
|---|---|
| `lint` | ESLint passes, including the React hooks rules; everything else waits on it |
| `test` | the client builds and the whole smoke test passes, on Node 20, 22 and 24 |
| `postgres` | `npm run migrate` applies to a real Postgres 16 server, and a second run changes nothing |
| `build` (push to `main`) | the production bundle uploads as the `client-build` artifact |

A pull request that breaks the build, the tests, a migration or a supported Node version fails
before it reaches `main`. Neither job needs a secret, and `npm ci` fails when
`package-lock.json` is out of step with `package.json`.

**Deploying.** The workflow stops at the artifact: there is no host configured yet. Add your
host's deploy action as the last step of the `build` job and keep its token in
Settings → Secrets → Actions. Then protect `main` and require the `test`, `postgres` and
`build` checks.

## Deliberately not included

No domain tables, no seed data, no demo accounts, no realtime, no email, no deployment config.
Each of those is a decision you get to make, and the schema should follow from it rather than
from a template.
