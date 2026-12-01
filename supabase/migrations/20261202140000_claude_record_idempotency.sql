-- Idempotency keys for Claude-originated job and meeting creation.
-- Browser-created records leave the nullable key unset and are unaffected.

alter table public.jobs
  add column if not exists integration_request_id uuid;

alter table public.meetings
  add column if not exists integration_request_id uuid;

create unique index if not exists jobs_user_integration_request_id_uidx
  on public.jobs (user_id, integration_request_id)
  where integration_request_id is not null;

create unique index if not exists meetings_user_integration_request_id_uidx
  on public.meetings (user_id, integration_request_id)
  where integration_request_id is not null;
