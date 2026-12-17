-- Admin console: audit trail before/after values and append-only guard.
--
-- Additive only. The existing admin_audit_events table keeps every row.
-- New columns record the value before and after a change and a readable
-- target label. A trigger rejects UPDATE and DELETE so the log cannot be
-- edited, even by the service role.

alter table public.admin_audit_events add column if not exists before_value jsonb;
alter table public.admin_audit_events add column if not exists after_value jsonb;
alter table public.admin_audit_events add column if not exists target_label text;

create index if not exists admin_audit_events_action_idx
  on public.admin_audit_events (action, created_at desc);

create index if not exists admin_audit_events_target_idx
  on public.admin_audit_events (target_type, target_id, created_at desc);

create or replace function public.admin_audit_events_append_only()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  raise exception 'admin_audit_events is append-only';
end;
$$;

drop trigger if exists admin_audit_events_no_update_delete on public.admin_audit_events;

create trigger admin_audit_events_no_update_delete
  before update or delete on public.admin_audit_events
  for each row execute function public.admin_audit_events_append_only();

-- Service-role only; RLS stays enabled with no policies from the first migration.
alter table public.admin_audit_events enable row level security;
