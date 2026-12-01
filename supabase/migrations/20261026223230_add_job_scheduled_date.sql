-- Add an explicit optional date to a Job without changing its existing lifecycle.
alter table public.jobs add column if not exists scheduled_date date;

create index if not exists jobs_user_id_scheduled_date_idx
  on public.jobs (user_id, scheduled_date)
  where scheduled_date is not null;
