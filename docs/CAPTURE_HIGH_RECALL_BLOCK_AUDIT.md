# Capture high-recall review — block audit and construction record

## Product boundary

Capture remains:

`interpret → resolve → enrich → review → commit`

- `interpretCapture` and the deterministic speech pipeline own interpretation.
- `resolveCaptureProposals` owns grounded C4 job/task/place matches.
- `enrichCaptureInterpretation` may add grounded advisory suggestions only.
- `CaptureSheet` stages editable cards; it does not decide whether a dump is semantically "good enough" by a narrow reason allowlist.
- `commitCaptureProposals` remains the only writer. Its idempotency IDs, sequential execution, partial-failure preservation and retry behavior are unchanged.
- Gemini/enrichment output cannot authorize a write or become the only source of a proposal.

## Complete block / clarification / early-return inventory

The audit follows `CaptureSheet.tryDock`, `processCaptureSpeech`, `decideAct`, `speechResultToCaptureInterpretation`, and `commitCaptureProposals`.

| Path | Previous effect | Decision | New behavior |
|---|---|---|---|
| Empty draft (`!draftToDock` / `!line`) | No interpretation to stage | **Keep** | Empty input remains a no-op. |
| Engine account snapshot not hydrated / Dock already busy | Wait or ignore duplicate interaction | **Keep** | Operational race protection, not semantic clarification. |
| Completed draft / restored pending batch | Prevent duplicate writes; restore review state | **Keep** | Existing completion guard and sessionStorage idempotency recovery remain. |
| List / collection intent requiring a target list | Ask which list before list mutation | **Keep, scoped** | This is a distinct collection operation. It owns collection-only utterances; when the same dump also contains an independent task proposal, the task proposal still reaches review. |
| `oneShotGate` place/job `proposed` or `choose` | Stop Capture with “Confirm or skip the place first” / “Pick which place” | **Delete as a task-review gate** | Unresolved entity matching no longer prevents review. C4 links a unique match; ambiguous/missing links stay editable in the Job/Place facets. |
| `unresolvedCurrentResolution` | Second place-resolution early return before proposals reach review | **Delete** | The existing suggestion UI is hidden while the review workspace is open; no pre-review yes/no is required. |
| `canCommit` reason allowlist | Only `positive_action`, `commitment_signal`, and updates were selectable | **Delete** | Any non-blocked canonical proposal with a non-empty title is reviewable. Reason labels describe evidence; they are not a second authorization system. |
| Multi-act `createableProposals.length <= 1` | Stop a multi-act dump even when one act was clearly actionable | **Delete** | One or more actionable cards opens review. Blocked sibling evidence can remain on its own excluded card. |
| Single / multiple separate review branches | Different handling based on cardinality | **Consolidate** | One review builder handles one or many proposals; all unblocked proposals are selected by default. |
| Blocked-only interpretation | Show a sheet-level explanation and no review cards | **Keep only for zero actionable anchors** | Concrete ambiguous action anchors are softened to low-confidence cards. True noise/questions with no actionable anchor may still clarify. |
| Non-task engine fallback | Explain a question/observation; engine create/update cannot write | **Keep** | The fallback remains explanation-only. A task write without a canonical proposal is explicitly refused. |
| `decideAct` ambiguous-reference decision | A concrete action with an unresolved referent becomes `ask_user` / blocked | **Downgrade at proposal projection** | A positive action with a verb and object becomes a low-confidence, selected review card. It remains uncommitted until the user reviews and adds it. |
| Speculation, negation, refusal, reported speech, observation, retraction | Prevent false task creation | **Keep** | These remain non-actions. A negated/already-done sibling cannot suppress a separate positive act. |
| Enrichment job/task/title/additional-proposal suggestions | Optional suggestions after deterministic interpretation | **Keep advisory** | Suggestions must be grounded; they cannot block the deterministic proposal path or authorize a write. |
| Commit writer checks (blocked, empty title, unsupported link/update, partial failure) | Prevent unsafe/unsupported persistence | **Keep** | These are commit-time safety and integrity checks after review, not sheet-level interpretation gates. |

## Deterministic recall expansion

### Context-only anchors

A deterministic fallback now stages a low-confidence `context_anchor` when an otherwise unrepresented semantic act or raw sentence span contains a named place/job, a bare date, a date with a meaningful place, clock, day-part, all-day or on-site commitment signal. Raw sentence boundaries are recovered if speech normalisation has joined an action-led sentence to a following place/day-only sentence.

Examples:
- `Mellons Bay tomorrow` → selected place/date card.
- `tomorrow` → a selected day-context card; a weekday embedded in scene-setting prose (for example, “Thursday is getting complicated”) remains non-actionable.
- `Office first then Mellons Bay tomorrow morning` → ordered context card with the Mellons Bay place and Morning placement.
- `this afternoon` / `later today` → Today event proposal with a soft period clock.
- `after smoko` → Today proposal with a 10:00 period anchor.
- `all day` / `on site` / `on the tools` → existing situational day-anchor path where work-frame evidence is present.

