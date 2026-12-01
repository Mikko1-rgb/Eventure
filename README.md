# Eventure — event operations

A full event operations system for organizers and staff: events and agendas, shareable event
invitations, guest RSVP without attendee accounts, emailed tickets, venues, QR check-in, budgets,
in-app notifications, realtime analytics, and an assistant that answers from live data.

Express 5, Postgres through `pg`, cookie sessions, React 19 with Vite, Tailwind CSS 4 and
shadcn/ui. No ORM; SMTP and Gemini integrations are optional.

## Run it

```bash
npm install
npm run db          # Postgres (PGlite, real Postgres in WASM) on 127.0.0.1:55432, data in .pgdata/
npm run migrate     # in a second terminal
npm run seed        # demo venues, events, 600+ registrations
npm run build
npm start           # http://127.0.0.1:3000
```

`npm run dev` instead runs Express on `PORT` (3000 by default) and Vite on 5173
with hot reload. The API port must be different from the Postgres port; Vite
forwards API requests to the configured `PORT`.

The first account to register owns the workspace and is given the `admin` role. Later accounts are
`staff`; both roles can operate events, while the **Team** page manages organizer/staff accounts.
Attendees do not create accounts: organizers share the event invitation link, guests RSVP with
their name and email, and receive their ticket by email.

### Demo accounts (after `npm run seed`)

| Account | Role | Password |
|---|---|---|
| `organizer@gather.test` | organizer | `password123` |

`npm run seed -- --force` wipes the event data and reseeds it. `npm run db:reset` deletes the
whole `.pgdata/` directory if you want a clean database.

## What is in it

| Feature | Where it lives | Notes |
|---|---|---|
| Organizer/staff accounts | `src/routes/auth.js`, `client/src/pages/sign-in.jsx` | scrypt passwords, httpOnly session cookie; attendee-role accounts cannot sign in |
| Event management and invitations | `src/routes/events.js`, `src/routes/public-events.js`, `client/src/pages/events.jsx`, `public-event.jsx` | share a unique event link; duplicate an event as a draft with its agenda and planned costs |
| Guest registration and tickets | `src/registrations.js`, `src/mail.js` | capacity enforced in a transaction; waitlist-aware ticket/QR shown immediately and emailed over SMTP |
| Event scheduling | `event_sessions` table, Schedule tab | agenda grouped by day, with room, speaker, private organizer notes and capacity per slot |
| Attendee management | Attendee tab, `/app/attendees` | search, filter by event or status, add walk-ins, confirm or waitlist, remove |
| Notification system | `src/notify.js`, `src/routes/notifications.js`, bell in the shell | registration confirmations, waitlist moves, warnings, event announcements |
| Attendance monitoring | `attendance_logs`, Door desk, event Overview | scan tickets or look up a guest by name/email for a safe manual check-in; every action is auditable |
| Reports and analytics | `src/analytics.js`, `/app/reports` | live metrics plus an action queue for drafts, waitlists, unpaid invoices, and venue issues |
| Budget tracking | `budget_items`, Budget tab | planned vs committed per line, paid state, over-plan flagged in rose |
| Venue management | `src/routes/venues.js`, `/app/venues` | capacity, day rate, contact, notes, event counts |
| QR attendance | `/api/registrations/:id/qr`, `components/checkin-panel.jsx` | QR generated server-side; ticket QR is also embedded in the confirmation email |
| Realtime analytics | `src/realtime.js`, `useAnalyticsStream` | one SSE stream per dashboard; every write publishes a fresh snapshot |
| Chatbot assistant | `src/routes/assistant.js`, `/app/assistant` | Gemini when `GEMINI_API_KEY` is set, otherwise a built-in rules engine over the same rows |

## Configuration

