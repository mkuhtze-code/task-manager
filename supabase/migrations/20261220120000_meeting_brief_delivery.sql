alter table public.meetings add column if not exists brief_delivery text
  check (brief_delivery is null or brief_delivery in ('on_demand', 'before', 'morning'));

-- Backfill: existing rows default to on-demand (null reads as on_demand).