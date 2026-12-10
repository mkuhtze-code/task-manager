# Universal intelligence integration

**Status:** implemented for the shared reasoning pipeline, placement outcome
persistence, Today's V3 inputs and speech provenance.
**Governing constraints:** [NON_NEGOTIABLES](./NON_NEGOTIABLES.md),
[UNIVERSAL_INTELLIGENCE_RULE](./UNIVERSAL_INTELLIGENCE_RULE.md).

## 1. Where reasoning lives now

| Layer | Owner | What it decides | Write authority |
|---|---|---|---|
| V1 — outcome core (`lib/thinking/*`) | Duration policy, evidence quality, calibration, prediction ledger | Which minutes may train a model; which outcome closed a prediction | Ledger writes only |
| V2 — observations (`lib/thinking/v2/*`) | Observation, evidence and ranking explanations | Nothing in fit or execution; explanatory evidence only | None |
| V3 — day model (`lib/thinking/v3/*`) | Fit, packing, personal model, live day, multi-day allocation | What fits the free windows and what the day status is | None |
| Pass 4 — coordination (`lib/intelligence/operationalAssessment.ts`) | Fixed commitments, overlaps, transitions, stored Job links | Whether two fixed commitments conflict; whether movement can be verified | None |
| Shared pipeline (`lib/intelligence/operationalReasoning.ts`) | One result over one snapshot | Combines Pass 4, V3 and every domain contribution into one read-only answer | None |
| Specialist domains | Tasks, Jobs, Meetings, Calendar, Travel services | Their own records and their own execution safeguards | Domain engine |
| Claude / MCP | Reads `operationalReasoning` | Nothing. Advisory only | None |

The CPU Tasks brain and `GET /api/claude/v1/day` now call
`buildOperationalReasoning`. MCP `dokkit_read_day` inherits the same result
through the day route. A surface label (`today`, `claude.read_day`) is not
evidence: it does not change the reasoning.

A surface that owns the day model passes the real V3 inputs through
`CpuInput.dayModel`: clock, time zone, remaining window, work-end minute,
history and runtime. When a surface gives only `remainingMinsToday`, the CPU
derives the window from it and says so in its evidence
(`window=derived_from_remaining_mins`). When there is no window at all, V3 is
reported as unavailable and the consensus is `incomplete`.

The CPU cycle returns the reasoning object itself as
`operationalReasoning`, so callers and tests compare the object instead of
parsing observation strings. `lib/cpu/__tests__/cpuOperationalReasoning.test.ts`
asserts that a CPU cycle and the day-read path over the same snapshot and the
same day inputs produce equal reasoning.

### Pipeline contract

Input: one `UniversalContextSnapshot`, the day, the IANA time zone, and
optional V3 inputs (clock, remaining window, work-end minute, history, runtime).

Output:

- `operationalAssessment` — the existing Pass 4 shape, unchanged;
- `v3Day` — status, planned minutes, fits, overflow, uncertain, free-window
  minutes, evidence clock and freshness;
- `domains` — one contribution per domain with coverage, facts, explicit
  conflicts, resolved Job links and `mayMutate: false`;
- `consensus` — `clear`, `attention`, `incomplete` or `unknown`, with reasons;
- `ownership` — the V1/V2/V3 boundary in machine-readable form.

Honesty rules:

- A missing clock or window makes V3 `unavailable`. The consensus cannot be
  `clear`.
- Partial coverage makes the consensus `incomplete`. Omitted records are never
  treated as absent.
- Unknown route evidence is reported as unverifiable, not as a conflict, and
  never as a zero-minute journey.
- No record is created, moved or deleted.

## 2. Outcome loop — all five outcomes

Reality Check now records `done`, `partial`, `carry` and `skip`.
`lib/thinking/evidence.ts` writes an outcome that has no measured minutes as an
**outcome-only row**:

- it closes the newest open prediction for the task when one exists;
- otherwise it inserts a row with `actual_mins = null`;
- it never reports success when no client is available;
- `expireStaleOpenPredictions` now closes with `outcome_kind = 'expired'`.

Migration `20261210140000_placement_outcome_persistence.sql` closes two gaps:

1. the `outcome_kind` check did not allow `expired`, so the honest value could
   not be stored;
2. a closed prediction with no minutes was indistinguishable from an expired
   one.

