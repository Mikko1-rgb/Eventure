-- Persisted 3D architectural floorplan configuration per venue.
alter table venues
  add column if not exists layout_config jsonb;
