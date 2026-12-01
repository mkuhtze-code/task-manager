-- Make direct Claude Capture requests retry-safe. The request key is
-- scoped to a workspace and source; external/agent batches may leave it null.

alter table public.integration_proposals
  add column if not exists request_id uuid;

create unique index if not exists integration_proposals_user_source_request_uidx
  on public.integration_proposals (user_id, source, request_id)
  where request_id is not null;
