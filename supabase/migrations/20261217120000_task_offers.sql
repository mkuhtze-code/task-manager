-- Task offers: one person offers a task to one teammate.
--
-- The live project already had a `task_offers` table from an older design. This
-- file declares the same shape in the repo, so a fresh database can run it, and
-- applies the read rules the app needs. The writes come from the service role
-- only: there is no insert, update or delete policy.
--
-- Safe to apply twice: the table uses if not exists, the indexes use if not
-- exists, every policy on the table is cleared first, and the activity check is
-- rebuilt from the current value list.

create table if not exists public.task_offers (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id) on delete cascade,
  created_by uuid not null references auth.users(id) on delete cascade,
  target_user_id uuid not null references auth.users(id) on delete cascade,
  job_id uuid references public.jobs(id) on delete set null,
  title text not null,
  notes text,
  suggested_mins integer,
  status text not null default 'pending'
    check (status in ('pending', 'accepted', 'declined', 'cancelled')),
  resulting_task_id uuid references public.tasks(id) on delete set null,
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);

-- The target reads their own offers; a manager reads the team's offers.
create index if not exists task_offers_by_target
  on public.task_offers (target_user_id, status, created_at desc);

create index if not exists task_offers_by_team
  on public.task_offers (team_id, created_at desc);

alter table public.task_offers enable row level security;

-- A rerun replaces any older policy set on this table.
do $$
declare
  target record;
begin
  for target in
    select policyname
    from pg_policies
    where schemaname = 'public'
      and tablename = 'task_offers'
  loop
    execute format('drop policy %I on public.task_offers', target.policyname);
  end loop;
end
$$;

create policy "deny oauth clients direct data api access" on public.task_offers
  as restrictive
  for all
  to authenticated
  using ((auth.jwt() ->> 'client_id') is null)
  with check ((auth.jwt() ->> 'client_id') is null);

-- Read: the person the task is offered to, the person who offered it, or an
-- active admin of the team. A plain member cannot read other people's offers.
create policy "task offers read by target, sender or team admins" on public.task_offers
  for select
  using (
    target_user_id = auth.uid()
    or created_by = auth.uid()
    or public.is_team_admin(team_id)
  );

-- The activity log now records the four offer actions. Find the old value list
-- by its content, so a differently named constraint is still replaced.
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
      'task_offer_cancelled'
    )
  );
