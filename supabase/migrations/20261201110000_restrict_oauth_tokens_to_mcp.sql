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
