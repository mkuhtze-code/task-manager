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
The engine accepts either Home or Office as the selected start/end anchor. It does not autonomously select a workplace. A future workday assessment can compare both candidate plans and expose commute cost, site coverage and fixed on-site commitments for user review.
