-- User-confirmed reusable place names for capture.
-- Deliberately stores no coordinates: a place is only a confirmed label,
-- optional matching keywords, and an optional user-authored note.
create table if not exists public.saved_places (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (length(btrim(name)) > 0),
  keywords text[] not null default '{}',
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists saved_places_user_normalized_name_unique
  on public.saved_places (user_id, lower(btrim(name)));

create index if not exists saved_places_user_created_at_idx
  on public.saved_places (user_id, created_at desc);

alter table public.saved_places enable row level security;

drop policy if exists "Users can read their saved places" on public.saved_places;
create policy "Users can read their saved places"
  on public.saved_places for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "Users can create their saved places" on public.saved_places;
create policy "Users can create their saved places"
  on public.saved_places for insert
  to authenticated
  with check (auth.uid() = user_id and length(btrim(name)) > 0);

drop policy if exists "Users can update their saved places" on public.saved_places;
create policy "Users can update their saved places"
  on public.saved_places for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id and length(btrim(name)) > 0);

drop policy if exists "Users can delete their saved places" on public.saved_places;
create policy "Users can delete their saved places"
  on public.saved_places for delete
  to authenticated
  using (auth.uid() = user_id);

grant select, insert, update, delete on public.saved_places to authenticated;

-- Preserve capture temporal intent across reloads without inventing calendar blocks.
alter table public.tasks add column if not exists time_role text;
alter table public.tasks drop constraint if exists tasks_time_role_check;
alter table public.tasks add constraint tasks_time_role_check
  check (time_role is null or time_role in ('act', 'event', 'deadline', 'arrival', 'unknown'));
