-- Admin console: plan definitions, entitlements and credit balances.
--
-- Service-role only tables. RLS is enabled with no policies.
-- No billing gate is changed and no paywall is added. Credits are a record
-- only; nothing in the app charges or blocks on them.

create table if not exists public.admin_plans (
  key text primary key,
  name text not null,
  summary text not null default '',
  tier text not null check (tier in ('free', 'premium', 'trusted_tester')),
  active boolean not null default true,
  sort_order int not null default 0,
  limits jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.admin_plan_entitlements (
  plan_key text not null references public.admin_plans(key) on delete cascade,
  feature text not null check (feature in ('jobs', 'meetings', 'travel', 'calendar', 'team')),
  enabled boolean not null default false,
  limit_value int check (limit_value is null or limit_value >= 0),
  primary key (plan_key, feature)
);

create table if not exists public.admin_credits (
  user_id uuid primary key references auth.users(id) on delete cascade,
  balance int not null default 0 check (balance >= 0),
  updated_at timestamptz not null default now()
);

create table if not exists public.admin_credit_ledger (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  delta int not null,
  reason text not null,
  actor_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists admin_credit_ledger_user_idx
  on public.admin_credit_ledger (user_id, created_at desc);

insert into public.admin_plans (key, name, summary, tier, sort_order, limits)
values
  ('free', 'Free', 'Today, tasks, Reality Check, and core planning.', 'free', 1, '{"team_seats": 0, "max_teams": 0}'::jsonb),
  ('premium', 'Dokkit', 'Jobs, Meetings, Travel, and calendar integration.', 'premium', 2, '{"team_seats": 5, "max_teams": 1}'::jsonb),
  ('trusted_tester', 'Trusted tester', 'Full access while testing.', 'trusted_tester', 3, '{"team_seats": 5, "max_teams": 1}'::jsonb)
on conflict (key) do nothing;

insert into public.admin_plan_entitlements (plan_key, feature, enabled, limit_value)
values
  ('free', 'jobs', false, null),
  ('free', 'meetings', false, null),
  ('free', 'travel', false, null),
  ('free', 'calendar', false, null),
  ('free', 'team', false, 0),
  ('premium', 'jobs', true, null),
  ('premium', 'meetings', true, null),
  ('premium', 'travel', true, null),
  ('premium', 'calendar', true, null),
  ('premium', 'team', true, 5),
  ('trusted_tester', 'jobs', true, null),
  ('trusted_tester', 'meetings', true, null),
  ('trusted_tester', 'travel', true, null),
  ('trusted_tester', 'calendar', true, null),
  ('trusted_tester', 'team', true, 5)
on conflict (plan_key, feature) do nothing;

create or replace function public.admin_credit_ledger_append_only()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  raise exception 'admin_credit_ledger is append-only';
end;
$$;

drop trigger if exists admin_credit_ledger_no_update_delete on public.admin_credit_ledger;

create trigger admin_credit_ledger_no_update_delete
  before update or delete on public.admin_credit_ledger
  for each row execute function public.admin_credit_ledger_append_only();

alter table public.admin_plans enable row level security;
alter table public.admin_plan_entitlements enable row level security;
alter table public.admin_credits enable row level security;
alter table public.admin_credit_ledger enable row level security;

do $$
declare
  target record;
begin
  for target in
    select tablename
    from pg_tables
    where schemaname = 'public'
      and tablename in ('admin_plans', 'admin_plan_entitlements', 'admin_credits', 'admin_credit_ledger')
  loop
    execute format('drop policy if exists "deny oauth clients direct data api access" on public.%I', target.tablename);
    execute format(
      'create policy "deny oauth clients direct data api access" on public.%I as restrictive for all to authenticated using ((auth.jwt() ->> ''client_id'') is null) with check ((auth.jwt() ->> ''client_id'') is null)',
      target.tablename
    );
  end loop;
end
$$;
