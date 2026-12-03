-- Verified attendee event feedback (one review per non-cancelled registration, updatable).
create table if not exists event_feedback (
  id              uuid primary key default gen_random_uuid(),
  event_id        uuid not null references events(id) on delete cascade,
  registration_id uuid not null unique references registrations(id) on delete cascade,
  rating          integer not null check (rating between 1 and 5),
  tags            jsonb not null default '[]'::jsonb,
  comment         text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create index if not exists event_feedback_event_idx on event_feedback (event_id, updated_at desc);
