-- MCP expansion: job lifecycle, task priority, append-only task notes,
-- task reopen, and owner-only agent-task delete with audit and undo.
-- Additive and safe to apply twice.

alter table public.jobs add column if not exists status text not null default 'open';
alter table public.jobs add column if not exists closed_at timestamptz;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.jobs'::regclass
      and conname = 'jobs_status_check'
  ) then
    alter table public.jobs
      add constraint jobs_status_check check (status in ('open', 'closed'));
  end if;
end
$$;

alter table public.tasks add column if not exists priority smallint not null default 0;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.tasks'::regclass
      and conname = 'tasks_priority_check'
  ) then
    alter table public.tasks
      add constraint tasks_priority_check check (priority between 0 and 3);
  end if;
end
$$;

create index if not exists jobs_user_status_idx
  on public.jobs (user_id, status, created_at desc);

create table if not exists public.dokkit_agent_task_deletions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  token_id uuid references public.integration_tokens(id) on delete set null,
  auth_method text,
  request_id uuid not null,
  task_id uuid not null,
  snapshot jsonb not null,
  reason text,
  original_created_via text,
  deleted_at timestamptz not null default now(),
  undone_at timestamptz,
  undone_request_id uuid,
  constraint dokkit_agent_task_deletions_user_request_unique unique (user_id, request_id)
);

create index if not exists dokkit_agent_task_deletions_user_deleted_idx
  on public.dokkit_agent_task_deletions (user_id, deleted_at desc);

alter table public.dokkit_agent_task_deletions enable row level security;
revoke all on table public.dokkit_agent_task_deletions from public, anon, authenticated;
grant select, insert, update on table public.dokkit_agent_task_deletions to service_role;

-- Append one note line to tasks.info. Existing notes are never replaced.
create or replace function public.dokkit_append_task_note(
  p_user_id uuid,
  p_task_id uuid,
  p_request_id uuid,
  p_note text,
  p_expected_updated_at timestamptz default null,
  p_now timestamptz default null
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
begin
  if p_user_id is null or p_task_id is null or p_request_id is null then
    raise exception 'A user, task and request id are required.' using errcode = '22023';
  end if;
  if p_note is null or length(btrim(p_note)) = 0 or length(p_note) > 2000 then
    raise exception 'A note must contain 1–2000 characters.' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text, 0));

  select * into v_saved
  from public.dokkit_operational_requests
  where user_id = p_user_id and request_id = p_request_id;
  if found then
    if v_saved.operation <> 'task_append_note' or v_saved.entity_id <> p_task_id then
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
  if v_task.status in ('done', 'completed', 'closed') then
    raise exception 'Completed tasks cannot receive notes.' using errcode = '22023';
  end if;
  if p_expected_updated_at is not null and v_task.updated_at is distinct from p_expected_updated_at then
    raise exception 'Task changed before this operation. Refresh the task and try again.' using errcode = '40001';
  end if;

  update public.tasks
  set info = case
        when coalesce(info, '') = '' then p_note
        else info || E'\n' || p_note
      end,
      updated_at = v_now
  where id = p_task_id and user_id = p_user_id
  returning * into v_task;

  v_result := jsonb_build_object(
    'alreadyApplied', false,
    'requestReplay', false,
    'taskId', p_task_id,
    'task', to_jsonb(v_task)
  );
  insert into public.dokkit_operational_requests (user_id, request_id, operation, entity_id, result)
  values (p_user_id, p_request_id, 'task_append_note', p_task_id, v_result);
  return v_result;
end;
$$;

