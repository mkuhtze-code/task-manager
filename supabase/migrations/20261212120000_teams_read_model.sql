-- Team read model (PR 10).
--
-- public.teams and public.team_members existed in the live project only: no
-- file in this repo created them, so a fresh database could not run the team
-- helpers and no RLS rule was reviewable. This migration makes the repo the
-- source of truth for the shape and the policies.
--
-- Safe to apply twice: tables use `if not exists`, columns use
-- `add column if not exists`, and every policy is dropped before it is
-- recreated. No data is rewritten.
--
-- Roles: owner, admin, member. Only an active membership can read a team.
-- Invited and removed rows exist but hold no seat and grant no read.

create table if not exists public.teams (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  owner_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- The live table may predate this shape. Add what the read model needs and
-- leave existing rows untouched.
alter table public.teams add column if not exists name text;
alter table public.teams
  add column if not exists owner_id uuid references auth.users(id) on delete cascade;
alter table public.teams add column if not exists created_at timestamptz not null default now();
alter table public.teams add column if not exists updated_at timestamptz not null default now();

create table if not exists public.team_members (
  team_id uuid not null references public.teams(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'member' check (role in ('owner', 'admin', 'member')),
  status text not null default 'active' check (status in ('active', 'invited', 'removed')),
  joined_at timestamptz not null default now(),
  primary key (team_id, user_id)
);

alter table public.team_members add column if not exists role text not null default 'member';
alter table public.team_members add column if not exists status text not null default 'active';
alter table public.team_members add column if not exists joined_at timestamptz not null default now();

create index if not exists team_members_active_by_user
  on public.team_members (user_id, status);
create index if not exists team_members_by_team
  on public.team_members (team_id, status);

-- The team predicates are SECURITY DEFINER, so a policy that reads
-- team_members never recurses through the team_members policy itself.
create or replace function public.is_team_owner(p_team_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.jwt() ->> 'client_id' is not null then
    return false;
  end if;
  if to_regclass('public.teams') is null then
    return false;
  end if;
  return exists (
    select 1 from public.teams t
    where t.id = p_team_id
      and t.owner_id = auth.uid()
  );
end;
$$;

alter table public.teams enable row level security;
alter table public.team_members enable row level security;

drop policy if exists "teams read by members" on public.teams;
create policy "teams read by members" on public.teams
  for select
  using (public.is_team_member(id));

drop policy if exists "teams created by owner" on public.teams;
create policy "teams created by owner" on public.teams
  for insert
  with check (owner_id = auth.uid());

drop policy if exists "teams updated by admins" on public.teams;
create policy "teams updated by admins" on public.teams
  for update
  using (public.is_team_admin(id))
  with check (public.is_team_admin(id));

drop policy if exists "teams deleted by owner" on public.teams;
create policy "teams deleted by owner" on public.teams
  for delete
  using (public.is_team_owner(id));

drop policy if exists "team members read by team" on public.team_members;
create policy "team members read by team" on public.team_members
  for select
  using (public.is_team_member(team_id) or user_id = auth.uid());

drop policy if exists "team members added by admins or owner" on public.team_members;
create policy "team members added by admins or owner" on public.team_members
  for insert
  with check (
    public.is_team_admin(team_id)
    or (user_id = auth.uid() and role = 'owner' and public.is_team_owner(team_id))
  );

drop policy if exists "team members updated by admins" on public.team_members;
create policy "team members updated by admins" on public.team_members
  for update
  using (public.is_team_admin(team_id))
  with check (public.is_team_admin(team_id));

drop policy if exists "team members removed by admins or self" on public.team_members;
create policy "team members removed by admins or self" on public.team_members
  for delete
  using (public.is_team_admin(team_id) or user_id = auth.uid());
