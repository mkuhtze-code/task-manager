-- Waits the owner has recorded: what is waiting, who it waits on, and the
-- dates the owner chose. Wait rows are service-role only; the app reads and
-- writes them through authenticated API routes. No inferred wait is stored
-- here; inferred waits come from real team rows at read time.

create table if not exists public.waiting_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 200),
  kind text not null check (kind in ('quote', 'email', 'team_task', 'meeting_ask', 'other')),
  waiting_on text not null check (char_length(btrim(waiting_on)) between 1 and 200),
  since_date date,
  follow_up_on date,
  follow_up_default text check (follow_up_default in ('task', 'email', 'message')),
  note text check (note is null or char_length(note) <= 1000),
  source_type text check (source_type in ('job', 'task', 'meeting', 'offer', 'assignment', 'other')),
  source_id uuid,
  follow_up_task_id uuid references public.tasks(id) on delete set null,
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists waiting_items_user_open_idx
  on public.waiting_items (user_id, resolved_at, created_at desc);

alter table public.waiting_items enable row level security;
revoke all on table public.waiting_items from public, anon, authenticated;
grant select, insert, update, delete on table public.waiting_items to service_role;