-- Reopen a completed task. Measured logs are kept. Completion state resets.
create or replace function public.dokkit_task_reopen(
  p_user_id uuid,
  p_task_id uuid,
  p_request_id uuid,
  p_now timestamptz default null,
  p_expected_updated_at timestamptz default null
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
  v_already boolean := false;
begin
  if p_user_id is null or p_task_id is null or p_request_id is null then
    raise exception 'A user, task and request id are required.' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text, 0));

  select * into v_saved
  from public.dokkit_operational_requests
  where user_id = p_user_id and request_id = p_request_id;
  if found then
    if v_saved.operation <> 'task_reopen' or v_saved.entity_id <> p_task_id then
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

  if v_task.status = 'pending' and v_task.completed_at is null then
    v_already := true;
  else
    if v_task.status <> 'done' then
      raise exception 'Only a completed task can be reopened.' using errcode = '22023';
    end if;
    if p_expected_updated_at is not null and v_task.updated_at is distinct from p_expected_updated_at then
      raise exception 'Task changed before this operation. Refresh the task and try again.' using errcode = '40001';
    end if;
    update public.tasks
    set status = 'pending', started_at = null, completed_at = null, actual_mins = null, updated_at = v_now
    where id = p_task_id and user_id = p_user_id
    returning * into v_task;
  end if;

  v_result := jsonb_build_object(
    'action', 'reopen',
    'taskId', p_task_id,
    'alreadyApplied', v_already,
    'measuredMins', null
  );
  insert into public.dokkit_operational_requests (user_id, request_id, operation, entity_id, result)
  values (p_user_id, p_request_id, 'task_reopen', p_task_id, v_result);
  return v_result;
end;
$$;

-- Owner-only delete for tasks created by the agent. Snapshot first, then delete.
create or replace function public.dokkit_delete_agent_task(
  p_user_id uuid,
  p_task_id uuid,
  p_request_id uuid,
  p_expected_updated_at timestamptz,
  p_reason text default null,
  p_token_id uuid default null,
  p_auth_method text default null,
  p_now timestamptz default null
) returns jsonb
language plpgsql
security invoker
set search_path = pg_catalog, public
as $$
declare
  v_task public.tasks%rowtype;
  v_saved public.dokkit_operational_requests%rowtype;
  v_subtasks jsonb;
  v_timelogs jsonb;
  v_snapshot jsonb;
  v_deletion_id uuid;
  v_result jsonb;
  v_now timestamptz := coalesce(p_now, now());
begin
  if p_user_id is null or p_task_id is null or p_request_id is null then
    raise exception 'A user, task and request id are required.' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text, 0));

  select * into v_saved
  from public.dokkit_operational_requests
  where user_id = p_user_id and request_id = p_request_id;
  if found then
    if v_saved.operation <> 'task_delete_agent' or v_saved.entity_id <> p_task_id then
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
  if v_task.created_via is null or v_task.created_via not in ('claude', 'agent') then
    raise exception 'Only tasks created by the agent can be deleted. Real user tasks are never deleted.' using errcode = '22023';
  end if;
  if v_task.status = 'active' or v_task.started_at is not null then
    raise exception 'Stop the active task timer before deleting it.' using errcode = '22023';
  end if;
  if p_expected_updated_at is null or v_task.updated_at is distinct from p_expected_updated_at then
    raise exception 'Task changed before this operation. Refresh the task and try again.' using errcode = '40001';
  end if;
  if exists (
    select 1 from public.task_offers
    where resulting_task_id = p_task_id or source_task_id = p_task_id
  ) then
    raise exception 'This task is linked to team work and cannot be deleted here.' using errcode = '22023';
  end if;

  v_subtasks := coalesce((
    select jsonb_agg(to_jsonb(s)) from public.subtasks s
    where s.task_id = p_task_id and s.user_id = p_user_id
  ), '[]'::jsonb);
  v_timelogs := coalesce((
    select jsonb_agg(to_jsonb(t)) from public.time_logs t
    where t.task_id = p_task_id and t.user_id = p_user_id
  ), '[]'::jsonb);
  v_snapshot := jsonb_build_object(
    'task', to_jsonb(v_task),
    'subtasks', v_subtasks,
    'timeLogs', v_timelogs
  );

  insert into public.dokkit_agent_task_deletions (
    user_id, token_id, auth_method, request_id, task_id, snapshot, reason, original_created_via, deleted_at
  ) values (
    p_user_id, p_token_id, p_auth_method, p_request_id, p_task_id, v_snapshot,
    nullif(btrim(coalesce(p_reason, '')), ''), v_task.created_via, v_now
  ) returning id into v_deletion_id;

  delete from public.tasks where id = p_task_id and user_id = p_user_id;

  v_result := jsonb_build_object(
    'deleted', true,
    'alreadyApplied', false,
    'requestReplay', false,
    'deletionId', v_deletion_id,
    'taskId', p_task_id,
    'createdVia', v_task.created_via
  );
  insert into public.dokkit_operational_requests (user_id, request_id, operation, entity_id, result)
  values (p_user_id, p_request_id, 'task_delete_agent', p_task_id, v_result);
  return v_result;
