-- Team activity log (PR 22).
--
-- One row per completed team action. The app writes with the service role after
-- the action succeeds; a failed log write never reverses the action.
--
-- Team members can read the log through the app API. They cannot write it from
-- the Data API: there is no insert, update or delete policy. An OAuth client
-- with a client_id claim gets no direct access, as with the other team tables.

create table if not exists public.team_activity (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id) on delete cascade,
  actor_id uuid not null references auth.users(id) on delete cascade,
  target_user_id uuid references auth.users(id) on delete set null,
  action text not null check (
    action in (
      'team_created',
      'member_invited',
      'invite_accepted',
      'invite_declined',
      'role_changed',
      'member_removed',
      'invite_cancelled'
    )
  ),
  role text check (role in ('admin', 'member')),
  created_at timestamptz not null default now()
);

create index if not exists team_activity_by_team
  on public.team_activity (team_id, created_at desc);

alter table public.team_activity enable row level security;

-- A rerun replaces any older policy set on this table.
do $$
declare
  target record;
begin
  for target in
    select policyname
    from pg_policies
    where schemaname = 'public'
      and tablename = 'team_activity'
  loop
    execute format('drop policy %I on public.team_activity', target.policyname);
  end loop;
end
$$;

create policy "deny oauth clients direct data api access" on public.team_activity
  as restrictive
  for all
  to authenticated
  using ((auth.jwt() ->> 'client_id') is null)
  with check ((auth.jwt() ->> 'client_id') is null);

-- Read: an active member or the owner. The owner keeps access without a row.
create policy "team activity read by team" on public.team_activity
  for select
  using (public.is_team_owner(team_id) or public.is_team_member(team_id));
