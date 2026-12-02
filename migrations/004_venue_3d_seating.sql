-- 3D Venue interactive floorplan layouts & atomic attendee seat selection.
alter table venues
  add column if not exists layout_config jsonb;

alter table registrations
  add column if not exists seat_id text,
  add column if not exists seat_label text;

create unique index if not exists idx_registrations_event_seat_active
  on registrations (event_id, seat_id)
  where seat_id is not null and status in ('confirmed', 'pending');
