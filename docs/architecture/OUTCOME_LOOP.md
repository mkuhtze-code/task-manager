# Outcome loop

Status: write path enabled for all five outcomes. Duration training is still
restricted to clean `done` rows with measured minutes.

## What is true today

- Reality Check records done, partial, carry and skip in the UI.
- Every one of those outcomes now reaches the prediction ledger:
  - `done` closes the open prediction with measured minutes;
  - `partial`, `carry` and `skip` close it (or insert an outcome-only row) with
    `actual_mins = null`;
  - `expired` is written by `expireStaleOpenPredictions` when the horizon
    passes without an outcome.
- An outcome-only row has no measured minutes, so no duration learner can read
  it as a timing.
- `loadPlacementOutcomeRows` reads by outcome; `loadClosedPredictions` reads by
  measurement. The two readers stay separate on purpose.
- `lib/thinking/v3/placementOutcomes.ts` counts all five kinds and reserves
  `cleanDurationCount` for done rows with measured minutes above zero.
- `unresolvedRate` reports carry + skip + expired over total.
- Carry hazard still comes from late completions and explicit carry outcomes.

## Data model

`prediction_log` rows:

| Shape | `actual_mins` | `outcome_kind` | Trains duration? |
|---|---|---|---|
| Clean completion | > 0 | `done` | Yes, when `actual_source = measured` |
| Partial | null | `partial` | No |
| Carry | null | `carry` | No |
| Skip | null | `skip` | No |
| Expired | null | `expired` | No |
| Still open | null | null | No |

Migration: `supabase/migrations/20261210140000_placement_outcome_persistence.sql`.

It allows `expired` in the outcome check, adds `outcome_recorded_at`, adds the
outcome read index, and backfills old horizon-closed rows with `expired`.

## Where an outcome came from

Migration `supabase/migrations/20261210160000_outcome_source.sql` adds
`outcome_source`:

| Writer | `outcome_source` |
|---|---|
| Today's Reality Check | `reality_check` |
| `expireStaleOpenPredictions` | `expiry` |
| Automatic overflow carry, day rollover | no row |

A planner moving a task to a later day is a plan event. It is not evidence that
the user carried the work, so it writes no outcome. A missing value on an old
row means the writer did not say; it is never filled with a guess.

Until the migration is applied, the write retries without the missing column.
The outcome is kept; `sourceRecorded` is false. The read falls back to the base
column set and reports `outcome_source: null`.

## What still does not happen

- Meetings, Travel and Jobs completion paths do not write carry/skip outcomes.
  Only Today's Reality Check does. This is deliberate: no other surface has an
  explicit user carry/skip report, and a planner move must not be recorded as
  one.
- A carry outcome still does not change fit or duration. It changes the carry
  hazard evidence, not the estimate.
- The read model is not shown on a surface yet.
