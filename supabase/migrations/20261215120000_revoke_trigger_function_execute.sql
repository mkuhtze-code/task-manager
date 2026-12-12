-- Lock down trigger-only and internal functions.
--
-- PostgreSQL grants EXECUTE on new functions to PUBLIC by default. These
-- functions are called by triggers or by the service-role client only, so a
-- signed-in or anonymous caller has no reason to call them directly.
-- Revoking EXECUTE does not affect trigger firing.
--
-- Do NOT revoke the RLS helpers (is_account_active, user_is_pro,
-- user_can_use_meetings, is_team_member, is_team_admin, is_team_owner).
-- Row-level-security policies call them as the signed-in user, so revoking
-- would lock users out of their own rows.

revoke execute on function public.user_settings_protect_billing() from public, anon, authenticated;
revoke execute on function public.force_onboarding_for_test_user() from public, anon, authenticated;
revoke execute on function public.job_media_storage_trg() from public, anon, authenticated;
revoke execute on function public.meeting_media_storage_trg() from public, anon, authenticated;

-- These two exist in the live project but not in this repository, so their
-- exact argument lists cannot be checked here. Revoke every overload by name
-- and do nothing when the function is absent.
do $$
declare
  fn regprocedure;
begin
  for fn in
    select p.oid::regprocedure
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in (
        'create_account_status_for_auth_user',
        'force_onboarding_for_test_user_settings'
      )
  loop
    execute format(
      'revoke execute on function %s from public, anon, authenticated',
      fn
    );
  end loop;
end
$$;

-- Pin the search path on the two functions that do not set one. Both run as
-- SECURITY INVOKER, so an attacker-controlled search_path could still pick a
-- different unqualified object.
alter function public.user_settings_protect_storage() set search_path = public;
alter function public.admin_overview_aggregates(text, text, text, text, text) set search_path = public;
