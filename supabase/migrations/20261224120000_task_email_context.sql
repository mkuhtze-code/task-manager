-- Preserve the source email on tasks captured from Inbound.
-- Additive only: existing tasks keep null values and all current reads work.
alter table public.tasks
  add column if not exists source_email_subject text,
  add column if not exists source_email_from text,
  add column if not exists source_email_received_at timestamptz,
  add column if not exists source_email_summary text,
  add column if not exists source_email_body text;
