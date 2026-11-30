-- Inbound email provenance on first-class work objects.
alter table public.jobs add column if not exists origin text not null default 'ui';
alter table public.meetings add column if not exists origin text not null default 'ui';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'jobs_origin_check' and conrelid = 'public.jobs'::regclass) then
    alter table public.jobs add constraint jobs_origin_check check (origin in ('ui', 'email', 'claude', 'agent'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'meetings_origin_check' and conrelid = 'public.meetings'::regclass) then
    alter table public.meetings add constraint meetings_origin_check check (origin in ('ui', 'email', 'claude', 'agent'));
  end if;
end $$;
