-- Linked tasks: a conditional act may name the task it waits on.
--
-- "Check in with the client. If they're happy, issue the contract." is two
-- tasks, and the second is only actionable when the first is done. Capture
-- keeps the human wording in trigger_condition and stores the resolved link
-- here. Readiness is derived from the linked task's status; nothing is
-- activated automatically and no edge is invented for a condition that names
-- no earlier act.
--
-- Additive and nullable: every existing row stays valid and unlinked. On
-- deleting the task it points at, the link clears rather than deleting the
-- dependent work.

alter table public.tasks
  add column if not exists depends_on_task_id uuid
    references public.tasks(id) on delete set null;

create index if not exists tasks_depends_on_task_id_idx
  on public.tasks (depends_on_task_id)
  where depends_on_task_id is not null;

comment on column public.tasks.depends_on_task_id is
  'Task this conditional act waits on. Null means no link. Readiness is derived from that task''s status.';
