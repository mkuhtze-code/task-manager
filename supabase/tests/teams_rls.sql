-- Team RLS scenario. Run against a disposable database after the bootstrap,
-- the legacy shape, the team migration and the team_members hardening
-- migration. Every claim is checked as the `authenticated` role with
-- Supabase-style JWT settings. The scenario restores its own data at the end.

reset role;
grant usage on schema public to authenticated;
-- RLS rules use reads and team row writes; team_members writes are service-role
-- only and stay revoked (hardening migration).
grant select on all tables in schema public to authenticated;
grant insert, update, delete on public.teams to authenticated;
grant execute on all functions in schema public to authenticated;

-- ── The migration adopted the live shape ─────────────────────────────────
do $$
declare
  owner_a uuid := '11111111-1111-4111-8111-111111111111';
  admin_b uuid := '22222222-2222-4222-8222-222222222222';
  lt uuid := 'aaaaaaaa-0000-4000-8000-000000000001';
  lt2 uuid := 'aaaaaaaa-0000-4000-8000-000000000002';
  v_owner uuid;
  v_role text;
  v_policies int;
  v_member_policies int;
begin
  select owner_id into v_owner from public.teams where id = lt;
  if v_owner is distinct from owner_a then
    raise exception 'LT owner backfill: expected %, got %', owner_a, v_owner;
  end if;

  select owner_id into v_owner from public.teams where id = lt2;
  if v_owner is distinct from admin_b then
    raise exception 'LT2 should take the earliest owner (%), got %', admin_b, v_owner;
  end if;

  select role into v_role
  from public.team_members
  where team_id = lt and user_id = owner_a;
  if v_role <> 'admin' then
    raise exception 'a legacy owner row should become admin, got %', v_role;
  end if;

  if exists (select 1 from public.team_members where role not in ('admin', 'member')) then
    raise exception 'a role outside admin/member survived the migration';
  end if;

  select count(*) into v_policies
  from pg_policies
  where schemaname = 'public' and tablename in ('teams', 'team_members');
  if v_policies <> 7 then
    raise exception 'expected 7 policies (7 rules + 2 OAuth restrictions minus 3 removed writes), found %', v_policies;
  end if;

  select count(*) into v_member_policies
  from pg_policies
  where schemaname = 'public' and tablename = 'team_members';
  if v_member_policies <> 2 then
    raise exception 'expected 2 team_members policies (read + OAuth deny), found %', v_member_policies;
  end if;

  if has_table_privilege('authenticated', 'public.team_members', 'insert')
     or has_table_privilege('authenticated', 'public.team_members', 'update')
     or has_table_privilege('authenticated', 'public.team_members', 'delete') then
    raise exception 'authenticated still has team_members write privileges';
  end if;
end
$$;

-- ── Owner ────────────────────────────────────────────────────────────────
set role authenticated;
set request.jwt.claim.sub = '11111111-1111-4111-8111-111111111111';
set request.jwt.claims = '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}';

do $$
declare
  lt uuid := 'aaaaaaaa-0000-4000-8000-000000000001';
  fresh uuid;
  v_name text;
  affected int;
  n int;
begin
  select count(*) into n from public.teams;
  if n <> 2 then raise exception 'owner should read 2 teams, saw %', n; end if;

  update public.teams set name = 'Legacy crew (renamed)' where id = lt
  returning name into v_name;
  get diagnostics affected = row_count;
  if affected <> 1 or v_name <> 'Legacy crew (renamed)' then
    raise exception 'owner could not rename the team with RETURNING';
  end if;

  insert into public.teams (name, owner_id)
  values ('Fresh crew', '11111111-1111-4111-8111-111111111111')
  returning id into fresh;

  -- Direct Data API writes to team_members are denied even for the owner.
  begin
    insert into public.team_members (team_id, user_id, role)
    values (fresh, '22222222-2222-4222-8222-222222222222', 'admin');
    raise exception 'the owner inserted a team_members row through the Data API';
  exception when insufficient_privilege then null;
  end;

  begin
    update public.team_members set role = 'member'
    where team_id = lt and user_id = '22222222-2222-4222-8222-222222222222';
    get diagnostics affected = row_count;
    if FOUND and affected > 0 then
      raise exception 'the owner updated team_members through the Data API';
    end if;
  exception when insufficient_privilege then null;
  end;

  begin
    delete from public.team_members
    where team_id = lt and user_id = '11111111-1111-4111-8111-111111111111';
    raise exception 'the owner deleted a team_members row through the Data API';
  exception when insufficient_privilege then null;
  end;

  if not exists (select 1 from public.teams where id = lt) then
    raise exception 'owner lost read access';
  end if;
