-- Fill the legacy `teams.created_by` column on team create.
--
-- The live project created `public.teams` before this repo did, with a
-- `created_by uuid not null` column. The team read model migration never
-- declared that column, so a fresh database had no such column and the live
-- rule made every team create fail with a not-null error.
--
-- The store now writes `created_by` with the owner id. This file declares the
-- column for a fresh database, relaxes the live rule and gives old rows their
-- owner as the creator.
--
-- Safe to apply twice. The table check keeps this file a no-op on a database
-- that has not run the team read model migration yet.

do $$
begin
  if to_regclass('public.teams') is null then
    return;
  end if;
  if not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'teams'
      and column_name = 'owner_id'
  ) then
    return;
  end if;

  execute 'alter table public.teams add column if not exists created_by uuid';

  execute 'update public.teams
           set created_by = owner_id
           where created_by is null
             and owner_id is not null';

  execute 'alter table public.teams alter column created_by drop not null';
end
$$;
