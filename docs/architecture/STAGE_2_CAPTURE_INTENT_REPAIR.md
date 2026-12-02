# Stage 2 — Capture intent and action-recall repair

**Status:** baseline triage started; no classifier or Dock policy changes in this document.  
**Parent:** Stage 1 merged as `3b22018d8b0547506fd83904e20d3a1f9cd29bbe`.  
**Pre-change baseline:** Phase B run `46781489542`; Stage 1 trace from the same CI run.  
**Working branch:** `intelligence/stage-2-capture-recall`.

## Objective

Improve the system's ability to understand and preserve what a user intends across typed Capture, speech Capture, proposal review and assistant/Dock entry points. The target is not to maximise task creation. The system must distinguish:

- explicit user instructions from questions, observations and reported speech;
- definite commitments from possibilities and conditional plans;
- positive actions from negation, retraction and correction;
- actions on existing objects (update/cancel/move/delete) from new task creation;
- a known reference from an unresolved pronoun or underspecified object.

A valid non-action/clarification is not a false negative when the source is genuinely ambiguous or unsafe to execute. A clear instruction should not be rejected merely because it has no due date.

## Immutable baseline

The passing pre-change Phase B diagnostic recorded 48 fixed-text cases across 10 domains:

| Measure | Baseline |
|---|---:|
| Typed Dock task-mode accuracy | 25/35 (71.4%) |
| Speech Dock task-mode accuracy | 24/35 (68.6%) |
| Capture-line lexical anchor retention | 152/157 (96.8%) |
| Speech/typed mode disagreements | 1 |

The Dock anchor-recall figures (29.3% speech / 30.6% typed) are not used as a quality target: the benchmark searches only the short clarification message for non-action results. This confounds deliberate non-action with evidence loss.

The baseline is diagnostic, not ground truth. The 48 expected modes/anchors are curated labels, and must be reviewed against the intended product contract before being promoted to acceptance labels.

## False-negative triage from the 48-case run

Ten task-labelled inputs were scored as non-actions by the Dock. The Stage 1 Capture trace directly covers seven of them and establishes the earliest observable boundary for those cases.

| Case | Input shape | Stage 1 evidence / initial classification |
|---|---|---|
| `life-05` | Cancel an existing dentist appointment on Thursday | Semantic action and canonical proposal exist; Dock asks for more detail. This is an existing-object mutation, not an ordinary create. Must resolve target or request target clarification; never create a duplicate cancellation task as if the appointment itself were new work. |
| `learn-01` | Compare two research methods and save strongest sources | Semantic act is `unknown`; no canonical proposal. Earliest failure is semantic action recognition / compositional parsing. |
| `learn-03` | Find out whether a paper supports a conclusion before citing it | Semantic action and canonical proposal exist; Dock asks “What are you referring to?”. Preserve the verification action and its dependency; do not require a due date to recognise it. |
| `office-02` | Prepare a one-page Q3 summary for tomorrow morning | Semantic action and canonical proposal exist; Dock rejects with “Need a bit more detail”. The action, deliverable, context and date are already explicit. Investigate Dock's additional-detail gate. |
| `office-04` | Move a review from 2 pm to 3:30, not 4 | Semantic action and canonical proposal exist; Dock rejects with “Need a bit more detail”. This is a time-facet update with an explicit rejected alternative; preserve 3:30 and the negated 4. |
| `creative-01` | Sketch three cover concepts with palette constraints | Semantic act is `unknown`; no canonical proposal. Earliest failure is semantic action recognition / object-constraint parsing. |
| `creative-04` | Delete old mockup after exporting final artwork | Positive semantic decision and canonical proposal exist after the collection-routing fix; Dock still rejects. Preserve the prerequisite dependency and treat deletion as a consequential operation requiring target/confirmation, not a reason to discard the instruction. |
| `site-05` | Client might want downpipe moved; check with designer first | First clause is correctly withheld as uncertain reported preference; second imperative produces a proposal. The current output drops useful context linking the check to the downpipe/client request. This is a multi-act context propagation defect, not a reason to create a task for the speculative move. |
| `novel-02` | Put unfamiliar “glimmerfold” notes beside atlas, not inside it | Not in the 11-case Stage 1 trace. Requires a direct trace before changing intent policy; preserve spatial contrast and unfamiliar noun. |
| `novel-03` | Define “drift check”; add that phrase to vocabulary | Stage 1 trace shows first clause (“I call…”) incorrectly treated as a task, while the explicit vocabulary action is `unknown` and its “that” reference is unresolved. Correct intent boundary and local reference binding are both required. |