end
$$;

-- ── Invited and removed people ───────────────────────────────────────────
set request.jwt.claim.sub = '44444444-4444-4444-8444-444444444444';
set request.jwt.claims = '{"sub":"44444444-4444-4444-8444-444444444444","role":"authenticated"}';

do $$
begin
  if (select count(*) from public.teams) <> 0 then
    raise exception 'an invited person read a team';
  end if;
  if (select count(*) from public.team_members) <> 1 then
    raise exception 'an invited person should see only their own row';
  end if;
  if not exists (
    select 1 from public.team_members
    where user_id = '44444444-4444-4444-8444-444444444444'
  ) then
    raise exception 'an invited person cannot see their own row';
  end if;
end
$$;

set request.jwt.claim.sub = '55555555-5555-4555-8555-555555555555';
set request.jwt.claims = '{"sub":"55555555-5555-4555-8555-555555555555","role":"authenticated"}';

do $$
begin
  if (select count(*) from public.teams) <> 0 then
    raise exception 'a removed person read a team';
  end if;
  if (select count(*) from public.team_members) <> 1 then
    raise exception 'a removed person should see only their own row';
  end if;
end
$$;

-- ── Outsider before joining ──────────────────────────────────────────────
set request.jwt.claim.sub = '66666666-6666-4666-8666-666666666666';
set request.jwt.claims = '{"sub":"66666666-6666-4666-8666-666666666666","role":"authenticated"}';

do $$
begin
  if (select count(*) from public.teams) <> 0 then
    raise exception 'an outsider read a team';
  end if;
  if (select count(*) from public.team_members) <> 0 then
    raise exception 'an outsider read a membership';
  end if;
end
$$;

-- ── Admin ────────────────────────────────────────────────────────────────
set request.jwt.claim.sub = '22222222-2222-4222-8222-222222222222';
set request.jwt.claims = '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}';

do $$
declare
  lt uuid := 'aaaaaaaa-0000-4000-8000-000000000001';
  affected int;
  n int;
begin
  -- LT (admin), LT2 (owned). Fresh crew belongs to the owner only.
  select count(*) into n from public.teams;
  if n <> 2 then
    raise exception 'admin should read 2 teams (owned and administered), saw %', n;
  end if;

  update public.teams set name = 'Admin hijack' where id = lt;
  get diagnostics affected = row_count;
  if affected <> 0 then raise exception 'an admin changed the team row'; end if;

  update public.teams
  set owner_id = '22222222-2222-4222-8222-222222222222'
  where id = lt;
  get diagnostics affected = row_count;
  if affected <> 0 then raise exception 'an admin moved owner_id'; end if;

  delete from public.teams where id = lt;
  get diagnostics affected = row_count;
  if affected <> 0 then raise exception 'an admin deleted the team'; end if;

  -- SEC-M-07: the admin cannot add, promote or remove through the Data API.
  begin
    insert into public.team_members (team_id, user_id, role)
    values (lt, '66666666-6666-4666-8666-666666666666', 'member');
    raise exception 'an admin inserted a team member through the Data API';
  exception when insufficient_privilege then null;
  end;

  begin
    update public.team_members set role = 'admin'
    where team_id = lt and user_id = '33333333-3333-4333-8333-333333333333';
    get diagnostics affected = row_count;
    if FOUND and affected > 0 then
      raise exception 'an admin promoted a member through the Data API';
    end if;
  exception when insufficient_privilege then null;
  end;

  begin
    update public.team_members set role = 'owner'
    where team_id = lt and user_id = '33333333-3333-4333-8333-333333333333';
    get diagnostics affected = row_count;
    if FOUND and affected > 0 then
      raise exception 'an owner role update was accepted';
    end if;
  exception when insufficient_privilege or check_violation then null;
  end;

  begin
    delete from public.team_members
    where team_id = lt and user_id = '44444444-4444-4444-8444-444444444444';
    raise exception 'an admin removed an invite through the Data API';
  exception when insufficient_privilege then null;
  end;
