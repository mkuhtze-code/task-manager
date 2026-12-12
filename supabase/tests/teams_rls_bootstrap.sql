-- Minimal Supabase-shaped surface for the team RLS test.
--
-- This is not a migration. The runner applies it to a disposable database,
-- then applies the real team migration, then runs supabase/tests/teams_rls.sql.
--
-- It recreates the live shape the team migration must adopt: teams with no
-- owner_id, and `owner` as a membership role.

create extension if not exists pgcrypto;

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    create role authenticated nologin;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    create role anon nologin;
  end if;
end
$$;

create schema if not exists auth;

create table auth.users (
  id uuid primary key,
  email text
);

create or replace function auth.uid()
returns uuid
language sql
stable
as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
$$;

create or replace function auth.jwt()
returns jsonb
language sql
stable
as $$
  select coalesce(
    nullif(current_setting('request.jwt.claims', true), '')::jsonb,
    '{}'::jsonb
  );
$$;

create table public.user_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  account_tier text not null default 'free',
  billing_status text not null default 'none'
);

create or replace function public.user_is_pro()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((
    select us.account_tier in ('premium', 'trusted_tester')
      or us.billing_status in ('active', 'trialing', 'past_due')
    from public.user_settings us
    where us.user_id = auth.uid()
  ), false);
$$;

-- The live shape before PR 10.
create table public.teams (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.team_members (
  team_id uuid not null references public.teams(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'member' check (role in ('owner', 'admin', 'member')),
  status text not null default 'active' check (status in ('active', 'invited', 'removed')),
  joined_at timestamptz not null default now(),
  primary key (team_id, user_id)
);

insert into auth.users (id, email) values
  ('11111111-1111-4111-8111-111111111111', 'owner@test.local'),
  ('22222222-2222-4222-8222-222222222222', 'admin@test.local'),
  ('33333333-3333-4333-8333-333333333333', 'member@test.local'),
  ('44444444-4444-4444-8444-444444444444', 'invited@test.local'),
  ('55555555-5555-4555-8555-555555555555', 'removed@test.local'),
  ('66666666-6666-4666-8666-666666666666', 'outsider@test.local'),
  ('77777777-7777-4777-8777-777777777777', 'free@test.local');

insert into public.user_settings (user_id, account_tier, billing_status) values
  ('11111111-1111-4111-8111-111111111111', 'premium', 'active'),
  ('22222222-2222-4222-8222-222222222222', 'premium', 'active'),
  ('33333333-3333-4333-8333-333333333333', 'trusted_tester', 'none'),
  ('44444444-4444-4444-8444-444444444444', 'premium', 'active'),
  ('55555555-5555-4555-8555-555555555555', 'premium', 'active'),
  ('66666666-6666-4666-8666-666666666666', 'premium', 'past_due'),
  ('77777777-7777-4777-8777-777777777777', 'free', 'none');

-- LT has no owner_id. Two active owner rows on LT2 must resolve to the
-- earliest joined, then the lowest user id.
insert into public.teams (id, name) values
  ('aaaaaaaa-0000-4000-8000-000000000001', 'Legacy crew'),
  ('aaaaaaaa-0000-4000-8000-000000000002', 'Second crew');

insert into public.team_members (team_id, user_id, role, status, joined_at) values
  ('aaaaaaaa-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', 'owner', 'active', '2026-01-01T09:00:00Z'),
  ('aaaaaaaa-0000-4000-8000-000000000001', '22222222-2222-4222-8222-222222222222', 'admin', 'active', '2026-01-02T09:00:00Z'),
  ('aaaaaaaa-0000-4000-8000-000000000001', '33333333-3333-4333-8333-333333333333', 'member', 'active', '2026-01-03T09:00:00Z'),
  ('aaaaaaaa-0000-4000-8000-000000000001', '44444444-4444-4444-8444-444444444444', 'member', 'invited', '2026-01-04T09:00:00Z'),
  ('aaaaaaaa-0000-4000-8000-000000000001', '55555555-5555-4555-8555-555555555555', 'member', 'removed', '2026-01-05T09:00:00Z'),
  ('aaaaaaaa-0000-4000-8000-000000000002', '22222222-2222-4222-8222-222222222222', 'owner', 'active', '2026-01-01T09:00:00Z'),
  ('aaaaaaaa-0000-4000-8000-000000000002', '11111111-1111-4111-8111-111111111111', 'owner', 'active', '2026-02-01T09:00:00Z');

grant usage on schema public to authenticated;
grant usage on schema auth to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant execute on all functions in schema public to authenticated;
