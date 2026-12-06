-- Configurable Google Drive workspace for Jobs.
-- Drive IDs, not folder names or reconstructed paths, are the stable references.
-- OAuth credentials are server-only: this table intentionally has no client RLS policy.

create table if not exists public.google_drive_connections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  provider_account_id text not null,
  connected_email text,
  access_token text,
  refresh_token text,
  expires_at timestamptz,
  scopes text,
  connection_status text not null default 'connected'
    check (connection_status in ('connected', 'needs_reauth', 'error')),
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, provider_account_id),
  unique (id, user_id)
);

alter table public.google_drive_connections enable row level security;
-- No authenticated policies by design. Tokens are only read/written by server routes
-- using the service role and encrypted with the existing calendar token key.

create table if not exists public.drive_roots (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  connection_id uuid not null,
  name text not null check (length(trim(name)) > 0),
  folder_id text not null,
  drive_id text,
  location_kind text not null default 'my_drive'
    check (location_kind in ('my_drive', 'shared_drive')),
  route_key text,
  is_default boolean not null default false,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (connection_id, folder_id),
  unique (id, user_id),
  foreign key (connection_id, user_id) references public.google_drive_connections(id, user_id) on delete cascade,
  unique (user_id, route_key),
  check (
    (location_kind = 'my_drive' and drive_id is null)
    or (location_kind = 'shared_drive' and drive_id is not null)
  )
);

create index if not exists drive_roots_user_active_idx
  on public.drive_roots(user_id, is_active, is_default);

alter table public.drive_roots enable row level security;
drop policy if exists "own drive roots" on public.drive_roots;
create policy "own drive roots" on public.drive_roots
  for all to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create table if not exists public.drive_folder_templates (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (length(trim(name)) > 0),
  template_key text not null,
  version integer not null default 1 check (version > 0),
  folder_layout jsonb not null default '[]'::jsonb
    check (jsonb_typeof(folder_layout) = 'array'),
  is_default boolean not null default false,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, template_key),
  unique (id, user_id)
);

alter table public.drive_folder_templates enable row level security;
drop policy if exists "own drive folder templates" on public.drive_folder_templates;
create policy "own drive folder templates" on public.drive_folder_templates
  for all to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create table if not exists public.drive_routing_rules (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (length(trim(name)) > 0),
  priority integer not null default 100,
  match_criteria jsonb not null default '{}'::jsonb
    check (jsonb_typeof(match_criteria) = 'object'),
  root_id uuid not null,
  template_id uuid,
  is_enabled boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (root_id, user_id) references public.drive_roots(id, user_id) on delete restrict,
  foreign key (template_id, user_id) references public.drive_folder_templates(id, user_id) on delete restrict
);

create index if not exists drive_routing_rules_user_priority_idx
  on public.drive_routing_rules(user_id, is_enabled, priority);

alter table public.drive_routing_rules enable row level security;
drop policy if exists "own drive routing rules" on public.drive_routing_rules;
create policy "own drive routing rules" on public.drive_routing_rules
  for all to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create table if not exists public.job_drive_links (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  job_id uuid not null references public.jobs(id) on delete cascade,
  connection_id uuid not null,
  root_id uuid,
  template_id uuid,
  drive_folder_id text not null,
  drive_id text,
  folder_name text not null,
  link_mode text not null default 'existing'
    check (link_mode in ('existing', 'provisioned')),
  applied_template_version integer,
  last_verified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, job_id, connection_id),
  foreign key (connection_id, user_id) references public.google_drive_connections(id, user_id) on delete cascade,
  foreign key (root_id, user_id) references public.drive_roots(id, user_id) on delete set null (root_id),
  foreign key (template_id, user_id) references public.drive_folder_templates(id, user_id) on delete set null (template_id)
);

create index if not exists job_drive_links_job_idx
  on public.job_drive_links(user_id, job_id);

alter table public.job_drive_links enable row level security;
drop policy if exists "own job drive links" on public.job_drive_links;
create policy "own job drive links" on public.job_drive_links
  for all to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

comment on table public.drive_roots is
  'User-configured Drive root folders. route_key is a stable routing key; folder_id is the provider identity.';
comment on table public.drive_folder_templates is
  'Reusable user-defined folder layouts. folder_layout is a versioned tree, not a fixed Dokkit taxonomy.';
comment on table public.drive_routing_rules is
  'Ordered user-defined rules selecting a Drive root and optional folder template for a Job.';
comment on table public.job_drive_links is
  'Stable link between a Dokkit Job and an existing or Dokkit-provisioned Drive folder.';
comment on table public.google_drive_connections is
  'Server-only Google Drive OAuth credentials; token columns must be encrypted at application layer.';
