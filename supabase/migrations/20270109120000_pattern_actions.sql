-- Patterns — owner-confirmed changes and quiet archive.
--
-- One row per pattern the owner acted on:
--   * duration_rule — a standing default the capture suggestion uses
--   * weekday_task  — a task added to a better day (payload.task_id)
--   * dismissed     — hidden as not true, restorable from the archive
--
-- Undo deletes the row (and any task created by a weekday_task). Rows are
-- owner-scoped by RLS; no team role can read or write another owner's rows.
-- This table is additive: if it is missing, Patterns and capture still work.

create table if not exists public.pattern_actions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  pattern_key text not null check (length(pattern_key) >= 1),
  kind text not null check (kind in ('duration_rule', 'weekday_task', 'dismissed')),
  label text not null default '',
  summary text not null default '',
  payload jsonb not null default '{}'::jsonb,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint pattern_actions_payload_object_check
    check (jsonb_typeof(payload) = 'object'),
  constraint pattern_actions_user_pattern_unique
    unique (user_id, pattern_key)
);

create index if not exists pattern_actions_user_active_idx
  on public.pattern_actions (user_id, active);

alter table public.pattern_actions enable row level security;

drop policy if exists "Users can read their pattern actions" on public.pattern_actions;
create policy "Users can read their pattern actions"
  on public.pattern_actions for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "Users can add their pattern actions" on public.pattern_actions;
create policy "Users can add their pattern actions"
  on public.pattern_actions for insert
  to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "Users can update their pattern actions" on public.pattern_actions;
create policy "Users can update their pattern actions"
  on public.pattern_actions for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users can delete their pattern actions" on public.pattern_actions;
create policy "Users can delete their pattern actions"
  on public.pattern_actions for delete
  to authenticated
  using (auth.uid() = user_id);

revoke all on public.pattern_actions from anon;
grant select, insert, update, delete on public.pattern_actions to authenticated;

comment on table public.pattern_actions is
  'Owner-scoped pattern decisions: standing duration rules, weekday plan tasks and dismissed patterns. Undo removes the row and reverses its task.';
