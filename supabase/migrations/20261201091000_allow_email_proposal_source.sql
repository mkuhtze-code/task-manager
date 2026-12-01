-- Email is another ingress source into the same reviewed proposal ledger.
alter table public.integration_proposals
  drop constraint if exists integration_proposals_source_check;
alter table public.integration_proposals
  add constraint integration_proposals_source_check
  check (source in ('claude','agent','email'));
