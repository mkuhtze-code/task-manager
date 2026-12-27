-- SEC-M-13: add the restrictive OAuth-client deny policy to tables created
-- after 20261201110000_restrict_oauth_tokens_to_mcp.sql.
-- OAuth access tokens carry client_id and must not call the Data API directly.
-- Safe to apply twice.

do $$
declare
  table_name text;
  target record;
begin
  for table_name in
    select unnest(array[
      'drive_roots',
      'drive_folder_templates',
      'drive_routing_rules',
      'job_drive_links',
      'next_task_rules',
      'entity_aliases',
      'pattern_actions'
    ])
  loop
    if to_regclass(format('public.%I', table_name)) is null then
      continue;
    end if;
    execute format(
      'drop policy if exists %I on public.%I',
      'deny oauth clients direct data api access',
      table_name
    );
    execute format(
      'create policy %I on public.%I as restrictive for all to authenticated using ((auth.jwt() ->> ''client_id'') is null) with check ((auth.jwt() ->> ''client_id'') is null)',
      'deny oauth clients direct data api access',
      table_name
    );
  end loop;
end
$$;
