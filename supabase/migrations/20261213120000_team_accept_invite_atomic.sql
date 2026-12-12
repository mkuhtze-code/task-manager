-- Atomic team invite acceptance (PR 13).
--
-- The accept route used to read the seat count and then write the membership
-- row. Two invites could both read four seats, both pass, and both join. This
-- function does the read and the write in one transaction under a lock on the
-- team row, so accepts for one team run one at a time. The second accept sees
-- the first join and fails when no seat is left.
--
-- The caller must pass the seat limit from the owner's current plan. The
-- function never trusts a user id from the request; the service passes the
-- verified caller id.
--
-- Safe to apply twice: create or replace, then revoke and grant again.

create or replace function public.accept_team_invite(
  p_team_id uuid,
  p_user_id uuid,
  p_max_seats integer
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_owner_id uuid;
  v_member public.team_members%rowtype;
  v_active integer;
begin
  -- Lock the team first. Every accept for this team waits here, so the seat
  -- count below cannot change between the check and the update.
  select t.owner_id into v_owner_id
  from public.teams t
  where t.id = p_team_id
  for update;
  if not found then
    return jsonb_build_object('outcome', 'not_found');
  end if;

  select m.* into v_member
  from public.team_members m
  where m.team_id = p_team_id
    and m.user_id = p_user_id
  for update;
  if not found then
    return jsonb_build_object('outcome', 'not_invited');
  end if;
  if v_member.status = 'active' then
    return jsonb_build_object('outcome', 'already_active');
  end if;
  if v_member.status <> 'invited' then
    return jsonb_build_object('outcome', 'not_invited');
  end if;

  -- Active rows are seats. The owner always holds one, with or without a row.
  select count(*)::integer into v_active
  from public.team_members m
  where m.team_id = p_team_id
    and m.status = 'active';
  if not exists (
    select 1
    from public.team_members m
    where m.team_id = p_team_id
      and m.user_id = v_owner_id
      and m.status = 'active'
  ) then
    v_active := v_active + 1;
  end if;

  -- A missing limit fails closed: a null comparison alone would fall through.
  if p_max_seats is null or p_max_seats < 1 or v_active >= p_max_seats then
    return jsonb_build_object('outcome', 'full', 'activeSeats', v_active);
  end if;

  update public.team_members m
  set status = 'active', joined_at = now()
  where m.team_id = p_team_id
    and m.user_id = p_user_id
    and m.status = 'invited'
  returning * into v_member;

  return jsonb_build_object('outcome', 'joined', 'member', to_jsonb(v_member));
end;
$$;

-- Only the service role may call this function. The service role is the only
-- caller that has already checked the signed-in user and the owner's plan.
revoke all on function public.accept_team_invite(uuid, uuid, integer)
  from public, anon, authenticated;
grant execute on function public.accept_team_invite(uuid, uuid, integer)
  to service_role;