`.env` (copy from `.env.example`):

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | any Postgres 14+, or the PGlite URL from `npm run db` |
| `PORT` | API port; defaults to 3000 and must not conflict with Postgres |
| `COOKIE_SECURE` | set to `true` only when serving over HTTPS |
| `GEMINI_API_KEY` | optional. Enables the model-backed assistant. Read on the server only |
| `GEMINI_MODEL` | defaults to `gemini-2.0-flash` |
| `SMTP_HOST` | optional. SMTP server for guest ticket email |
| `SMTP_PORT` | defaults to `587`; port `465` uses TLS unless `SMTP_SECURE=false` |
| `SMTP_SECURE` | optional. Set to `true` to use TLS for other ports |
| `SMTP_USER` / `SMTP_PASSWORD` | optional SMTP authentication; provide both or neither |
| `SMTP_FROM` | required when SMTP is enabled; sender address |

Without a Gemini key the assistant still answers questions about the schedule, registrations,
check-ins, budget and venues — it says which source answered, so nothing pretends to be a model.
Without SMTP settings, guests still see their ticket on the RSVP confirmation page, but no email is sent.

## How the pieces fit

**Realtime.** `src/realtime.js` keeps an open `text/event-stream` connection per signed-in
organizer. Every mutation calls `broadcastAnalytics()`, which recomputes the snapshot in
`src/analytics.js` and pushes it to every open dashboard. The check-in path also publishes a
`checkin` frame that the door desk and event page listen for, so the feed fills in without a
refresh. A heartbeat frame keeps proxies from closing an idle stream.

**Guest invitations.** Each event's unique slug powers an unlisted invitation URL. The public page
shows event details and accepts a guest name and email without creating an account. A successful RSVP
shows a ticket QR immediately and sends the ticket code and QR by SMTP when configured.

**QR attendance.** A ticket code is eight characters from an unambiguous alphabet. The door desk can
scan the emailed QR with the camera (`jsqr`) or accept the code typed; one endpoint decides whether
the scan is a check-in or a check-out, so staff never have to switch modes.

**Capacity.** `createRegistration()` locks the event row, counts the seats taken and inserts, all
in one transaction, so two people clicking at once cannot both take the last seat. Cancelling a
place or increasing capacity promotes the longest-waiting people and notifies them. Cancelled guests
can RSVP again with a fresh ticket. Duplicated events start as drafts and never copy attendee or
payment history.

## Layout

```
client/src
  components/ui      shadcn/ui primitives, themed in client/src/index.css
  components         app shell, ticket card, charts, attendee and budget tables, door desk
  pages              sign-in, public event invitation, dashboard, events, event detail,
                     ticket detail, venues, attendees, door desk, reports, team, notifications, assistant
  lib                api client, session context, fetching hooks, formatting
src
  routes             auth, events, registrations, venues, analytics, notifications, users, assistant
  analytics.js       the snapshot the dashboard and the stream share
  realtime.js        SSE hub
  notify.js          notification rows and the broadcast helper
  registrations.js   registration, capacity and waitlist rules
migrations           numbered SQL, applied once each by scripts/migrate.js
scripts              migrate, seed, dev database
```

## Design

Paper stock, ink and two risograph inks — cobalt for action, rose for "live now". Structure comes
from hairline rules and an editorial grid rather than floating cards, and the ticket stub (punched
notches, a dashed perforation, a date block) is the one repeating motif. Type is Bricolage
Grotesque for display, Instrument Sans for the interface, and JetBrains Mono only for codes and
figures. Every colour and radius is a token in `client/src/index.css`; components never carry raw
hex values.

## Checks

```bash
npm run lint     # ESLint, including the React hooks rules
npm test         # builds the client, then runs test/smoke.test.mjs against real Postgres
```

`npm test` boots PGlite inside the test process, exposes it on a TCP port, runs `scripts/migrate.js`
and `src/server.js` unmodified, then walks accounts, roles, venues, events, the agenda, budget,
registration, the waitlist, QR generation, scanning, notifications, analytics, the assistant and
the database constraints. No Postgres install and no running server needed.

If ports `55433` or `3134` are taken, set `TEST_PG_PORT` and `TEST_APP_PORT`.

## Deliberately not included

No payment processing or file uploads. In-app notifications remain organizer-facing; guest ticket
email uses the optional SMTP configuration above. The camera scanner needs a secure context, so it
works on `localhost` and over HTTPS but not on a plain-HTTP LAN address; typing the ticket code always works.
