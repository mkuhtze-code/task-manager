-- Preserve event-based follow-up conditions without inventing calendar dates.
alter table public.tasks
  add column if not exists trigger_condition text;

alter table public.tasks
  drop constraint if exists tasks_time_role_check;

alter table public.tasks
  add constraint tasks_time_role_check
  check (time_role is null or time_role in ('act', 'event', 'deadline', 'arrival', 'conditional', 'unknown'));
