-- Claude / external-agent access to the Dokkit day ledger.
-- Tokens and pending proposals are service-role-only; no browser key exposure.
create table if not exists public.integration_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null default 'Claude',
  token_hash text not null unique,
  scopes text[] not null default array['day:read','proposals:write','proposals:commit']::text[],
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  expires_at timestamptz,
  revoked_at timestamptz
);

create index if not exists integration_tokens_user_active_idx
  on public.integration_tokens(user_id, created_at desc)
  where revoked_at is null;

create table if not exists public.integration_proposals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  token_id uuid references public.integration_tokens(id) on delete set null,
  source text not null check (source in ('claude','agent')),
  raw_text text not null,
  proposals jsonb not null,
  status text not null default 'needs_review' check (status in ('needs_review','approved','committed','expired','cancelled')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '24 hours'),
  approved_at timestamptz,
  committed_at timestamptz
);

create index if not exists integration_proposals_user_pending_idx
  on public.integration_proposals(user_id, created_at desc)
  where status = 'needs_review';

alter table public.tasks
  add column if not exists created_via text;

alter table public.integration_tokens enable row level security;
alter table public.integration_proposals enable row level security;

-- New public-schema tables are deliberately not granted to anon/authenticated.
-- Supabase no longer auto-exposes new public tables on newer projects; explicitly
-- grant only the server role used by supabaseAdmin.
revoke all on table public.integration_tokens, public.integration_proposals from anon, authenticated;
grant select, insert, update, delete on table public.integration_tokens, public.integration_proposals to service_role;

-- Deliberately no authenticated policies. Only the server's service-role client
-- may inspect credentials or proposal batches; service-role keys never reach clients.
