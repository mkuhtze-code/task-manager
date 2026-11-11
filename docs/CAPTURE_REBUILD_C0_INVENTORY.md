# Capture rebuild — C0 inventory and C1–C4 implementation record

**Baseline:** `main` at `7555c45897af55330408b9968ef66bb89cf17692` (2026-11-10).  
**Scope:** Historical C0 inventory plus the C1 proposal contract, C2 interpreter, C3 single commit executor, and C4 deterministic graph resolver. The original inventory below records the pre-rebuild system; implementation status is updated in the corresponding sections.

## C0 — current system inventory

| Area | Current path / responsibility | Decision | Reason |
|---|---|---|---|
| Typed Capture dock | `components/CaptureSheet.tsx` → `runCaptureDock` in `lib/engine/captureDock.ts` → CPU/interaction engine | **Keep** | Remains the live typed interpretation path for this slice; later C2 maps its outcomes into the contract. |
| Speech entry | `MicButton` / `useCaptureSpeech` → `processCaptureSpeech` in `lib/speech/captureAdapter.ts` | **Keep** | Deterministic transcript repair, semantic acts and safety decisions remain authoritative. |
| Speech-to-dock bridge | `textForCaptureField` in `hooks/useCaptureSpeech.ts` | **Repurpose** | Preserves the complete utterance today; C2 should feed shared interpretation rather than treating speech status as a separate proposal lane. |
| List / collection bridge | `lib/speech/taskListBridge.ts`, `lib/speech/collectionBridge.ts`, consumed by CaptureSheet | **Keep** | List/subtask and persistent collection intents have distinct semantics; do not collapse them into task creation. Their proposal mapping is deferred until the relevant operation is defined. |
| Travel reuse | `app/travel/[tripId]/page.tsx` calls `runCaptureDock` for trip-day capture | **Keep** | Existing travel surface is an engine consumer, not a reason to create another capture model. No Travel changes in C0/C1. |
| Other speech reuse | `components/MeetingSheets.tsx`, `components/TaskDetailSheet.tsx` call `processCaptureSpeech` to populate their local text fields | **Repurpose** | Keep speech transcription/repair; these field-fill uses should not become independent task proposal/commit systems. |
| Enrichment client | `lib/enrichment/client.ts` called by CaptureSheet; merge/split helpers in `lib/enrichment/mergeProposal.ts` | **Keep** | Optional enrichment remains advisory. Its item split/merge must eventually populate the canonical proposals; it is not an authority or commit path. |
| Speech interpretation outputs | `CREATE_TASK`, `CREATE_MULTIPLE_TASKS`, `ASK_CLARIFICATION`, `DO_NOT_CREATE`, observations/updates in `captureAdapter.ts` | **Repurpose** | Convert actionable speech acts to the shared item shape; retain clarify/no-create as interpretation outcomes, not fake tasks. |
| Engine dock outcomes | `lib/engine/captureDock.ts` / `lib/engine/dockOutcome.ts`: create/update, answer, defer, clarify, fallthrough | **Keep** | Engine answers and deferred intentions are not task proposals; C2 maps only actionable outcomes and retains non-action outcomes explicitly. |
| Enrichment item split / merge | `canUseEnrichedItemSplit`, `areEnrichedItemsGrounded`, `applyEnrichedItemSummaries`, `mergeEnrichmentProposal` | **Repurpose** | Treat enrichment as a source of candidate proposal items, never a second review model. |
| Single-task persistence | CaptureSheet's normal dock callback `addTask` and structured `addTaskWithOverrides` | **Repurpose** | These are two persistence interfaces for one create operation; C3 will converge them behind one executor. |
| Reviewed multi-item persistence | `ReviewedCaptureProposal` / `PendingCaptureBatch` in CaptureSheet | **Repurpose** | Map reviewed rows to `CaptureProposalItem[]`; do not preserve a permanent batch-only shape. |
| Review restoration / idempotency | `sessionStorage` key `dokkit.capture-batch.v1.*`, per-row `idempotencyTaskId`, `status` and `error` | **Keep** | Retry safety and restoration are useful mechanics; move their ownership out of CaptureSheet in C5/C3, not delete them prematurely. |
| Completed-draft guard | `completedDraftRef` in CaptureSheet | **Keep** | Prevents a repeated Dock from duplicating a successful create; retain until the shared executor owns equivalent protection. |

### Duplicate responsibilities / split ownership

