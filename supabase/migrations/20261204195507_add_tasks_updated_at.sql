-- Keep task revision tokens reproducible in every environment.
-- Production previously received this column and trigger function outside committed migration history.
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

alter table public.tasks
  add column if not exists updated_at timestamptz not null default now();

drop trigger if exists tasks_set_updated_at on public.tasks;
create trigger tasks_set_updated_at
  before update on public.tasks
  for each row
  execute function public.set_updated_at();
