# Everyday Mobility: daily route model

The mobility engine is a deterministic, read-only planning projection over confirmed locations and route evidence.

## Contract
- One route model spans home, office, project/job sites, tasks, meetings, appointments, suppliers and linked travel commitments.
- Home/office anchors remain sourced from the user's private user_settings profile; project locations remain sourced from canonical Job or commitment records.
- Fixed commitments are chronological anchors and are never moved.
- Flexible stops are inserted only when both connecting legs have route evidence and the fixed arrival remains feasible.
- Unknown legs remain unknown. Missing coordinates or provider results are never treated as zero minutes.
- Route order is advisory. It never changes task order, meeting times, job dates, Trip days or itinerary activities.
- Route evidence retains provider source and calculation time. Traffic-aware and baseline estimates are not interchangeable.

## Initial algorithm
The first pass inserts flexible located stops into gaps before fixed commitments using the lowest evidenced incremental drive cost that preserves the next fixed arrival. This is a deterministic heuristic, not a claim of globally optimal routing. Stops that cannot be placed remain explicitly unplaced. A later pass can replace the heuristic with a bounded route-matrix optimizer without changing the stop/evidence contract.

## Work-from-home versus office
The engine accepts either Home or Office as the selected start/end anchor. The workday assessment compares independently calculated Home-based and Office-based plans, checks required on-site commitments against both candidates, and reports the travel-time difference when both routes are evidenced and feasible. It never chooses a work location; the result is explicitly for user review.


## Reusable destinations

The existing Saved Places concept now supports optional confirmed location metadata: destination kind (project, supplier, depot or other), formatted address, coordinates, provider place ID and confirmation timestamp. Legacy saved places remain valid without coordinates. The Preferences panel allows the user to add/edit a destination and select its address through the existing Places autocomplete flow.

Home and Office remain private user profile anchors in user_settings. They are not duplicated as ordinary saved places. Job locations remain canonical on Jobs; the destination registry is for reusable places that are not necessarily Jobs.

Migration: supabase/migrations/20261206110000_saved_place_locations.sql.

## Traffic-aware route evidence

The authenticated route-matrix endpoint accepts 2–10 explicitly supplied locations and an optional departure timestamp. It calls Google Routes Compute Route Matrix with TRAFFIC_AWARE_OPTIMAL and returns directed leg records with traffic duration, static duration, distance, provider status and calculation time. It does not persist routes or change a user's schedule. The element cap respects the provider's traffic-aware matrix limit.

A missing route is returned as no_route, never as a zero-minute leg. Provider failure returns an error rather than silently falling back to a baseline duration.