- Speech's `CREATE_TASK` and the engine dock's create outcome both mean “create one task”, but have different proposal and field representations.
- Speech emits multi-act proposals and status messaging, while typed Capture still executes one engine decision; speech status is not a shared review/commit contract.
- `CaptureProposal` and `ReviewedCaptureProposal` duplicate proposal fields, with review status and idempotency added only in the component.
- `addTask` and `addTaskWithOverrides` both create tasks through different payload shapes.
- Enrichment can split/merge candidate items separately from semantic speech acts; the boundary is not a canonical proposal collection.
- A day dump is currently treated as a special reviewed batch instead of an ordinary interpretation with more than one proposal.

## C1 — canonical contract

Implemented in `lib/capture/proposal.ts`:

- `CaptureInterpretation` represents exactly one utterance.
- `CaptureProposalItem` represents every proposed operation: create, update or link.
- One item is `outcome: 'single'` with one proposal; multiple items are `outcome: 'multiple'` with ordered proposals.
- Clarification and blocked states remain explicit and do not fabricate actionable items.
- Speech proposals map through `speechResultToCaptureInterpretation`.
- Existing reviewed proposals map through `reviewedProposalsToCaptureInterpretation`; `captureProposalToReviewed` preserves fields the current review UI still consumes.

The adapters are pure and deterministic. Proposal IDs are stable for the same utterance and act identity. The contract does not authorize mutation.

### Keep / repurpose / delete summary

- **Keep:** deterministic speech interpretation, engine interaction outcomes, list/collection semantics, enrichment as advisory evidence, retry IDs, completed-draft protection.
- **Repurpose:** speech proposal output, speech-to-dock bridge, reviewed batch rows, enrichment split/merge output, and the two task-create callback shapes.
- **Delete:** C3 removes the single-item CPU create branch, the final `addTask()` fallback, and the batch-only persistence loop; the old reviewed-row adapter remains presentation-only until C5.

## Deferred

- **C4:** was deferred at the C1 checkpoint; it is now implemented in the C4 section below.
- **C5:** CaptureSheet thinning and moving review/session persistence out of the component remain deferred.
- Full batch UX, Gemini, device acceptance, and Travel/CRM changes are explicitly out of scope.


## C2 — one interpretation path

Implemented in `lib/capture/interpret.ts`:

- Typed dock text and speech transcripts enter `interpretCapture`.
- The public function returns only `CaptureInterpretation`; it reuses the existing deterministic `processCaptureSpeech` interpreter and maps the result through the C1 adapter.
- Speech may pass its already-computed result when it matches the exact utterance, so the status/learning hook and CaptureSheet share one interpretation artifact instead of maintaining a speech-only proposal lane.
- The client-independent `lib/speech/captureContract.ts` authorization wrapper also delegates interpretation to this API; it retains only its session/confirmation responsibilities.
- Proposal IDs now derive from the utterance plus ordered source span/summary, not ephemeral semantic act IDs. Repeated interpretation of the same input therefore produces stable review IDs.
- Temporal conditions and linked jobs/places are promoted to first-class canonical fields.
- CaptureSheet's multi-item gate, grounded enrichment split/rewrite, and review setup consume canonical proposal items. The canonical proposal items remain in review/session state; `captureProposalToReviewed` is now a presentation-only adapter for legacy labels.
- The list/collection bridge remains separate by design. Collection-owned utterances return a non-task interpretation (no fabricated task proposal); CaptureSheet continues to dispatch the existing list/collection action bridge. The authorization wrapper retains collection classification metadata for its confirmation status.

C2 unified interpretation only. C3 now closes the persistence split by routing both one-item and multi-item selections through `commitCaptureProposals`.


Travel remains unchanged in C2. Its trip-day Dock supplies a distinct travel context to `runCaptureDock`; no Travel interpretation or UI path was changed as part of this CaptureSheet pipeline pass.


## C3 — one commit path

Implemented in `lib/capture/commit.ts`:

- Every task write now enters through `commitCaptureProposals(rawText, proposals)`; the executor accepts canonical `CaptureProposalItem[]` and does not reinterpret source text.
- A single proposal and a reviewed day dump differ only by array cardinality. Both call the same executor and the same `addTaskWithOverrides` writer shape.
- The sheet's old `runCaptureDock → executeCpuDecision → createTask/updateTask` persistence branch and its final `addTask()` fallback were removed from CaptureSheet. `runCaptureDock` remains only for non-task engine explanation when interpretation produced no task proposal; it cannot create or update a task.
- The separate `executeReviewedCaptureBatch` writer loop was replaced by a thin review-state adapter around the shared executor. `PendingCaptureBatch` now stores canonical `CaptureProposalItem[]`; the reviewed speech shape is adapted only for display.
- `speechResultToCaptureInterpretation` projects the reviewed title, due/surface date, intended clock time, time role, booking-as-act/conditional semantics, trigger condition, estimate, job, and location into the canonical proposal. The executor copies these fields directly; it contains no text parser. A selected capture day is mapped by canonical time role and booking-as-act state.
- `addTask` and `addTaskWithOverrides` are no longer competing CaptureSheet APIs. Both Today and Job surfaces supply the same structured writer callback; the Job surface uses the same create shape and explicitly does not advertise update support.
- The executor writes sequentially, assigns/preserves `idempotencyTaskId`, records `createdTaskId`, skips already-created items, retries only pending/failed selected items, and returns per-proposal results. Existing task-row IDs make ambiguous insert retries idempotent. Empty edited titles are explicitly rejected rather than falling back to the raw dump.
- An update-shaped proposal is routed as an update only when `existingTaskId` is present and the surface advertises update support; without a resolved target it is demoted to a create proposal. A resolved update on a surface without update support and all link proposals fail explicitly; C3 does not invent graph-link persistence.
- List/collection intents continue through their non-task bridge and never enter the task executor.

### Collapsed legacy paths

| Legacy path | C3 result |
|---|---|
| Single `runCaptureDock` / `executeCpuDecision` create/update callbacks | Removed as a CaptureSheet persistence path |
| Final `addTask()` fallback | Removed |
| Batch-only row persistence loop | Replaced by `commitCaptureProposals` |
| Component-owned `ReviewedCaptureProposal[]` storage | Replaced with canonical `CaptureProposalItem[]`; display adapter remains |
| `addTask` vs `addTaskWithOverrides` choice in CaptureSheet | One required structured writer callback |
| `completedDraftRef` and sessionStorage review recovery | Retained as surface-level guards until C5 moves ownership |

### C3 tests

The capture gate now includes `lib/capture/__tests__/commit.test.ts`: single, ordered multi, partial failure/retry, no duplicate success on double commit, stable retry IDs, dock-estimate fallback, direct use of reviewed canonical fields without reparsing, selected-day role mapping, booking-as-act date protection, empty-title rejection, list/collection empty-proposal safety, and explicit update/link handling.

### Remaining

- **C5:** move review/sessionStorage ownership out of CaptureSheet and remove the remaining display adapter/component state.
- Device acceptance remains a separate human pass. No Gemini, schema, Travel/CRM, or capacity-engine changes were made.


## C4 — deterministic graph linking

Implemented in `lib/capture/resolve.ts` and called after `interpretCapture`, before review state is created.

- **Jobs:** normalized full job names or explicit aliases must occur in proposal summary/source text. Existing semantic job evidence is accepted only when its ID exists in the live job snapshot. Multiple strong matches remain unlinked. The Job surface passes its explicit current-job focus; a sole available job is never treated as evidence.
- **Tasks:** compare normalized proposal summaries with open task titles. Case, punctuation and common capture/temporal filler are normalized. Exact matches are accepted; near matches require at least 0.8 token overlap, at least two meaningful tokens, and a unique score winner. Same-job context modestly boosts confidence. Done/closed tasks are excluded.
- **Places:** only saved-place names and existing keywords are used. A unique phrase match fills `locationText`; no geocoding or coordinate invention.
- **Precision over recall:** ambiguous matches remain unlinked. No new `link` persistence semantics are introduced; C3 remains the only commit executor.
- **Context:** Today passes its already-loaded tasks and jobs; Job capture passes its loaded job tasks, jobs and explicit current Job focus. CaptureSheet contributes saved-place labels it already loads. Resolution is pure and makes no network request.
- **Review/commit:** a task match becomes `update` only with `existingTaskId`. Single-item updates require explicit review before applying. Review shows the linked job and “Updates existing task”. The reviewed proposal is sent to `commitCaptureProposals`; there is no second resolution at commit.
- **Unlinked by design:** partial/contains-only job names, ambiguous job/place/task matches, one-word task overlap, done tasks, unknown locations, people, list/collection intents and Travel stop capture remain outside this resolver. Unsupported Job-surface updates remain skipped by the existing C3 capability gate.
- **Gemini is not in C4.** Any later model-assisted suggestion pass remains optional and advisory, and is deferred.

Tests cover unique/ambiguous jobs, near-duplicate open tasks, done-task exclusion, saved places, no-match behavior, order/cardinality, blocked-item retention, and resolved-field projection through the existing commit executor.
