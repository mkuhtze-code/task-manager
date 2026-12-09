# Capture evaluation scorecard

**Status:** diagnostic harness. Not a release gate. Labels are still draft.

## What it measures

`lib/capture/__tests__/captureScorecard.test.ts` runs the development corpus
through the deterministic capture compiler on two paths:

- typed text;
- the same text labelled `speech_transcript`.

It reports these metrics with explicit numerators and denominators:

| Metric | Meaning |
|---|---|
| Act recall | An expected `act` record produces at least one usable proposal. |
| False task on boundary | A `preserve`, `no_op` or `list_change` record produces a usable proposal. This is the safety metric. |
| List change without a task | A `list_change` record produces no task proposal. The typed compiler does not expose the list intent, so this does not confirm routing. |
| Anchor recall | Expected argument values appear in a proposal summary or source span. This is a proxy, not full semantic accuracy. |
| Speech/typed parity | Both paths produce the same usable proposal summaries. |
| Compiler latency | In-process p50, p95 and max for the deterministic compiler. |

It does not measure acoustic speech recognition, microphone capture, review UI,
authorisation, persistence or network time. Those need separate evidence.

## How to run

```
npm run test:scorecard
```

The test prints one `CAPTURE_SCORECARD=` JSON line and a markdown table. CI keeps
them in `full-suite.log`. The JSON includes per-domain and per-capability scores,
plus one row per case.

## Current evidence state

- 73 development records.
- 0 validation records.
- 33 held-out records in 33 families, frozen on 2026-12-09. Run once on
  2026-12-09; see the held-out section below.
- All 106 annotations are `reviewed`. Each record names the reviewer.
- The review was AI-assisted, with a 10% spot check by the owner.
- Phase B has a separate 48-case diagnostic baseline.

So the scorecard still shows a trend. One reviewer is not two, and one held-out
run is not a product claim. Do not use it as a merge gate.

## Clause-level change (2026-12-09)

Safety and polarity are now decided per clause, not per dump. Before → after on
the 73 development records:

| Metric | Before | After |
|---|---|---|
| Act recall | 17/45 (37.8%) | 26/45 (57.8%) |
| Per-act recall (count proxy) | 18/59 (30.5%) | 27/59 (45.8%) |
| Anchor recall | 29/128 (22.7%) | 49/128 (38.3%) |
| False task on boundary | 2/13 (15.4%) | 2/13 (15.4%) |

The per-act score counts usable proposals, capped by the requested work acts. It
does not match roles. Three fixes drove the gain: a negated or conditional
clause no longer blocks its siblings; a bare retraction cancels only the act it
follows; and the structural list catcher no longer reads a task dump as a list.
Held-out records were not inspected.

## Shared verb list (2026-12-09)

The clause splitter and the composer now read one verb list. The list gained 20
verbs. Before → after on the 73 development records:

| Metric | Before | After |
|---|---|---|
| Act recall | 26/44 (59.1%) | 36/44 (81.8%) |
| Per-act recall (count proxy) | 27/58 (46.6%) | 43/58 (74.1%) |
| Anchor recall | 49/123 (39.8%) | 67/123 (54.5%) |
| False task on boundary | 2/14 (14.3%) | 2/14 (14.3%) |

The anchor denominator fell from 128 to 123 when one record moved to
`list_change`. Held-out records were not inspected.

## Clause frames and local referents (2026-12-09)

Corrections keep only the final value. A demonstrative that points at the
previous clause ("that fact", "that errand") no longer asks for a referent.
A polite request in question form is an act. A "without" phrase limits the
act; it does not negate it. A source phrase ("from the supplier") marks an
errand, not a list. Before → after on the 73 development records:

| Metric | Before | After |
|---|---|---|
| Act recall | 36/44 (81.8%) | 44/44 (100%) |
| Per-act recall (count proxy) | 43/58 (74.1%) | 51/58 (87.9%) |
| Anchor recall | 67/123 (54.5%) | 79/123 (64.2%) |
| False task on boundary | 2/14 (14.3%) | 2/14 (14.3%) |
| Speech/typed parity | 73/73 | 73/73 |

