-- Owner-set route that works for one person or client and wait kind.
-- Learned routes come from real closed waits at read time; this table holds
-- only an explicit owner correction. Rows are service-role only.

create table if not exists public.wait_person_route_overrides (
  user_id uuid not null references auth.users(id) on delete cascade,
  person_key text not null check (char_length(btrim(person_key)) between 1 and 300),
  person_name text not null check (char_length(btrim(person_name)) between 1 and 200),
  kind text not null check (kind in ('quote', 'email', 'team_task', 'meeting_ask', 'other')),
  route text not null check (route in ('email', 'task', 'call', 'meeting')),
  updated_at timestamptz not null default now(),
  primary key (user_id, person_key, kind)
);

alter table public.wait_person_route_overrides enable row level security;
revoke all on table public.wait_person_route_overrides from public, anon, authenticated;
grant select, insert, update, delete on table public.wait_person_route_overrides to service_role;
