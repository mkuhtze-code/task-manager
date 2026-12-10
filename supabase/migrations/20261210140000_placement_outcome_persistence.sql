-- Placement outcome persistence.
--
-- Before this migration a carry, skip or partial outcome had no row of its own:
--   * Reality Check updated the task but wrote no prediction_log outcome.
--   * expiry set completed_at and left outcome_kind null, so an expired
--     prediction was indistinguishable from a closed one.
--   * the outcome_kind check did not allow 'expired' at all, so the honest
--     value could not be written.
--
-- This migration makes an outcome-only row a first-class shape:
--   actual_mins  = null      (no measurement, so no duration training)
--   outcome_kind = partial | carry | skip | expired
--   completed_at = when the outcome was recorded
--
-- Duration readers must keep filtering on actual_mins is not null. A row with
-- no measured minutes must never enter a median, a cluster or an estimate.

-- 1. The honest value must be storable.
alter table public.prediction_log
  drop constraint if exists prediction_log_outcome_kind_check;

alter table public.prediction_log
  add constraint prediction_log_outcome_kind_check
  check (
    outcome_kind is null
    or outcome_kind in ('done', 'partial', 'carry', 'skip', 'resume', 'edited', 'expired')
  );

-- 2. Record when the outcome itself was captured, separately from the
--    prediction's own logged_at.
alter table public.prediction_log
  add column if not exists outcome_recorded_at timestamptz;

comment on column public.prediction_log.outcome_recorded_at is
  'When the outcome (done, partial, carry, skip or expired) was recorded. Distinct from logged_at, which is the prediction time.';

-- 3. Outcome reads are per user, newest first, and never need measurements.
create index if not exists prediction_log_user_outcome_idx
  on public.prediction_log (user_id, completed_at desc)
  where outcome_kind is not null;

-- 4. One open prediction per task stays the closure target.
create index if not exists prediction_log_user_task_outcome_open_idx
  on public.prediction_log (user_id, task_id)
  where actual_mins is null and completed_at is null and task_id is not null;

-- 5. Backfill: rows expired by the old code closed without a kind. They have no
--    measured minutes and were closed by the expiry horizon, so 'expired' is
--    the only honest label. Rows with actual minutes are left untouched.
update public.prediction_log
set outcome_kind = 'expired',
    outcome_recorded_at = coalesce(outcome_recorded_at, completed_at)
where outcome_kind is null
  and completed_at is not null
  and actual_mins is null;

comment on column public.prediction_log.outcome_kind is
  'Outcome of the prediction. done/partial/carry/skip may carry measured minutes; expired never does. Null means no outcome has been recorded.';
