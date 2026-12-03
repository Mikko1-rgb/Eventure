-- Persistent history of organizer announcements per event.

create table if not exists event_announcements (
  id              uuid primary key default gen_random_uuid(),
  event_id        uuid not null references events(id) on delete cascade,
  sent_by         uuid references users(id) on delete set null,
  audience        text not null default 'confirmed'
                  check (audience in ('confirmed', 'waitlisted', 'checked_in', 'all')),
  title           text not null,
  body            text,
  kind            text not null default 'info'
                  check (kind in ('info', 'success', 'warning', 'alert')),
  recipient_count integer not null default 0 check (recipient_count >= 0),
  emailed_count   integer not null default 0 check (emailed_count >= 0),
  failed_count    integer not null default 0 check (failed_count >= 0),
  created_at      timestamptz not null default now()
);

create index if not exists event_announcements_event_idx on event_announcements (event_id, created_at desc);
