# Universal Intelligence — Pass 1 Dependency and Surface Audit

**Status:** Source-level dependency audit complete; implementation has not started.  
**Audited default-branch revision:** `1a791756b23c861a57631d5c81eaa8a412d52956` (9 Dec 2026 UTC).  
**Scope:** Production call sites, orchestration, context assembly, deterministic planning, domain engines, learning/evidence, Capture, Incoming and MCP.  
**Change impact:** Documentation only. No application code or production behaviour changed.  
**Rule:** This is a structural programme. Subsequent passes must consolidate or replace conflicting architecture, not add cosmetic wrappers or superficial integrations.

## Executive verdict

Dokkit has substantial, capable specialist systems. It does **not** yet operate them as one universal intelligence system.

The most important distinction is between **implemented capability** and **runtime-connected capability**:

- The Universal CPU runs when the Capture Dock runs. Its 12 specialist brains contribute observations, and reconciliation produces relationships, act reasoning, opportunities, conflicts and a recommended action.
- The CPU's universal context is still mostly a projection of context supplied by the calling surface. It explicitly performs no broad data reads. Important context slices are unavailable or empty.
- The CPU's reconciled recommendation is not the action consumed by the Capture Dock. The Dock reads the underlying interaction result. The CPU execution boundary has no production call site in the audited default branch.
- The V3 LiveDay/MultiDay planner is used by Today, Selected Day and the Claude day-read endpoint—not as a common planner service across Jobs, Meetings, Travel, Incoming and MCP operations.
- Travel has a capable, separate trip-day sequence and transition engine. MCP has a broad, scoped operational interface and uses several deterministic engines directly. Neither is orchestrated through the Universal CPU.
- Capture's canonical multi-act proposal pipeline is materially more complete than the legacy Dock path, but it remains a separate proposal/commit flow. The Capture Sheet passes a semantic envelope into the CPU Dock; the Travel Dock call does not pass the same envelope.

**Conclusion:** The main constraint is not a lack of intelligence algorithms. It is the absence of a shared, complete, versioned operational context and a common orchestration contract consumed by all product surfaces and external interfaces.

## 1. Audited runtime topology

### 1.1 Universal CPU

Production path observed:

`CaptureSheet / Travel trip page → runCaptureDock → processCpuInteraction → processInteractionCore → runEngineCycle → semantic interpretation / request refinement / authority / planning → CPU beliefs + universal context + specialist brains → reconciliation → Dock mapping`

Evidence:

- `processCpuInteraction()` is called by `lib/engine/captureDock.ts`; no other production call site was found in repository code search.
- `runCaptureDock()` is called by `components/CaptureSheet.tsx` and `app/travel/[tripId]/page.tsx`.
- `processCpuInteraction()` invokes every registered brain using `brains.map(...)`; the default registry contains 12 IDs: semantics, speech, tasks, jobs, meetings, travel, calendar, location, memory, thinking, learning and authority.
- Brains are intentionally observational. They do not mutate records or independently grant authority.
- `reconcileCpuDecision()` computes reconciled relationships, act reasoning, opportunities, conflicts, confidence and `recommendedAction`. It preserves `outcome`, `action`, `request` and authority from the underlying interaction result.
- `runCaptureDock()` consumes `cpuResult.decision.interaction`, not the reconciled `recommendedAction`.
- `executeCpuDecision()` and `dispatchUniversalAction()` have test coverage, but no production call site was found. The dispatcher supports task, list, Job, Meeting and Travel executors, but the audited production path does not register or invoke those executors through the CPU.

**Finding CPU-1 — Reconciliation is not the operational decision path. Severity: P0 architectural.**

The CPU currently enriches and analyses an interaction, but the surface still consumes the underlying interaction result. The reconciled recommendation is therefore not proven to influence production action selection. This is a material gap between the CPU's stated role and its actual runtime authority.

### 1.2 Universal context

