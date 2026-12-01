-- Durable, user-confirmed post-ASR corrections for workspace names.
-- A correction is promoted only after a proposal containing the corrected
-- workspace term has been explicitly accepted by the user.
create table if not exists public.capture_speech_dictionary (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  source_token text not null check (length(source_token) >= 4),
  target_token text not null check (length(target_token) >= 4),
  created_at timestamptz not null default now(),
  constraint capture_speech_dictionary_user_mapping_unique
    unique (user_id, source_token, target_token),
  constraint capture_speech_dictionary_not_identity
    check (lower(source_token) <> lower(target_token))
);

create index if not exists capture_speech_dictionary_user_source_idx
  on public.capture_speech_dictionary (user_id, source_token);

alter table public.capture_speech_dictionary enable row level security;

drop policy if exists "Users can read their capture speech dictionary" on public.capture_speech_dictionary;
create policy "Users can read their capture speech dictionary"
  on public.capture_speech_dictionary for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "Users can add their capture speech dictionary" on public.capture_speech_dictionary;
create policy "Users can add their capture speech dictionary"
  on public.capture_speech_dictionary for insert
  to authenticated
  with check (auth.uid() = user_id);

grant select, insert on public.capture_speech_dictionary to authenticated;

comment on table public.capture_speech_dictionary is
  'Account-scoped ASR correction dictionary. Rows are added only after explicit acceptance of a proposal containing the corrected workspace term.';
