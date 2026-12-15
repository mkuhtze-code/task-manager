-- Team work reports: the person doing assigned job or meeting work reports
-- back with a status, a note and an optional photo.
--
-- This adds one table. It does not change the rules on teams, team_members,
-- team_invites, team_activity, task_offers or team_work_assignments.
--
-- Safe to apply twice: the table and indexes use if not exists, every policy on
-- this table is cleared first, and the status check is part of table creation.

create table if not exists public.team_work_reports (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id) on delete cascade,
  assignment_id uuid not null references public.team_work_assignments(id) on delete cascade,
  reporter_id uuid not null references auth.users(id) on delete cascade,
  status text not null check (status in ('on_track', 'blocked', 'done')),
  note text,
  photo_path text,
  created_at timestamptz not null default now()
);

create index if not exists team_work_reports_by_team
  on public.team_work_reports (team_id, created_at desc);

create index if not exists team_work_reports_by_assignment
  on public.team_work_reports (assignment_id, created_at desc);

alter table public.team_work_reports enable row level security;

-- A rerun replaces any older policy set on this table.
do $$
declare
  target record;
begin
  for target in
    select policyname
    from pg_policies
    where schemaname = 'public'
      and tablename = 'team_work_reports'
  loop
    execute format('drop policy %I on public.team_work_reports', target.policyname);
  end loop;
end
$$;

create policy "deny oauth clients direct data api access"
  on public.team_work_reports
  as restrictive
  for all
  to authenticated
  using ((auth.jwt() ->> 'client_id') is null)
  with check ((auth.jwt() ->> 'client_id') is null);

-- Read: the reporter, the person who gave the work, or an active admin of the
-- team. A plain member cannot read another person's report.
create policy "team work reports read by reporter, sender or team admins"
  on public.team_work_reports
  for select
  using (
    reporter_id = auth.uid()
    or exists (
      select 1
      from public.team_work_assignments a
      where a.id = assignment_id
        and (
          a.target_user_id = auth.uid()
          or a.created_by = auth.uid()
          or public.is_team_admin(a.team_id)
        )
    )
  );
