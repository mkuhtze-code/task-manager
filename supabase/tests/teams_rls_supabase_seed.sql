-- Seed hosted auth users and plan rows for a disposable Supabase project.
--
-- Run after supabase/schema.sql and the older migrations, then apply
-- supabase/tests/teams_rls_legacy.sql. Unlike supabase/tests/teams_rls_bootstrap.sql
-- this file does not create auth stubs: it uses the hosted auth.users table and
-- the hosted auth.uid() and auth.jwt() functions.
--
-- The runner refuses a project that is not empty, so this file assumes a fresh
-- project and does not drop or upsert anything.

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
)
select
  id,
  '00000000-0000-0000-0000-000000000000',
  'authenticated',
  'authenticated',
  email,
  crypt('test-password', gen_salt('bf')),
  now(),
  now(),
  now(),
  '{"provider":"email","providers":["email"]}'::jsonb,
  '{}'::jsonb
from (values
  ('11111111-1111-4111-8111-111111111111'::uuid, 'owner@test.local'),
  ('22222222-2222-4222-8222-222222222222'::uuid, 'admin@test.local'),
  ('33333333-3333-4333-8333-333333333333'::uuid, 'member@test.local'),
  ('44444444-4444-4444-8444-444444444444'::uuid, 'invited@test.local'),
  ('55555555-5555-4555-8555-555555555555'::uuid, 'removed@test.local'),
  ('66666666-6666-4666-8666-666666666666'::uuid, 'outsider@test.local'),
  ('77777777-7777-4777-8777-777777777777'::uuid, 'free@test.local')
) as u(id, email);

insert into public.user_settings (user_id, account_tier, billing_status) values
  ('11111111-1111-4111-8111-111111111111', 'premium', 'active'),
  ('22222222-2222-4222-8222-222222222222', 'premium', 'active'),
  ('33333333-3333-4333-8333-333333333333', 'trusted_tester', 'none'),
  ('44444444-4444-4444-8444-444444444444', 'premium', 'active'),
  ('55555555-5555-4555-8555-555555555555', 'premium', 'active'),
  ('66666666-6666-4666-8666-666666666666', 'premium', 'past_due'),
  ('77777777-7777-4777-8777-777777777777', 'free', 'none');
