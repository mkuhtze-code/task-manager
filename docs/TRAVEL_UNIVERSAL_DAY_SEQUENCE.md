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


## Universal transition contract (Stage T1)

The shared `lib/transitions/commitmentTransitions.ts` engine represents movement between ordered commitments independently of their surface. Endpoints can be Travel stops, Meetings, Jobs, Tasks or calendar commitments; the Travel sequence adapter currently supplies Travel stops and linked Meetings.

Each transition keeps three facts separate:

- **Evidence:** known or unknown, with its source and duration. Missing evidence remains unknown; a numeric zero is retained only when explicitly supplied.
- **Schedule window:** available minutes between the previous commitment's end and the next fixed start. The first transition uses the day's effective opening boundary.
- **Feasibility:** clear, tight (15 minutes or less by default), conflict (known requirement exceeds the available window), or unverifiable (route evidence or a fixed schedule anchor is missing).

The engine is pure and read-only. It does not geocode, fetch routes, reorder commitments, write records, or infer a schedule for flexible items. It is additive to the existing Travel day assessment: the existing deterministic assessment remains authoritative for its current per-stop status, while the transition list exposes a reusable, cross-surface contract.

The MCP `dokkit_assess_travel_day` response exposes this same transition list, so agents receive the same evidence and feasibility boundaries as the Travel domain. Future Job, Meeting, Today and other commitment adapters should call this engine rather than introduce surface-specific transition arithmetic.


## Today transition integration (Stage T2)

Today now builds a single read-only transition sequence from explicit fixed-time task anchors and scheduled Meeting, Calendar and Travel commitments. It reuses the shared transition engine rather than adding Today-specific feasibility arithmetic.

- Only persisted task clock times and actual commitment windows are treated as fixed anchors. Projected starts, inferred day-parts, conditional work, completed tasks and carried-forward clock values are not promoted into commitments.
- Existing task route evidence is carried forward only when the two located tasks remain adjacent in the saved route order and also remain adjacent in the merged chronological sequence.
- A Meeting, Calendar commitment or Travel stop breaks task-route adjacency. Dokkit does not reuse a route leg across an intervening commitment.
- Trip-local Travel wall-clock anchors are read from their saved local date/minute fields.
- Today has no single authoritative workday opening boundary, so the first transition's available window remains unknown. Midnight and guessed workday starts are not substituted.
- A missing previous commitment duration keeps the following available window unknown.
- Today surfaces tight/conflicting arrivals and route/window uncertainty beside the affected fixed-time item. The adapter is read-only and does not fetch routes, geocode, reorder, schedule or mutate records.

This is the first live Today consumer of the universal transition contract. Job- and Meeting-owned adapters and agent-facing cross-surface assessment remain subsequent stages.

## Workspace day assessment and MCP integration (Stage T3)

The shared transition engine now has a workspace-day adapter exposed through `dokkit_assess_day_transitions` (`today:read`). It reads the canonical day projection and merges explicit fixed-time Tasks with timed Meetings and Calendar commitments in the requested IANA timezone.

- Only explicit timed Tasks, scheduled Meeting records and timed Calendar commitments enter the sequence. Projected placements, inferred day-parts, carried-forward times, conditional work, deadlines and all-day commitments are excluded.
- Meetings linked to a Job retain that Job's saved name and location as context. A linked Job location is not treated as a route estimate or silently copied into the Meeting's own place.
- Jobs with a matching `scheduled_date` are returned as date-only anchors. They are deliberately not inserted into a clock sequence because Jobs have no authoritative appointment time.
- The adapter uses the same deterministic transition engine as Today and Travel. Schedule gaps are calculated only when the preceding commitment duration is known. Positive saved Travel base/stop legs are used only when the adjacent Travel stops remain adjacent in the merged chronological sequence. Persisted zero values remain unknown because the schema defaults these columns to zero and has no provenance flag to distinguish an explicit zero.
- The first window remains unknown because the workspace day has no single universal opening boundary.
- Fixed-time Travel stops are included only when the saved Trip-local date matches the requested day. A Meeting, Task or Calendar commitment between two stops breaks reuse of their saved route leg. `dokkit_assess_travel_day` remains available for the full Trip-local work-window assessment and authoritative itinerary sequence.

This is a read-only MCP operation. It does not write, reorder, schedule, geocode or fetch routes. The response identifies when saved Trip-local route evidence is used and directs agents to the Trip-local Travel assessment for the full itinerary work-window analysis. Missing evidence is never treated as zero.


## Transition-aware planning and revision (Stage T4)

The shared `previewWorkspaceDayChange` projection simulates one proposed fixed-time Task, Meeting or Calendar creation/revision against the canonical workspace-day sequence. It returns before/after transition status counts and the transitions whose feasibility or route evidence changes.

- Preview input uses a workspace-local minute (0–1439), a known duration or explicit unknown duration, and an optional place.
- New commitments use a preview-only identity; no canonical ID is fabricated or persisted.
- Saved route evidence is retained only when the same endpoints remain adjacent and their locations remain unchanged. Moving an item can break adjacency; changing a location invalidates affected incoming/outgoing route evidence.
- Missing route evidence remains unknown. The preview does not fetch routes, geocode, reorder commitments, move other records, or commit anything.
- The authenticated `POST /api/transitions/preview` endpoint exposes the projection to UI review surfaces.
- MCP `dokkit_preview_day_change` exposes the same deterministic projection under `today:read`. It is a read-only assessment; a separate authorized mutation tool and explicit user confirmation are still required to save a change.

This first preview contract covers one fixed-time create/revision at a time. Multi-day moves, all-day changes, deletions and automatic reshuffling are not inferred.
