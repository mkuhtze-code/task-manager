-- Shared timestamp trigger used by versioned operational records.
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- Tasks are also versioned so lifecycle transitions can reject stale agent writes.
alter table public.tasks add column if not exists updated_at timestamptz not null default now();
drop trigger if exists tasks_set_updated_at on public.tasks;
create trigger tasks_set_updated_at before update on public.tasks for each row execute function public.set_updated_at();

-- Versioned entity revisions use updated_at as their optimistic-concurrency token.
alter table public.jobs add column if not exists updated_at timestamptz not null default now();
alter table public.meetings add column if not exists updated_at timestamptz not null default now();
alter table public.trips add column if not exists updated_at timestamptz not null default now();
alter table public.trip_days add column if not exists updated_at timestamptz not null default now();
alter table public.activities add column if not exists updated_at timestamptz not null default now();

drop trigger if exists jobs_set_updated_at on public.jobs;
create trigger jobs_set_updated_at before update on public.jobs for each row execute function public.set_updated_at();
drop trigger if exists meetings_set_updated_at on public.meetings;
create trigger meetings_set_updated_at before update on public.meetings for each row execute function public.set_updated_at();
drop trigger if exists trips_set_updated_at on public.trips;
create trigger trips_set_updated_at before update on public.trips for each row execute function public.set_updated_at();
drop trigger if exists trip_days_set_updated_at on public.trip_days;
create trigger trip_days_set_updated_at before update on public.trip_days for each row execute function public.set_updated_at();
drop trigger if exists activities_set_updated_at on public.activities;
create trigger activities_set_updated_at before update on public.activities for each row execute function public.set_updated_at();

alter table public.subtasks add column if not exists updated_at timestamptz not null default now();
alter table public.integration_proposals add column if not exists updated_at timestamptz not null default now();
drop trigger if exists subtasks_set_updated_at on public.subtasks;
create trigger subtasks_set_updated_at before update on public.subtasks for each row execute function public.set_updated_at();
drop trigger if exists integration_proposals_set_updated_at on public.integration_proposals;
create trigger integration_proposals_set_updated_at before update on public.integration_proposals for each row execute function public.set_updated_at();

-- Durable idempotency receipts for authenticated operational writes.
create table if not exists public.dokkit_operational_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  request_id uuid not null,
  operation text not null,
  entity_id uuid not null,
  result jsonb not null,
  created_at timestamptz not null default now(),
  constraint dokkit_operational_requests_user_request_unique unique (user_id, request_id)
);

create index if not exists dokkit_operational_requests_created_at_idx
  on public.dokkit_operational_requests (created_at desc);

alter table public.dokkit_operational_requests enable row level security;
revoke all on table public.dokkit_operational_requests from public, anon, authenticated;
grant all on table public.dokkit_operational_requests to service_role;

-- The MCP/API server calls this SECURITY DEFINER function with its service role.
-- The per-user transaction lock serializes lifecycle changes and enforces one active task.
create or replace function public.dokkit_task_lifecycle(
  p_user_id uuid,
  p_task_id uuid,
  p_action text,
  p_request_id uuid,
  p_now timestamptz,
  p_expected_updated_at timestamptz default null,
  p_expected_status text default null,
  p_expected_started_at timestamptz default null,
  p_actual_mins integer default null
) returns jsonb
language plpgsql
security invoker
set search_path = pg_catalog, public
as $$
declare
  v_task public.tasks%rowtype;
  v_saved public.dokkit_operational_requests%rowtype;
  v_result jsonb;
  v_now timestamptz := coalesce(p_now, now());
  v_elapsed numeric := 0;
  v_logged numeric := 0;
  v_already boolean := false;
