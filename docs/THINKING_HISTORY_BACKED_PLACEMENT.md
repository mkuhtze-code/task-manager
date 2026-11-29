# Thinking engine — history-backed placement

## Placement contract

Today placement has two independent outputs:

1. **Behavioural disposition** — whether this class of work is usually completed the same day, commonly carried, or not yet known.
2. **Geometric projection** — whether an atomic duration can be packed into a contiguous free window from the current clock.

A failed geometric projection is a capacity fact. It is not evidence that the task is unlikely to happen today. The live-day plan therefore preserves a learned strong/possible fit when packing fails and reports the missing free block separately.

## Evidence thresholds

- A same-day pattern may protect work from carry when at least three matched completions exist and the same-day rate is at least 55%.
- A stable learned day-part requires at least three explicit historical intended times and at least 60% agreement on one period.
- When a task is linked to a job or place, at least three matching contextual completions can provide a stronger same-day and day-part prior than the generic text cluster.
- Weekday affinity is not inferred from completion weekdays: the current history contract does not reliably distinguish the intended workday from the day the task happened to be completed. Add it only when explicit scheduled-day evidence is available.
- Sparse or contradictory history produces no learned day-part; deterministic text/clock placement remains available.
- Chronic defer evidence remains a move candidate; it does not silently mutate task dates or status.

## Likely later admission rule

“Likely later” is reserved for a behavioural defer decision, not a task that merely failed first-fit packing. Pack overflow is represented by its own reason (no remaining free block or largest-block fragmentation) while the task remains in its evidence-backed period or active Today work. A task may be moved only through an explicit user action.

## History window

Runtime observations sort completion history newest-first before applying the bounded 200-row runtime window. This keeps the model responsive to recent behaviour even when a caller supplies history in a different order. The full history remains owned by the caller; the runtime cap is a computation bound, not a permanent account-level cutoff.

## Safety invariants

- Protected, active, intended-time, conditional, and waiting work keeps its existing authority.
- Learned periods are period-level hints only; they do not fabricate a clock time.
- Packing remains atomic and contiguous. Capacity/status reporting continues to expose overload.
- Capture interpretation, review, proposal commit, and optional Gemini enrichment are unchanged.
- All task mutations remain explicit and user-overridable.
