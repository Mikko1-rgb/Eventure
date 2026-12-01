-- Event management domain: venues, events, agenda, participants, attendance,
-- budgets and notifications.

create table if not exists venues (
  id              uuid primary key default gen_random_uuid(),
  name            text not null,
  address         text,
  city            text,
  capacity        integer not null default 0 check (capacity >= 0),
  contact_name    text,
  contact_phone   text,
  hourly_rate_cents integer not null default 0 check (hourly_rate_cents >= 0),
  notes           text,
  created_at      timestamptz not null default now()
);

create table if not exists events (
  id           uuid primary key default gen_random_uuid(),
  title        text not null,
  slug         text not null unique,
  summary      text,
  description  text,
  category     text not null default 'conference',
  venue_id     uuid references venues(id) on delete set null,
  organizer_id uuid references users(id) on delete set null,
  starts_at    timestamptz not null,
  ends_at      timestamptz not null,
  capacity     integer not null default 100 check (capacity >= 0),
  status       text not null default 'draft'
               check (status in ('draft', 'published', 'live', 'completed', 'cancelled')),
  accent       text not null default 'indigo',
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create index if not exists events_starts_idx on events (starts_at);
create index if not exists events_status_idx on events (status);

-- Agenda blocks. An event can have any number of them.
create table if not exists event_sessions (
  id         uuid primary key default gen_random_uuid(),
  event_id   uuid not null references events(id) on delete cascade,
  title      text not null,
  starts_at  timestamptz not null,
  ends_at    timestamptz not null,
  room       text,
  speaker    text,
  capacity   integer,
  notes      text,
  created_at timestamptz not null default now()
);

create index if not exists event_sessions_event_idx on event_sessions (event_id, starts_at);

create table if not exists registrations (
  id             uuid primary key default gen_random_uuid(),
  event_id       uuid not null references events(id) on delete cascade,
  user_id        uuid references users(id) on delete set null,
  attendee_name  text not null,
  attendee_email text not null,
  company        text,
  ticket_type    text not null default 'general',
  status         text not null default 'confirmed'
                 check (status in ('pending', 'confirmed', 'waitlisted', 'cancelled')),
  ticket_code    text not null unique,
  checked_in_at  timestamptz,
  checked_out_at timestamptz,
  created_at     timestamptz not null default now(),
  unique (event_id, attendee_email)
);

create index if not exists registrations_event_idx on registrations (event_id, status);
create index if not exists registrations_user_idx on registrations (user_id);

-- Every scan is kept so attendance can be audited and reported on.
create table if not exists attendance_logs (
  id              uuid primary key default gen_random_uuid(),
  event_id        uuid not null references events(id) on delete cascade,
  registration_id uuid not null references registrations(id) on delete cascade,
  action          text not null check (action in ('check_in', 'check_out')),
  method          text not null default 'qr' check (method in ('qr', 'manual')),
  recorded_by     uuid references users(id) on delete set null,
  created_at      timestamptz not null default now()
);

create index if not exists attendance_event_idx on attendance_logs (event_id, created_at desc);

create table if not exists budget_items (
  id            uuid primary key default gen_random_uuid(),
  event_id      uuid not null references events(id) on delete cascade,
  label         text not null,
  category      text not null default 'operations',
  planned_cents integer not null default 0 check (planned_cents >= 0),
  actual_cents  integer not null default 0 check (actual_cents >= 0),
  paid          boolean not null default false,
  notes         text,
  created_at    timestamptz not null default now()
);

create index if not exists budget_items_event_idx on budget_items (event_id);

create table if not exists notifications (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references users(id) on delete cascade,
  event_id   uuid references events(id) on delete cascade,
  title      text not null,
  body       text,
  kind       text not null default 'info' check (kind in ('info', 'success', 'warning', 'alert')),
  read_at    timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists notifications_user_idx on notifications (user_id, created_at desc);