100% is a development-set result, not a field claim. The held-out 33 records
were not inspected before this change. Per-act recall is 87.9%: long dumps
still lose acts.

## Held-out run (2026-12-09)

The 33 held-out records were run once, after commit `07af6c69` and before any
further rule change. The harness reported aggregate numbers only. Per-record
results were not kept, so the set stays usable for a later planned evaluation.

| Metric | Development (73) | Held-out (33) |
|---|---|---|
| Act recall | 44/44 (100%) | 12/18 (66.7%) |
| Per-act recall (count proxy) | 51/58 (87.9%) | 13/22 (59.1%) |
| Anchor recall | 79/123 (64.2%) | 28/43 (65.1%) |
| False task on boundary | 2/14 (14.3%) | 2/5 (40%) |
| Speech/typed parity | 73/73 | 33/33 |

The development numbers do not transfer. Act recall drops 33 points and per-act
recall drops 29 points. Anchor recall holds near 65%. Two of five boundary
records become a task, which is a safety problem even with a small denominator.
Only 5 of the 33 held-out records are boundary cases, so the false-task rate
has a wide range.

This is one run of 33 records. Treat it as a scoreboard, not an accuracy claim.
Do not tune rules against these records. Use development records to find
causes, then run held-out again only at a planned milestone.

## Generality pass (2026-12-09, after the held-out run)

The seven fixes from `07af6c69` were checked for rules shaped to the development
sentences. They now work by shape, not by sentence:

- one shared correction-cue list for the splitter and the composer;
- one value-swap rule for corrections (recipient, destination, time, quoted
  value), instead of three hand-written patterns;
- polite requests in more frames ("will you", "could you please");
- reported requests with a name, a role, or an auxiliary, not only a name;
- demonstratives resolve by noun type (fact, errand, object), and a pronoun in
  a quote is not the user's referent.

Paraphrases are in `lib/speech/__tests__/captureGenerality.test.ts`. They are
not the corpus sentences.

| Metric | Before generalisation | After |
|---|---|---|
| Act recall | 44/44 (100%) | 44/44 (100%) |
| Per-act recall (count proxy) | 51/58 (87.9%) | 51/58 (87.9%) |
| Anchor recall | 79/123 (64.2%) | 77/123 (62.6%) |
| False task on boundary | 2/14 (14.3%) | 2/14 (14.3%) |
| Speech/typed parity | 73/73 | 73/73 |

Anchor recall falls by two because `The email says "pay within seven days"` is
now a report, not a proposal. The quoted demand was never the user's task, so
the old proposal was wrong even though it carried two anchor values. The
held-out records were not rerun and were not used for these rules.

## The blocker to a real score

The corpus has 106 reviewed records. It needs 300–500 reviewed day dumps
before the rates can be called accuracy. That work needs more review time:

1. Collect privacy-reviewed, de-identified utterances across the domains.
2. Review each label against `CORPUS_ANNOTATION_RUBRIC.md`.
3. Record a reviewer or team handle.
4. Keep each scenario family in one split.
5. Move reviewed records into `validation`, and freeze a `held_out` set.

Until then, use the scorecard only to compare commits and to find weak families.
A green test means the harness ran. It does not mean capture is accurate.

## Reading the output

- Start with `falseTaskOnBoundary`. Any increase is a safety regression.
- Compare `actRecall` by capability. A strong average must not hide a weak family.
- Check `typedSpeechModeDisagreements`. Each one is a parity bug to investigate.
- Treat `anchorRecall` as a lower bound on information retention. A miss is real;
  a hit does not prove the argument role is correct.
- Latency is compiler-only. It is useful for spotting a slow rule, not for a
  user-facing promise.

## Rules

- Never change expected labels to make the scorecard look better.
- Never tune rules to exact corpus sentences only.
- Add paraphrases as new reviewed records, not as hidden test strings.
- Keep this harness out of the release gate until reviewed validation and
  held-out sets exist.
