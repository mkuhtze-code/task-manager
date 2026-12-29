-- Dokkit speed query-plan check (read only).
-- Run in the production Supabase SQL editor, as the database owner.
-- Replace OWNER_USER_ID with one real account id, ideally the owner's.
-- Do not run CREATE INDEX from this file. It only collects plans and indexes.
--
-- Read each plan for:
--   * Seq Scan on tasks, meetings, calendar_events, trip_days, trips,
--     activities, meeting_participants, or team_work_reports
--   * rows removed by filter (large "Rows Removed by Filter")
--   * shared hit/read blocks and Execution Time
-- If a plan still shows a slow scan after these checks, add one focused
-- CREATE INDEX CONCURRENTLY migration for that query only.

-- Replace OWNER_USER_ID below with the real account uuid before running.
-- This file uses plain SQL so it also works in the Supabase SQL editor.

-- === Existing indexes on speed-critical tables ===
select tablename, indexname, indexdef
from pg_indexes
where schemaname = 'public'
  and tablename in (
    'tasks', 'meetings', 'calendar_events', 'jobs', 'trip_days', 'trips',
    'activities', 'meeting_participants', 'meeting_actions',
    'waiting_items', 'team_work_reports', 'team_work_assignments', 'task_offers'
  )
order by tablename, indexname;

-- === 1. Today: open tasks ===
explain (analyze, buffers, format text)
select id, text, status, estimate_mins, logged_mins, started_at, due_today,
       order_index, created_at, surface_date, due_date, intended_time,
       location_text, lat, lng, requires_visit, job_id, original_input,
       info, time_role, trigger_condition, depends_on_task_id
from public.tasks
where user_id = 'OWNER_USER_ID'::uuid
  and status <> 'done'
order by order_index asc;

-- === 2. Today: untimed, today, and horizon meetings ===
with bounds as (
  select date_trunc('day', now()) as day_start,
         date_trunc('day', now()) + interval '1 day' as next_day,
         date_trunc('day', now()) + interval '15 days' as horizon_end
)
select 1;

explain (analyze, buffers, format text)
select id, text, kind, status, duration_mins, start_time, planned_date,
       source, job_id, location_text, lat, lng, notes, details, updated_at
from public.meetings
where user_id = 'OWNER_USER_ID'::uuid
  and (
    start_time is null
    or (
      start_time >= date_trunc('day', now())
      and start_time < date_trunc('day', now()) + interval '15 days'
    )
  );

-- === 3. Today: calendar events for today and horizon ===
explain (analyze, buffers, format text)
select id, title, start_at, end_at, all_day, location, status
from public.calendar_events
where user_id = 'OWNER_USER_ID'::uuid
  and status <> 'cancelled'
  and (
    start_at < date_trunc('day', now()) + interval '15 days'
    or end_at > date_trunc('day', now())
  );

-- === 4. Today: future trip days and trips ===
explain (analyze, buffers, format text)
select id, trip_id, date
from public.trip_days
where date >= (date_trunc('day', now()) + interval '1 day')::date
  and date < (date_trunc('day', now()) + interval '15 days')::date;

explain (analyze, buffers, format text)
select id, name, start_date, end_date, intent
from public.trips
where start_date <= (date_trunc('day', now()) + interval '15 days')::date
  and end_date >= (date_trunc('day', now()) + interval '1 day')::date;

-- === 5. Future activities for the same trip days ===
explain (analyze, buffers, format text)
select id, text, activity_type, fixed_time, time_type, location_text,
       trip_day_id, status, stop_kind, presence, estimate_mins, job_id
from public.activities
where user_id = 'OWNER_USER_ID'::uuid
  and trip_day_id in (
    select id from public.trip_days
    where date >= (date_trunc('day', now()) + interval '1 day')::date
      and date < (date_trunc('day', now()) + interval '15 days')::date
  );

-- === 6. Meetings list ===
explain (analyze, buffers, format text)
select *
from public.meetings
where user_id = 'OWNER_USER_ID'::uuid
  and source <> 'outlook'
order by created_at desc;

-- === 7. Meetings list: calendar events in the year window ===
explain (analyze, buffers, format text)
select id, title, start_at, end_at, all_day, location, status
from public.calendar_events
where user_id = 'OWNER_USER_ID'::uuid
  and status <> 'cancelled'
  and start_at < now() + interval '365 days'
  and end_at > now() - interval '30 days'
order by start_at asc;

-- === 8. Waits: evidence by listed ids ===
explain (analyze, buffers, format text)
select id, status, completed_at, job_id
from public.tasks
where id in (
  select source_id from public.waiting_items
  where user_id = 'OWNER_USER_ID'::uuid and source_type = 'task' and source_id is not null
);

explain (analyze, buffers, format text)
select assignment_id, created_at, status
from public.team_work_reports
where assignment_id in (
  select id from public.team_work_assignments
  where target_user_id = 'OWNER_USER_ID'::uuid
)
  and status = 'done';

explain (analyze, buffers, format text)
select id, text, status, job_id, start_time, updated_at
from public.meetings
where user_id = 'OWNER_USER_ID'::uuid
  and id in (
    select source_id from public.waiting_items
    where user_id = 'OWNER_USER_ID'::uuid and source_type = 'meeting' and source_id is not null
  );

explain (analyze, buffers, format text)
select meeting_id, name
from public.meeting_participants
where user_id = 'OWNER_USER_ID'::uuid
  and meeting_id in (
    select source_id from public.waiting_items
    where user_id = 'OWNER_USER_ID'::uuid and source_type = 'meeting' and source_id is not null
  );

-- === 9. Waits: open rows and recent statement timing summary ===
explain (analyze, buffers, format text)
select *
from public.waiting_items
where user_id = 'OWNER_USER_ID'::uuid
  and closed_at is null
  and resolved_at is null;

-- If pg_stat_statements is installed, this shows the slowest real statements.
select calls, round(mean_exec_time::numeric, 2) as mean_ms,
       round(total_exec_time::numeric, 2) as total_ms, rows, query
from pg_stat_statements
where query ilike any (array['%from public.tasks%', '%from public.meetings%', '%from public.calendar_events%'])
order by mean_exec_time desc
limit 25;
