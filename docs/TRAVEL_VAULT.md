# Travel vault + work-first trips

## What landed

1. **`travel_documents` table** — flights, bookings, tickets, emails, notes per trip (RLS by user).
2. **`trips.intent`** — `work` | `personal`, default **work**.
3. **`TravelVaultSheet`** — paste confirmation / email / speech → structured vault entry.
4. **Trip detail** — **Vault** is available through **Trip tools**; Add stop remains the single primary action.
5. **Plan a trip** — defaults to **Work** intent and persists `intent` on create.
6. **Engine travel context** — same speech/ANSWER capacity as jobs, scoped to the active trip day.
7. **Auto flight → itinerary** — vault flights create a `activity_type: flight` stop on a matched trip day.

## Trip-day temporal contract (T0)

- `resolveDayAnchor` in `lib/travel/travelContext.ts` is the single source of truth for a day's usable window.
- A local landing time starts usable time **45 minutes later** by default. The buffer is clamped to 0–180 minutes.
- If there is no landing time, use `day_start`, then 08:00. The end uses departure time, then `day_end`, then 20:00.
- Capacity, engine context, and fixed-time conflict checks use this same effective window. Arrival/departure clocks remain local wall-clock values.
- The trip-day header shows landing/departure, effective opening/closing, usable minutes, and editable arrival/departure clocks.
- Saving a flight with “Shape this day from flight times” updates the first-day arrival or last-day departure anchor. It defaults on for first/last trip days and off for middle days. Re-saving a matching flight updates its itinerary activity and vault record instead of adding duplicates. Deleting a flight that set a day anchor asks whether to clear that anchor or keep it as a manual time.

## Engine travel context

- `lib/travel/travelContext.ts` — day window + remaining mins from stops/drives
- `InteractionInput.context.travel` + `ReasoningContext.travel`
- `runCaptureDock` accepts `travel` + `interfaceName: 'travel'`
- Trip detail **Add stop** runs `runCaptureDock` before insert:
  - feasibility questions → **ANSWER** (no mutation; message in sheet)
  - structured phrases → interpret location/job, then insert activity
- ANSWER uses trip-day remaining capacity (same V3 fit path as work)

## Vault → itinerary bridges (T2)

- Flight evidence can create or update one `activity_type: flight` anchor. A re-save first reuses the document's `activity_id`, then looks for a matching flight across the trip's days before inserting. Moving the flight updates its day rather than leaving a duplicate behind.
- Flight evidence links `travel_documents.activity_id` + `trip_day_id`; **Shape this day from flight times** updates only the first-day arrival or last-day departure anchor.
- Booking evidence can optionally be added as one all-day `stop_kind: stay` stop on its check-in day. It is an itinerary place, not a task. The evidence retains the check-in/check-out window and location.
- The vault list is chronological by event time, falling back to capture time for undated evidence. Linked evidence exposes **View linked itinerary day**; the vault remains the evidence store, not a second itinerary.
- Unchecking the box to store evidence only does not create an itinerary row.

## Apply migration

Run in Supabase SQL editor (or your migration pipeline):

`supabase/migrations/20261006090000_travel_documents.sql`

## Not yet (next)

- File upload to Storage on documents
- Trip-day meetings into `processInteraction`
- Native Travel shell
- Continuous voice on trip surface (`speech_transcript` already supported by the contract)

## Product rule

Vault stores **evidence** of the trip. Itinerary stays in days/activities. Jobs stay the home of work files; vault holds travel artefacts. Flights may bridge both when the user opts in.

T2 acceptance tests for stay drafts, idempotent activity matching, and chronological evidence ordering live in `lib/travel/__tests__/travelDocuments.test.ts` and run through `test:travel-day`.

## Typed trip logistics records (2026-12-06)

The existing `travel_documents` vault now carries a separate `record_kind` classification while retaining its original `doc_type` and evidence semantics. This is deliberately additive: it does not create a second itinerary or a parallel booking database.

Supported kinds:
- `flight`
- `accommodation`
- `ground_transport`
- `reservation`
- `activity`
- `insurance`
- `correspondence`
- `note`
- `other`

The current vault capture infers a kind deterministically from the document type and visible text. The classification is metadata, not a claim that a provider booking has been verified. Users and agents can correct it.

### MCP operational contract

- `dokkit_list_travel_records` reads records for one owned Trip.
- `dokkit_create_travel_record` writes a typed evidence record using a stable UUID `requestId`; retries with the same payload are idempotent.
- `dokkit_revise_travel_record` requires the current `expectedUpdatedAt` and an explicit `confirmed:true`.
- Trip, Trip-day and activity links are validated against workspace ownership and parent Trip consistency.
- Record changes do not create, move, reorder or reschedule itinerary activities. Those remain separate Travel operations and continue through the Trip-local impact-review flow.
- Administrative, account, security and preference data remain outside MCP.

### Migration

Apply `supabase/migrations/20261206000000_travel_record_kinds.sql` before deploying the application commit. Existing rows are backfilled from their existing `doc_type`; ambiguous legacy bookings remain reservations rather than being guessed as accommodation or transport.

### Scheduling authority

`record_kind` is classification for retrieval, presentation and agent reasoning. It is not itself a timed commitment, does not consume Today capacity, and does not establish that a provider booking is confirmed. Only an explicitly linked itinerary activity or canonical Meeting participates in the existing scheduling and transition engines. A document's `starts_at` / `ends_at` are evidence metadata and must not be promoted into schedule constraints without an explicit user-approved itinerary link.

## Travel operations engine (2026-12-06)

