# Capture C3 — adversarial corpus

C3 extends the 35-dump C2 corpus with 16 adversarial dump patterns. The fixtures are deterministic regression inputs based on the failure categories in the C3 mandate. No live-app transcript was supplied with the request, so none is represented as an observed user failure.

## Substantive cases

| # | Dump pattern | Required compiler behaviour |
|---:|---|---|
| 1 | Six comma-led imperatives | Six independent review proposals |
| 2 | Five acts with today/tomorrow/weekday and clock facets | Date/time stays with its own act |
| 3 | Positive, negated, positive siblings | Keep both positive acts; suppress only the negated act |
| 4 | Completed action between two live acts | Completed speech does not absorb or block its neighbours |
| 5 | Speculative act between committed acts | Keep committed siblings; do not propose the hedge |
| 6 | Two named jobs in one dump | Resolve each act against its own job span |
| 7 | Job nickname only | Alias resolves without requiring the word “job” |
| 8 | Second job nickname | Same alias resolution on a later sibling |
| 9 | Place without “job” | Place remains available to C4 and review |
| 10 | Today, tomorrow and Friday siblings | Each date attaches to the correct act |
| 11 | Situational all-day anchor plus timed siblings | Day anchor is isolated; timed siblings keep their own dates |
| 12 | Two situational job anchors | Each anchor retains its own date and job |
| 13 | “After the meeting” | Preserve a relative dependency; do not invent an absolute clock |
| 14 | “Before I leave site” | Preserve the dependency and its source phrase |
| 15 | Mixed comma / then / also sequence | Recover all five actions |
| 16 | Two job names with an intervening action | Ground first and final act independently; do not leak links |

## Engine changes

- multiClause.ts: completed-action and hedged clauses are recognised as independent comma frames, keeping their polarity local.
- discourse.ts: past-tense observation recognition covers “I have/had/did already …” forms.
- captureAdapter.ts + proposal.ts: relative dependency kind and source phrase survive into canonical proposal metadata and review conversion.
- temporalSpans.ts: repeated identical temporal phrases are assigned distinct source occurrences; duplicate detector hits on a single occurrence still collapse.

## Noise classification

The controls “hmm”, “later”, “um uh”, “maybe later”, and “not sure” are not actionable commitments. They intentionally produce no task proposals. They are not treated as missing-information blocks; they are noise / non-commitment.

## Placement

C3 reuses the production placement rules and integration gates added in #478. Clocked work stays in its period, situational anchors stay in the day-anchor lane, grounded job/place work stays Flexible when untimed, and only genuinely ungrounded work may remain unplaced. The C3 integration fixture checks that two separately grounded jobs do not leak into unplaced.

## Validation caveat

The corpus was added before the compiler changes (initial corpus commit 2c5c20c). GitHub Actions runs on the branch have failed, but the available job-step responses are empty and the log download returns BlobNotFound. Until a readable CI run is available, individual failing-before / passing-after fixture status and the full regression/typecheck/build result remain unverified.
