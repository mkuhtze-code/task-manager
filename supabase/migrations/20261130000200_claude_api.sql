-- Scoped machine credentials and short-lived, review-first Claude proposals.
create table if not exists public.claude_api_keys (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  label text not null check (char_length(label) between 1 and 80),
  key_hash text not null unique,
  scopes text[] not null default array['read:day', 'read:jobs', 'write:proposals', 'write:commit']::text[],
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at timestamptz
);
create index if not exists claude_api_keys_user_created_idx
  on public.claude_api_keys (user_id, created_at desc);

create table if not exists public.claude_proposals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  api_key_id uuid references public.claude_api_keys(id) on delete set null,
  raw_text text not null,
  context_date date not null,
  proposals jsonb not null,
  status text not null default 'pending' check (status in ('pending', 'committed', 'expired')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '24 hours')
);
create index if not exists claude_proposals_user_pending_idx
  on public.claude_proposals (user_id, created_at desc)
  where status = 'pending';

create table if not exists public.claude_api_audit (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  api_key_id uuid references public.claude_api_keys(id) on delete set null,
  action text not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists claude_api_audit_user_created_idx
  on public.claude_api_audit (user_id, created_at desc);

alter table public.claude_api_keys enable row level security;
alter table public.claude_proposals enable row level security;
alter table public.claude_api_audit enable row level security;
revoke all on public.claude_api_keys, public.claude_proposals, public.claude_api_audit from anon, authenticated;
grant all on public.claude_api_keys, public.claude_proposals, public.claude_api_audit to service_role;
