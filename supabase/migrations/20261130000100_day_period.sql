-- Explicit period placement for the desktop day ledger.
-- A period is a human-selected segment, not an inferred clock time.
alter table public.tasks
  add column if not exists day_period text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'tasks_day_period_check'
      and conrelid = 'public.tasks'::regclass
  ) then
    alter table public.tasks
      add constraint tasks_day_period_check
      check (day_period is null or day_period in ('morning', 'midday', 'afternoon', 'evening'));
  end if;
end $$;
