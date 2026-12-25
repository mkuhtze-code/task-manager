-- Shared image/PDF captures reuse the existing private inbound-email-attachments
-- bucket and table, but link directly to the capture proposal batch when the
-- share did not arrive by email.
alter table public.inbound_email_attachments
  alter column inbound_message_id drop not null;

alter table public.inbound_email_attachments
  add column if not exists proposal_batch_id uuid
    references public.integration_proposals(id) on delete cascade;

alter table public.inbound_email_attachments
  drop constraint if exists inbound_email_attachments_owner_check;

alter table public.inbound_email_attachments
  add constraint inbound_email_attachments_owner_check
  check (inbound_message_id is not null or proposal_batch_id is not null);

create index if not exists inbound_email_attachments_batch_idx
  on public.inbound_email_attachments(proposal_batch_id, created_at)
  where proposal_batch_id is not null;
