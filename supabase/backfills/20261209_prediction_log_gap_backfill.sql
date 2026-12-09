-- 2026-12-09 — Backfill the prediction ledger gap.
--
-- Why: from 2026-09-27 the app wrote columns that the live table did not have.
-- PostgREST rejected every insert, so no prediction reached the ledger for 73
-- days. The migration 20260927_prediction_log_stable_ids.sql is now applied.
--
-- What this does: one row per finished task that has a positive estimate and a
-- positive actual, for completions on or after 2026-09-27.
--
-- Honest limits:
--   * cluster_label is null, because the engine label of that moment was lost.
--   * confidence is 'low', because the engine confidence of that moment was lost.
--   * logged_at is the completion time, because the capture time was lost.
--   * model_version marks every row, so the ledger can tell a backfill from a
--     live write, and so this can be undone in one statement.
--
-- Sections: 1 preview (read only), 2 insert, 3 undo. Run them in order.

-- ── 1. Preview ────────────────────────────────────────────────────
-- Check the count and the date range before you insert.
select
  count(*) filter (where true) as rows_to_insert,
  count(*) filter (where lower(t.text) like '%test%') as test_like_rows,
  min(t.completed_at) as first_completion,
  max(t.completed_at) as last_completion
from tasks t
where t.status = 'done'
  and t.completed_at >= '2026-09-27'
  and coalesce(t.actual_mins, 0) > 0
  and coalesce(t.estimate_mins, 0) > 0
  and not exists (
    select 1 from prediction_log p where p.task_id = t.id
  );

-- ── 2. Insert ─────────────────────────────────────────────────────
-- Idempotent: a second run inserts nothing for tasks already linked.
insert into prediction_log (
  user_id,
  task_id,
  task_text,
  cluster_label,
  cluster_count,
  estimated_mins,
  suggested_mins,
  confidence,
  actual_mins,
  logged_at,
  completed_at,
  model_version,
  algorithm_version,
  feature_version,
  outcome_kind,
  decision_id
)
select
  t.user_id,
  t.id,
  t.text,
  null,
  0,
  t.estimate_mins,
  null,
  'low',
  t.actual_mins,
  t.completed_at,
  t.completed_at,
  'backfill-2026-12-09',
  'backfill-2026-12-09',
  'backfill-2026-12-09',
  'done',
  null
from tasks t
where t.status = 'done'
  and t.completed_at >= '2026-09-27'
  and coalesce(t.actual_mins, 0) > 0
  and coalesce(t.estimate_mins, 0) > 0
  and not exists (
    select 1 from prediction_log p where p.task_id = t.id
  );

-- ── 3. Undo ───────────────────────────────────────────────────────
-- Removes only rows this backfill made. Live rows are not touched.
-- delete from prediction_log where model_version = 'backfill-2026-12-09';