### Root-cause clusters

1. **Dock policy rejects already-valid proposals.** Several clear tasks pass semantic interpretation and Capture proposal creation but fail at the separate CPU/Dock decision boundary. This is the largest shared cluster. Audit the actual Dock requirements and remove any arbitrary due-date/detail gate where the action itself is sufficiently specified. Keep explicit ambiguity and destructive-operation safeguards.
2. **Semantic action coverage is compositional, not just a verb-list gap.** “Compare … and save …”, “Sketch …”, “Find out whether …” and “add that phrase …” expose unknown-act routing and clause coordination. Fix the grammar/act model and preserve multiple acts and their object/constraint spans; do not add isolated one-off regexes.
3. **Existing-object operations need operation-aware resolution.** Cancel/move/delete must not be coerced into a new task. If the target is resolved, produce an update/operation proposal; if not, retain the action and ask only for the missing target. Destructive operations remain confirmation-gated.
4. **Context must cross adjacent acts without becoming a global association.** The designer check refers to the downpipe/client clause. Preserve antecedent context and dependency evidence locally, while preventing unrelated sibling proposals from inheriting the same Job/person/place.
5. **Reference resolution must be typed and evidence-backed.** “That phrase” can resolve to the immediately preceding quoted term; “the thing we discussed” without history must remain unresolved. Do not guess.

## Stage 2 work sequence

1. **Audit Dock decision policy** at the exact boundary that turns valid `CREATE_TASK` speech decisions and valid Capture proposals into `clarify`. Trace each gate and its inputs/reason. Separate requirements for task recognition, scheduling, target resolution, destructive confirmation and user consent.
2. **Expand the real Capture trace to the remaining Phase B false negatives**, especially `novel-02` and `novel-03`, plus the full 48-case set where practical. Do not use `runCaptureDock` as a substitute for `interpretCapture → resolveCaptureProposals → review`.
3. **Repair semantic act composition** for coordinated actions, deliverables, verification, spatial constraints, quoted terms and adjacent conditional context. Keep non-task controls alongside every positive regression.
4. **Repair operation-aware reference handling** for cancel/move/delete and local pronoun references. Existing-task matching must be proposal-local and conservative.
5. **Add reviewed labels and held-out paraphrases** before reporting accuracy. The existing 106 Phase E records are draft annotations, not ground truth.
6. **Re-run the immutable Phase B baseline and Stage 1 trace**, then add an end-to-end Stage 2 benchmark whose anchor measurements inspect semantic acts, canonical proposals, resolved proposals and review projection. Report task precision/recall, non-task false creation, special-action correctness, anchor retention by category, and speech/typed agreement separately.

## Safety invariants

- No task creation for a question, past report, retracted action, negated action or merely speculative proposal.
- Do not turn a speculative client preference into a committed task.
- No silent delete, cancel, destructive edit or irreversible action. Preserve intent, resolve the target, and require the appropriate explicit confirmation.
- No inferred Job/place/person association from a neighbouring act without local evidence.
- No invented due date. Absence of a due date is not absence of a valid task.
- Keep source text and evidence available through review; never silently discard unresolved information.
- No weakening of existing assertions or converting a failing product test into a diagnostic-only pass.

## Exit criteria

Stage 2 is complete only when:
- all baseline task cases are either represented as a valid proposal/action or explicitly classified as requiring a specific missing target/context, with the reason evidenced;
- non-task and preserve controls remain safe, with no increase in false task creation;
- action, object, date/time, person, condition, dependency, negation, quantity and qualifier evidence survive to the appropriate proposal/review fields;
- typed and speech paths converge on the same canonical interpretation for equivalent text;
- full tests, dedicated Capture gates, typecheck and production build pass on the exact PR head.

No production deployment is part of this stage.
