-- Team task push delivery.
--
-- A pushed task moves to the receiver's own task row immediately, so it lands
-- in their Today before they open Teams. The row carries the offer link and a
-- separate acknowledgement timestamp. Teams keeps reading the same offer row,
-- so pending means waiting and accepted means acknowledged.
--
-- Safe to apply twice: columns and indexes use if not exists. Existing task
-- and offer row rules stay unchanged; tasks remain owned by one user row.

alter table public.tasks
  add column if not exists team_offer_id uuid
    references public.task_offers(id) on delete set null;

alter table public.tasks
  add column if not exists team_offer_acknowledged_at timestamptz;

alter table public.task_offers
  add column if not exists source_task_id uuid
    references public.tasks(id) on delete set null;

create index if not exists tasks_team_offer_id_idx
  on public.tasks (team_offer_id)
  where team_offer_id is not null;

create index if not exists task_offers_source_task_id_idx
  on public.task_offers (source_task_id)
  where source_task_id is not null;
