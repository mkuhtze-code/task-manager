# Meetings: full lifecycle pass

This pass strengthens the canonical Dokkit-owned commitment record and the Meetings/Today experience without introducing another event identity.

## Implemented in this pass

- Added an authenticated `PATCH /api/meetings/[meetingId]` revision endpoint.
- Every browser revision requires the record's current `updated_at` value. Writes are ownership-scoped and compare-and-set guarded; stale revisions return a conflict rather than silently overwriting newer work.
- Revisions validate commitment type, lifecycle, duration, start time, Job ownership, location and notes. Successful writes are read back before being reported as verified.
- Added a full commitment edit sheet on the canonical detail surface: title, type, lifecycle, date/time, duration, related Job and location.
- Routed Job linking and notes persistence through the same revision endpoint rather than separate direct table updates.
- Added authenticated PATCH transport while preserving the existing POST helper.
- Meetings now includes provider-owned calendar commitments in a distinct read-only section. Legacy Outlook meeting mirrors are excluded so the provider event is not shown twice.
- Today commitments already link to the canonical Dokkit detail route. The new edit experience therefore revises the same record that Today projects; the projection and day capacity refresh on the next Today read.

## Authority and safety

- `meetings` remains the authority for Dokkit-created commitments and their meeting record.
- `calendar_events` remains provider-owned. External events are visible in Meetings but are not editable there.
- No calendar provider writes, duplicate event rows, automatic completion, permanent deletion capability, or agent-autonomous changes are introduced.
- MCP remains governed by its existing scopes, confirmation and version checks.

## Remaining acceptance work

This is not a claim that every cross-surface workflow is complete. The following require a separate verified implementation and acceptance pass:

1. Promote a meeting action into one canonical task through the existing Capture/task writer, then link it via `meeting_actions.task_id` with retry safety.
2. Expose the same revision controls directly from Today rather than requiring navigation to the canonical detail page.
3. Confirm location/time revisions refresh all relevant travel projections and inspect travel edge cases.
4. Expand acceptance coverage for simultaneous edits, stale tokens, retry-after-success, calendar overlap, all-day events, timezone boundaries, and status transitions.
5. Verify the Meetings mixed view against connected calendar providers and long planning horizons.

## Acceptance invariants

- A Dokkit commitment has one stable record ID across Meetings, Today and MCP.
- A provider event remains a provider event; it is not copied into `meetings`.
- A stale revision never overwrites a newer one.
- A completed, cancelled or no-show commitment does not consume active Today capacity.
- A missing time is not invented by the revision endpoint.
- A failed or unverifiable write is never reported as successful.