`assembleUniversalContext()` is intentionally non-fetching: it does not load a complete workspace graph or perform broad database reads. It builds from `CpuInput.context`, working memory and the interaction result.

Current explicit limitations in `lib/cpu/context.ts`:

- Calendar is marked `available: false` with an empty commitments list. Meeting rows are represented separately; they are not treated as proof of full calendar context.
- Route is marked unavailable.
- Relationships are initialised as an empty array.
- Collections/lists are initialised empty.
- Task context contains a known count, not the task ledger or task-level constraints.
- Jobs and Meetings contain only the arrays supplied by the caller.
- Travel context contains only the trip/day summary supplied by the caller.
- Learned entities are projected from working-memory recent entities, Jobs and locations; this is not a complete shared learning store.

The semantic envelope is accepted only when its source text matches the current interaction text after normalisation. This is a useful integrity check, but it does not solve missing context or missing producer coverage.

**Finding CPU-2 — The universal context is not universal yet. Severity: P0 architectural.**

The CPU can only reason over the operational reality the caller supplies. It cannot independently reconcile the user's wider workspace. The design correctly avoids unbounded hidden reads, but needs an explicit bounded context-provider layer rather than leaving every surface to construct its own partial context.

### 1.3 Semantic and Capture paths

There are now two related but distinct paths:

**Canonical Capture proposal path**

`typed or speech input → interpretCapture → resolveCaptureProposals → optional advisory enrichment → review → commitCaptureProposals`

Observed production consumers include CaptureSheet, inbound email capture and the Claude proposal endpoint. The Capture interpreter uses the speech capture adapter for both typed and transcript input, and the proposal contract retains act-level information such as source spans, entities, temporals, conditions, polarity and dependencies. The commit path is separate from interpretation and is designed not to reinterpret raw text.

**CPU/Dock interaction path**

`runCaptureDock → processCpuInteraction → processInteractionCore`

CaptureSheet passes `canonicalInterpretation.semanticEnvelope` into the Dock. The Travel page calls the same Dock but its call does not pass `semanticEnvelope`. The Dock's task create/update result is mapped into a surface contract; the Capture Sheet separately protects the canonical proposal writer from being bypassed by an engine-generated create/update.

**Finding SEM-1 — Shared semantics are only partially shared. Severity: P1.**

Capture has a canonical multi-act representation, but the CPU/Dock is still a second interaction route. Travel does not supply the same semantic envelope. This creates inconsistent intelligence depth by entry point and risks duplicated interpretation.

The next implementation must not delete the working proposal/commit pipeline or make the CPU a second writer. It should make the semantic envelope a canonical input to shared reasoning and preserve domain-owned, reviewable commit paths.

### 1.4 Deterministic planning

The V3 planning implementation is substantive:

- `buildLiveDayPlan()` composes deterministic fit, sequence, availability and contiguous free-window packing.
- `buildMultiDayAllocation()` repeatedly applies LiveDay across a bounded working-day horizon, allocating each task at most once and preserving unallocated reasons.
- Runtime observations and duration history inform task profiles and estimates.
- The planner is a pure projection; it does not persist or rewrite task placements.

Production call sites found:

| Consumer | V3 integration |
|---|---|
| Today | Direct LiveDay and MultiDay use |
| Selected Day | MultiDay projection for future dates |
| Claude day-read API | MultiDay projection, runtime observations and duration history |
| Jobs workspace | No direct MultiDay planner call found |
| Meetings workspace | No direct MultiDay planner call found |
| Travel workspace | Uses its own trip-day capacity/sequence model; no direct V3 MultiDay call found |
| Incoming | No direct planner call found |
| MCP tools | Read-day endpoint reuses V3; other operations use domain and transition services |

Today and the Claude day-read API separately assemble tasks, meetings, calendar events, Jobs, Trips, settings, duration history and future-day commitments before invoking the planner. This is useful reuse of the same algorithm, but not yet reuse of one shared context assembly service.

**Finding PLAN-1 — One planner algorithm, multiple context assemblers and limited consumers. Severity: P1.**

