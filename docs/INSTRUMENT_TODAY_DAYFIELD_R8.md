# Today Day Instrument — R8

## Design scope source

This build phase follows the uploaded Today/whole-product redesign reference and the prior design exploration conversation. The reference is the governing visual and interaction scope; this phase borrows its composed day overview, segment-like spatial structure, clear focus period, and relationship between capacity and commitments—not its specific blue/glass color treatment.

## Composition contract

Mobile Today is composed in this order:
1. Day identity and date navigation.
2. A compact capacity readout sourced from the existing day model.
3. A spatial day field with fixed commitment anchors and the existing non-mutating time explorer.
4. One primary Capture action.
5. Explicitly opened contextual controls for day context, map/route, reality check, and settings.

The prior conventional banner/disclosure arrangement is replaced on mobile. Desktop remains unchanged.

## Behavior preservation

- `deriveTodayCapacity`, `deriveTodayDayPresentation`, `buildLiveDayPlan`, and the current task ordering/fit selectors remain the authority.
- Fixed commitments remain canonical links; the day-field scrubber remains inspection-only.
- Capture opens the existing capture flow; it does not itself create or schedule anything.
- Date selection, map/route, reality check, settings, and route refresh remain explicit actions.
- No schema, fetch, scheduling, ranking, persistence, or domain-engine change is part of R8.

## Acceptance gates

- CI: focused Today tests, typecheck, non-negotiables scan, production build.
- Visual/manual: 320/360/390px, selected historical date, no commitments, dense commitments, overloaded day, long labels, keyboard and screen-reader names, 200% zoom, reduced motion.
- Verify mobile visual hierarchy against the reference composition, not against the previous header.
- Desktop is not redesigned by this phase and remains unchanged.

## Next phase

Subsequent Today work must continue to refer to the design exploration and the uploaded target reference. Do not regress to incremental CSS refinement. The following phase can deepen the segment-level day structure only when task/commitment data supports it without inventing placement or changing the fit engine.
