# Dokkit Intelligence Integration & Product Health Audit — December 2026

**Date:** 20 December 2026 (NZ)
**Revision audited:** `e019c03b` (PR #835, `main`)
**Scope:** Runtime intelligence paths, Capture, learning, cross-surface consistency, MCP, and production health.
**Change made:** Documentation only. This report is the only file added. No product code, migration, configuration or data was changed.

## How this audit was done

- Read the external review supplied by the owner (`review-dec-2026.md`).
- Traced production call sites in `lib/cpu`, `lib/engine`, `lib/capture`, `lib/intelligence`, `lib/thinking`, `lib/operations`, `components/today`, `app/waiting`, `app/api/claude/v1/day`, `app/api/mcp` and `app/travel`.
- Compared the 78 migration files with the live Docket Supabase migration history, using read-only queries against project `mmxazcmhckngolecgyxw`.
- Inspected CI and validation scripts in `package.json`, `.github/workflows/*.yml` and `scripts/*.mjs`.
- Checked live column existence for the latest waits and task-duration migrations.

**Not done in this audit:** I did not rerun the full Vitest suite, Playwright, a signed-in browser session, a real phone, or live end-to-end requests. Those gaps are part of the findings below. Test-category claims come from the repository's CI configuration and test structure, not from a new test run.

**Severity scale**

| Level | Meaning |
|---|---|
| **Critical (P0)** | Blocks safe production change or breaks a core contract. Fix before dependent work. |
| **High (P1)** | Major risk to correctness, trust or cross-surface consistency. |
| **Medium (P2)** | Real gap, but limited to a surface, entry point or operator action. |
| **Low (P3)** | Small inconsistency or cleanup. |

---

## Executive verdict

Dokkit has many capable deterministic parts. It still does **not** run them as one intelligence system.

The biggest problems are not missing algorithms. They are:

1. **The live migration ledger does not match the repository.** This is the most urgent production finding and comes before any further database migration work.
2. **The Universal CPU's reconciliation is not the decision path.** It observes and enriches, but the surface still uses the underlying interaction result.
3. **The same workspace fact can be assembled and ranked differently by Today, the day-read API, MCP and Travel.**
4. **Learning is real in several places, but it is split by source and sometimes by person identity.** One person can become two learner keys; one learned time phrase stays on one device.
5. **MCP has broad, scoped reach, but parity and authority are uneven.** `dokkit_read_day` hides context it promises, and `confirmed:true` is asserted by the agent, not proven by an owner click.
6. **Validation is broad but repetitive, and production/phone behaviour is not proven by CI.**

The core recommendation is the same as the review: **do not build another engine. Connect the existing ones through one bounded context and one decision contract, then prove the same fact survives every surface.**

### Top findings

| # | Finding | Severity | Evidence |
|---|---|---|---|
| 1 | Live migration history has 82 rows for 78 files; 21 local versions are absent from live history and 4 migration names are recorded twice. | **Critical** | Live `supabase_migrations.schema_migrations`; `scripts/check-migrations.mjs` |
| 2 | CPU reconciliation does not drive Capture or any other production write path. | **Critical** | `lib/cpu/index.ts` `processCpuInteraction`; `lib/engine/captureDock.ts` `runCaptureDock` |
| 3 | Today and MCP/day-read can pick different next work because Today applies owner order rules and MCP does not. | **High** | `components/today/TodayPage.tsx`; `lib/today/taskRowModels.ts` `deriveTodayTaskRowModels`; `app/api/claude/v1/day/route.ts` `buildWhatNext` |
| 4 | There is no single server-side context provider. Snapshots are built by Today, Travel and the day-read route from separate assemblies. | **High** | `lib/cpu/context/todayAdapter.ts`; `app/travel/[tripId]/page.tsx`; `app/api/claude/v1/day/route.ts` |
| 5 | Typed/speech UI capture and server capture (email/MCP) run different post-interpretation logic. Learned time phrases are local only. | **High** | `components/CaptureSheet.tsx`; `lib/capture/serverCapture.ts` `interpretServerCapture`; `lib/capture/learnedTimePhrases.ts` |
| 6 | Contact learning keys are split (`name:...` vs `user:...`). A live `contacts` table exists but is empty and unused. | **High** | `lib/intelligence/waitingOnServer.ts` `loadWaitingOn`; `lib/capture/people.ts`; live `public.contacts` |
| 7 | Travel sequence and workspace-day transition reasoning are separate engines with different callers. | **High** | `lib/travel/travelDaySequence.ts` `assessTravelDayWithMeetings`; `lib/transitions/workspaceDayTransitions.ts` `assessWorkspaceDayTransitions` |
| 8 | MCP `dokkit_read_day` promises `universalContext` but its compact response omits it. MCP has no rate limiting and `confirmed:true` is self-asserted. | **High** | `app/api/mcp/route.ts` tool array and `dokkit_read_day` handler; `app/api/claude/v1/proposals/[proposalId]/commit/route.ts` |
| 9 | Validation repeats most gates, omits lint and live checks, and no CI job uses a real phone. | **Medium** | `package.json` `ci` and `build:validation`; `.github/workflows/web.yml`; `.github/workflows/main.yml` |
| 10 | Email attachments are stored but PDF/image content is never understood; emails with no proposal become informational and leave review. | **Medium** | `lib/integrations/inboundEmailAttachments.ts` `extractText`; `app/api/inbound/email/route.ts` `POST` |

---

## 1. What Dokkit can actually do today

### 1.1 Capture

Dokkit has a real, review-gated capture path:

- Typed and speech input run through `interpretCapture` (`lib/capture/interpret.ts`). Speech and typed input share the same deterministic interpreter; the speech hook calls it in `hooks/useCaptureSpeech.ts`.
- It produces multiple proposals, not one action. The proposal contract carries acts, entities, temporals, conditions, dependencies, corrections and confidence (`lib/capture/proposal.ts`).
- Review is separate from commit. `components/CaptureSheet.tsx` builds a `PendingCaptureBatch`, lets the owner select or edit cards, then calls `commitCaptureProposals` (`lib/capture/commit.ts`). Commit does not reinterpret raw text.
- Job and place resolution is real: `resolveCaptureProposals` (`lib/capture/resolve.ts`) resolves exact/unique jobs, aliases, job codes and saved places, and leaves ambiguous links unlinked.
- New Zealand date/time parsing is substantial (`lib/capture/nzDateTime.ts`): relative days, weekdays, `Thursday week`, end of month, fortnights, deadlines and clocks.
- The owner can correct a card before commit. Accepted cards can teach job aliases, name aliases and time phrases (`components/CaptureSheet.tsx` `executeReviewedCaptureBatch`).
- Inbound email and MCP text proposals share the server entry `interpretServerCapture` + `resolveCaptureProposals` (`lib/capture/serverCapture.ts`, `lib/integrations/emailCapture.ts`, `app/api/claude/v1/proposals/route.ts`).
- MCP has both natural-language task creation and structured task creation. Structured proposals are validated and committed through the same writer without being parsed as language (`app/api/claude/v1/proposals/route.ts`; commit route later).

**What works:** single-item and multi-item capture, review before write, job/place grounding, NZ dates, email staging, MCP proposal staging/commit, and idempotent `requestId` protection.

### 1.2 Today and planning

- Today uses the deterministic V3 planner directly: `buildLiveDayPlan` for the day and `buildMultiDayAllocation` for the 14-day horizon (`components/today/TodayPage.tsx`).
- Selected day uses `buildMultiDayAllocation` (`components/today/SelectedDayView.tsx`).
- The day-read API uses the same V3 allocator with duration history and runtime observations (`app/api/claude/v1/day/route.ts`).
- Today also builds a separate `nextWork` projection with owner order rules (`buildNextWorkProjection` in `lib/nextTaskRules.ts`). The row model marks `isNext` from that projection (`lib/today/taskRowModels.ts` `deriveTodayTaskRowModels`).
- The day-read route returns `whatNext`, `waitingOn`, `universalContext`, `operationalAssessment`, `operationalReasoning`, `capacity`, `dayPlan`, commitments, travel and open work.
- The operational reasoning layer combines fixed-commitment overlaps, transitions and V3 fit over one bounded snapshot (`lib/intelligence/operationalReasoning.ts`).

**What works:** deterministic fit, packing, multi-day allocation, overlap detection, explicit unknown states, and a shared read-only reasoning result where the snapshot is supplied.

### 1.3 Waiting and quiet ask windows

This is one of the most connected parts of the product.

- `loadWaitingOn` (`lib/intelligence/waitingOnServer.ts`) loads recorded waits, team offers, assignments, inbound replies, meetings and open tasks, then calls `buildWaitingOn` (`lib/intelligence/waitingOn.ts`).
- It records real evidence closures on the wait row. It never reopens a closed wait.
- It learns wait duration, per-kind and per-person follow-up route, and per-kind/per-person reply window from real closes.
- Owner overrides live in four tables (`wait_timing_overrides`, `wait_person_timing_overrides`, `wait_person_route_overrides`, `wait_person_window_overrides`) and win over learned values.
- The ask suggestion is one item, under real work on Today, never sends anything, respects quiet night hours, stays quiet when history is missing or the window is now, and records seen/confirmed receipts on the wait row (`lib/intelligence/waitingOn.ts` `buildWaitingOn`; `components/today/TodayLiveShell.tsx`; `app/api/waits/ask-window/route.ts`).
- Today, `/api/waits`, `dokkit_waiting_on`, `dokkit_what_next` and `dokkit_read_day` share the same loader and builder.

**What works:** live waits, evidence closure, learned timing/routes/windows, owner overrides, one quiet ask suggestion, and no autonomous sending.

### 1.4 Travel

- Travel has its own trip-local work-window and day-anchor context (`lib/travel/travelContext.ts` `buildTravelEngineContext`, `resolveScheduledDayAnchor`).
- Trip days and linked meetings are sequenced by `assessTravelDayWithMeetings` (`lib/travel/travelDaySequence.ts`), used by the Travel page and MCP `dokkit_assess_travel_day`.
- Route evidence is provenance-bearing: provider traffic-aware, manual user estimate, or explicit unknown (`lib/routing/routeEvidence.ts`). Unknown legs stay unknown.
- Disruption reporting, recovery comparison and transition previews are implemented and exposed through APIs/MCP.

**What works:** trip-local sequencing, linked meeting/stop assessment, route provenance, disruption and recovery preview. **Gap:** this engine is not orchestrated through the shared operational reasoning contract.

### 1.5 MCP / external agents

- MCP exposes 64 `dokkit_*` tools with explicit scopes (`today:read`, `tasks:read/manage/delete`, `jobs:*`, `meetings:*`, `travel:*`, `inbox:*`).
- Most writes require `confirmed:true` and stable `requestId`; many use `expectedUpdatedAt` and read-back verification.
- `dokkit_read_day` calls the same Claude day-read route as the connector (`app/api/mcp/route.ts`).
- `dokkit_what_next`, `dokkit_waiting_on` and `dokkit_read_day_compact` call the shared day/waits paths.
- Structured task creation, task lifecycle, travel records, disruptions, meetings, jobs and Inbox approval are real tools with handlers.

**What works:** broad scoped access, shared day-read for reads, idempotent writes, concurrency tokens, and read-back. **Gaps:** parity and authority details in section 5.

---

## 2. What is built but not connected

### F-01 — CPU reconciliation is not the production decision path
**Severity: Critical (P0)**  
**Files/functions:** `lib/cpu/index.ts` `processCpuInteraction`; `lib/engine/captureDock.ts` `runCaptureDock`; `lib/cpu/brains.ts` `DEFAULT_BRAINS`; `lib/cpu/index.ts` `executeCpuDecision`.

- `processCpuInteraction` runs the 12 brains and `reconcileCpuDecision`, then returns the reconciled decision.
- `runCaptureDock` reads `cpuResult.decision.interaction`, not `decision.recommendedAction`.
- `runCaptureDock` is the only production caller of `processCpuInteraction`.
- Since CaptureSheet's canonical proposal path now owns task writes, `runCaptureDock` is only reached for non-task explanations and fallback messages. The engine cannot create or update tasks through the dock anymore.
- `executeCpuDecision` and `dispatchUniversalAction` have tests but no production call site.
- The CPU code itself says the existing interaction core remains execution authority (`lib/cpu/brains.ts` comment above `DEFAULT_BRAINS`).

**Why it matters:** the CPU currently adds analysis and beliefs but does not select the action the user sees or the record the system writes. Calling it the "universal" decision layer overstates its runtime role.

### F-02 — No single bounded server-side context provider
**Severity: High (P1)**  
**Files/functions:** `lib/cpu/context/contract.ts` `buildUniversalContextSnapshot`; `lib/cpu/context/todayAdapter.ts` `buildTodaySurfaceContextSnapshot`; `app/api/claude/v1/day/route.ts` GET handler; `app/travel/[tripId]/page.tsx` capture path.

- `buildUniversalContextSnapshot` is pure and does no I/O. That is good for testability.
- The snapshot is built separately by:
  - Today for capture (`buildTodaySurfaceContextSnapshot`),
  - the Travel trip page for travel capture,
  - the Claude/MCP day-read route for reads.
- Jobs, Meetings and Incoming do not consume a common context snapshot.
- `assembleUniversalContext` in `lib/cpu/context.ts` still builds from caller-supplied slices and working memory. Calendar, route, collections and relationships remain mostly empty or caller-supplied.
- The day-read snapshot is rich, but it exists only inside that route. It is not a reusable server context service.

**Why it matters:** each surface can load a different subset, with different counts and completeness, and still call its result "the context." The review's P0 recommendation is still unbuilt.

### F-03 — V3 planning is not a shared service across surfaces
**Severity: High (P1)**  
**Files/functions:** `lib/thinking/v3/liveDay.ts` `buildLiveDayPlan`; `lib/thinking/v3/multiDay.ts` `buildMultiDayAllocation`; `lib/intelligence/operationalReasoning.ts` `buildOperationalReasoning`.

V3 is consumed by Today, Selected Day, the Claude/MCP day-read route and the CPU Tasks brain. Jobs, Meetings and Incoming have no direct V3 planning use. Travel uses its own sequence. The shared operational reasoning layer wraps V3 only when a snapshot, clock and window are supplied.

### F-04 — Travel reasoning is domain-capable but not universally orchestrated
**Severity: High (P1)**  
**Files/functions:** `lib/travel/travelDaySequence.ts` `assessTravelDayWithMeetings`; `lib/transitions/workspaceDayTransitions.ts` `assessWorkspaceDayTransitions`; `app/api/claude/v1/day/route.ts` `deriveTravelDayCommitments`.

- Travel page and `dokkit_assess_travel_day` use `assessTravelDayWithMeetings`.
- Today and the day-read/operational assessment use `deriveTravelDayCommitments` and `assessWorkspaceDayTransitions`.
- The workspace transition engine has its own sequence and route-adjacency rules. It is related to the Travel engine but is not the same function.
- The MCP description for `dokkit_assess_day_transitions` explicitly tells the agent to call `dokkit_assess_travel_day` for the full trip-local assessment. That is an admission of two overlapping assessments.

**Why it matters:** a trip with a linked meeting can be sequenced by one engine on the Travel page and another in Today/MCP day transitions. They may agree on saved evidence, but there is no single contract that proves they cannot disagree.

### F-05 — Email attachments are stored but not understood
**Severity: Medium (P2)**  
**Files/functions:** `lib/integrations/inboundEmailAttachments.ts` `extractText`, `storeInboundEmailAttachments`; `app/api/inbound/email/route.ts` `POST`.

Text, CSV and HTML attachments are extracted. PDF, image, Word and Excel attachments are accepted for storage but `extractText` returns `unsupported` and empty text. Only the email body is passed to `stageInboundEmail`. A quote or purchase order in a PDF produces no work and no extracted fields.

### F-06 — Emails with no proposal disappear from review
**Severity: Medium (P2)**  
**Files/functions:** `app/api/inbound/email/route.ts` `POST`; `lib/integrations/emailCapture.ts` `stageInboundEmail`.

If parsing produces no proposal, the message is marked `informational` and no `integration_proposals` batch is created. It is kept as a message, but the owner cannot see it in the review queue. The same happens when a mailbox row is missing: the webhook returns `received:true` without recording a failure the owner can act on. This is a deliberate noise guard, but it also hides context and requests the parser did not recognise.

### F-07 — Learned time phrases stay on one device
**Severity: High (P1)**  
**Files/functions:** `lib/capture/learnedTimePhrases.ts` `loadLearnedTimePhrases`, `saveLearnedTimePhrases`; `components/CaptureSheet.tsx` `executeReviewedCaptureBatch`; `lib/speech/learnedRuleSync.ts` `syncSpeechLearnedRules`.

- Learned time phrases use `localStorage` under `dokkit:captureTimePhrases:<userId>`.
- `syncSpeechLearnedRules` mirrors vocabulary and name aliases to `capture_learned_rules`, but does not mirror learned time phrases.
- Server capture (`interpretServerCapture`) loads stored learned rules and accepted corrections, but has no learned time phrase input.

**Why it matters:** "after smoko → 10:00" learned on the owner's phone will not apply to the same sentence sent by email or MCP, or on another device.

### F-08 — Ask suggestion is connected to Today and MCP, not to the Waiting screen
**Severity: Low (P3)**  
**Files/functions:** `lib/intelligence/waitingOn.ts` `buildWaitingOn`; `components/today/TodayLiveShell.tsx`; `app/waiting/page.tsx`; `app/api/waits/route.ts`; `app/api/mcp/route.ts` `dokkit_waiting_on`.

The Waiting API and MCP return `askSuggestion`, and Today renders it. The Waiting page reads the same payload but does not render `askSuggestion`; it only handles waits, timing, route and window controls. That is not a wrong fact, but it means the Waiting screen and Today show different parts of the same result.

### F-09 — MCP `dokkit_read_day` does not return the context it promises
**Severity: High (P1)**  
**Files/functions:** `app/api/mcp/route.ts` tools array (description for `dokkit_read_day`) and `dokkit_read_day` handler; `app/api/claude/v1/day/route.ts` GET handler.

- The description says `dokkit_read_day` includes the "bounded provenance-bearing universalContext snapshot".
- The Claude day route does return `universalContext`.
- The MCP handler builds a `compact` object and omits `universalContext`, `whatNext`, `waitingOn`, and most of `operationalReasoning`; it keeps a reduced `operationalAssessment` and a reduced `operationalReasoning`.
- An agent that trusts the description expects the shared context and does not get it.

### F-10 — Live `contacts` table is unused
**Severity: Medium (P2)**  
**Files/functions:** live `public.contacts`; `lib/capture/people.ts`; `lib/intelligence/waitingOnServer.ts` `loadWaitingOn`.

The live database has a `contacts` table with `id`, `user_id`, `name`, `phone`, `email`, timestamps. It has zero rows. No code in `lib/`, `components/`, `app/` or `supabase/` reads or writes it. Capture and Waiting derive people from job clients, meeting participants and team members instead. The table is orphaned production schema, and the product still lacks one contact identity.

---

## 3. What works alone but fails across surfaces

These are concrete traces of the same fact through different product paths.

### Trace A — "What should I do next?" on Today vs MCP

**Today**
- `components/today/TodayPage.tsx` loads `nextTaskRules`.
- It builds `nextWork` with `buildNextWorkProjection({ tasks, commitments, rules: nextTaskRules, ... })`.
- `lib/today/taskRowModels.ts` `deriveTodayTaskRowModels` marks `isNext` with `nextWork.nextTaskId`.
- Today also builds `rawLiveDayPlan` with V3 and `liveDayPlan` for capacity/projection.

**MCP / day-read**
- `app/api/claude/v1/day/route.ts` calls `buildWhatNext({ tasks, commitments, now, workStartMins, workEndMins, workDays, jobNameById })`.
- It does **not** load or pass `next_task_rules`.
- `dokkit_what_next` and `dokkit_read_day_compact` return that `whatNext`.

**Result:** if the owner has saved order rules ("do this before that") or uses a non-capacity sort mode, Today's marked next task and MCP's `whatNext` can be different. Today's `buildWhatNext` sibling also exists in `lib/intelligence/dayIntelligence.ts`, so there are two next-work projections in the product.  
**Severity: High (P1).**

### Trace B — Same waiting fact on Today, Waiting, day API and MCP

**Shared part:** all call `loadWaitingOn` / `buildWaitingOn`, so open waits, closures, learned timing, routes, windows and `askSuggestion` agree in content.

**Differences:**
- Today fetches `/api/waits` with the current workspace date and renders `askSuggestion`.
- The day API calls `loadWaitingOn` with the requested `date`, so a future-date read can show a different suggestion from Today's current date. That is date-correct, but callers must know it.
- MCP `dokkit_waiting_on` and `dokkit_what_next` can read the suggestion without marking it seen; Today marks it seen in a `useEffect` when it renders.
- If Today's `seen` request fails, the catch ignores it and the suggestion can appear again next load.
- The Waiting page does not render `askSuggestion`.

**Result:** no false wait state, but the receipt and presentation differ by which surface reads first.  
**Severity: Medium (P2).**

### Trace C — Typed Capture vs email/MCP Capture

**Typed/speech UI:** `components/CaptureSheet.tsx` calls `interpretCapture` directly, then `resolveCaptureProposals`, then optional advisory enrichment. It passes the local language model and local learned time phrases.

**Server (email/MCP):** `lib/capture/serverCapture.ts` `interpretServerCapture` calls `interpretCapture` with server-loaded accepted corrections and `capture_learned_rules`, then adds extra post-processing:
- noise filtering (`final thing`, `heading north`, etc.),
- long-clause recovery,
- clearing inherited time/date fields when the local clause has no cue,
- single-job auto-link by whole-token match across the whole text,
- list-append attachment.

**Result:** the same sentence can produce different cards in typed Capture and email/MCP capture. The server has extra recovery and auto-link logic that the typed sheet does not run. The typed sheet can use local learned time phrases that the server does not have.  
**Severity: High (P1).**

### Trace D — Same person in contact learning

**Files/functions:** `lib/intelligence/waitingOnServer.ts` `loadWaitingOn`; `lib/capture/people.ts` `peopleFromJobs`, `peopleFromMeetingRows`, `peopleFromTeamMembers`, `mergePeople`.

- A team member gets key `user:<uuid>`.
- A job client or meeting participant gets key `name:<normalized name>`.
- Capture people use `client:<name>`, `person:<name>` and `member:<userId>`; `mergePeople` merges by normalized name only for the capture lexicon and does not persist one canonical contact.
- The live `contacts` table is empty and unused.

**Result:** if Morgan is a team member on one wait and the client name on another, the same person's reply history is split across two keys. Each key can learn a different normal wait, route or window. The system can honestly say two different things about the same person.  
**Severity: High (P1).**

### Trace E — Travel stop/meeting day

- Travel page: `app/travel/[tripId]/page.tsx` calls `assessTravelDayWithMeetings`.
- Today: travel commitments are built with `deriveTravelDayCommitments` and placed by V3/calendar logic.
- Day API / MCP transitions: `assessWorkspaceDayTransitions` builds its own ordered sequence including travel stops, meetings and timed tasks.
- MCP `dokkit_assess_travel_day` calls `assessTravelDayWithMeetings`.

**Result:** two sequence engines and one commitment projection can represent the same trip-day. Saved adjacency and route evidence are handled separately. There is no shared test that proves the Travel page, Today and MCP transition assessment return the same order, slack and conflict state for the same trip-day.  
**Severity: High (P1).**

### Trace F — A closed job/meeting/task write from MCP

Writes generally go through the same domain APIs or operational service as app writes, with ownership and concurrency checks. For example `dokkit_create_tasks` stages through Capture and commits through `commitCaptureProposals`; `dokkit_create_meeting` calls the meeting route; task lifecycle uses `applyTaskLifecycle`. So persisted records should appear to readers.

The gap is read-back proof: there is no shared invalidation/refresh signal that updates an open Today screen after an MCP write. Each surface loads its own data on mount or after an action. That is a continuity risk, not a database split.  
**Severity: Medium (P2).**

---

## 4. What is really learned and kept

Dokkit learns in several separate places. Most learning is deterministic and evidence-gated. There is no single evidence store, provenance envelope or correction API across them.

| Learning | Evidence source | Sample floor / confidence | Owner correction | Contradiction / retention risk |
|---|---|---|---|---|
| **Task duration vs estimate** | `tasks.actual_mins` with `actual_source` (`measured` or `lifecycle`); completion loop in `lib/operations/operationalService.ts` `applyTaskLifecycle`; readers in `lib/thinking/runtimeObservations.ts` and `lib/thinking/v3/suggest.ts` | Measured durations only train. `MIN_SAMPLES_FOR_SUGGESTION = 2`; regime change needs 4 timed samples; `regimeLeaf.ts` labels `n >= 7` strong, `n >= 3` suggest. Lifecycle/unmeasured values do not train. | At completion, `CompletionDurationPrompt` offers Less / About right / Longer / Skip. Owner can edit estimates; there is no direct edit of learned history. | Real and durable in Supabase. `actual_source` prevents lifecycle values polluting the model. Different surfaces load history separately (`TodayPage`, `SelectedDayView`, day route) with caps (e.g. 200/250), so estimates can differ at the cap edge. |
| **Carried work / same-day behaviour** | Completed history with created/completed timestamps; `lib/thinking/runtimeObservations.ts` `buildRuntimeObservations`; V3 `lib/thinking/v3/behaviour.ts` | `MIN_BEHAVIOUR_SAMPLES = 2`; cluster floor 2; same-day share needs at least 2; context same-day branch needs 3. | Owner can reorder tasks / use "Not this one"; `next_task_rules` stores pair rules and `evidence_count` increments. Conflict keeps the earlier rule (`record_next_task_preference`). | Durable in `next_task_rules`; learned behaviour is derived, not stored as one record. Today uses next-task rules; day API `buildWhatNext` does not, so the learned order can be ignored by MCP. |
| **Contact reply time (wait duration)** | Closed waits, accepted/declined team offers, completed/cancelled assignments, inbound replies; `lib/intelligence/waitingOn.ts` `learnWaitTiming`; loaded by `waitingOnServer.ts` | Median days, weighted by 90-day recency; wide variation uses upper quartile; recent trend needs `MIN_RECENT_SAMPLES = 3` and at least two-thirds agreeing on direction. No history returns a labelled default, not a claim. | Owner overrides per kind and per person via `/api/waits/timing`; overrides win. | Durable in wait rows + override tables. Person key split can split one person's history. Auto-closures persist `closed_at`/`closed_reason`, so evidence survives. |
| **Follow-up route** | Real wait closes with recorded route; `learnWaitRouteTiming` and `learnPersonRouteTiming` in `waitingOn.ts` | `MIN_ROUTE_SAMPLES = 2`; winner must have more than half (`bestCount * 2 > total`); recent 180-day window can replace overall winner. | Owner override per person/kind via `/api/waits/route`; override wins. | Same person-key split risk. Kind fallback is used if person history is missing. |
| **Reply window** | Real NZ close times and weekdays; `learnWaitWindowTiming`, `learnPersonWindowTiming` in `waitingOn.ts` | `MIN_WINDOW_SAMPLES = 3` eligible daytime closes; slot must have at least two-thirds share; weekday needs 3 agreeing closes and two-thirds share; weekdays-only unless weekend history exists; night (20:00–07:00) is excluded. | Owner override per person/kind via `/api/waits/window`; override wins and can be weekday-specific. | Durable and cautious. Ask suggestion uses the same resolver. Person-key split can split window history. |
| **Capture words, names, jobs, places, times** | Accepted review-card corrections; `lib/capture/learnedAliases.ts`, `lib/capture/learnedTimePhrases.ts`, `lib/capture/learnedLexicon.ts`, `lib/speech/learnedRuleSync.ts` | Explicit correction needs 1; observed repeated usage needs 3; accepted correction counts as 3; minimum 4 characters; whole-token single-pass; equal-evidence conflicts dropped; max 200 rules. | Settings panel `components/LearnedCapturePanel.tsx` lists and removes rules/time phrases. | Word/name rules are mirrored best-effort to `capture_learned_rules`. Learned time phrases are local-only. Sync failure leaves server and device different. Removing a rule requires sync to succeed to remove it server-side. |
| **Preferences / ordering** | Owner edits in Preferences and reorder/"Not this one" actions; `lib/nextTaskRules.ts`; `user_settings` work hours/days/location; onboarding profile drives planning priors. | Order rules save on first signal and count repeats. Work hours/days are direct settings, not learned. | Direct UI controls; Preferences can remove/reverse order rules; conflict message tells owner to change it there. | Durable in `next_task_rules` and `user_settings`. `next_task_rules` is not consumed by the day API's `buildWhatNext`. |
| **Travel route / place** | Saved itinerary legs, Google Routes/Matrix (`routeEvidenceFromGoogleRoutes`), manual user route estimates, saved places, job locations, booking document times; `lib/routing/routeEvidence.ts`, `lib/travel/*`, `lib/capture/savedPlaces.ts` | Not statistical learning. Evidence is `traffic_aware`, `manual`, or `unknown`. Booking document parser uses fixed buffers (e.g. +45 min airport buffer) rather than samples. | Owner can edit trip days, stops, drive times, saved places and locations. Manual estimates are labelled not provider-verified. | Durable with provenance. Unknown stays unknown. Travel sequence is not fed into one shared context/decision layer. |

**Direct answer on contradictory learners:** yes, in three ways:

1. **Person identity split** can produce different learned wait/route/window advice for the same human.
2. **Today vs day API** can produce different next picks because Today uses `next_task_rules` and the day API does not.
3. **Device vs server capture** can produce different interpretations because learned time phrases are local and extra server post-processing is not shared with the typed sheet.

Within the waiting learners themselves, precedence is explicit and mostly safe: person override → person learned → kind learned, with quiet defaults when data is thin.

---

## 5. MCP parity, authority and continuity

### 5.1 Parity

**Same as the app:**
- `dokkit_read_day` calls the Claude day route, so the full Claude payload is the same.
- `dokkit_what_next` and `dokkit_read_day_compact` call that route.
- `dokkit_waiting_on` calls `loadWaitingOn`.
- Task lifecycle, jobs, meetings, travel and Inbox writes delegate to operational routes/services.

**Different from the app:**
- `dokkit_read_day` returns a compact object and drops `universalContext`, `whatNext`, `waitingOn`, and most reasoning. This contradicts its own description (F-09).
- `dokkit_what_next` inherits the day route's `buildWhatNext`, which does not apply Today's `next_task_rules` (Trace A).
- MCP natural-language capture uses server capture rules, not the typed sheet's local learned time phrases or exact post-processing (Trace C).
- MCP travel-day assessment uses the trip-local engine; day transitions use the workspace engine (Trace E).

### 5.2 Authority and scopes

**Good:**
- The tool allow-list is explicit; no admin/account/security routes are proxied.
- Each tool declares a required scope; dispatch authenticates and checks scope before running.
- Most writes require `confirmed:true`, a stable `requestId`, and often `expectedUpdatedAt`.
- Inbox email proposals keep the owner-only approval gate. Claude/agent proposals can be committed by the machine caller only for `claude`/`agent` sources.
- Task deletion is restricted to agent-created tasks and needs `tasks:delete` plus `tasks:manage` and explicit confirm flags.

**Gaps:**
- **`confirmed:true` is self-asserted by the agent.** The server cannot prove the owner saw or approved the preview. The commit route treats a machine token with `tasks:manage` plus `confirmed:true` and a Claude/agent source as conversational confirmation (`app/api/claude/v1/proposals/[proposalId]/commit/route.ts` `conversationallyConfirmed`). This is an intentional design choice, but it is weaker than an owner click in Dokkit.
- **No rate limiting on the MCP route.** Source search finds no `checkRateLimit` call in `app/api/mcp/route.ts`. A leaked token or looping agent can hammer writes.
- **Fixed-time preview checks are partially protected.** `dokkit_reschedule_task` now checks the current task's stored `intended_time` when a date move would move a fixed-time task, which closes the old bypass. Other write paths should be held to the same explicit preview rule.
- **`dokkit_read_day` scope behaviour:** travel details are gated by `travel:read`, but the tool still returns derived travel capacity. That is documented as partial. No issue found in the scope check itself.

### 5.3 Continuity

MCP-created records go through normal tables and APIs, so later reads see them. The weak point is the open-screen refresh path: Today, Waiting, Travel and Jobs each load their own data; there is no shared invalidation or push after an MCP write. An agent can create a task, and an already-open Today screen will not show it until refresh/navigation. That is a continuity gap, not a data loss.

---

## 6. Production health

### 6.1 Live migration history and ordering — **Critical (P0)**

**What I checked**

- Repository: 78 migration files in `supabase/migrations`, all 14-digit versions, all unique. `node scripts/check-migrations.mjs --static` passed.
- Local filename order is correct and monotonic: oldest `20260919000000_admin_audit_events`, newest `20270102120000_wait_ask_suggestion_state`.
- Live `supabase_migrations.schema_migrations` has **82 rows**, **82 distinct versions**, **78 distinct names**.
- Four names appear twice:
  - `capture_learned_rule_kind` (`20261214232107`, `20261219120000`)
  - `revoke_trigger_function_execute` (`20261213083550`, `20261215120000`)
  - `task_offers` (`20261213090539`, `20261217120000`)
  - `teams_created_by` (`20261213083601`, `20261216120000`)
- **21 local version timestamps are absent from live history:** `20261220120000`, `20261221120000`, `20261222120000`, `20261223120000`, `20261223130000`, `20261224120000`, `20261224130000`, `20261224131000`, `20261225120000`, `20261226120000`, `20261226120100`, `20261226120200`, `20261226120300`, `20261226130000`, `20261227120000`, `20261228120000`, `20261229120000`, `20261230120000`, `20261231120000`, `20270101120000`, `20270102120000`.
- Live history instead has 25 versions that do not match local filenames. Many recent rows record the **apply time** as `version` and the **full filename** as `name`, for example:
  - `name = 20270102120000_wait_ask_suggestion_state`, `version = 20261219144531`
  - `name = 20261227120000_waiting_items`, `version = 20261219111653`
  - `name = 20261226130000_mcp_expansion`, `version = 20261218210314`

**What is true and what is not**

- The local file order is correct. The future dates (through 2 Jan 2027) are not inherently wrong for ordering; they are filenames used to sequence migrations.
- The live version order is monotonic in the query result.
- The latest migration did apply: live `waiting_items` has `ask_window_seen_at` and `ask_window_confirmed_at`; live `tasks` has `actual_mins`, `actual_source`, `capture_request_id`, `updated_at`.
- **However, the live ledger does not identify the local versions.** A normal `supabase db push` compares local versions with remote history. It would see 21 local files as unapplied and try to apply already-applied SQL, in order, before any newer migration. That can fail on existing objects or re-run side effects. The four duplicate names add ambiguity about which files were renamed/reapplied.

**Conclusion:** you cannot confirm that nothing can apply out of turn. With the current mismatch, the ledger itself is unsafe for the next DB change. Repair the history first. Do not run a normal push against this project until it is reconciled.

### 6.2 Validation pipeline — overlap and gaps

**Source:** `package.json`, `scripts/run-build-validation.mjs`, `.github/workflows/web.yml`, `.github/workflows/migrations.yml`, `.github/workflows/main.yml`.

**What exists**
- `npm test` runs the full Vitest suite.
- `npm run build` runs `scripts/run-build-validation.mjs`, which splits and runs every gate in `build:validation` (68 gates), then runs `next build`.
- `npm run ci` is a 61-gate script.
- Web CI `quality` runs `npm test`, then several targeted gate steps, typecheck, then `npm run build` (which runs the 68 build-validation gates again).
- Web CI `teams-rls` applies team migrations to real Postgres and checks RLS and atomic accept.
- Web CI `visual` builds with `npx next build` and runs Playwright.
- Migration CI applies `schema.sql` and every migration to a fresh local Supabase database when Supabase paths change.

**Overlap**
- `ci` has 61 unique gates and `build:validation` has 68 unique gates. **59 gates are shared**; only `test:phase5` and `build` are unique to `ci`, while 9 gates are unique to `build:validation`.
- `npm run ci` ends with `npm run build`, which itself runs `build:validation`. Many gates therefore run twice inside one `ci` invocation.
- Web CI runs the full suite, then targeted subsets, then `npm run build`, repeating much of the full suite again.
- `scripts/run-build-validation.mjs` runs every gate even after a failure, which is useful for diagnostics, but makes the duplicate work more expensive.

**Gaps**
- `npm run lint` exists but is not a CI step.
- `test:admin`, `test:scorecard`, `test:stt-production`, `test:context-live` and `test:context-live-l` are not referenced by `ci` or `build:validation`; the live context tests need external credentials and are skipped without them.
- Migration workflow triggers only on `supabase/**`, the migration script, its workflow and `package.json`; an app change that starts using a new table does not run it.
- Visual job runs `next build` without the validation gates; it relies on the quality job for those.
- There is no CI job against live Docket Supabase, no production smoke test, and no real-phone or emulator test.

### 6.3 What is unit, integration, production or phone verified

| Layer | What it proves | Examples | Limits |
|---|---|---|---|
| **Unit tested** | Pure deterministic functions and state transforms | CPU brains/reconcile, capture interpreter/resolver, V3 fit/sequence, wait learners, date parser, route evidence, `buildWhatNext` | Does not prove a surface called the function or displayed the result. |
| **Integration tested (repository/DB)** | Route handlers with mocked Supabase, real Postgres RLS, fresh Supabase migration apply, Playwright with test backend | `lib/integration` tests, `teams-rls`, `migrations.yml`, `tests/visual` | Mostly not against live Docket data. Playwright uses test fixtures/backend, not the owner's real workspace. |
| **Production verified (this audit)** | Live migration history and a few live columns/tables exist | Supabase read-only queries on `mmxazcmhckngolecgyxw`; verified last wait columns and `contacts` table | No live app session, no live MCP call, no live write/read-back, no production performance check. |
| **Real phone verified** | Touch, keyboard, speech, offline, camera, safe areas, carrier/network | Android workflow builds debug APK and runs JVM unit tests when `android/**` changes or a tag is pushed | No device/emulator CI, no real phone run. Web Playwright viewport tests are not a phone substitute. |

---

## 7. Biggest changes needed to make it one system

1. **Repair the live migration ledger first (P0).** Reconcile the 21 local versions and 25 live versions, remove/justify the four duplicate names, and add a drift check that compares local files with remote history before any push. No DB change should start until this is clean.
2. **Build one bounded server-side context provider (P0).** It should own owner-scoped loading for Tasks, Jobs, Meetings, Calendar, Travel, waits and duration evidence, with explicit `available`/`partial`/`unavailable`, counts, freshness and budget. Today, day API, MCP, Travel and later Jobs/Meetings/Incoming should consume it instead of building snapshots separately.
3. **Give reconciliation a real contract (P0/P1).** Either make the CPU's `recommendedAction` the one action contract consumed by surfaces, or explicitly label the CPU as advisory and stop describing it as the decision layer. Keep domain services as writers. Do not route every surface through Capture.
4. **Make semantic entry consistent (P1).** Typed, speech, Travel, email and MCP must produce the same proposal shape and run the same shared post-processing. Sync learned time phrases the way word/name rules are synced. Keep structured MCP input structured.
5. **Create one contact identity and one learning evidence contract (P1).** Use or remove the live `contacts` table. Give a person one stable key across job client, team user and meeting participant. Record evidence source, sample count, confidence and owner correction in one governed place. Make Today and MCP use the same resolver.
6. **Unify planner and travel outputs (P1).** Today, day API, MCP `what_next` and Waiting's next step should use one next-work result with the same rules. Travel sequence should feed the shared context and transition contract, not remain a parallel truth.
7. **Close parity and authority gaps (P1).** Return `universalContext` from `dokkit_read_day` or change the description; add rate limiting to MCP; make confirmation strength explicit per source; avoid promising owner approval when the agent only asserted a boolean.
8. **Prove the system with end-to-end checks (P1).** Add a small golden-trace suite per journey (typed/speech/email/MCP capture → DB → Today/day API/MCP; meeting/travel change → all surfaces; duration close → future estimate). Separate unit, integration, production and phone evidence in CI reporting.
9. **Simplify the validation pipeline (P2).** Make one canonical gate list. Run the full suite once, run the migration check on schema changes, run lint, and keep visual/phone jobs distinct. Avoid running the same Vitest files through three layers in one workflow.

---

## 8. Ranked programmes and plan for the first one

The review proposed five programmes. The audit changes the order because the migration finding is a production gate.

| Rank | Programme | Why this rank |
|---|---|---|
| **1** | **Production health** | The live migration ledger is inconsistent now. Any further DB work is unsafe until it is repaired. |
| **2** | **Universal intelligence integration** | The CPU, context and planning engines still do not operate as one system. This is the largest product-architecture gap. |
| **3** | **Operational consistency** | Today, day API, MCP, Waiting and Travel can give different answers for the same fact. |
| **4** | **End-to-end intelligence verification** | The product needs proof that understanding survives input, persistence and every surface. Travel belongs here as well as in programme 2. |
| **5** | **Learning consolidation** | Learning is real but split by source and person identity. It should be unified after the context and consistency contracts exist. |

### Short plain-word plan for programme 1: Production health

**Goal:** make database change safe and make production state visible.

1. **Freeze database changes.** No new migration is applied while the ledger is wrong.
2. **Compare the two lists.** Export every local migration version and name. Export every live version and name. Mark: matched, local-only, live-only, duplicate name, same name with different version.
3. **Decide one identity rule.** Use the file timestamp as the live version, or document and automate the applied-time rule. Do not keep both.
4. **Repair history without changing data.** For migrations already applied, fix the history rows or mark them applied in the chosen tool. Do not rerun side effects. Back up the history table first.
5. **Handle the four duplicates.** Confirm which file each duplicate belongs to. Remove or annotate the stale row with a written reason.
6. **Add a guard.** Add a read-only check that fails when local files and live status drift. Run it before every future migration and in the deploy checklist.
7. **Smoke-check the latest schema.** Verify the last waits columns, `tasks.actual_source`, and the orphaned `contacts` table. Decide whether `contacts` is dropped or used; do not leave it ambiguous.
8. **Then and only then** start programme 2 with the shared context provider.

**First build piece:** the migration ledger repair and drift guard. It is small, has no product behaviour change, and unblocks every later database step.

---

## 9. Source map (primary evidence)

- CPU façade: `lib/cpu/index.ts` (`processCpuInteraction`, `executeCpuDecision`)
- CPU context: `lib/cpu/context.ts` (`assembleUniversalContext`), `lib/cpu/context/contract.ts` (`buildUniversalContextSnapshot`)
- Today context adapter: `lib/cpu/context/todayAdapter.ts` (`buildTodaySurfaceContextSnapshot`)
- Brains: `lib/cpu/brains.ts` (`DEFAULT_BRAINS`)
- Capture dock: `lib/engine/captureDock.ts` (`runCaptureDock`)
- Capture UI: `components/CaptureSheet.tsx` (`tryDock` / `executeReviewedCaptureBatch`)
- Capture server entry: `lib/capture/serverCapture.ts` (`interpretServerCapture`, `loadServerCaptureContext`)
- Capture resolution: `lib/capture/resolve.ts` (`resolveCaptureProposals`), `lib/capture/commit.ts` (`commitCaptureProposals`)
- Capture people: `lib/capture/people.ts`
- Learned lexicon/time: `lib/capture/learnedLexicon.ts`, `lib/capture/learnedTimePhrases.ts`, `lib/capture/learnedAliases.ts`, `lib/speech/learnedRuleSync.ts`
- Email capture: `lib/integrations/emailCapture.ts` (`stageInboundEmail`), `lib/integrations/inboundEmailAttachments.ts`, `app/api/inbound/email/route.ts`
- Waiting: `lib/intelligence/waitingOn.ts`, `lib/intelligence/waitingOnServer.ts`, `components/today/TodayLiveShell.tsx`, `app/waiting/page.tsx`, `app/api/waits/*`
- Day intelligence: `lib/intelligence/dayIntelligence.ts` (`buildWhatNext`), `lib/intelligence/operationalAssessment.ts`, `lib/intelligence/operationalReasoning.ts`
- Planning: `lib/thinking/v3/liveDay.ts`, `lib/thinking/v3/multiDay.ts`, `lib/thinking/v3/suggest.ts`, `lib/thinking/runtimeObservations.ts`, `lib/thinking/v3/behaviour.ts`
- Next-task rules: `lib/nextTaskRules.ts`, `supabase/migrations/20261222120000_next_task_rules.sql`
- Today: `components/today/TodayPage.tsx`, `components/today/TodayPeriodBoard.tsx`, `components/today/taskRowModels.ts`
- Day API: `app/api/claude/v1/day/route.ts`
- MCP: `app/api/mcp/route.ts`, `lib/operations/mcpExpansion.ts`, `app/api/claude/v1/proposals/route.ts`, `app/api/claude/v1/proposals/[proposalId]/commit/route.ts`
- Travel: `lib/travel/travelDaySequence.ts`, `lib/travel/travelContext.ts`, `lib/transitions/workspaceDayTransitions.ts`, `lib/routing/routeEvidence.ts`, `app/travel/[tripId]/page.tsx`
- Validation: `package.json`, `scripts/run-build-validation.mjs`, `scripts/check-migrations.mjs`, `.github/workflows/web.yml`, `.github/workflows/migrations.yml`, `.github/workflows/main.yml`
- Live database checks: Supabase project `mmxazcmhckngolecgyxw` (`supabase_migrations.schema_migrations`, `public.waiting_items`, `public.tasks`, `public.contacts`)
