# Outcome loop

Status: read model and duration gates. The write path for partial, carry and
skip is not enabled.

## What is true today

- Reality Check records done, partial, carry and skip in the UI.
- Done can close a prediction and train duration. Partial, carry and skip do
  not train duration: `classifyOutcomeChannel` blocks them, and
  `historyObservationForUpdate` returns null for them.
- The new `lib/thinking/v3/placementOutcomes.ts` read model counts all four
  outcomes and reserves `cleanDurationCount` for done rows with measured
  minutes above zero.
- Carry hazard still comes from late completions (created and completed on
  different days), not from an explicit carry action.

## Open gap

A carry or skip is not persisted as an outcome-only row.

Two readers block a simple write:

1. `loadClosedPredictions` selects only rows with a non-null `actual_mins`.
   A carry row with no measured minutes would never load.
2. Runtime history rows have no outcome-only shape. Adding zero-minute rows
   would let a zero leak into duration medians and estimates.

Closing the loop needs a data-model decision: either add an outcome-only row
shape that all duration readers exclude, or add a separate placement-outcome
table. Both need a migration and a review of every duration reader. This pass
does not guess that shape.

## What this does not do

- It does not change fit, duration training or carry hazard.
- It does not invent an outcome for a row that has no outcome.
- It is not a release gate.
