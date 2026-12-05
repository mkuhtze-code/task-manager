# Shared Travel day sequence

## Purpose
Travel feasibility must assess the real day across the ordered itinerary and linked Dokkit meetings. The same deterministic assessment is used to label linked meetings in the Travel day view.

## Ordering
- Existing itinerary stop order is authoritative and is never silently changed.
- Meetings are ordered by their stored start instant, interpreted in the user's local browser timezone.
- A meeting is inserted before the next later fixed-time itinerary stop. Flexible itinerary stops retain their relative order, but are not treated as immovable commitments before a meeting because they have no clock anchor.
- This is a conservative integration boundary, not an automatic scheduler. It does not claim to know the exact position of flexible stops when they have no time anchor.

## Route evidence
- The base-to-first-stop estimate is retained when applicable.
- An existing cached itinerary leg is retained only when its two original adjacent stops remain adjacent in the combined sequence.
- Every new transition involving a meeting is unknown until the route provider supplies an estimate. Flexible stops with no clock anchor do not contribute duration to fixed-appointment feasibility; their time cost remains included in Travel day capacity.
- Unknown routes never become zero-minute drives and never become hard conflicts solely because evidence is missing.
- A known minimum arrival that is already later than a fixed appointment remains a hard conflict.
- A fixed appointment re-establishes the clock for subsequent sequence items.

## Scope
This pass wires the shared assessment into the Travel trip-day meeting list. It does not write to meetings, move itinerary stops, reorder objects, request new routes, or mutate Today/Meetings/Jobs. It preserves the existing meeting and trip records and surfaces clear, tight, conflict, or unverifiable travel status alongside linked meetings.

## Validation
The test file `lib/travel/__tests__/travelDaySequence.test.ts` covers itinerary-order preservation, retention of valid adjacent route evidence, and unknown cross-surface transitions.
