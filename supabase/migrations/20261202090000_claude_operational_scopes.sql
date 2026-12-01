-- Move Claude credentials onto domain-specific operational scopes.
-- Existing keys retain only authority they already had: day:read is renamed
-- to today:read, while the generic proposal write/commit grants are retired.
-- No existing credential receives tasks:manage or any other new write scope.

alter table public.integration_tokens
  alter column scopes set default array['today:read']::text[];

update public.integration_tokens
set scopes = (
  select coalesce(
    array_agg(distinct case when scope.value = 'day:read' then 'today:read' else scope.value end),
    array[]::text[]
  )
  from unnest(coalesce(integration_tokens.scopes, array[]::text[])) as scope(value)
  where scope.value not in ('proposals:write', 'proposals:commit')
)
where scopes && array['day:read', 'proposals:write', 'proposals:commit']::text[];