end;
$$;

-- Restore one audited agent-task deletion. Refuses if the task id was reused.
create or replace function public.dokkit_undo_agent_task_delete(
  p_user_id uuid,
  p_deletion_id uuid,
  p_request_id uuid,
  p_now timestamptz default null
) returns jsonb
language plpgsql
security invoker
set search_path = pg_catalog, public
as $$
declare
  v_deletion public.dokkit_agent_task_deletions%rowtype;
  v_saved public.dokkit_operational_requests%rowtype;
  v_restored public.tasks%rowtype;
  v_result jsonb;
  v_now timestamptz := coalesce(p_now, now());
begin
  if p_user_id is null or p_deletion_id is null or p_request_id is null then
    raise exception 'A user, deletion and request id are required.' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text, 0));

  select * into v_saved
  from public.dokkit_operational_requests
  where user_id = p_user_id and request_id = p_request_id;
  if found then
    if v_saved.operation <> 'task_undo_delete' or v_saved.entity_id <> p_deletion_id then
      raise exception 'This requestId was already used for a different operation.' using errcode = '23505';
    end if;
    return jsonb_set(jsonb_set(v_saved.result, '{alreadyApplied}', 'true'::jsonb, true), '{requestReplay}', 'true'::jsonb, true);
  end if;

  select * into v_deletion
  from public.dokkit_agent_task_deletions
  where id = p_deletion_id and user_id = p_user_id
  for update;
  if not found then
    raise exception 'Deletion audit record not found in this workspace.' using errcode = 'P0002';
  end if;
  if v_deletion.undone_at is not null then
    raise exception 'This agent-task deletion was already undone.' using errcode = '22023';
  end if;
  if exists (select 1 from public.tasks where id = v_deletion.task_id) then
    raise exception 'A task with the original id exists again. Undo stopped without changing it.' using errcode = '23505';
  end if;

  insert into public.tasks
  select * from jsonb_populate_record(null::public.tasks, v_deletion.snapshot->'task')
  returning * into v_restored;

  insert into public.subtasks
  select * from jsonb_populate_recordset(null::public.subtasks, v_deletion.snapshot->'subtasks');

  update public.time_logs t
  set task_id = v_restored.id
  where t.user_id = p_user_id
    and t.task_id is null
    and t.id in (
      select (entry->>'id')::uuid
      from jsonb_array_elements(v_deletion.snapshot->'timeLogs') entry
    );

  update public.dokkit_agent_task_deletions
  set undone_at = v_now, undone_request_id = p_request_id
  where id = v_deletion.id and user_id = p_user_id;

  v_result := jsonb_build_object(
    'restored', true,
    'alreadyApplied', false,
    'requestReplay', false,
    'deletionId', v_deletion.id,
    'taskId', v_restored.id,
    'task', to_jsonb(v_restored)
  );
  insert into public.dokkit_operational_requests (user_id, request_id, operation, entity_id, result)
  values (p_user_id, p_request_id, 'task_undo_delete', v_deletion.id, v_result);
  return v_result;
end;
$$;

revoke all on function public.dokkit_append_task_note(uuid, uuid, uuid, text, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.dokkit_append_task_note(uuid, uuid, uuid, text, timestamptz, timestamptz) to service_role;

revoke all on function public.dokkit_task_reopen(uuid, uuid, uuid, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.dokkit_task_reopen(uuid, uuid, uuid, timestamptz, timestamptz) to service_role;

revoke all on function public.dokkit_delete_agent_task(uuid, uuid, uuid, timestamptz, text, uuid, text, timestamptz) from public, anon, authenticated;
grant execute on function public.dokkit_delete_agent_task(uuid, uuid, uuid, timestamptz, text, uuid, text, timestamptz) to service_role;

revoke all on function public.dokkit_undo_agent_task_delete(uuid, uuid, uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.dokkit_undo_agent_task_delete(uuid, uuid, uuid, timestamptz) to service_role;
