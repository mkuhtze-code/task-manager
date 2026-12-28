-- SEC-L-23: admin/service-role tables rely on RLS default-deny only.
-- Explicitly revoke client table privileges so a future dashboard policy
-- cannot accidentally expose them. Service role keeps access.
-- Safe to apply twice.

do $$
declare
  table_name text;
begin
  for table_name in
    select unnest(array[
      'admin_plans',
      'admin_plan_entitlements',
      'admin_credits',
      'admin_credit_ledger',
      'admin_feature_flags',
      'admin_announcements',
      'admin_system_settings',
      'admin_audit_events'
    ])
  loop
    if to_regclass(format('public.%I', table_name)) is null then
      continue;
    end if;
    execute format(
      'revoke all on table public.%I from anon, authenticated',
      table_name
    );
  end loop;
end
$$;
