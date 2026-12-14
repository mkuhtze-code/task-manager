-- Team work assignments: a manager gives one job or one meeting to a teammate.
--
-- The job or meeting is copied into the teammate's own workspace, so it shows
-- on their Jobs or Meetings screen. The admin's original row stays private.
-- This table is the record the team screen reads for both sides.
--
-- Safe to apply twice: the table and indexes use if not exists, every policy
-- on the table is cleared first, and the two checks are rebuilt from the
-- current value lists.

create table if not exists public.team_work_assignments (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id) on delete cascade,
  created_by uuid not null references auth.users(id) on delete cascade,
  target_user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('job', 'meeting')),
  source_id uuid not null,
  result_id uuid,
  title text not null,
  -- What the team screen shows beside the title, copied when the work is given.
  scheduled_date date,
  starts_at timestamptz,
  status text not null default 'open' check (status in ('open', 'cancelled')),
  created_at timestamptz not null default now()
);

create index if not exists team_work_by_target
  on public.team_work_assignments (target_user_id, created_at desc);

create index if not exists team_work_by_team
  on public.team_work_assignments (team_id, created_at desc);

-- One open copy of one item for one person. A second give is a conflict, not
-- a second copy. A cancelled row does not block a new give.
create unique index if not exists team_work_open_once
  on public.team_work_assignments (team_id, kind, source_id, target_user_id)
  where status = 'open';

alter table public.team_work_assignments enable row level security;

-- A rerun replaces any older policy set on this table.
do $$
declare
  target record;
begin
  for target in
    select policyname
    from pg_policies
    where schemaname = 'public'
      and tablename = 'team_work_assignments'
  loop
    execute format(
      'drop policy %I on public.team_work_assignments',
      target.policyname
    );
  end loop;
end
$$;

create policy "deny oauth clients direct data api access"
  on public.team_work_assignments
  as restrictive
  for all
  to authenticated
  using ((auth.jwt() ->> 'client_id') is null)
  with check ((auth.jwt() ->> 'client_id') is null);

-- Read: the person the work was given to, the person who gave it, or an
-- active admin of the team. A plain member cannot read other people's rows.
create policy "team work read by target, sender or team admins"
  on public.team_work_assignments
  for select
  using (
    target_user_id = auth.uid()
    or created_by = auth.uid()
    or public.is_team_admin(team_id)
  );

-- The activity log now records the two work actions.
do $$
declare
  existing record;
begin
  for existing in
    select conname
    from pg_constraint
    where conrelid = 'public.team_activity'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) like '%team_created%'
  loop
    execute format(
      'alter table public.team_activity drop constraint %I',
      existing.conname
    );
  end loop;
end
$$;

alter table public.team_activity
  add constraint team_activity_action_check
  check (
    action in (
      'team_created',
      'member_invited',
      'invite_accepted',
      'invite_declined',
      'role_changed',
      'member_removed',
      'invite_cancelled',
      'task_offered',
      'task_offer_accepted',
      'task_offer_declined',
      'task_offer_cancelled',
      'work_assigned',
      'work_cancelled'
    )
  );

-- A meeting given by a teammate is not a manual, Outlook or Claude row.
alter table public.meetings
  drop constraint if exists meetings_source_check;

alter table public.meetings
  add constraint meetings_source_check
  check (source in ('manual', 'outlook', 'claude', 'team'));
