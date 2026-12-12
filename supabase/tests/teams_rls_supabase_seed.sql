-- Seed for a disposable Supabase project.
--
-- Run after supabase/schema.sql and the migrations older than the team
-- migration. Unlike supabase/tests/teams_rls_bootstrap.sql this file does not
-- create auth stubs: it uses the real auth.users table and the real auth.uid()
-- and auth.jwt() functions of the hosted project.
--
-- The project is thrown away after the run. This file drops the team tables, so
-- it must only run on a disposable database.

drop table if exists public.team_members cascade;
drop table if exists public.teams cascade;

insert into auth.users (
  id,
  instance_id,
  aud,
  role,
  email,
  encrypted_password,
  email_confirmed_at,
  created_at,
  updated_at,
  raw_app_meta_data,
  raw_user_meta_data
) values
  ('11111111-1111-4111-8111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'owner@test.local', crypt('test-password', gen_salt('bf')), now(), now(), now(), '{"provider":"email","providers":["email"]}', '{}'),
  ('22222222-2222-4222-8222-222222222222', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'admin@test.local', crypt('test-password', gen_salt('bf')), now(), now(), now(), '{"provider":"email","providers":["email"]}', '{}'),
  ('33333333-3333-4333-8333-333333333333', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'member@test.local', crypt('test-password', gen_salt('bf')), now(), now(), now(), '{"provider":"email","providers":["email"]}', '{}'),
  ('44444444-4444-4444-8444-444444444444', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'invited@test.local', crypt('test-password', gen_salt('bf')), now(), now(), now(), '{"provider":"email","providers":["email"]}', '{}'),
  ('55555555-5555-4555-8555-555555555555', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'removed@test.local', crypt('test-password', gen_salt('bf')), now(), now(), now(), '{"provider":"email","providers":["email"]}', '{}'),
  ('66666666-6666-4666-8666-666666666666', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'outsider@test.local', crypt('test-password', gen_salt('bf')), now(), now(), now(), '{"provider":"email","providers":["email"]}', '{}'),
  ('77777777-7777-4777-8777-777777777777', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'free@test.local', crypt('test-password', gen_salt('bf')), now(), now(), now(), '{"provider":"email","providers":["email"]}', '{}')
on conflict (id) do nothing;

insert into public.user_settings (user_id, account_tier, billing_status) values
  ('11111111-1111-4111-8111-111111111111', 'premium', 'active'),
  ('22222222-2222-4222-8222-222222222222', 'premium', 'active'),
  ('33333333-3333-4333-8333-333333333333', 'trusted_tester', 'none'),
  ('44444444-4444-4444-8444-444444444444', 'premium', 'active'),
  ('55555555-5555-4555-8555-555555555555', 'premium', 'active'),
  ('66666666-6666-4666-8666-666666666666', 'premium', 'past_due'),
  ('77777777-7777-4777-8777-777777777777', 'free', 'none')
on conflict (user_id) do update
set account_tier = excluded.account_tier, billing_status = excluded.billing_status;

-- The live shape before PR 10: no owner_id, and `owner` is a valid role.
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
