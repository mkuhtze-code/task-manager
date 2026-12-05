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

1. Run acceptance testing for meeting-action promotion across task identity, Today/Jobs projection and retry/concurrency behaviour.
2. Expose the same revision controls directly from Today rather than requiring navigation to the canonical detail page.
3. Confirm location/time revisions refresh all relevant travel projections and inspect travel edge cases.
4. Expand acceptance coverage for simultaneous edits, stale tokens, retry-after-success, calendar overlap, all-day events, timezone boundaries, and status transitions.
5. Verify the Meetings mixed view against connected calendar providers and long planning horizons.

## Acceptance invariants

- A Dokkit commitment has one stable record ID across Meetings, Today and MCP.
- A promoted meeting action uses its action UUID as the canonical task UUID; retry and concurrent promotion converge on one task, linked by `meeting_actions.task_id`.
- Promotion uses the shared Capture commit executor; it does not create a second meeting-specific task record.
- MCP promotion requires `tasks:manage` and `confirmed:true`; it cannot mutate account, security, preferences or permanent-delete capabilities.
- A provider event remains a provider event; it is not copied into `meetings`.
- A stale revision never overwrites a newer one.
- A completed, cancelled or no-show commitment does not consume active Today capacity.
- A missing time is not invented by the revision endpoint.
- A failed or unverifiable write is never reported as successful.


## Meeting action → task ledger (first implementation)

- Each unpromoted action now has an explicit **Add to tasks** operation on the canonical meeting detail.
- Promotion validates the authenticated owner, meeting, linked Job and action; the action description is retained as the task title.
- The shared Capture commit executor is the only task commit path. The action UUID is used as the task UUID, so repeated requests and concurrent clicks converge on one task identity.
- After the task write, Dokkit links `meeting_actions.task_id` with a compare-and-set update and reads the task back before reporting success. If task creation succeeds but linking cannot be verified, the UI receives an error and can safely retry.
- A promoted action remains visible in the meeting record as **In task ledger**; it cannot be removed from the meeting while its canonical task link exists.
- MCP exposes `dokkit_promote_meeting_action` under `tasks:manage`; the tool requires `confirmed:true` after a direct user instruction. The browser operation is an explicit user click.
- The task inherits the meeting's Job and location context. It remains unscheduled unless a date/time was explicitly supplied elsewhere; the system does not invent a deadline.
