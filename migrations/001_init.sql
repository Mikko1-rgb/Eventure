-- Infrastructure only: accounts and sessions.
--
-- Your domain tables belong in a new numbered file here (002_your_thing.sql), so
-- that this file can stay untouched and every change stays reviewable as a diff.
--
-- roles are deliberately unconstrained. The set of roles your app needs is a
-- product decision, so add your own check constraint when you know it.

create table if not exists users (
  id            uuid primary key default gen_random_uuid(),
  email         text not null unique,
  password_hash text not null,
  full_name     text not null,
  role          text not null default 'user',
  created_at    timestamptz not null default now()
);

create table if not exists sessions (
  token_hash text primary key,
  user_id    uuid not null references users(id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create index if not exists sessions_user_idx on sessions (user_id);
