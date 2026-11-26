# Today smart placement — root-cause inventory

## Scope and authority

This construction changes the deterministic presentation/placement resolution that feeds Today. It does not change the capacity formula, task persistence schema, Capture interpretation authority, or the selector → focus → rest period IA. Capture remains proposal/review/commit; the commit writer remains the persistence authority.

## What fed “Outside today” before this change

The previous path was:

`TodayPage → deriveTodayTaskRowModels → TodayPeriodBoard → deriveDayObjectSegments → zero-range disposition segments → <details>Outside today</details>`

The old `deriveDayObjectSegments` only had two ways to put a task into a time segment:

1. A valid `intended_time` clock value.
2. A `projectedStartMs` from the live-day plan, but only when the task was in `fitsIds`.

Everything else was first classified as unplaced and then split into fit outcomes. The board rendered all of those zero-range segments in one collapsed disclosure. Specifically:

| Source | Previous behavior | Corrected home |
|---|---|---|
| Valid clock time today | Assigned to its matching segment | Same period |
| 00:00–05:59 | Assigned to Overnight, then folded into Morning by the board | Morning (existing overnight fold retained) |
| 06:00 / 12:00 / 15:00 / 18:00 boundaries | Assigned by half-open period ranges | Same period |
| Invalid clock such as 24:00 or malformed text | No valid minute; fell into unplaced/fit disposition | Needs placement unless job/place context supplies a flexible home |
| Untimed but live-plan selected | Projected into its engine-approved period | Same period |
| Untimed with a named day-part in task/source text | Previously had no period inference | Deterministically inferred Morning / Midday / Afternoon / Evening |
| Untimed job/site/place work | Job/place metadata was ignored by the segmenter; fell into unplaced/fit disposition | Flexible job/place work on the main board |
| Long untimed `time_role=event` with estimate ≥240m | #470 day anchor could be sent to Needs placement / Likely later | Dedicated all-day / long-block lane; excluded from ordinary segments |
| Conditional follow-up | Treated as generic unplaced work | Waiting for a trigger |
| Untimed fit = carry-safe / poor / blocked | Separate Can move / Likely later / Blocked dispositions inside Outside today | Separate, visible plan-review homes on the board |
| Future `surface_date` | Hidden by `isScheduledForLater` in the Today capacity projection; selected-day route is handled by `SelectedDayView` | Explicitly excluded again at the board boundary so future-dated rows cannot leak into Today overflow |
| Past `surface_date` | Existing semantics intentionally make past/null surface dates visible now (carry-forward) | Retained; a past-dated open task remains eligible for today's placement |
| Timed commitment | Assigned only by its start clock; load used the full interval | Same start-period presentation, with duration clipped to the viewed local day |
| Cross-midnight commitment | If it started before the viewed date, it could be absent despite overlapping the day | Clipped overlap enters Overnight; day-local duration is counted |
| Invalid / reversed commitment range | Could disappear from period placement and contribute zero duration | Explicit Needs placement commitment row |
| All-day commitment | Already had a separate all-day lane | Kept on its own date only |

## Deterministic placement order now

For each open task row supplied to the viewed Today board:

1. A future `surface_date` is not a Today row.
2. Existing long untimed event anchors remain in the dedicated day-anchor lane.
3. A valid `intended_time` wins.
4. An engine-approved live-day `projectedStartMs` is used next.
5. Explicit day-part language in the task title or original input maps to a representative clock within that period (09:00, 12:30, 15:00, 18:00).
6. A job/place-linked untimed row has a visible Flexible job and place home.
7. Conditional work has a Waiting for a trigger home.
8. Carry-safe, poor-fit and blocked rows retain their distinct fit-review homes.
9. Only a row with no reliable clock, day-part, plan projection or job/place context becomes Needs placement.

An estimate alone does not invent a time of day. Estimates continue to influence the existing live-day plan and its projected start; the existing ≥240m event threshold continues to identify long day anchors. This avoids fabricating a period when the evidence only describes effort, not timing.

## Capture handoff

`commitCaptureProposals` already carries reviewed `surfaceDate`, `intendedTime`, `timeRole`, `jobId`, `locationText`, and `estimateMins` through `CaptureCommitOverrides`. The Today writer persists those same fields. The handoff defect was not a second parsing step or a missing commit field: the downstream board did not resolve day-part language or job/place context into an on-board home. The new integration fixture commits a reviewed proposal, builds the same task projection from its persisted overrides, and asserts it lands in Morning rather than Needs placement. A future-date fixture asserts it is absent from the current day.

## Invariants preserved

- Selector → focus → rest remains the period IA.
- Existing time-first capacity and live-day planner remain authoritative.
- No new capacity formula or model.
- Capture interpretation and commit authority are unchanged.
- C4 job/place context remains attached and wins as the fallback home when no clock/day-part is available.
- Exactly five root CSS files remain; placement presentation uses existing `surfaces.css` and structural `components.css`.
- No ApexMap work or Jobs R7 scope.
