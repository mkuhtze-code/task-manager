-- SEC-M-14: bring the live-only app tables into the repo with RLS enabled
-- and no client access. They are service-role only (billing webhooks, admin
-- metrics, engine evidence sync).
--
-- `create table if not exists` leaves an existing live table untouched;
-- the add-column steps only fill gaps on a fresh database.

create table if not exists public.billing_customers (
  user_id uuid primary key references auth.users(id) on delete cascade,
  stripe_customer_id text not null unique,
  email text,
  updated_at timestamptz not null default now()
);

create table if not exists public.billing_events (
  id uuid primary key default gen_random_uuid(),
  stripe_event_id text not null unique,
  event_type text not null,
  payload jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.billing_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  stripe_subscription_id text unique,
  stripe_price_id text,
  status text,
  current_period_end timestamptz,
  cancel_at_period_end boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.engine_evidence_events (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text,
  request_id text,
  payload jsonb,
  created_at timestamptz
);

alter table public.billing_customers add column if not exists email text;
alter table public.billing_customers add column if not exists updated_at timestamptz not null default now();
alter table public.billing_events add column if not exists event_type text;
alter table public.billing_events add column if not exists payload jsonb;
alter table public.billing_events add column if not exists created_at timestamptz not null default now();
alter table public.billing_subscriptions add column if not exists stripe_price_id text;
alter table public.billing_subscriptions add column if not exists status text;
alter table public.billing_subscriptions add column if not exists current_period_end timestamptz;
alter table public.billing_subscriptions add column if not exists cancel_at_period_end boolean not null default false;
alter table public.billing_subscriptions add column if not exists updated_at timestamptz not null default now();
alter table public.engine_evidence_events add column if not exists kind text;
alter table public.engine_evidence_events add column if not exists request_id text;
alter table public.engine_evidence_events add column if not exists payload jsonb;
alter table public.engine_evidence_events add column if not exists created_at timestamptz;

create index if not exists billing_subscriptions_user_idx
  on public.billing_subscriptions (user_id);
create index if not exists engine_evidence_events_user_idx
  on public.engine_evidence_events (user_id, created_at desc);

alter table public.billing_customers enable row level security;
alter table public.billing_events enable row level security;
alter table public.billing_subscriptions enable row level security;
alter table public.engine_evidence_events enable row level security;

revoke all on table public.billing_customers from anon, authenticated;
revoke all on table public.billing_events from anon, authenticated;
revoke all on table public.billing_subscriptions from anon, authenticated;
revoke all on table public.engine_evidence_events from anon, authenticated;

do $$
declare
  table_name text;
begin
  for table_name in
    select unnest(array[
      'billing_customers',
      'billing_events',
      'billing_subscriptions',
      'engine_evidence_events'
    ])
  loop
    execute format(
      'drop policy if exists %I on public.%I',
      'deny oauth clients direct data api access',
      table_name
    );
    execute format(
      'create policy %I on public.%I as restrictive for all to authenticated using ((auth.jwt() ->> ''client_id'') is null) with check ((auth.jwt() ->> ''client_id'') is null)',
      'deny oauth clients direct data api access',
      table_name
    );
  end loop;
end
$$;
