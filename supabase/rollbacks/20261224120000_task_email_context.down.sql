-- Rollback for 20261224120000_task_email_context.sql.
-- This removes captured email evidence from tasks. Use only before relying on it.
alter table public.tasks
  drop column if exists source_email_body,
  drop column if exists source_email_summary,
  drop column if exists source_email_received_at,
  drop column if exists source_email_from,
  drop column if exists source_email_subject;
