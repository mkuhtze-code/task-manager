# Day ledger — history-backed placement and agent seams

## Product boundary

Dokkit owns the working-day ledger: committed work, real remaining capacity, fixed commitments, job/place grounding, and completion-derived behavioural evidence. It is not a generic planner chat surface.

The deterministic engine remains authoritative. Gemini or an external planner may suggest proposals, but neither may write tasks directly or silently change the day.

## Placement: behaviour and geometry are separate

Every task has two independent questions:

1. **Behavioural disposition:** is this work protected, usually completed the same day, a justified defer candidate, blocked, waiting, or unresolved?
2. **Geometric projection:** can its known remaining duration be packed into a contiguous free window after now and fixed commitments?

A pack failure is not a defer observation. LiveDayPlan.pack and inWindow continue to expose honest contiguous-window constraints; fit remains driven by history, due/time authority, and work identity.

### Evidence admission

Runtime observations retain the **300 most recent completions** (newest-first) for duration, same-day, carry, and contextual priors. This is a bounded working history, not a lifetime aggregate.

- In Today placement, a same-day or defer disposition based on text-matched completion history requires at least **three** matched completions. Shared fit callers that do not opt into history-backed placement retain their legacy contract.
- Same-day protection requires a same-day completion rate of at least 55%.
- A moderate defer signal (same-day rate at or below the user's flexible threshold, or cluster carry rate at least 50%) with at least three samples produces Can move. Likely later is narrower: at least five matched completions and a same-day rate at or below 25%, or a cluster carry rate at least 75% with five samples.
- A job/place context with at least three matching completions is more specific than a generic text cluster and takes precedence over that generic cluster's carry signal.
- A stable day-part requires at least three explicit historical intended times and at least 60% agreement. Completion clock times are not treated as intended schedule.
- Weekday affinity is not inferred from completion weekdays because current history does not reliably distinguish the intended workday from the completion day.

Two samples may inform duration or remain visible as weak signals, but cannot alone exile ordinary work to a learned defer bucket. Sparse evidence plus pack overflow stays uncertain/actionable, not Likely later.

### Likely later admission

Likely later is reserved for a behaviour-backed defer disposition. A task is not placed there solely because:
- the remaining day has no free block,
- its duration exceeds the largest free block, or
- first-fit packing could not project a start.

The UI may separately expose Can move, Blocked, Waiting, and Needs placement. No task date/status is changed by these classifications.

## Working-day read-back contract

lib/dayLedger.ts builds a versioned, read-only DayLedgerContext from the same LiveDayPlan used by Today. It includes the viewed day, caller-supplied timezone, generation timestamp, and:
- available minutes, remaining work, placed task minutes, day status, and exact free-window start/end/lengths (never a fabricated percentage);
- fixed commitments;
- open work, status, fit reason, behavioural disposition, pack geometry, projected times, intended time, due date, and conditional/waiting state;
- job IDs/names and saved-place IDs resolved by exact name/keyword match (ambiguous or unmatched place text remains text-only).

The builder is deliberately pure. A future authenticated endpoint can load the user's current records and call it without duplicating capacity or fit logic. This change does not add an unauthenticated data endpoint.

## Agent ingest contract

lib/capture/agentProposalBatch.ts accepts an external source: 'agent' batch containing the exact CaptureProposalItem[] shape already used by Capture and adapts it to the existing CaptureInterpretation review shape.

The adapter:
- validates required proposal identity, operation, summary, and supported optional field types;
- runs the existing deterministic resolveCaptureProposals resolver against the caller's authorised task/job/place graph; agent-supplied job/place IDs are not trusted;
- permits an update target only when its ID is present among the authorised open tasks; unsupported link operations are staged blocked;
- rejects duplicate proposal IDs;
- ignores agent-provided selection/status as authority and stages every item as selected + pending for human review;
- preserves deterministic blocked flags;
- never writes tasks.

After review, the existing commitCaptureProposals remains the sole proposal writer. No parallel agent mutation path exists.

## Safety invariants

- Deterministic interpretation and fit remain authoritative; Gemini is advisory.
- Capture review and commitCaptureProposals are unchanged as the task-write authority.
- Active, intended-time, conditional/waiting, and all-day event anchors retain their existing semantics.
- Capacity is expressed in minutes and real free windows, not a primary percentage.
- Agent context is read-only; agent suggestions are staged for review and cannot commit themselves.