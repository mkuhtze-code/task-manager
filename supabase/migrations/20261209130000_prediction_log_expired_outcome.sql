-- Allow the ledger to record an expired outcome.
--
-- An open prediction older than the expiry horizon is now closed with
-- completed_at and outcome_kind = 'expired' (lib/thinking/evidence.ts,
-- expireStaleOpenPredictions). The original column check did not allow that
-- value, so the update would fail silently in production.

alter table public.prediction_log
  drop constraint if exists prediction_log_outcome_kind_check;

alter table public.prediction_log
  add constraint prediction_log_outcome_kind_check
  check (
    outcome_kind is null
    or outcome_kind in ('done', 'partial', 'carry', 'skip', 'resume', 'edited', 'expired')
  );

comment on column public.prediction_log.outcome_kind is
  'How the call ended: done, partial, carry, skip, resume, edited, expired. Carry/skip/expired rows have no actual_mins.';