V3 is strong where it is used. The integration gap is that its inputs are assembled separately and the planner is not a shared capability available consistently to all relevant surfaces.

### 1.5 Travel and transition reasoning

Travel has its own substantive deterministic engine:

- `buildTravelEngineContext()` calculates trip/day work-window context for Travel Capture.
- `assessTravelDayWithMeetings()` evaluates itinerary stops and linked meetings in one ordered sequence.
- `remainingMeetingMinutes()` calculates remaining meeting occupancy.
- Travel transition previews assess downstream effects of itinerary changes.
- Disruption operations assess recovery and downstream impact.
- Workspace transition assessment is exposed through app routes and MCP.

Production consumers include the Travel trip page, Travel transition preview, MCP Travel/day assessment tools and workspace transition APIs.

This is not simply a weaker copy of V3. Travel's trip-local sequence has domain-specific ordering, route evidence and unknown-state rules that should remain specialised. The gap is that its outputs and constraints are not represented through one shared context/decision contract consumed by Today, Jobs, Meetings and other relevant surfaces.

**Finding TRAVEL-1 — Travel intelligence is domain-capable but not universally orchestrated. Severity: P1.**

Preserve the Travel sequence and route-provenance engine. Integrate its typed outputs into shared context and planning interfaces; do not flatten trip-local route semantics into generic task scheduling.

### 1.6 Meetings, Jobs and Incoming

- Meetings have a dedicated domain API and commitment lifecycle, including typed meeting/appointment/booking kinds, duration, time, Job association and participants. Today consumes timed meeting commitments through shared calendar planning functions. Meeting-domain operations are not routed through the Universal CPU.
- Jobs have a dedicated domain model and API, with ownership checks, entitlement checks, idempotent external creation and date/location fields. Today and Travel can consume Job context, but no common universal context provider was found.
- Incoming has a review/approval/commit boundary. External proposals are staged, selected/approved and committed through operational services. This is the correct authority separation. The committed records subsequently become visible to Today through the task ledger; Incoming itself is not a shared reasoning consumer.

**Finding DOMAIN-1 — Domain services are separate sources of truth with no shared intelligence façade. Severity: P1.**

Do not merge domain models or move ownership into the CPU. Introduce a common read/context and impact-assessment layer above the domain services, while retaining domain-specific validators and writers.

### 1.7 MCP and external agents

MCP is not a thin wrapper. Its explicit tool allow-list includes day read, daily mobility, day transition assessment and previews, task lifecycle/revision, Job and Meeting operations, Travel operations, and Incoming operations. It delegates to the day-read API, existing domain APIs and operational services. Scopes, explicit confirmation, idempotency and read-back checks are important boundaries.

The Claude day-read endpoint reuses the V3 MultiDay allocator and runtime duration observations. MCP also invokes Travel sequence and transition engines directly.

No production MCP path calls `processCpuInteraction()`, `reconcileCpuDecision()` or `executeCpuDecision()`.

**Finding MCP-1 — MCP has broad domain reach but bypasses the Universal CPU. Severity: P1.**

This is not inherently wrong: MCP should not have to simulate the UI or use natural-language Capture for structured writes. It should share the same context, reasoning and domain validation contracts, while retaining typed structured-task operations and explicit authority.

## 2. Learning and evidence topology

Learning is distributed across separate mechanisms:

| Evidence/learning source | Current consumer / persistence |
|---|---|
| Speech vocabulary and correction learning | Speech pipeline and Capture |
| Capture speech correction dictionary | Capture/speech correction flow |
| Engine working memory and active request | Engine local/remote persistence paths |
| CPU belief graph | CPU localStorage persistence |
| CPU behaviour beliefs | CPU cycle when caller supplies behaviour observations |
| Duration history | Supabase-backed duration history; Today, Travel, Meetings and Claude day read consume it |
| Runtime observations | Today and Claude day-read planning |
| Travel route and disruption evidence | Travel sequence/recovery and transition services |

