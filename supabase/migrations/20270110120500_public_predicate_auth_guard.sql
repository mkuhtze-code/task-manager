-- SEC-L-22: SECURITY DEFINER predicates used by RLS must not answer direct
-- anonymous RPC calls. They return false when there is no signed-in user.
-- RLS policies run with auth.uid() set, so they keep working.
-- Safe to apply twice.

create or replace function public.is_account_active(check_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select case
    when auth.uid() is null then false
    when auth.jwt() ->> 'client_id' is not null then false
    else exists (
      select 1 from public.account_status
      where user_id = check_user_id and status = 'active'
    )
  end;
$$;

create or replace function public.is_team_owner(p_team_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    return false;
  end if;
  if auth.jwt() ->> 'client_id' is not null then
    return false;
  end if;
  if to_regclass('public.teams') is null then
    return false;
  end if;
  return exists (
    select 1 from public.teams t
    where t.id = p_team_id
      and t.owner_id = auth.uid()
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
  if auth.uid() is null then
    return false;
  end if;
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

create or replace function public.is_team_admin(p_team_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    return false;
  end if;
  if auth.jwt() ->> 'client_id' is not null then
    return false;
  end if;
  if public.is_team_owner(p_team_id) then
    return true;
  end if;
  if to_regclass('public.team_members') is null then
    return false;
  end if;
  return exists (
    select 1 from public.team_members m
    where m.team_id = p_team_id
      and m.user_id = auth.uid()
      and m.status = 'active'
      and m.role = 'admin'
  );
end;
$$;
