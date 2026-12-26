-- Tutorial progress for the in-app Help area.
--
-- One row per completed step, scoped to the signed-in account so progress
-- survives reinstall, a new phone or a fresh sign-in. RLS lets a person read
-- and write only their own rows. No service-role read or write is needed.

create table if not exists public.tutorial_progress (
  user_id uuid not null references auth.users(id) on delete cascade,
  tutorial_slug text not null check (char_length(tutorial_slug) between 1 and 120),
  step_id text not null check (char_length(step_id) between 1 and 120),
  completed_at timestamptz not null default now(),
  primary key (user_id, tutorial_slug, step_id)
);

alter table public.tutorial_progress enable row level security;

drop policy if exists "tutorial progress own rows" on public.tutorial_progress;
create policy "tutorial progress own rows" on public.tutorial_progress
  for all to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- OAuth clients keep direct data API access denied, matching the other
-- user-owned tables.
drop policy if exists "deny oauth clients direct data api access" on public.tutorial_progress;
create policy "deny oauth clients direct data api access" on public.tutorial_progress
  as restrictive for all to authenticated
  using ((auth.jwt() ->> 'client_id') is null)
  with check ((auth.jwt() ->> 'client_id') is null);

grant select, insert, update, delete on public.tutorial_progress to authenticated;
