-- Persist deterministic temporal intent without turning event times into calendar blocks.
alter table public.tasks add column if not exists time_role text;

alter table public.tasks drop constraint if exists tasks_time_role_check;
alter table public.tasks add constraint tasks_time_role_check
  check (time_role is null or time_role in ('act', 'event', 'deadline', 'arrival', 'unknown'));
