-- Supabase OAuth access tokens carry the user's ordinary authenticated role.
-- The client_id claim identifies third-party OAuth sessions. MCP calls are
-- deliberately executed through Dokkit's server-side service-role API after
-- validating the OAuth token; the OAuth bearer itself must not be able to
-- bypass the bounded MCP tool surface by calling Supabase Data API or Storage.
--
-- Restrictive policies compose with existing ownership/entitlement policies:
-- normal Dokkit browser sessions have no client_id and remain unaffected.
-- Service-role server operations bypass RLS and remain unaffected.

do $$
declare
  target record;
begin
  for target in
    select schemaname, tablename
    from pg_tables
    where schemaname = 'public'
  loop
    execute format(
      'drop policy if exists %I on %I.%I',
      'deny oauth clients direct data api access',
      target.schemaname,
      target.tablename
    );
    execute format(
      'create policy %I on %I.%I as restrictive for all to authenticated using ((auth.jwt() ->> ''client_id'') is null) with check ((auth.jwt() ->> ''client_id'') is null)',
      'deny oauth clients direct data api access',
      target.schemaname,
      target.tablename
    );
  end loop;
end
$$;

-- Storage policies also need an explicit OAuth-client restriction. Otherwise
-- a stolen OAuth access token could read/write files directly via Storage API.
drop policy if exists "deny oauth clients direct storage access" on storage.objects;
create policy "deny oauth clients direct storage access"
  on storage.objects
  as restrictive
  for all
  to authenticated
  using ((auth.jwt() ->> 'client_id') is null)
  with check ((auth.jwt() ->> 'client_id') is null);

-- RLS does not constrain SECURITY DEFINER RPCs. Close the direct-RPC
-- escape hatches found in the live public schema audit.
revoke execute on function public.adjust_user_storage(uuid, bigint) from public, anon, authenticated;
revoke execute on function public.assert_user_storage_available(uuid, bigint) from public, anon, authenticated;
revoke execute on function public.complete_user_onboarding(uuid) from public, anon, authenticated;
revoke execute on function public.complete_user_onboarding_self() from public, anon, authenticated;

-- These SECURITY DEFINER predicates must remain callable by RLS policies,
-- but an OAuth client must never use them as a side channel or entitlement oracle.
create or replace function public.is_account_active(check_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select case
    when auth.jwt() ->> 'client_id' is not null then false
    else exists (
      select 1 from public.account_status
      where user_id = check_user_id and status = 'active'
    )
  end;
$$;

-- The team tables exist in the live project only: no file in this repo
-- creates public.teams or public.team_members. A SQL function body is checked
-- when it is created, so it fails on a fresh database. Guard the lookup in
-- plpgsql; when the table exists the result is unchanged.
create or replace function public.is_team_admin(p_team_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.jwt() ->> 'client_id' is not null then
    return false;
  end if;
  if to_regclass('public.team_members') is null then
    return false;
  end if;
  return exists (
    select 1 from public.team_members m
    where m.team_id = p_team_id
      and m.user_id = auth.uid()
      and m.status = 'active'
      and m.role in ('owner', 'admin')
  );
end;
$$;

create or replace function public.is_team_member(p_team_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.jwt() ->> 'client_id' is not null then
    return false;
  end if;
  if to_regclass('public.team_members') is null then
    return false;
  end if;
  return exists (
    select 1 from public.team_members m
    where m.team_id = p_team_id
      and m.user_id = auth.uid()
      and m.status = 'active'
  );
end;
$$;

create or replace function public.user_can_use_meetings()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select case
    when auth.jwt() ->> 'client_id' is not null then false
    else coalesce((
      select us.account_tier in ('premium', 'trusted_tester')
        or us.billing_status in ('active', 'trialing', 'past_due')
      from public.user_settings us
      where us.user_id = auth.uid()
    ), false)
  end;
$$;

create or replace function public.user_is_pro()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.user_can_use_meetings();
$$;
