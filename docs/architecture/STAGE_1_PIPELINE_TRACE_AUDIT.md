# Stage 1 — Capture pipeline trace audit

**Status:** baseline and metric audit complete; an opt-in diagnostic trace seam now records typed and fixed-transcript paths through internal day-anchor segmentation, speech-projection suppression, recovery/deduplication decisions, canonical proposals, grounding and review projection. The seam is only materialised when the test supplies a callback.  
**Audited revision:** `719146bb5c2c3c774a4e09209b87515b95e1e662` (integration PR #559)  
**Evidence run:** GitHub Actions run `46763326373`, job `143057345667`  
**Scope:** fixed-text inputs through speech preparation, deterministic interpretation, Capture proposal projection, grounding, Dock interaction, review and commit boundaries.

## Executive finding

The reported low Dock anchor recall (29.3% speech / 30.6% typed) is not a valid measure of information retention across the Capture pipeline. The Phase B benchmark compares all source anchors—including non-task, preserve and clarification cases—with the Dock's *user-facing message*. For non-action outcomes, the Dock result contains a short policy/clarification message rather than a copy of the source utterance. Those anchors are therefore counted as lost even though the benchmark has not inspected the Capture proposal/review representation where retained evidence should be measured.

The task-mode score, however, exposes a real problem: the typed Dock produced an executable action for only 12 of 22 task-labelled cases (10 false negatives); it produced no executable actions for the 13 non-task cases. Thus the current measured weakness is predominantly **action recall / decision routing**, not evidence loss from successfully created task titles.

Among the 12 task-labelled cases where typed Dock did create an action, 41 of 42 anchors were present in the searchable task text/location/date/message (97.6%). This is a small diagnostic sample, not a quality guarantee, but it directly contradicts interpreting the overall 30.6% score as “the engine loses 70% of task information”.

## 1. Evidence and metric audit

### Phase B run result

The CI log emitted `PHASE_B_CROSS_DOMAIN_BASELINE` with:

| Measure | Result |
|---|---:|
| Fixed-text cases | 48 |
| Expected anchors | 157 |
| Capture-line anchors | 151/157 (96.2%) |
| Speech Dock anchors | 46/157 (29.3%) |
| Typed Dock anchors | 48/157 (30.6%) |
| Speech → Dock mode accuracy | 24/35 (68.6%) |
| Typed → Dock mode accuracy | 25/35 (71.4%) |

The 35 mode-scored cases comprise 22 task and 13 non-task cases; 13 preserve cases are excluded from the mode-accuracy denominator.

### Why the Dock anchor number is misleading

The benchmark's `searchableDock()` function searches task text, location, surface date and message for `act_create` / `act_update`. For every other Dock result it searches only `result.message`. A clarification such as “What are you referring to?” is therefore compared against anchors such as “Daniel”, “yesterday” and “budget”. The benchmark does not inspect the raw input, speech semantic acts, canonical Capture proposals, resolved proposals, or review cards for those rows.

The observed typed-path breakdown is:

| Expected class / observed result | Cases | Anchor hits |
|---|---:|---:|
| Task-labelled cases producing an action | 12 | 41/42 (97.6%) |
| Task-labelled cases routed to clarification | 10 | 0/37 in Dock message |
| Non-task cases | 13 | 0/41 in Dock message |

The 0/41 for non-task rows is not an extraction failure: a short “do not create” / clarification response is not designed to echo the source. The 0/37 for task-labelled rows routed to clarification is also not proof of data destruction; it shows that the Dock did not expose an action payload. The missing question is whether the underlying interpretation/proposal still contains the information and why the policy path did not surface it.

### A separate benchmark defect

The Phase B observation records `speechIntent: String(speech.intent)`, but `CaptureSpeechResult` has no `intent` field. The emitted value is `"undefined"`. The benchmark does record `speech.outcome`, but the intent column is invalid and must not be used for diagnosis.

### What Phase B actually exercises

For each case, Phase B executes:

1. `processCaptureSpeech(input)`
2. `textForCaptureField(speech)`
3. `runCaptureDock(captureLine, inputType: 'speech_transcript')`
4. `runCaptureDock(originalInput, inputType: 'text')`

The Dock calls run `processCpuInteraction` with empty Jobs context and no `canonicalMeaning` or `semanticEnvelope`. They do **not** execute the public Capture path `interpretCapture → resolveCaptureProposals → review → commitCaptureProposals`. Therefore Phase B is a CPU/Dock interaction baseline, not an end-to-end Capture proposal benchmark.

## 2. Current pipeline boundaries and what is observable

| Boundary | Current implementation / evidence | Stage 1 finding |
|---|---|---|
| Original input | `InterpretCaptureInput.text`; `CaptureSpeechResult.rawText` | Both paths can retain the supplied source. Acoustic ASR is not measured by the fixed-text benchmarks. |
| Transcript cleanup | `cleanCaptureTranscript` and `normalizeCaptureWorkspaceLexicon` in `lib/capture/interpret.ts`; speech pipeline normalisation and transcript repairs in `lib/speech` | Two distinct transformations exist. The current Phase B benchmark does not record both outputs or a token/span diff. |
| Speech interpretation | `processCaptureSpeech` → `processSpeechText` → semantic acts and decisions | The adapter exposes outcome, confidence, reasons, evidence trail, semantic pipeline, decisions and act-level proposal projections. Phase B only records a small subset. |
| Segmentation / recovery | `interpretCapture` derives `dayAnchorSegments`, canonical proposals, recovered action proposals and situational day anchors | This is Capture-specific multi-act recovery. Phase B bypasses it entirely. |
| Proposal projection | `speechResultToCaptureInterpretation` maps act decisions to `CaptureProposalItem` | Summary, source span, temporal data, entity links, condition, polarity, dependency and action confidence are carried across first-class and/or `legacyFields` properties. The mapping is not currently emitted as a trace ledger. |
| Grounding | `resolveCaptureProposals` resolves Job/place/task context proposal-locally | Existing live-dump tests exercise this with explicit Jobs/places; Phase B supplies no such context. |
| Review | `captureProposalToReviewed` / `reviewedProposalsToCaptureInterpretation` bridge canonical proposals and review shape | Current baseline does not inspect the actual review representation, selected/blocked state or unresolved evidence. |
| Commit | `commitCaptureProposals` is the canonical write path and consumes reviewed proposals | Commit correctly does not reinterpret raw text; no Stage 1 metric should infer successful execution from an interpretation-only result. |

## 3. Existing end-to-end evidence

`lib/capture/__tests__/liveDumpCorpus.test.ts` already calls `interpretCapture` and `resolveCaptureProposals` on multi-act live-dump fixtures. Its F1 case asserts four distinct proposals (workday anchor, Jordan call, Sarah email, Riverside travel), correct date/time and proposal-local Job scoping. F2 and F3 exercise negation, corrections, conditions, multi-action sequencing and ambiguous references.

This is valuable targeted regression coverage, but it is not yet a general trace harness:
- the fixtures are a small curated set, not a broad labelled corpus;
- assertions focus on selected expected outputs, not a complete per-stage evidence ledger;
- they do not systematically report which exact people, times, dates, places, dependencies, polarity and conditions were present at each boundary;
- they do not compare the review projection field-by-field against the resolved proposal.

The Phase E cross-domain corpus runner evaluates 106 development records through the CPU/Dock path with empty prior context. All 106 annotations are draft; there are zero reviewed labels, zero validation examples and zero held-out examples. Its draft-label differences are useful review candidates, not measured model accuracy.

## 4. Initial diagnosis

### Confirmed

1. **The 29–31% Dock anchor-recall figure is a measurement artefact for non-action outcomes.** It conflates “not echoed in a Dock clarification message” with “lost by Capture”.
2. **The Phase B benchmark is not an end-to-end Capture benchmark.** It bypasses Capture-specific segmentation, proposal projection, grounding and review.
3. **There is a real task-mode recall problem in the 48-case baseline.** Typed: 12/22 task cases produce an action; 10 are routed to clarification. Speech: 11/22 task cases produce an action; 11 are routed to a non-action outcome. No false-positive action was observed among the 13 non-task cases in this small set.
4. **Successful task payloads largely preserve the expected anchors in this sample.** Typed action-producing task cases retain 41/42 anchors.
5. **The Phase B `speechIntent` field is invalid** because it reads a non-existent property.

### Not yet established

- Whether the 10–11 false-negative task cases lose their action in transcript normalisation, semantic interpretation, action decision, CPU reconciliation, or Dock outcome policy.
- Whether names, dates, times, locations, conditions, dependencies and negation survive the Capture proposal/review mapping consistently across a broad sample.
- Whether typed and speech inputs converge at the canonical proposal boundary, rather than merely producing similar final Dock kinds.
- Whether any proposal evidence is lost between resolved proposals and the rendered review model.

No classifier or resolver change should be made on the basis of the aggregate Dock anchor-recall figure.

## 5. Stage 1 trace contract

The diagnostic-only trace runner is implemented in `lib/capture/__tests__/stage1PipelineTrace.test.ts`, backed by an optional callback seam in `lib/capture/interpret.ts`. It exercises 11 targeted cases (including the Phase B false negatives, positive/negative controls and a multi-act Job-scoping dump) through both typed and fixed-transcript speech paths. It does not write tasks, mutate learning state, call Gemini or make network requests. It emits machine-readable records for:

1. **Source:** exact original text and input source.
2. **Transcript stages:** speech-adapter transcript, normalised transcript, Capture-cleaned compiler text, and a span/token diff against the original.
3. **Speech proposal boundary:** adapter-level proposal projection, including act ID, summary, action/object, temporal fields, entity links, condition, polarity, blocked state and decision reason.
4. **Semantic interpretation:** every act ID, raw span, action verb, object, person/reference, date/time expression, resolved temporal value, location/entity link, polarity, modality/certainty, condition, dependency, confidence, blocked flag and decision reason.
5. **Segmentation evidence:** semantic-act raw spans, proposal source spans, unmapped semantic acts and proposals without act IDs, plus internal day-anchor segments, speculative work spans, suppressed speech projections and recovery/deduplication decisions via an opt-in test callback.
6. **Canonical proposals:** all first-class fields plus relevant legacy evidence, source span, selected/blocked state and unresolved references.
7. **Resolved proposals:** Job/place/task match, evidence source, confidence/ambiguity and whether a human confirmation is required.
8. **Review projection:** field-by-field comparison with the canonical proposal, including selected state and any omitted/rewritten evidence.
9. **Commit boundary:** whether a proposal is eligible to commit and why; do not execute writes in this diagnostic harness.

The trace must classify each missing or changed datum at the **earliest boundary** where it disappears or changes. It must distinguish:
- not extracted;
- extracted but attached to the wrong act;
- retained in semantic evidence but omitted from the proposal;
- retained in the proposal but unresolved by grounding;
- retained in the resolved proposal but omitted from review;
- intentionally withheld from Dock output because the outcome is non-action / clarification;
- intentionally blocked or excluded for safety.

### Current trace coverage and remaining gap

The harness records the exact raw input, Capture-cleaned compiler text, speech-normalised text, transcript repairs/corrections, semantic act fields (including people/references, dates/times, entity links, polarity, conditions, dependencies and confidence), act decisions, canonical proposals, resolved proposals, review projection, commit eligibility and anchor presence at each observable boundary. It also reports semantic-act/proposal span mapping so missing or orphaned act mappings can be identified.

The trace exposes the adapter-level speech proposal payload separately from the canonical Capture proposal payload, so a semantic decision can be distinguished from an adapter proposal and from Capture projection. It also exposes day-anchor segments, speculative work spans, speech-projected proposals removed before canonicalisation (with explicit suppression reasons), recovered action candidates and whether each was appended, merged or used to enrich an existing proposal. It also records the same speech artifact used to create the Capture proposals in both typed and transcript test paths, preventing independently generated act IDs from corrupting the span comparison. The harness still uses a fixed Jobs/places fixture rather than a live user workspace; no personal data is read.

## 6. Findings from the first end-to-end trace run

The first trace harness run (Web CI run `46772258919`, before the internal callback and review-field regression were added) completed successfully. Its 22 records (11 utterances × typed/transcript) established:

- Three explicit task examples were lost between semantic decision and canonical Capture proposal: `Compare ... and save ...` was classified as `unknown_act`; `Sketch ...` produced no proposal; and `Delete ... after exporting ...` had a positive `create_task` semantic decision but still produced zero Capture proposals. Transcript cleanup retained the source. This localises the critical loss to semantic classification/proposal projection, not initial text cleanup.
- `The client might want the downpipe moved, but check with the designer first` preserved both clauses in semantic acts, but only the imperative `check with the designer first` reached the proposal. The uncertain client/downpipe context was not carried into the actionable follow-up.
- `I call the weekly review a “drift check”; add that phrase to my vocabulary` generated a misleading task to “Call the weekly review a ‘drift check’”; the second act's `that` reference remained unresolved. This is an intent/reference-resolution defect, not a transcript-retention defect.
- In the four-act site-day fixture, the resolved `Call Jordan` proposal contained `intendedTime: 14:00`, but the review projection omitted it. The same projection also omitted first-class resolved `jobId` and `locationText` fields. `captureProposalToReviewed` was dropping those values because it copied only `legacyFields` plus a limited review shape. The reverse `reviewedProposalsToCaptureInterpretation` path also reconstructed proposals without those first-class values, so merely adding them to the review object would still have lost them before commit.

The review round-trip defect is repaired in this PR: `captureProposalToReviewed` now preserves operation, source span, surface/due date, intended time/time role, booking mode, estimate, existing-task link, resolved Job/place, confidence and block/creation metadata; `reviewedProposalsToCaptureInterpretation` rehydrates those same fields rather than silently reverting to a generic create proposal. The Stage 1 harness now asserts that the 2 pm time and Riverside Job/place link survive both into review and back into the canonical proposal before commit. This is a narrow evidence-retention repair discovered by the trace; classifier and resolver behaviour remains unchanged.

The initial trace run's harness passed, but it predates the optional internal trace seam and the review-projection repair. The full-suite run also surfaced and repaired the `wait wait no call Tom` negation-loss regression described above. The current PR head must pass its own full CI before Stage 1 is considered validated.

The trace exposed an upstream entity-type false positive: `speechResultToCaptureInterpretation` used `extractCapturePlaceCandidate(proposal.summary)` when no place entity link existed, so the recipient in “email the revised quote to Morgan” was projected as a location before review. The canonical mapper now sets `locationText` only from an explicit place-kind entity link; review UI candidate projection follows the same rule. A regression asserts that Morgan remains recipient evidence and is absent from `locationText` in canonical, review and round-trip proposals.

A further blocking full-suite run exposed a separate safety regression in speech normalisation: `wait wait no call Tom` was being treated as a mid-utterance correction, stripping the `no` and producing `CREATE_TASK`. The correction guard tested for trailing whitespace after `wait`, but the captured original clause had already been trimmed. The guard now recognises the trimmed `wait` token, and the discourse regression explicitly asserts that normalisation preserves `wait no call Tom` with no correction record.

## 7. Acceptance criteria for Stage 1

- Same fixed source utterance can be traced through typed and speech-transcript paths.
- No writes, network calls, Gemini dependency or learning-state mutation occur.
- Each trace is machine-readable and includes exact stage outputs, not only aggregate scores.
- The trace runner uses the real Capture entry points and real proposal resolver; it must not substitute `runCaptureDock` for Capture.
- Every expected datum has an explicit status at each applicable stage: present, transformed, unresolved, intentionally withheld, or missing.
- Aggregates report per-boundary retention separately for typed anchor categories (action, person, date, time, place, negation, condition, dependency, object, context, quantity, qualifier, term and intent). Proposal-stage denominators exclude explicit non-task and special-action fixtures so intentional withholding is not counted as extraction loss.
- Metrics are separated by expected interaction class. Non-action Dock messages are never scored as if they were task payloads.
- Draft corpus labels remain diagnostic only. No accuracy claim or release gate is derived from the 106 draft examples.

## 8. Stage 2 handoff

Once the trace runner is in place, inspect every task-mode false negative and every anchor mismatch. Prioritise the earliest failing boundary, cluster repeated root causes, and only then change shared interpretation/resolution logic. Preserve the current baseline as an immutable pre-change reference.

## References

- `lib/engine/__tests__/phaseBUniversalIntelligenceBaseline.test.ts`
- `docs/architecture/PHASE_B_CROSS_DOMAIN_BASELINE.md`
- `lib/engine/__tests__/intelligenceCorpusRunner.test.ts`
- `lib/capture/__tests__/liveDumpCorpus.test.ts`
- `lib/capture/interpret.ts`
- `lib/capture/proposal.ts`
- `lib/capture/resolve.ts`
- `lib/capture/commit.ts`
- `lib/speech/captureAdapter.ts`
- `data/intelligence-corpus/manifest.json`


### Follow-up defects found by the expanded trace

The `Delete the old mockup after exporting the final artwork` false negative was not a semantic-classifier failure: the speech decision produced a positive `create_task` decision, but the collection bridge interpreted the leading `Delete` as a `remove_collection_items` mutation and intentionally suppressed task proposals. The collection parser now requires explicit list context for `delete`-based removals; ordinary delete instructions fall through to Capture. Explicit “delete … from the shopping list” remains a list mutation. A focused regression protects both paths.
