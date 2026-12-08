# Universal Intelligence — Pass 3: Surface Integration

## Objective

Pass 3 moves the Universal Context Snapshot from a CPU contract with one Travel consumer into a live workspace context shared by Today Capture, Travel Capture and the Claude/MCP day-read surface. Specialist brains now reason over the same bounded domain records and can expose explicit cross-domain links.

This is a read/assessment architecture. It does not replace the Task, Job, Meeting, Calendar, Travel or Incoming domain services and does not grant mutation authority.

## Runtime integrations

### Today → Capture Dock → CPU

`components/today/TodayPage.tsx` already loads the operational Today state: open Tasks, Jobs, Meetings, Calendar events and the active Trip day. `lib/cpu/context/todayAdapter.ts` now projects those exact records into the shared snapshot.

The snapshot is passed to `CaptureSheet`, through `runCaptureDock`, into `processCpuInteraction`. The CPU therefore sees the same loaded workspace reality that the originating Today surface is displaying, rather than only a task count and a few manually copied fields.

The adapter records whether Today has finished loading. While it is loading, every slice is marked partial; it does not claim that an empty array means the workspace has no records.

### Travel → Capture Dock → CPU

The Travel trip surface remains a direct consumer of the shared snapshot contract. Its trip/day context includes ordered stops, time semantics, locations and linked Job IDs. Trip-local timezone is kept distinct from the workspace timezone.

### Claude / MCP → canonical day context

The authenticated `/api/claude/v1/day` read now returns `universalContext` alongside the existing read-only day ledger and deterministic 14-day allocation. MCP `dokkit_read_day` calls this exact route, so Claude and other authorised MCP clients receive the same snapshot without an independent reimplementation.

The snapshot includes the authenticated day’s Tasks, Jobs, Meetings, Calendar events and Travel day. It carries source, capture time, as-of date, completeness, availability, known counts and omitted counts. The aggregate record budget reserves capacity across all five domains so a large Task ledger cannot starve Jobs, Meetings, Calendar or Travel. Nested itinerary stops have a separate hard cap and report omitted-stop counts.

Travel details remain scope-gated. Without `travel:read`, the snapshot does not reveal Trip IDs, names, stops, linked Jobs or locations. The Travel slice is explicitly partial with a scope explanation; the separately authorised day-capacity impact remains available under the existing contract.

## CPU reasoning changes

The Tasks, Jobs, Meetings, Travel, Calendar and Learning brains now consume the shared snapshot directly.

- Tasks reports context availability, known counts, loaded and omitted records instead of treating an absent count as zero.
- Jobs and Meetings distinguish unavailable context from a genuine no-match.
- Jobs emits explicit relationship candidates from stored foreign keys: Task → Job, Meeting → Job and Travel stop → Job. It only emits an edge when both endpoints are present in the bounded snapshot.
- Travel distinguishes a confirmed no-trip day from travel information withheld or incomplete under the current context.
- Location reasoning now sees known locations from Tasks, Jobs, Meetings, Calendar and Travel, merged with existing working-memory locations.
- Learning reports the provenance-bearing workspace evidence alongside interaction evidence. Workspace evidence remains observational; it cannot grant authority or trigger a write.

All these contributions remain observational. Existing deterministic interaction outcomes and authority checks remain authoritative.

## Tests added

- Today adapter tests verify domain projection, trip-local timezone and incomplete-loading semantics.
- CPU tests verify snapshot-driven context, cross-domain stored relationships and location grounding.
- Day API tests verify the snapshot contains the expected domains and that Travel details remain hidden without `travel:read`.

## Remaining integration boundary

This pass connects the shared context to Today Capture, Travel Capture and the canonical Claude/MCP day read. It does not claim that every Jobs, Meetings or Incoming page independently runs the CPU. Their records are present in the shared workspace context and their own domain engines remain authoritative; direct surface-specific reasoning hooks and Incoming proposal-context integration remain follow-on work.

No autonomous actions, direct database writes from the CPU, or bypasses around Capture review/commit have been introduced.