The typed vault now has a provider-neutral booking lifecycle. Each record carries a user-stated booking status (unconfirmed, held, confirmed, changed, cancelled, completed) independently from its evidence state (unverified, documented, provider_verified, disputed, stale).

- Status changes follow deterministic transition rules. Cancelled and completed records are terminal; replacements are new records, not silent reopenings.
- User-entered or agent-entered confirmed is a booking status, not provider verification.
- An attachment can support the documented evidence state. The application and MCP cannot claim provider_verified; that state is reserved for a future trusted provider adapter.
- Provider name and status notes are descriptive metadata. They do not establish a live provider connection.
- UI and MCP writes use the same operation service, travel:manage, explicit confirmation and expectedUpdatedAt concurrency checks on revisions.
- Lifecycle changes never create, move or reschedule itinerary activities. A user must separately approve any itinerary bridge through the existing review-first flow.

Apply supabase/migrations/20261206150000_travel_booking_lifecycle.sql before deploying this application change.

## Disruption intelligence (2026-12-06)

Trip disruption reports are stored separately from booking records and itinerary activities. The report captures the event, its source/evidence classification, observed/effective times, original and revised schedule windows, and a deterministic impact snapshot.

- Supported reports include delays, cancellations, schedule changes, missed connections, booking changes, closures and weather.
- Reports may link to an existing vault record and its itinerary activity. Ownership and Trip membership are checked on the server.
- The impact engine compares revised arrival time in the saved Trip timezone with the next fixed itinerary commitment. It distinguishes a timing conflict, a 30-minute-or-less window, an unverified route window, and insufficient evidence.
- A positive time window is not treated as a verified connection: route/transfer duration is not inferred.
- Cancellation never removes the linked itinerary activity. The report explicitly identifies that activity for user review.
- Disruption reports have an explicit review lifecycle (open → acknowledged → resolved/dismissed). Resolved and dismissed reports are terminal; a new event is recorded if circumstances change. There is no autonomous rebooking, cancellation, reordering, schedule adjustment or route fetch.
- Manual reports remain unverified; a linked attachment can support documented evidence. Provider-verified evidence is not available until a trusted provider adapter exists.

The same list/report/review operations are available through MCP as `dokkit_list_travel_disruptions`, `dokkit_report_travel_disruption` and `dokkit_update_travel_disruption`, using `travel:read` and `travel:manage`.

## Cross-surface disruption awareness

Active (open or acknowledged) disruptions linked to a Trip day or affecting its next fixed stop are projected into the shared workspace-day assessment. They appear on Today and in the Jobs/Meetings transition panel, with evidence provenance and the current downstream impact. The same assessment is included in MCP `dokkit_assess_day_transitions`; `dokkit_read_day` includes the disruption details only when the token also has `travel:read`. These are read-only signals: no booking, itinerary, task, meeting or job is changed.


## Disruption recovery planning foundation

The recovery comparison engine accepts up to 20 explicitly supplied alternatives and compares each proposed arrival with the next fixed commitment. It reports overlap, short windows, unverified windows and missing timing independently. User-entered transfer estimates can expose a tighter margin but never become verified route evidence.

- Alternatives are comparison candidates, not recommendations; the engine returns no selected option.
- Optional booking URLs are accepted only over HTTPS and are exposed as external review links. Dokkit does not submit bookings, cancel reservations or alter the itinerary.
- Unknown arrival/commitment timing remains unknown. A positive window is not described as safe without trusted transfer evidence.
- The engine is pure and deterministic. It performs no provider calls, route calculation, database writes or MCP actions.

## Recovery comparison integration

The read-only recovery comparison is now connected to saved Trip data:

- `POST /api/travel/[tripId]/recovery` accepts an active `disruptionId` and up to 20 user-supplied alternatives. The API does not accept a caller-supplied downstream commitment.
- The operation service verifies Trip ownership and active disruption status, resolves the linked itinerary activity, and loads the next pending fixed activity from the saved Trip itinerary.
- The downstream commitment is converted from its Trip-local date and wall clock using the saved IANA timezone. Ambiguous or invalid local times remain unknown rather than being shifted through the server timezone.
- The Trip Disruptions panel now offers a recovery comparison workspace with multiple arrival candidates, optional manual transfer estimates and optional provider links.
- MCP exposes the same assessment as `dokkit_assess_travel_recovery` under `travel:read`. Agents supply candidate alternatives; Dokkit supplies the authoritative next fixed commitment.
- Comparison output is read-only. It does not select an option, verify a route, mutate the itinerary, book, cancel or rebook. Provider links are external review only.

The comparison is deliberately limited to the next fixed commitment in this pass. Full multi-commitment cascade simulation, live provider alternatives and reviewed execution remain later work.


## Persisted Trip route evidence

Trip route refreshes retain the shared route-evidence envelope alongside the legacy minute and polyline columns:

- `trip_days.base_route_evidence` records the route from the day base to the first pending stop.
- `activities.route_evidence` records the route from that stop to the next stop; the final stop records the return-to-base leg when a base is configured.
- Each envelope retains availability, source, provider, traffic-aware duration, baseline duration, distance, departure time, calculation time and an explicit unknown reason.
- Missing coordinates, missing base locations and unavailable route results are represented as unknown. The legacy numeric fields remain for existing UI consumers; a stored zero in those fields is not route evidence.
- A provider request failure still aborts before any route writes, preserving the previous saved route evidence. A successful refresh replaces stale evidence with the newly calculated available or unknown state.
- Google Routes estimates are traffic-aware driving estimates, not confirmed travel, booking or transfer-provider facts.

Apply `supabase/migrations/20261206180000_travel_route_evidence.sql` before deploying the application commit.
