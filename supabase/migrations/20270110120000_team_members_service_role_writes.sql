-- SEC-M-07: team_members writes move to the service role only.
--
-- The team API (createSupabaseTeamStore) uses the service role and enforces
-- invite-only, seat limits and "only the owner manages admins" in
-- lib/teams/service.ts and accept_team_invite. Direct Data API writes let a
-- team admin bypass all of those. Keep the read policy and replace the three
-- write policies with no client write path. The accept flow still works
-- because accept_team_invite is SECURITY DEFINER and service-role only.
--
-- Safe to apply twice.

drop policy if exists "team members added by admins" on public.team_members;
drop policy if exists "team members updated by admins" on public.team_members;
drop policy if exists "team members removed by admins or self" on public.team_members;

revoke insert, update, delete on table public.team_members from anon, authenticated;

-- SEC-L-07: team activity (membership changes) is manager-only for direct
-- Data API reads. The team API still filters activity for non-managers.
-- Guarded because team_activity is created by a later migration on a fresh DB
-- and is absent from the minimal teams RLS test schema.
do $$
begin
  if to_regclass('public.team_activity') is not null then
    drop policy if exists "team activity read by team" on public.team_activity;
    drop policy if exists "team activity read by managers" on public.team_activity;
    create policy "team activity read by managers" on public.team_activity
      for select
      to authenticated
      using (public.is_team_owner(team_id) or public.is_team_admin(team_id));
  end if;
end
$$;
