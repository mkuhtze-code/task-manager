-- Minimal Supabase-shaped surface for the team RLS test.
--
-- This is not a migration. The runner applies it to a disposable database,
-- then applies the real team migration, then runs supabase/tests/teams_rls.sql.
--
-- It recreates the auth surface the team migration expects. The legacy team
-- shape comes from supabase/tests/teams_rls_legacy.sql.

create extension if not exists pgcrypto;

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    create role authenticated nologin;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    create role anon nologin;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then
    create role service_role nologin;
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

grant usage on schema public to authenticated;
grant usage on schema auth to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant execute on all functions in schema public to authenticated;
