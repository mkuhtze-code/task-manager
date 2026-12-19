-- Owner-set normal wait times per kind. Learned times come from closed wait
-- rows at read time; this table holds only an explicit owner correction.
-- Rows are service-role only, like waiting_items.

create table if not exists public.wait_timing_overrides (
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('quote', 'email', 'team_task', 'meeting_ask', 'other')),
  normal_days integer not null check (normal_days between 1 and 365),
  updated_at timestamptz not null default now(),
  primary key (user_id, kind)
);

alter table public.wait_timing_overrides enable row level security;
revoke all on table public.wait_timing_overrides from public, anon, authenticated;
grant select, insert, update, delete on table public.wait_timing_overrides to service_role;