The CPU's belief graph is persisted through `loadBeliefGraphLocal()/saveBeliefGraphLocal()`. It is therefore not, by itself, a cross-device or MCP-shared evidence store. The `behavior` input is optional; no production call site supplying explicit behaviour observations was found in the audited call graph. Duration history is more broadly shared, but it is consumed by selected surfaces through separate loaders/builders.

**Finding LEARN-1 — Learning is not yet a common evidence service. Severity: P1.**

The next architecture should unify provenance, confidence, recency, sample sufficiency, contradiction and domain applicability. It should not collapse every evidence source into one untyped memory store. Local interaction state, durable user evidence and derived planning observations need distinct lifecycle and authority rules.

## 3. Surface-to-capability matrix

Legend: **Direct** = production call path observed; **Indirect** = consumes persisted domain output or a derived projection; **Absent** = no direct shared-engine call path found in the audited source; **Partial** = only selected capabilities/context are supplied.

| Surface | Canonical semantic / CPU | V3 planning | Domain reasoning | Shared cross-domain context |
|---|---|---|---|---|
| Today | Partial / no direct CPU | Direct | Calendar + Travel projections | Partial; locally assembled |
| Jobs | No direct CPU | Absent | Job domain | Indirect through Today/task/Job links |
| Meetings | Speech field-fill only; no CPU | Absent | Meeting domain + commitment lifecycle | Indirect through Today/calendar |
| Travel | CPU Dock; semantic envelope not supplied | Absent | Direct Travel sequence, route and recovery engines | Partial; trip-local plus selected linked context |
| Capture | Direct CPU Dock + canonical proposal path | No direct planner call | Proposal resolver/writer | Partial; Capture graph and supplied Dock context |
| Incoming | No direct CPU | Absent | Proposal staging, approval and commit | Indirect after committed task writes |
| Calendar | No direct CPU | Consumed by Today/Claude day context | Commitment/calendar services | Partial |
| MCP / Claude | No direct CPU | Direct through day-read only | Direct typed domain APIs and transition services | Partial; tool-specific assemblers |
| Voice | Speech pipeline; CPU only when handed to Capture Dock | Absent | Speech interpretation | Partial |

This matrix is about shared reasoning integration, not whether a surface is functional. Each surface has meaningful domain functionality.

## 4. Architectural risks and required decisions

### P0 — Establish one bounded Universal Context Provider

A server-side, owner-scoped, date/timezone-aware provider must assemble consistent snapshots from Tasks, Jobs, Meetings, Calendar, Travel, Incoming (where relevant), work settings, duration evidence and relationships. It must support explicit context budgets and freshness metadata. It must never infer a missing record or silently treat unavailable data as empty/clear.

### P0 — Give reconciliation a real, safe role

Define a single decision contract that distinguishes:
- semantic interpretation and evidence;
- operational context;
- reconciled recommendation;
- authority/permission;
- domain proposal;
- execution result and verified read-back.

The CPU may recommend; domain services validate and write. Consequential mutations still require the existing review/confirmation policy. The legacy interaction engine must not silently remain the real decision authority after the CPU is nominally promoted.

### P1 — Make semantic input consistent across entry points

Typed Capture, speech, Travel Capture, Incoming and MCP structured inputs should adapt into the same versioned semantic/evidence contract where applicable. Structured MCP input should remain structured and should not be needlessly reparsed as natural language. Every adapter must preserve source spans, corrections, temporal meaning, polarity, conditions, dependencies and unresolved references.

### P1 — Unify planning context, not domain algorithms

V3 LiveDay/MultiDay, Travel sequence/recovery and workspace transition engines should remain specialised deterministic engines. A shared orchestration service should select and compose them using the same context snapshot, with explicit provenance and unknown states. No duplicated capacity formula should be introduced.

### P1 — Make learning evidence portable and governed

