create table if not exists public.app_state (
  id integer primary key check (id = 1),
  data jsonb not null,
  revision bigint not null default 1,
  updated_at timestamptz not null default now()
);
alter table public.app_state enable row level security;
revoke all on table public.app_state from anon, authenticated;
