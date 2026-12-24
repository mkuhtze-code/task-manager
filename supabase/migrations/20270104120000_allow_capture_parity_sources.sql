-- Native Android, shared records and meeting voice notes enter the same
-- reviewed proposal ledger as email and agent captures, with their source kept.
alter table public.integration_proposals
  drop constraint if exists integration_proposals_source_check;
alter table public.integration_proposals
  add constraint integration_proposals_source_check
  check (source in ('claude','agent','email','native','shared_record','meeting_voice'));