end
$$;

-- ── Member ───────────────────────────────────────────────────────────────
set request.jwt.claim.sub = '33333333-3333-4333-8333-333333333333';
set request.jwt.claims = '{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated"}';

do $$
declare
  lt uuid := 'aaaaaaaa-0000-4000-8000-000000000001';
  affected int;
begin
  if (select count(*) from public.teams) <> 1 then
    raise exception 'a member should read 1 team';
  end if;

  update public.teams set name = 'Member hijack' where id = lt;
  get diagnostics affected = row_count;
  if affected <> 0 then raise exception 'a member changed the team row'; end if;

  begin
    insert into public.team_members (team_id, user_id, role)
    values (lt, '77777777-7777-4777-8777-777777777777', 'member');
    raise exception 'a member added another person';
  exception when insufficient_privilege then null;
  end;

  begin
    delete from public.team_members
    where team_id = lt and user_id = '33333333-3333-4333-8333-333333333333';
    raise exception 'a member deleted their own membership through the Data API';
  exception when insufficient_privilege then null;
  end;

  if (select count(*) from public.teams) <> 1 then
    raise exception 'a member lost read access after a denied write';
  end if;
end
$$;

-- ── Outsider after joining (set up as service/owner, then read as member) ─
reset role;
insert into public.team_members (team_id, user_id, role, status) values
  ('aaaaaaaa-0000-4000-8000-000000000001', '66666666-6666-4666-8666-666666666666', 'member', 'active')
on conflict (team_id, user_id)
do update set role = excluded.role, status = excluded.status;

set role authenticated;
set request.jwt.claim.sub = '66666666-6666-4666-8666-666666666666';
set request.jwt.claims = '{"sub":"66666666-6666-4666-8666-666666666666","role":"authenticated"}';

do $$
begin
  if (select count(*) from public.teams) <> 1 then
    raise exception 'a new member cannot read the team';
  end if;
  if not exists (
    select 1 from public.team_members
    where user_id = '11111111-1111-4111-8111-111111111111'
  ) then
    raise exception 'a new member cannot read the team member list';
  end if;
end
$$;

-- ── Free account ─────────────────────────────────────────────────────────
set request.jwt.claim.sub = '77777777-7777-4777-8777-777777777777';
set request.jwt.claims = '{"sub":"77777777-7777-4777-8777-777777777777","role":"authenticated"}';

do $$
begin
  begin
    insert into public.teams (name, owner_id)
    values ('Free team', '77777777-7777-4777-8777-777777777777');
    raise exception 'a free account created a team';
  exception when insufficient_privilege then null;
  end;
end
$$;

-- ── OAuth client ─────────────────────────────────────────────────────────
set request.jwt.claim.sub = '11111111-1111-4111-8111-111111111111';
set request.jwt.claims = '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated","client_id":"third-party-client"}';

do $$
begin
  if (select count(*) from public.teams) <> 0 then
    raise exception 'an OAuth client read a team through the Data API';
  end if;
  if (select count(*) from public.team_members) <> 0 then
    raise exception 'an OAuth client read a membership through the Data API';
  end if;
end
$$;

-- ── Restore the scenario's starting data ─────────────────────────────────
reset role;

update public.teams set name = 'Legacy crew'
where id = 'aaaaaaaa-0000-4000-8000-000000000001';

delete from public.teams where name in ('Fresh crew', 'Free team');

delete from public.team_members
where team_id = 'aaaaaaaa-0000-4000-8000-000000000001'
  and user_id = '66666666-6666-4666-8666-666666666666';

insert into public.team_members (team_id, user_id, role, status) values
  ('aaaaaaaa-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', 'admin', 'active'),
  ('aaaaaaaa-0000-4000-8000-000000000001', '22222222-2222-4222-8222-222222222222', 'admin', 'active'),
  ('aaaaaaaa-0000-4000-8000-000000000001', '33333333-3333-4333-8333-333333333333', 'member', 'active'),
  ('aaaaaaaa-0000-4000-8000-000000000001', '44444444-4444-4444-8444-444444444444', 'member', 'invited'),
  ('aaaaaaaa-0000-4000-8000-000000000001', '55555555-5555-4555-8555-555555555555', 'member', 'removed')
on conflict (team_id, user_id)
do update set role = excluded.role, status = excluded.status;

reset role;
