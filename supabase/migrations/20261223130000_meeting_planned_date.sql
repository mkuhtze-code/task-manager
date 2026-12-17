-- Day-only meetings keep a planned calendar day without a fixed clock time.
-- Additive: existing timed and untimed meetings keep planned_date = null.

alter table public.meetings
  add column if not exists planned_date date;

comment on column public.meetings.planned_date is
  'Optional local calendar day (YYYY-MM-DD) for a day-only commitment with no fixed start_time.';

create index if not exists meetings_user_planned_date_idx
  on public.meetings (user_id, planned_date)
  where planned_date is not null;