A bare weekday used as scene-setting (for example, “Thursday is getting complicated”) is not treated as work. Generic noise such as `hmm` and `stuff later` remains proposal-free.

### Short action anchors and confidence

- Existing deterministic action verbs such as `call` and `invoice` are preserved even in short fragments.
- A concrete positive action with a verb and object that was blocked only by `ambiguous_reference` is projected as `positive_action_low_confidence`, with confidence 0.46 and the original uncertainty retained in its source evidence. It is selectable in review.
- Negation, refusal, already-done/reporting and speculative language remain non-actions.

### Per-act dates and day-parts

Each proposal derives temporal fields from its own source span and temporal match. The contextual fallback does not copy one utterance-wide date onto sibling acts. Explicit day-parts are retained as editable period clocks (Morning 09:00, after smoko 10:00, Midday 12:00, Afternoon 15:00, Evening/later today 18:00); these are reviewable placement hints, not claims of exact appointment time.

## Review behavior

- The canonical proposal batch opens as soon as at least one non-blocked proposal exists.
- Non-blocked proposals are selected by default.
- Any retained blocked sibling is a separate, unselected card with its reason; it cannot stop the ready proposals reaching review.
- C4 Job and Place facets remain editable; a missing or ambiguous link is not a block.
- The Capture sheet no longer shows speech “Needs your input” status or the inline place chooser over an open review workspace.
- The single primary CTA remains `Review day dump` → `Add selected to Today` → `Back to Today`.
- Review facets remain inside the scroll region; the commit footer stays separate and safe-area padded on mobile.

## Metrics

The deterministic fixture battery emits `CAPTURE_HIGH_RECALL_METRICS` during `test:capture-ui`. It compares the previous review gate (speech proposals + the existing situational day-anchor exception + reason allowlist + multi-act cardinality stop) with the new canonical proposal count.

| Metric | Before | After |
|---|---:|---:|
| Fixture lines reaching review without clarification | emitted by `CAPTURE_HIGH_RECALL_METRICS` | emitted by `CAPTURE_HIGH_RECALL_METRICS` |
| Average proposals per multi-act dump (fixtures 2 and 8) | emitted by `CAPTURE_HIGH_RECALL_METRICS` | emitted by `CAPTURE_HIGH_RECALL_METRICS` |
| Intentional noise cases that remain blocked/empty | 2 | 2 |

The fixture set contains eight lines: six actionable examples and two intentional noise cases. The target is 6/6 actionable fixture recall, with both noise cases remaining empty.

## Invariants preserved

- No silent commit. Review remains the explicit authorization boundary.
- `commitCaptureProposals` writer and idempotency contract are unchanged.
- Deterministic interpretation carries the bulk; enrichment/Gemini is advisory only.
- C4 job/place resolution remains authoritative when grounded evidence exists.
- No Today face rewrite, capacity-engine redesign, schema change or new CSS root file.


## Maximum-intelligence follow-up

This follow-up extends the existing #473 block audit without changing the product boundary or writer.

### Transcript intelligence

- Explicit temporal correction now covers weekday/date, day-part and clock expressions, with the corrected value retained and the abandoned value removed.
- Unambiguous spoken hour + meridiem forms (for example, "two pm") normalize to a numeric clock; ambiguous "two o'clock" remains literal.
- Workspace lexicon normalization now operates on complete multiword job/place/alias phrases. A candidate is corrected only when the phrase-level fuzzy match is unique, every differing token is within one edit, and the phrase contains a distinctive token. Exact workspace spellings always win.
- Filler removal remains narrow. "then", "also", "before", "after", "and" and source/list boundaries are retained as discourse evidence.

### Compiler segmentation and grounding

- The deterministic multi-clause segmenter treats "then" and "also" followed by a fresh action verb as explicit act boundaries. It does not split dependency phrases such as "before lunch" or "after the site visit".
- C4 resolver matching now supports unique high-similarity phrase matching across job names, aliases, place names and place keywords. Ambiguous matches remain unlinked; a missing link never blocks the proposal.
- No proposal is added by Gemini. No interpretation is committed by the compiler. The existing review and commit boundaries are unchanged.

### Expanded golden battery

Added `maxIntelligenceFixtures.test.ts` covering:
1. All-day tools at a named job.
2. Call plus ordered travel/site.
3. Place + day short dump.
4. Verb + person + clock short dump.
5. Five independent operational acts.
6. Fillers + explicit temporal correction + three acts.
7. Mixed day-parts with job and saved-place grounding.
8. Positive action beside negated and already-completed sibling lines.
9. Pure-noise cases that must remain empty.
10. Typed/speech-origin parity across representative messy inputs.

Focused cleanup, compiler, resolver, parity and Capture UI tests are now part of the blocking Web CI speech/intelligence step.
