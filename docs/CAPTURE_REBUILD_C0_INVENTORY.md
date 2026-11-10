# Capture rebuild — C0 inventory and C1 contract

**Baseline:** `main` at `7555c45897af55330408b9968ef66bb89cf17692` (2026-11-10).  
**Scope:** C0 inventory + C1 shared proposal contract only. No unified interpreter, executor, graph resolver, or batch UX completion.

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
- **Delete:** no runtime path is deleted in C1. The permanent parallel batch model and duplicate create interfaces are kill targets for C3/C5, after the replacement path exists.

## Deferred

- **C2:** typed and speech unified interpretation pipeline.
- **C3:** one commit executor and unified idempotent persistence.
- **C4:** holistic graph resolution for existing tasks/jobs/links.
- **C5:** CaptureSheet thinning and moving review/session persistence out of the component.
- Full batch UX, Gemini, device acceptance, and Travel/CRM changes are explicitly out of scope.


## C2 — one interpretation path

Implemented in `lib/capture/interpret.ts`:

- Typed dock text and speech transcripts enter `interpretCapture`.
- The public function returns only `CaptureInterpretation`; it reuses the existing deterministic `processCaptureSpeech` interpreter and maps the result through the C1 adapter.
- Speech may pass its already-computed result when it matches the exact utterance, so the status/learning hook and CaptureSheet share one interpretation artifact instead of maintaining a speech-only proposal lane.
- The client-independent `lib/speech/captureContract.ts` authorization wrapper also delegates interpretation to this API; it retains only its session/confirmation responsibilities.
- Proposal IDs now derive from the utterance plus ordered source span/summary, not ephemeral semantic act IDs. Repeated interpretation of the same input therefore produces stable review IDs.
- Temporal conditions and linked jobs/places are promoted to first-class canonical fields.
- CaptureSheet's multi-item gate, grounded enrichment split/rewrite, and review setup consume canonical proposal items. The old reviewed-row adapter remains only at the existing UI persistence boundary.
- The list/collection bridge remains separate by design. Collection-owned utterances return a non-task interpretation (no fabricated task proposal); CaptureSheet continues to dispatch the existing list/collection action bridge. The authorization wrapper retains collection classification metadata for its confirmation status.

C2 does **not** unify persistence. The single-item execution path still calls `runCaptureDock` and the existing task execution callbacks; reviewed multi-item rows still use the existing batch commit mechanics. This is the explicit C3 boundary.


Travel remains unchanged in C2. Its trip-day Dock supplies a distinct travel context to `runCaptureDock`; no Travel interpretation or UI path was changed as part of this CaptureSheet pipeline pass.
