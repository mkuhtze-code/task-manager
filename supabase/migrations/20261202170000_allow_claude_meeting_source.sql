-- Allow machine-authorised MCP meeting creation to preserve its source.
-- The domain API writes source='claude'; existing manual and Outlook rows remain valid.

alter table public.meetings
  drop constraint if exists meetings_source_check;

alter table public.meetings
  add constraint meetings_source_check
  check (source in ('manual', 'outlook', 'claude'));