Move durable cross-device evidence out of CPU-only localStorage. Keep ephemeral working memory local/remote according to its existing lifecycle. Define evidence promotion and consumption rules; a single weak sample must not become a global preference or hard constraint.

### P1 — Add observable end-to-end traces

Every integration journey should record (with privacy-safe identifiers):
- context snapshot version, source availability and freshness;
- semantic contract version and source;
- engines invoked and elapsed time;
- evidence used and excluded;
- decisions, confidence and conflicts;
- authority outcome;
- domain proposal and user confirmation;
- persisted record IDs and verified read-back;
- projection invalidation/refresh outcomes.

A passing unit test is not proof that a surface invoked the engine or consumed its result.

## 5. Required acceptance tests for the integration programme

1. Capture a multi-act spoken and typed dump; verify equivalent semantic acts, proposal-local grounding, review state and committed records.
2. Use Travel Capture with the same semantic contract; verify trip-local context and route uncertainty survive without changing Travel authority rules.
3. Change a Job date/location; verify affected Today, route and day-transition projections refresh, while no unrelated task is silently moved.
4. Create, move or cancel a Meeting; verify Today, calendar commitments, free windows and MCP day reads agree.
5. Add or revise a Travel stop; verify both trip-day sequence and workspace-day capacity/transition assessments agree where they overlap.
6. Approve an Incoming proposal; verify the exact approved selection is committed and becomes visible in shared context without reinterpreting the source.
7. Create structured tasks through MCP; verify the same domain validation, ownership, idempotency and ledger read-back as app-originated writes.
8. Record actual task duration; verify eligible history influences future estimates in Today, Travel and Claude day reads without inventing missing actuals.
9. Correct a speech-recognised name; verify future entity grounding consumes the accepted correction through the governed learning path.
10. Force missing or stale context; verify all consumers report unknown/unavailable rather than zero, empty, clear or overloaded.

## 6. Pass 1 completion and next pass

Pass 1 is complete as a source-level dependency map. It does not claim authenticated production acceptance, runtime latency measurement, database-level integration proof or device/browser verification.

**Pass 2 should be a structural Universal Context and Evidence Contract design/implementation**, not a cosmetic refactor:

1. Define canonical types, ownership, source adapters, freshness and context budget.
2. Implement one bounded server-side context provider with explicit partial/unavailable states.
3. Connect Today and Claude day-read to the provider first, then Jobs, Meetings, Travel, Incoming and MCP.
4. Add contract-level integration tests before promoting CPU reconciliation to a production decision boundary.
5. Only then replace duplicate per-surface context assembly and retire obsolete paths.

Do not start by adding more brains, LLM calls, wrappers or UI affordances. Do not route every surface through Capture. Do not make the CPU a database writer. Preserve domain authority, deterministic engines, explicit review and the rule that understanding is not permission.

## 7. Source map

- [CPU façade](../../lib/cpu/index.ts)
- [Universal context assembly](../../lib/cpu/context.ts)
- [Specialist brains](../../lib/cpu/brains.ts)
- [CPU reconciliation façade](../../lib/cpu/reconcile.ts)
- [Universal action dispatcher](../../lib/cpu/actions/dispatcher.ts)
- [Capture Dock](../../lib/engine/captureDock.ts)
- [Canonical Capture interpretation](../../lib/capture/interpret.ts)
- [Capture proposal resolution](../../lib/capture/resolve.ts)
- [Capture proposal commit](../../lib/capture/commit.ts)
- [V3 LiveDay](../../lib/thinking/v3/liveDay.ts)
- [V3 MultiDay](../../lib/thinking/v3/multiDay.ts)
- [Travel day sequence](../../lib/travel/travelDaySequence.ts)
- [Workspace day transitions](../../lib/transitions/workspaceDayTransitions.ts)
- [MCP server](../../app/api/mcp/route.ts)
- [Claude day-read API](../../app/api/claude/v1/day/route.ts)
- [Meetings API](../../app/api/meetings/route.ts)
- [Jobs API](../../app/api/jobs/route.ts)
