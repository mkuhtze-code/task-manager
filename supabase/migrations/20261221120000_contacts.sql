-- One shared contact row per client. Name, phone and email live here once;
-- meetings link to the row now, and jobs will link to the same row later.
-- A per-meeting text field would drift, and the summary email must go to one
-- trusted address.

create table if not exists public.contacts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  phone text,
  email text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- One row per client name in a workspace, whatever the capitalisation.
create unique index if not exists contacts_user_name_uidx
  on public.contacts (user_id, lower(name));
create index if not exists contacts_user_id_idx on public.contacts (user_id);

alter table public.contacts enable row level security;

drop policy if exists "own contacts" on public.contacts;

create policy "own contacts" on public.contacts
  for all using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- A meeting may point at its client. Removing the contact detaches the meeting
-- instead of deleting it.
alter table public.meetings
  add column if not exists contact_id uuid references public.contacts(id) on delete set null;

create index if not exists meetings_contact_id_idx on public.meetings (contact_id);
