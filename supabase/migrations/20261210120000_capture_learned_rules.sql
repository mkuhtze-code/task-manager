-- Durable mirror of the personal speech model's learned rules.
-- Local learning stays the source of truth on the device; these rows make the
-- same evidence readable by server capture (email, agent proposals). The
-- interpretation layer still applies rules once, in interpretCapture.
create table if not exists public.capture_learned_rules (
  user_id uuid not null references auth.users(id) on delete cascade,
  source_token text not null check (length(source_token) >= 4),
  target_token text not null check (length(target_token) >= 4),
  origin text not null check (
    origin in ('explicit_correction', 'name_alias', 'repeated_usage')
  ),
  evidence_count integer not null default 1 check (evidence_count >= 1),
  updated_at timestamptz not null default now(),
  constraint capture_learned_rules_user_mapping_unique
    unique (user_id, source_token, target_token),
  constraint capture_learned_rules_not_identity
    check (lower(source_token) <> lower(target_token))
);

create index if not exists capture_learned_rules_user_source_idx
  on public.capture_learned_rules (user_id, source_token);

alter table public.capture_learned_rules enable row level security;

drop policy if exists "Users can read their capture learned rules" on public.capture_learned_rules;
create policy "Users can read their capture learned rules"
  on public.capture_learned_rules for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "Users can add their capture learned rules" on public.capture_learned_rules;
create policy "Users can add their capture learned rules"
  on public.capture_learned_rules for insert
  to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "Users can update their capture learned rules" on public.capture_learned_rules;
create policy "Users can update their capture learned rules"
  on public.capture_learned_rules for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users can delete their capture learned rules" on public.capture_learned_rules;
create policy "Users can delete their capture learned rules"
  on public.capture_learned_rules for delete
  to authenticated
  using (auth.uid() = user_id);

grant select, insert, update, delete on public.capture_learned_rules to authenticated;

comment on table public.capture_learned_rules is
  'Account-scoped learned capture rules mirrored from the personal speech model. Server capture reads these so typed, email and agent input share one learned lexicon.';
