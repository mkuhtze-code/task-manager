# Dokkit Stage 2 — Today first-paint audit

**Status:** Implementation candidate; device acceptance outstanding  
**Scope:** Today mobile-web presentation and copy only  
**Capacity authority:** Existing `TodayHeader` props and `lib/today/dayCapacity.ts` selectors

## Source-level audit

### Before

- The mobile header displayed a general work-time-remaining value, a segmented capacity bar and legend (Planned / Fixed / Free), plus visible map and settings controls.
- Fixed commitments were only listed after opening the Timeline disclosure in the header.
- The flexible task list began immediately after the header, so fixed commitments did not consistently precede flexible work.
- The empty-day title was “Clear day.”

### After

- The mobile header identifies Today and makes the existing usable-capacity value the primary signal: “About … left” or “No flexible time left.”
- The segmented meter and legend no longer compete with the capacity statement on the mobile first paint.
- Map and Settings remain available through Today tools instead of competing with date/capacity.
- Fixed commitments render as a chronological, quiet list before the flexible task stream whenever commitments exist. Each row presents time, title, and duration.
- Empty-day copy now reads “Your day is clear.”
- The existing Capture path, Reality Check path, task rows, route data, and selectors remain in place.

## Capacity / engine boundary

No capacity calculation, ordering algorithm, API, schema, task mutation, or Reality Check behaviour was intentionally changed. The UI formats the existing `usableMins` / capacity values and renders the existing `activeCommitments` selection. The commitment component sorts a presentation copy of the supplied rows by start time.

## Automated validation

- Updated the mobile Today header test for the type-first capacity message and secondary Map access.
- Added focused tests for chronological commitment display, duration labels, and empty-state omission.
- CI must confirm the non-negotiables copy guard, targeted regressions, typecheck, and production build.

## Device acceptance — not yet verified

No real-phone or high-fidelity device-lab run has been performed from this implementation session. Before merge, record screenshots and verify on a real phone or high-fidelity device lab:

- Portrait cold open: date and capacity legible within five seconds.
- Day with commitments and flexible tasks: commitments precede flexible work and the user can state what fits.
- Large text (120–130%): no clipping or loss of hierarchy.
- Light and dark themes: capacity remains the first clear instrument.
- Keyboard closed and safe area: bottom navigation remains clear of the system gesture area.

**Residual:** Stage 2 is not exit-complete until the device checks above are recorded and pass.

## Close-out ownership — issue #357

**Status remains:** implementation candidate; device acceptance outstanding. Do not mark exit-complete from source review alone.

| Residual | Owner | Target date | Plan / acceptance | Tracking |
|---|---|---|---|---|
| 2.1–2.5 device matrix: first paint, commitments ordering, ≤5s comprehension, 120–130% text, light/dark and safe area | @mkuhtze-code | 2026-11-08 | Record real-device or identified high-fidelity lab screenshots and comprehension note | [#357](https://github.com/mkuhtze-code/task-manager/issues/357) |
| 2.7 integration validation | @mkuhtze-code | 2026-11-08 | Confirm unchanged capacity authority/math and attach green guard/typecheck/build evidence | [#357](https://github.com/mkuhtze-code/task-manager/issues/357) |

2.6 empty-state copy is documented as “Your day is clear.”; verify on the live UI as part of the same device pass. The target date is a tracking commitment, not evidence that acceptance has passed.


## Today fit cut-line — Phase 1 residual (#367)

**Policy:** Flexible open tasks are assessed in their current visible order. Positive estimates contribute to the cumulative fit cut; tasks through the available task capacity are labelled as fitting, and later tasks receive the neutral text cue “May not fit”. Tasks without a positive typed estimate are labelled “No estimate” and do not move the cut. This presentation does not reorder or mutate tasks. Due-date glance labels (“Due today” / “Overdue”) remain independent of fit.

**Capacity copy:** The existing Today header retains “About X left” when the day is not overloaded and uses “About X short” plus “Not all of this fits today.” when the existing overloaded state is true. `deriveTodayCapacity` remains the capacity authority; Stage 4 travel composition remains in place.

**Validation:** Automated tests and device acceptance are still required. Do not mark Stage 2 exit-complete until the device matrix is recorded. Tracking: [issue #367](https://github.com/mkuhtze-code/task-manager/issues/367).

## Today fit cut-line — Phase 2: end-of-day strictness (#367)

**Persisted preference:** `user_settings.today_fit_eod_policy`, constrained to `allow_start_carry` or `strict_finish`. The database and application default is `allow_start_carry`, so existing users retain Phase 1 behaviour without opening Settings. The additive migration is `supabase/migrations/20261026090000_today_fit_eod_policy.sql`.

**Sequential source-of-truth algorithm:** Walk visible open tasks in their existing list order using the existing capacity-facing estimate projection. Missing or non-positive typed estimates remain `unknown_estimate` / “No estimate” and never consume remaining time. Under `allow_start_carry`, tasks remain startable, but the visible fit cue marks the task whose full estimate crosses the remaining flexible-time boundary as past / “May not fit”; subtract its full estimate so subsequent tasks remain beyond the cut-line. The cue is advisory, not a veto. Under `strict_finish`, a positive estimate is in-window only when its full estimate is less than or equal to remaining flexible time; subtract only estimates that fit. A task that does not fit is marked past but does not consume remaining time, so a later shorter task may still fit.

**Interaction:** The Preferences → Today → End-of-day fit control saves the selection to the existing per-user `user_settings` row. Changing this policy only changes fit classification; it never changes task order or task state. “May not fit”, “No estimate”, “Due today”, and “Overdue” remain text cues, with due labels independent of fit. Capacity left/short copy remains derived from the existing overload signal; `deriveTodayCapacity` is not duplicated or redefined.

**Validation required:** Unit tests cover both policies and default compatibility. CI must pass focused tests, non-negotiables, typecheck and production build. Human device check: overloaded day under default policy matches Phase 1, switch to strict finish and observe additional “May not fit” cues, then switch back and confirm the cut relaxes without a full reload or list reorder. Stage 2 remains open until its device matrix is recorded; this Phase 2 PR does not close #357 or authorize Stage 7.


## Intelligent fit selection — implementation in progress

Positive typed estimates participate in the timed selection pass. Items without a positive typed estimate remain explicitly unknown and are excluded from timed fit and carry arithmetic, even if the intelligence profile can suggest a duration. The shared sequence plan exposes `unknownIds` separately from `fitsIds`; this is not a task-state mutation or a saved reorder. The presentation integration and interval-aware validation must still be completed before this policy is considered shipped.
