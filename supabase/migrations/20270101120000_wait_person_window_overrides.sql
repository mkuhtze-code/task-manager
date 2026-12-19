-- Owner-set quiet reply window for one person or client and wait kind.
-- Learned windows come from real NZ close times at read time; this table holds
-- only an explicit owner window. Rows are service-role only.

create table if not exists public.wait_person_window_overrides (
  user_id uuid not null references auth.users(id) on delete cascade,
  person_key text not null check (char_length(btrim(person_key)) between 1 and 300),
  person_name text not null check (char_length(btrim(person_name)) between 1 and 200),
  kind text not null check (kind in ('quote', 'email', 'team_task', 'meeting_ask', 'other')),
  weekday integer check (weekday is null or (weekday between 0 and 6)),
  slot text not null check (slot in ('morning', 'afternoon', 'evening', 'night')),
  updated_at timestamptz not null default now(),
  primary key (user_id, person_key, kind)
);

alter table public.wait_person_window_overrides enable row level security;
revoke all on table public.wait_person_window_overrides from public, anon, authenticated;
grant select, insert, update, delete on table public.wait_person_window_overrides to service_role;
