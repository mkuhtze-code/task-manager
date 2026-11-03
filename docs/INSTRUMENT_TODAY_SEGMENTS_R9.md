# Today Day Segments — R9 Radical Redesign

## Design source

The user-supplied visual reference in the redesign conversation is the target for the Today page. It is the governing source for the composition: a day presented as distinct Morning / Midday / Afternoon / Evening structures, visible commitments within those periods, a prominent capacity readout, and one clear capture action. Do not treat the existing Today UI as the design baseline. Color is not the primary reference; the composition and hierarchy are.

## What is replaced

- The curved SVG path / fixed-point explorer presentation is removed from the Today mobile first-paint.
- The mobile header is composed as a large date/identity, capacity instrument, structured four-period day, primary Capture action, and secondary context controls.
- Fixed timed commitments are shown within their actual clock period; all-day commitments have a separate band.
- Flexible tasks are presented as a distinct work field beneath the day structure, with a strong section heading and un-carded row rhythm.
- Existing R8 CSS rules that depended on a non-existent `[data-instrument-shell]` wrapper are not relied on. R9 styles target the real Today route classes (`.today-redesign-mobile`, `.today-redesign-page`).

## Behavior contract

- Commitment time grouping uses the commitment's existing local start time. No task is assigned a made-up period.
- Flexible tasks stay in the existing TodayTaskRows ordering and mutation surface.
- `deriveTodayCapacity`, `deriveTodayDayPresentation`, `buildLiveDayPlan`, and `refreshDayModel` remain authoritative.
- Capture, date navigation, task start/stop/complete, details, route, Reality Check, and other actions continue to call existing explicit handlers.
- No schema, fetch, engine, capacity, fit, ranking, or scheduling changes.
- Desktop remains out of scope for R9.

## Acceptance

CI must pass focused Today tests, typecheck, non-negotiables scan, and production build. Manually inspect real mobile rendering against the reference at 320/360/390px, with zero/multiple commitments, all-day events, dense and empty task states, overloaded capacity, keyboard/focus, and 200% zoom. A passing CI run is not a substitute for visual review.

## Design continuation

Subsequent phases must continue to cite the user-supplied reference and the prior whole-product redesign exploration. Do not regress to subtle refinements of the former header/list. Evaluate every Today element against the reference's new composition.
