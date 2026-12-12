-- The live team shape before PR 10: no owner_id, and `owner` is a valid role.
--
-- Both runners apply this file after their own auth setup:
-- - scripts/test-teams-rls.mjs uses auth stubs for a plain Postgres.
-- - scripts/test-teams-rls-supabase.mjs uses the hosted auth.users table.
--
-- It assumes auth.users and public.user_settings exist.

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
