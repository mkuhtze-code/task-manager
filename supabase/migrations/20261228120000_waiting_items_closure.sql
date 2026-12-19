-- Closed waits keep their truth: why a wait closed, when it closed, and an
-- explicit quote outcome when the owner records acceptance or decline.
-- Closed waits are service-role only, like the rest of waiting_items.

alter table public.waiting_items
  add column if not exists closed_at timestamptz,
  add column if not exists closed_reason text,
  add column if not exists closed_evidence jsonb,
  add column if not exists outcome text check (outcome in ('accepted', 'declined')),
  add column if not exists outcome_at timestamptz;

update public.waiting_items
set closed_at = resolved_at,
    closed_reason = coalesce(closed_reason, 'owner_closed')
where resolved_at is not null
  and closed_at is null;

create index if not exists waiting_items_user_closed_idx
  on public.waiting_items (user_id, closed_at desc);