Duration training is unchanged and remains strict: only a clean `done` row with
measured minutes above zero may train. Partial, carry, skip and expired rows
never enter a median, a cluster or an estimate. `loadPlacementOutcomeRows`
reads by outcome, and `loadClosedPredictions` still reads by measurement, so
the two readers cannot mix the concepts.

The placement read model now counts `expired` and reports `unresolvedRate`
(carry + skip + expired over total), in addition to the existing
`carryOrSkipRate` and `cleanDurationCount`.

## 3. Today's V3 inputs

`useTodayIntelligence` called `buildRuntimeObservations` without a clock and
without a time zone. Staleness then read as `current` on every device, whatever
the age of the newest reading, and the day-part evidence ran on an implicit
browser zone.

It now passes:

- `updatedAt` — a day-stable evidence clock, so staleness is measured against a
  real time and the model does not rebuild on every clock tick;
- `timezone` — the workspace IANA zone Today reasons in.

`RuntimeObservations` records both (`asOf`, `timeZone`) so a reader can tell
which clock and zone produced a judgement. Missing inputs stay `null`; they are
not filled with a default.

## 4. Speech provenance

`lib/speech/transcriptionEvidence.ts` is the single transcription metadata
contract. Both microphone transports emit it:

| Path | Provider | Confidence source |
|---|---|---|
| `cloud_blob` (`useBlobSpeechCapture` → `/api/stt`) | provider reported by the proxy | provider score, 0–1 |
| `web_speech` (`useSpeechToText`) | `browser-web-speech` | last final result score |

`processCaptureSpeech` accepts the evidence, so:

- the repair layer receives the real score;
- the decision band comes from the transport, not a default `medium`;
- the interpretation carries `transcription`;
- the semantic envelope source carries `path`, `provider`,
  `providerVersion`, `language`, `confidence` and `confidenceBand`.

A transport that reports no score produces `confidenceBand: 'unknown'`. Nothing
invents a provider or a confidence.

## 5. Verification

Commands:

```
npx tsc --noEmit
npx vitest run lib/intelligence lib/thinking lib/speech lib/semantic-contract \
  lib/cpu app/api/claude/v1/day
```

Coverage added:

- `lib/intelligence/__tests__/operationalReasoning.test.ts` — same evidence on
  two surfaces gives equal reasoning; determinism; V3 unavailable never reads
  clear; partial coverage is incomplete; explicit overlap stays separate from
  unverifiable movement.
- `lib/cpu/__tests__/cpuOperationalReasoning.test.ts` — the CPU path supplies
  real V3 inputs and returns exactly the same reasoning object as the day-read
  path; derived windows are labelled; a missing window keeps V3 unavailable and
  the consensus incomplete; different evidence changes the reasoning.
- `lib/thinking/__tests__/placementOutcomePersistence.test.ts` — closes an open
  prediction without minutes; writes an outcome-only row; no client means no
  success; expiry writes `expired`; the read model counts all five outcomes and
  keeps duration clean.
- `lib/thinking/__tests__/runtimeFreshness.test.ts` — clock and zone recorded;
  missing inputs stay null; freshness changes the built model.
- `lib/speech/__tests__/transcriptionProvenance.test.ts` — provider and score
  survive microphone → decision → envelope; low confidence stays low; typed
  capture has no transcription evidence.

## 6. Remaining gaps

- **Two capture hooks, one metadata contract.** The Web Speech and cloud blob
  hooks still exist separately. Their evidence is now one contract, but a
  single `useCaptureTranscription` hook that chooses the path has not been
  written.
- **Native microphone.** The native capture path has no transcription-evidence
  adapter yet.
- **Per-account speech model.** `capture_learned_rules` is reconciled per
  account by whichever device syncs last. Two devices with different local
  models still overwrite each other until the account has one shared model.
- **Speech evaluation on real audio.** The scorecard still measures typed
  transcripts. No real-audio, difficult multi-act evaluation set exists.
- **Outcome coverage outside Reality Check.** Meetings, Travel and Jobs
  completions close predictions, but carry/skip outcomes are only recorded from
  Today's Reality Check today.
- **Local-time day comparison.** Several V1 helpers still compare calendar days
  with the runtime's local date getters. V3 now receives the workspace zone, but
  those helpers have not all been converted to a zone-aware day key.
- **V2 retirement.** V2 remains explanatory only. No module has been deleted.
