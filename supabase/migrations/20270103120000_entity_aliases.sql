-- Job name recognition memory (confirmed alias → Job).
-- The table was added to the baseline schema without a migration, so live
-- databases that started from an older baseline can miss it or its newer
-- columns. This migration is safe to run on a database that already has it.

create table if not exists public.entity_aliases (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  alias text not null,
  entity_type text not null default 'job',
  entity_id uuid not null references public.jobs(id) on delete cascade,
  source text not null default 'user_confirmed',
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.entity_aliases
  add column if not exists source text not null default 'user_confirmed',
  add column if not exists active boolean not null default true,
  add column if not exists created_at timestamptz not null default now(),
  add column if not exists updated_at timestamptz not null default now();

alter table public.entity_aliases enable row level security;

do $$
begin
  begin
    drop policy if exists "own entity aliases" on public.entity_aliases;
  exception when undefined_object then
    null;
  end;

  create policy "own entity aliases" on public.entity_aliases
    for all using (auth.uid() = user_id)
    with check (auth.uid() = user_id);
end $$;

create unique index if not exists entity_aliases_user_alias_entity_idx
  on public.entity_aliases (user_id, alias, entity_type, entity_id);
create index if not exists entity_aliases_user_id_idx
  on public.entity_aliases (user_id);
create index if not exists entity_aliases_user_alias_idx
  on public.entity_aliases (user_id, alias, entity_type);
