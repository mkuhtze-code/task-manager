-- Duration provenance.
--
-- actual_mins used to be a single number with no record of how it was found.
-- Completing a task without a timer writes structure-inferred minutes
-- (lib/thinking/durationQuality.ts lifecycleSoftMins). Those guesses were then
-- read back by history loaders as if they were measured timings, so the engine
-- slowly confirmed its own estimates.
--
-- tasks.actual_source now records the provenance:
--   'measured'  — came from a timer / logged clock time
--   'lifecycle' — inferred from task structure; display only, never trained
--   null        — written before this column existed (treated as measured)
--
-- prediction_log gets the same column so a closed outcome is never mistaken
-- for a measurement when the ledger is later read back for calibration.

alter table public.tasks
  add column if not exists actual_source text;

alter table public.tasks
  drop constraint if exists tasks_actual_source_check;

alter table public.tasks
  add constraint tasks_actual_source_check
  check (actual_source is null or actual_source in ('measured', 'lifecycle'));

comment on column public.tasks.actual_source is
  'How actual_mins was obtained. measured = timer/clock; lifecycle = inferred from structure and never trained as a duration measurement; null = legacy row.';

alter table public.prediction_log
  add column if not exists actual_source text;

alter table public.prediction_log
  drop constraint if exists prediction_log_actual_source_check;

alter table public.prediction_log
  add constraint prediction_log_actual_source_check
  check (actual_source is null or actual_source in ('measured', 'lifecycle'));

comment on column public.prediction_log.actual_source is
  'Provenance of the outcome minutes attached to this prediction. Null = legacy row.';

-- Conservative backfill: a completed task with positive actual minutes but no
-- logged time can only have those minutes from the structure fallback. Rows
-- where time was logged keep null (= measured) so existing history stays
-- usable and no learner loses data. Reversible with:
--   delete from ... -- (see PR notes; no destructive statement is run here)
update public.tasks
set actual_source = 'lifecycle'
where actual_source is null
  and actual_mins is not null
  and actual_mins > 0
  and coalesce(logged_mins, 0) = 0;
