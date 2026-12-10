-- Outcome provenance.
--
-- An outcome kind alone does not say who decided it. A user's Reality Check
-- and an automated expiry are both real, but they mean different things to a
-- learner. A planner moving a task to a later day is not an outcome at all,
-- so it writes nothing here.
--
-- This column is additive and nullable: old rows keep no source rather than
-- a guessed one.

alter table public.prediction_log
  add column if not exists outcome_source text;

alter table public.prediction_log
  drop constraint if exists prediction_log_outcome_source_check;

alter table public.prediction_log
  add constraint prediction_log_outcome_source_check
  check (
    outcome_source is null
    or outcome_source in ('reality_check', 'expiry')
  );

comment on column public.prediction_log.outcome_source is
  'Why the outcome exists: reality_check (explicit user report) or expiry. Null means the writer did not say.';
