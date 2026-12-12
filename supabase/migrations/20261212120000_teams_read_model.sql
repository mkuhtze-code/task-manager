-- Team read model (PR 10).
--
-- public.teams and public.team_members existed in the live project only: no
-- file in this repo created them, so a fresh database could not run the team
-- helpers and no RLS rule was reviewable. This migration makes the repo the
-- source of truth for the shape and the policies.
--
-- OWNER TRUTH: public.teams.owner_id is the only place ownership lives. A
-- membership row carries `admin` or `member` only, so no row can grant
-- ownership and an admin can never become the owner. A legacy `owner` row is
-- converted to `admin`: the owner keeps every power through owner_id.
--
-- Safe to apply twice: tables use `if not exists`, columns use
-- `add column if not exists`, every policy on both tables is cleared before
-- this file defines its set, and the legacy role update is a no-op after the
-- first run.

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
  role text not null default 'member' check (role in ('admin', 'member')),
  status text not null default 'active' check (status in ('active', 'invited', 'removed')),
  joined_at timestamptz not null default now(),
  primary key (team_id, user_id)
);

alter table public.team_members add column if not exists role text not null default 'member';
alter table public.team_members add column if not exists status text not null default 'active';
alter table public.team_members add column if not exists joined_at timestamptz not null default now();

-- Replace any older role rule (the live table allowed `owner`) with the
-- two-role rule. Drop by definition, not by name, so a differently named live
-- constraint cannot survive and keep accepting an owner role.
do $$
declare
  target record;
begin
  for target in
    select c.conname
    from pg_constraint c
    join pg_class t on t.oid = c.conrelid
    join pg_namespace n on n.oid = t.relnamespace
    where n.nspname = 'public'
      and t.relname = 'team_members'
      and c.contype = 'c'
      and pg_get_constraintdef(c.oid) ilike '%role%'
  loop
    execute format('alter table public.team_members drop constraint %I', target.conname);
  end loop;
end
$$;

-- Before the owner role is removed, give live teams with no owner_id their
-- owner back. Deterministic when several owner rows exist: the earliest joined,
-- then the lowest user id. A team with no active owner row stays ownerless and
-- keeps no owner powers until an owner claims it.
update public.teams t
set owner_id = pick.user_id
from (
  select distinct on (m.team_id) m.team_id, m.user_id
  from public.team_members m
  where m.role = 'owner'
    and m.status = 'active'
  order by m.team_id, m.joined_at asc nulls last, m.user_id asc
) pick
where t.id = pick.team_id
  and t.owner_id is null;

-- The owner role becomes admin. Any other unexpected value becomes member, so
-- the new rule can always be added and no stray role keeps power.
update public.team_members
set role = case when role = 'owner' then 'admin' else 'member' end
where role not in ('admin', 'member');

alter table public.team_members
  add constraint team_members_role_check check (role in ('admin', 'member'));

create index if not exists team_members_active_by_user
  on public.team_members (user_id, status);
create index if not exists team_members_by_team
  on public.team_members (team_id, status);

-- Ownership is read from teams.owner_id only.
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

-- Membership is an active row only. It never carries ownership.
create or replace function public.is_team_member(p_team_id uuid)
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
  if to_regclass('public.team_members') is null then
    return false;
  end if;
  return exists (
    select 1 from public.team_members m
    where m.team_id = p_team_id
      and m.user_id = auth.uid()
      and m.status = 'active'
  );
end;
$$;

-- An admin is an active admin row OR the owner. The owner needs no admin row,
-- so removing that row can never take the owner's powers away.
create or replace function public.is_team_admin(p_team_id uuid)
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
  if public.is_team_owner(p_team_id) then
    return true;
  end if;
  if to_regclass('public.team_members') is null then
    return false;
  end if;
  return exists (
    select 1 from public.team_members m
    where m.team_id = p_team_id
      and m.user_id = auth.uid()
      and m.status = 'active'
      and m.role = 'admin'
  );
end;
$$;

alter table public.teams enable row level security;
alter table public.team_members enable row level security;

-- A live table can carry older policies under other names. Policies are OR'd,
-- so a stale permissive rule would survive beside the rules below. Clear every
-- policy on both tables first; this file then defines the only set.
do $$
declare
  target record;
begin
  for target in
    select tablename, policyname
    from pg_policies
    where schemaname = 'public'
      and tablename in ('teams', 'team_members')
  loop
    execute format(
      'drop policy %I on public.%I',
      target.policyname,
      target.tablename
    );
  end loop;
end
$$;

-- The 20261201110000 migration added this restrictive rule to every table that
-- existed then. These two tables are newer, so add it here: an OAuth client with
-- a client_id claim gets no direct Data API access, including its own rows.
create policy "deny oauth clients direct data api access" on public.teams
  as restrictive
  for all
  to authenticated
  using ((auth.jwt() ->> 'client_id') is null)
  with check ((auth.jwt() ->> 'client_id') is null);

create policy "deny oauth clients direct data api access" on public.team_members
  as restrictive
  for all
  to authenticated
  using ((auth.jwt() ->> 'client_id') is null)
  with check ((auth.jwt() ->> 'client_id') is null);

-- Read: an active member or the owner. The owner keeps read access even when
-- no membership row exists. The owner test compares owner_id directly: a
-- SELECT policy also checks rows returned by INSERT ... RETURNING, and the
-- helper's subquery cannot see the row being inserted yet.
create policy "teams read by members" on public.teams
  for select
  using (owner_id = auth.uid() or public.is_team_member(id));

-- Creation needs the paid capability as well as self-ownership, so the Data
-- API cannot create a team for a free account even though the app would not
-- offer the action.
create policy "teams created by owner" on public.teams
  for insert
  with check (owner_id = auth.uid() and public.user_is_pro());

-- Only the owner changes the team row. An admin cannot rename the team and
-- cannot move owner_id, so the owner can never be replaced from the side.
create policy "teams updated by owner" on public.teams
  for update
  using (public.is_team_owner(id))
  with check (public.is_team_owner(id));

create policy "teams deleted by owner" on public.teams
  for delete
  using (public.is_team_owner(id));

create policy "team members read by team" on public.team_members
  for select
  using (
    public.is_team_member(team_id)
    or public.is_team_owner(team_id)
    or user_id = auth.uid()
  );

-- An admin or the owner adds people. A new team's first row is allowed because
-- the owner counts as an admin through is_team_admin.
create policy "team members added by admins" on public.team_members
  for insert
  with check (public.is_team_admin(team_id));

create policy "team members updated by admins" on public.team_members
  for update
  using (public.is_team_admin(team_id))
  with check (public.is_team_admin(team_id));

create policy "team members removed by admins or self" on public.team_members
  for delete
  using (public.is_team_admin(team_id) or user_id = auth.uid());