begin
  if p_user_id is null or p_task_id is null or p_request_id is null then
    raise exception 'A user, task and request id are required.' using errcode = '22023';
  end if;
  if p_action is null or p_action not in ('start', 'stop', 'complete') then
    raise exception 'Unsupported task lifecycle action.' using errcode = '22023';
  end if;
  if p_action = 'complete' and p_actual_mins < 0 then
    raise exception 'Completion requires a non-negative actual duration.' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text, 0));

  select * into v_saved
  from public.dokkit_operational_requests
  where user_id = p_user_id and request_id = p_request_id;
  if found then
    if v_saved.operation <> ('task_' || p_action) or v_saved.entity_id <> p_task_id then
      raise exception 'This requestId was already used for a different operation.' using errcode = '23505';
    end if;
    return jsonb_set(jsonb_set(v_saved.result, '{alreadyApplied}', 'true'::jsonb, true), '{requestReplay}', 'true'::jsonb, true);
  end if;

  select * into v_task
  from public.tasks
  where id = p_task_id and user_id = p_user_id
  for update;
  if not found then
    raise exception 'Task not found in this workspace.' using errcode = 'P0002';
  end if;

  -- Repeated requests in the target state are harmless, even with a fresh request id.
  if p_action = 'start' and v_task.status = 'active' and v_task.started_at is not null then
    v_already := true;
  elsif p_action = 'stop' and v_task.status = 'pending' and v_task.started_at is null then
    v_already := true;
  elsif p_action = 'complete' and v_task.status = 'done' then
    v_already := true;
  else
    if p_expected_updated_at is not null and v_task.updated_at is distinct from p_expected_updated_at then
      raise exception 'Task changed before this operation. Refresh the task and try again.' using errcode = '40001';
    end if;
    if p_expected_status is not null and v_task.status is distinct from p_expected_status then
      raise exception 'Task status changed before this operation. Refresh the task and try again.' using errcode = '40001';
    end if;
    if v_task.started_at is distinct from p_expected_started_at then
      raise exception 'Task timer changed before this operation. Refresh the task and try again.' using errcode = '40001';
    end if;

    if p_action = 'start' then
      if v_task.status <> 'pending' then
        raise exception 'Only a pending task can be started.' using errcode = '22023';
      end if;
      if exists (
        select 1 from public.tasks
        where user_id = p_user_id and status = 'active' and id <> p_task_id
      ) then
        raise exception 'Another task is already active. Stop it before starting this task.' using errcode = '23514';
      end if;
      update public.tasks set
        status = 'active', started_at = v_now, updated_at = v_now,
        near_notified = false, over_notified = false, last_overdue_ping_at = null
      where id = p_task_id and user_id = p_user_id
      returning * into v_task;
    elsif p_action = 'stop' then
      if v_task.status <> 'active' or v_task.started_at is null then
        raise exception 'Only an active task with a running timer can be stopped.' using errcode = '22023';
      end if;
      v_elapsed := greatest(0, extract(epoch from (v_now - v_task.started_at)) / 60.0);
      v_logged := coalesce(v_task.logged_mins, 0) + v_elapsed;
      update public.tasks set status = 'pending', started_at = null, logged_mins = v_logged, updated_at = v_now
      where id = p_task_id and user_id = p_user_id
      returning * into v_task;
    elsif p_action = 'complete' then
      if v_task.status not in ('pending', 'active') then
        raise exception 'Only an open task can be completed.' using errcode = '22023';
      end if;
      if v_task.status = 'active' then
        if v_task.started_at is null then
          raise exception 'Active task has no start time; refresh before completing.' using errcode = '22023';
        end if;
        v_elapsed := greatest(0, extract(epoch from (v_now - v_task.started_at)) / 60.0);
      end if;
      v_logged := coalesce(v_task.logged_mins, 0) + v_elapsed;
      update public.tasks set
        status = 'done', started_at = null, logged_mins = v_logged, updated_at = v_now,
        actual_mins = p_actual_mins, completed_at = v_now
      where id = p_task_id and user_id = p_user_id
      returning * into v_task;
    end if;
  end if;

  v_result := jsonb_build_object(
    'action', p_action,
    'taskId', p_task_id,
    'alreadyApplied', v_already,
    'measuredMins', case when p_action in ('stop', 'complete') then round(coalesce(v_task.logged_mins, 0)) else null end
  );
  insert into public.dokkit_operational_requests (user_id, request_id, operation, entity_id, result)
  values (p_user_id, p_request_id, 'task_' || p_action, p_task_id, v_result);
  return v_result;
end;
$$;

revoke all on function public.dokkit_task_lifecycle(uuid, uuid, text, uuid, timestamptz, timestamptz, text, timestamptz, integer) from public, anon, authenticated;
grant execute on function public.dokkit_task_lifecycle(uuid, uuid, text, uuid, timestamptz, timestamptz, text, timestamptz, integer) to service_role;
