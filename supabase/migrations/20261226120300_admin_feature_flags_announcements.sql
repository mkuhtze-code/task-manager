-- Admin console: feature flags, announcements and system settings.
--
-- Service-role only tables. RLS is enabled with no policies, plus the
-- restrictive OAuth-client deny rule used by recent migrations.
--
-- announcements_enabled is a real flag: the signed-in app banner reads it.
-- System settings are readable limits and posture values. Secrets stay in
-- environment variables and are never stored here.

create table if not exists public.admin_feature_flags (
  key text primary key,
  label text not null,
  description text not null default '',
  enabled boolean not null default false,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);

create table if not exists public.admin_announcements (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  body text not null,
  tone text not null default 'info' check (tone in ('info', 'warning')),
  active boolean not null default true,
  starts_at timestamptz,
  ends_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.admin_system_settings (
  key text primary key,
  value jsonb not null default '{}'::jsonb,
  description text not null default '',
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);

insert into public.admin_feature_flags (key, label, description, enabled)
values
  ('announcements_enabled', 'Announcements banner', 'Show the newest active announcement to signed-in users in the app. This is the flag the app banner checks.', true)
on conflict (key) do nothing;

insert into public.admin_system_settings (key, value, description)
values
  ('team_seats_per_team', '{"value": 5}'::jsonb, 'Active seats allowed per team on a paid plan.'),
  ('plan_gates_open', '{"value": true}'::jsonb, 'Display only. The billing gate stays off and is set by NEXT_PUBLIC_PLAN_GATES_OPEN in the environment.')
on conflict (key) do nothing;

alter table public.admin_feature_flags enable row level security;
alter table public.admin_announcements enable row level security;
alter table public.admin_system_settings enable row level security;

do $$
declare
  target record;
begin
  for target in
    select tablename
    from pg_tables
    where schemaname = 'public'
      and tablename in ('admin_feature_flags', 'admin_announcements', 'admin_system_settings')
  loop
    execute format('drop policy if exists "deny oauth clients direct data api access" on public.%I', target.tablename);
    execute format(
      'create policy "deny oauth clients direct data api access" on public.%I as restrictive for all to authenticated using ((auth.jwt() ->> ''client_id'') is null) with check ((auth.jwt() ->> ''client_id'') is null)',
      target.tablename
    );
  end loop;
end
$$;
