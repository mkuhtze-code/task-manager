# Universal Intelligence — Pass 4: Operational Assessment Coordination

## Objective

Pass 4 adds a deterministic coordination layer over the bounded Universal Context Snapshot. It makes the same workspace facts available to operational assessment across the CPU interaction path and the authenticated Claude/MCP day-read path.

## What it coordinates

- Fixed-time Tasks, Meetings, Calendar commitments and Trip-local Travel anchors are projected into the existing workspace-day transition engine.
- Explicit interval overlaps are detected separately from travel feasibility, so unknown route evidence is never presented as a confirmed conflict.
- Saved Travel leg evidence is reused only under the transition engine's adjacency and provenance rules.
- Stored Task→Job, Meeting→Job and Travel-stop→Job links are surfaced as explicit relationships.
- Missing Job targets are called unresolved only when the Jobs slice is known complete; partial or scope-restricted data remains unknown.
- Domain coverage, known counts, loaded counts and omitted counts travel with the assessment.

## Runtime integration

The CPU Tasks brain consumes the assessment as an observational contribution. The authenticated Claude day API returns structured operationalAssessment beside universalContext; MCP dokkit_read_day inherits the same result through that route.

## Authority and certainty

No scheduling, reordering, record writes or autonomous action. No route is invented. Explicit overlaps are conflicts; unknown route/timing evidence is reported separately. Partial or restricted slices cannot establish that a domain is empty. Existing domain services and deterministic planning engines remain authoritative.

## Validation

Dedicated unit tests cover overlap detection, stored relationship projection, partial-domain semantics, unknown route evidence and exclusion of completed/conditional/carried Tasks from fixed anchors. Full CI, typecheck and production build remain required before merge.
