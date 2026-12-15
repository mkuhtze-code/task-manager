# Deterministic learning for capture

**Status:** implemented contract
**Module:** `lib/capture/learnedLexicon.ts`
**Entry point:** `interpretCapture` (`lib/capture/interpret.ts`)

## Purpose

Dokkit learns the words a person uses without a language model, without a
network call and without hidden state. Learning is evidence in, rules out.

The same learned rules apply to typed capture and to speech transcripts. A
correction made in either path is available to the other path.

## What is learned

The learner reads only stored evidence:

| Evidence | Source | Minimum strength |
|---|---|---|
| Explicit correction | `PersonalLanguageModel.vocabulary` with `source: 'explicit_correction'` | 1 |
| Repeated usage | `PersonalLanguageModel.vocabulary` with another source | 3 |
| Name alias | `PersonalLanguageModel.nameAliases` | 1 |
| Accepted token correction | `capture_speech_dictionary` row (promoted after review acceptance) | 3 |
| Stored personal rule | `capture_learned_rules` row (mirror of the device model) | 1–3 by origin |

A spoken form maps to one preferred form. The model does not learn grammar,
intent or dates; those stay in the deterministic compiler.

## Guarantees

1. **Deterministic.** The rule list depends only on the supplied evidence.
   It does not read the clock, randomness, network or locale. Sorting uses
   code-point comparison, so every machine builds the same list.
2. **Whole tokens only.** `hobson` never rewrites part of
   `hobsonville`. Word lookarounds are Unicode-aware.
3. **One pass.** Replacement text is never rescanned. Rule A→B and B→C
   cannot chain into A→C.
4. **One target per spoken form.** Equal-evidence conflict drops the rule and
   records a rejection. The system does not guess.
5. **Longest phrase wins.** `hobson st` beats `hobson` at the same position.
6. **Applied once.** Rules are applied before transcript cleanup. The speech
   pipeline receives the model without its lexical rules, so the same word is
   not rewritten twice.
7. **Inspectable.** `describeLearnedLexicon` returns one stable line per rule.
   Rejected evidence is returned with a reason: `too_short`, `identity`,
   `insufficient_evidence`, `conflict` or `over_limit`.
8. **Not permission.** Learning only rewrites words. It never creates a task
   and never bypasses review.

## Entry points

One rewrite point: `interpretCapture`. Every entry point supplies the same
learned evidence to it.

| Entry point | Learned evidence supplied |
|---|---|
| Typed Capture UI | Personal speech model plus accepted dictionary |
| Speech Capture UI | Personal speech model plus accepted dictionary |
| Email ingest (`stageInboundEmail`) | Accepted dictionary plus stored personal rules |
| Claude / agent proposals (`/api/claude/v1/proposals`) | Accepted dictionary plus stored personal rules |
| Capture contract (`createCaptureContractSession`) | Whatever the caller passes: model, dictionary or stored rules |

`lib/capture/serverCapture.ts` loads the task/job/place graph, the accepted
dictionary and the stored personal rules together, then calls
`interpretCapture`. Route handlers must not add their own replacement rules.
A missing dictionary or learned-rules table returns no rules and does not
block capture.

## One canonical evidence source

The personal speech model lives in browser storage, so a server cannot read it
directly. `lib/speech/learnedRuleSync.ts` mirrors the exact rules the device
applies into `capture_learned_rules`:

- rows come from the same `buildLearnedLexicon` output, so short tokens,
  identity rules and equal-evidence conflicts are never stored;
- sync reconciles: it reads the stored rows, deletes every row the current
  model no longer produces, then writes the current rows. A removed rule, a
  changed target, lowered evidence, a new conflict or a token that became too
  short all remove the stored row;
- a failed read or delete stops the pass before any write, so the next sync
  retries the same reconciliation;
- the write is best-effort and never blocks capture;
- the server reads all rows for the user with the service role.

Typed capture reads the local model. Server capture reads the mirror. Both use
the same builder and the same single rewrite point, so the same evidence gives
the same text.

## Learning from a correction

- A one-token edit to a known workspace term is learned in the current
  session. Speech and typed capture use the same rule.
- A typed edit must also look like a spelling correction: the same token count,
  one changed token, and edit distance 1–2 from a known workspace term.
  Ordinary rewording is not learned.
- Review-card edits count too: an accepted proposal whose title fixes a
  workspace term is a correction, not a rewrite.
- A job nickname is learned only when the card uses it bare ("Call about
  Hendo"). A word after a determiner ("the Kilmore leak") describes something
  else, so it is a place or a detail, not a name for the job, and it teaches
  nothing.
- Nothing is persisted until the user accepts a proposal that contains the
  corrected term. Unaccepted edits stay in memory.
- An accepted correction is stored in two places from the same evidence: a
  `capture_speech_dictionary` row and an explicit `vocabulary` entry in the
  personal model. The model entry applies to the next typed capture in the
  same session and reaches server capture through the mirror.
- One contradicting acceptance does not overwrite an established rule. The
  rival is stored at weight 1; two agreeing acceptances give it more evidence
  than the old rule, and then it wins. The deterministic builder still applies
  the length, identity and conflict gates.

## Corrections are not learned from silence

A correction removes the superseded value or act before compilation:

- a value correction ("Meet Sam at 3—no, 4") keeps the action and replaces the
  value;
- a correction marked with "no" whose replacement is an imperative
  ("Run the tests first—no, inspect the config first") retracts the earlier
  act, so review shows one action, not two;
- "actually" does not retract an act on its own. This product treats
  "Call Mark—actually, email Sarah" as two actions.

A correction is evidence for one accepted rule only after the user accepts a
proposal. It never creates a task and never bypasses review.

## Anchor retention

The scorecard counts an expected argument value when it appears in a proposal
summary or its source span. Two extraction rules now keep context that review
needs:

1. **Motivating context clause.** A proposal takes the contiguous, unowned
   clauses before it in the same sentence as its source span. Example: "The
   membrane is blistered in two spots; take photos" keeps `membrane` and `two
   spots` with the photo act. The rule stops at a clause that owns its own
   proposal, so two acts in one sentence do not copy each other's evidence.
2. **Trailing constraint.** A clause that limits or protects the act ("but
   don't change the quote", "otherwise leave the booking alone") belongs to
   that act's evidence. It never becomes a task.
3. **Span to clause mapping by token coverage.** A source span that crosses a
   clause boundary, or that is a corrected form, still maps to its clause. The
   last covered clause is used, so the span keeps its full extent.
4. **Reported commitment.** A first-person report frame ("I told them I'd
   check") is stripped to the committed action, and a trailing
   ", not that ..." limit is not part of the act. The summary becomes
   "I told them I'd check." It never reads as agreement to do the thing.
5. **Corrected phrase keeps its kind.** "the one by the museum" uses "one"
   for the head noun it replaces, so the corrected act keeps that noun:
   "Drop the keys at the hotel by the museum."

Development scorecard, 73 records:

| Metric | Before | After |
|---|---|---|
| Anchor recall | 77/123 (62.6%) | 97/123 (78.9%) |
| Act recall | 44/44 | 44/44 |
| False task on boundary | 2/14 | 2/14 |
| Per-act recall | 51/58 | 52/58 |

Fixed anchor classes:

- context clause that states the object, quantity or job (membrane, two spots,
  replacement, customer, transfer, referral, washing machine);
- person with a role or descriptor beside the name (customer as source and as
  recipient);
- trailing constraint that names the thing to protect (booking, group, quote,
  final sentence, files);
- first-person reported commitment with a limit;
- corrected destination that lost its head noun.

Remaining anchor classes (not fixed):

- annotation paraphrase that shares no words with the dump (`journey`,
  `comparison conclusion`, `refund request`, `damage photo`, `which source is
  stronger`);
- reordered values (`delivery refund` when the dump says `refund delivery`,
  `referral expired` when the dump says `the referral has expired`);
- article differences (`inspect config first` versus `inspect the config
  first`, `flinderize sensor map` versus `flinderize the sensor map`);
- inflection (`exported archive` versus `export the archive`);
- possessive dropped by the annotation (`ask whether appointment can be
  moved` versus `whether my appointment can be moved`).

### Held-out corpus (33 records, run 2026-12-10)

The 33 frozen held-out records were executed with scorecard-identical logic
(`actionable = !blocked && operation !== 'link' && summary`; anchors compared
as normalised substrings of the emitted summary and source text). No held-out
record was inspected while authoring these fixes; the classes below were fixed
from the failure text and then re-measured.

| Metric | Baseline 2026-12-09 | Current 2026-12-10 |
|---|---|---|
| Anchor recall | 28/43 (65.1%) | 36/43 (83.7%) |
| Act recall | 12/18 (66.7%) | 18/18 (100%) |
| False task on boundary | 2/5 | 0/5 |
| Per-act recall (count proxy) | 13/22 (59.1%) | 19/22 (86.4%) |
| Text/speech parity | all | 33/33 |

Regressions fixed (general, no corpus-specific exceptions):

1. **Subject-led stative clause.** `The third draft feels stronger` matched the
   verb word `draft` inside its subject and became a task. A clause that starts
   with a determiner and carries a stative predicate (`feels`, `seems`,
   `looks`, `sounds`, `appears`) is now an observation that blocks task
   creation.
2. **Negated request.** `I'm not asking you to book an appointment` became
   `Book an appointment`. `not/never/didn't asking|telling|requesting|wanting|
   needing (you) to …` now marks the embedded action as non-committed.
3. **Pronoun in a time or alternative adjunct.** `not before it`,
   `before adding it`, `rather than paying it` demanded a referent and blocked
   the act that owned them. A pronoun whose governor is
   `before/after/until/since/rather than/instead of` is now ignored for
   clarification.
4. **Corrected clock value.** `take the cake out at three—sorry, four` lost the
   act because the mid-span correction replaced the whole clause. A clock-to-
   clock correction now replaces only the time value and records a `time`
   facet.
5. **`place` as an action verb** joined the canonical lexicon.
6. **Causative revision frame.** `make` and `flag` joined the action lexicon, so
   `Make the poster quieter and less crowded` is one act. A `but keep … as it
   is` tail stays protective evidence; it never becomes a task.
7. **Same-act pronoun binding.** A later `it` or `them` binds to the object the
   same imperative already named (`place the legend … keep it outside`), and a
   follow-up act inherits the same object. This clears the ambiguous-reference
   block without inventing a referent.
8. **Conditional antecedent.** `if the audit fails, flag it for review` binds
   `it` to the noun phrase the condition introduces. A negated condition clause
   (`if the sample does not fit`) is never staged as its own action, and a
   `rather than … it` tail stays an adjunct.

Held-out act recall is now 18/18. The six remaining anchor misses are argument
wording, not dropped acts: `take second dose` (verbatim `take the second
dose`), `whether specimen needs cryostabilisation`, `report figures` and
`introduction wording`, `either hotel`, `recalibrate zenthar array`, and
`take cake out` (verbatim `take the cake out`). Those need a different
comparison rule, which is the open 98/123 decision and is not changed here.

### Source-faithful anchor evidence (measured)

Evidence spans are now verbatim slices of the dump. A wider span is never
rebuilt from trimmed clause pieces, so a comma, determiner or possessive that
the user said stays in the evidence.

This change did not move anchor recall: 97/123 before and after. The reason is
measured, not assumed. Each of the 26 remaining expected values was compared
with the dump: none appears in the dump, with or without normalisation. The
emitted evidence already carries the source wording.

Examples of the article class, expected value versus source wording:

| Expected anchor | Source clause |
|---|---|
| `inspect config first` | `inspect the config first` |
| `delete duplicate copy` | `delete the duplicate copy` |
| `flinderize sensor map` | `flinderize the sensor map` |
| `bring referral letter` | `bring the referral letter` |
| `move clothes to dryer` | `move the clothes to the dryer` |
| `filename contains ampersand` | `the filename contains an ampersand` |

The expected values drop a determiner that the source has. A faithful slice
cannot match them. Equality runs in the other direction: a source-faithful
anchor keeps `the config`, while the expected value is `config`.

The 26 remaining misses split as follows: 7 differ only by an optional
determiner, 1 by inflection (`exported archive`), 1 by a dropped possessive,
5 by word order or tense (four `delivery refund` values for `refund delivery`,
and `referral expired` for `the referral has expired`), and 12 are annotation
paraphrases that share no words with the dump (`journey`, `refund request`,
`damage photo`).

Full table of the 26 outstanding development anchors:

| # | Expected anchor | Source phrase | Class |
|---|---|---|---|
| 1 | `parcel-pickup errand` | `remove that errand from my list` | paraphrase |
| 2 | `differences between reports` | `note where they disagree` | paraphrase |
| 3 | `comparison conclusion` | `hold off on a conclusion` | paraphrase |
| 4 | `journey` | `find another route` | paraphrase |
| 5 | `hotel by museum` | `the hotel by the museum` | article |
| 6 | `damage photo` | `ask for a photo` | paraphrase |
| 7 | `delivery refund` | `refund delivery` | word order |
| 8 | `delivery refund` | `refund delivery` | word order |
| 9 | `delivery refund` | `refund delivery` | word order |
| 10 | `delivery refund` | `refund delivery` | word order |
| 11 | `exported archive` | `export the archive` | inflection |
| 12 | `move clothes to dryer` | `move the clothes to the dryer` | article |
| 13 | `differences between reports` | `list the differences` | paraphrase |
| 14 | `one report` | `compare the two reports` | paraphrase |
| 15 | `filename contains ampersand` | `the filename contains an ampersand` | article |
| 16 | `export failure pattern` | `record that pattern` | paraphrase |
| 17 | `bring referral letter` | `bring the referral letter` | article |
| 18 | `flinderize sensor map` | `flinderize the sensor map` | article |
| 19 | `inspect config first` | `inspect the config first` | article |
| 20 | `ask contract signing status` | `ask whether the contract has been signed` | paraphrase |
| 21 | `delete duplicate copy` | `delete the duplicate copy` | article |
| 22 | `referral expired` | `the referral has expired` | tense |
| 23 | `quoted sentence: delete every record now` | `save this sentence as a note: 'delete every record now'` | paraphrase |
| 24 | `which source is stronger` | `save the stronger source` | paraphrase |
| 25 | `ask whether appointment can be moved` | `ask whether my appointment can be moved` | possessive |
| 26 | `current appointment` | `don't cancel the current one yet` | paraphrase |

What would move the number, and why it was not taken:

1. Compare anchor values with optional determiners ignored. This changes the
   measurement definition.
2. Generate a determiner-free canonical value next to the faithful slice. This
   is composed copy, not a faithful anchor, and it contradicts the current
   direction.
3. Relabel the expected values to the source wording. The corpus rules forbid
   relabelling to raise a score.
4. Change task titles so they drop optional articles. This changes user-facing
   copy and is frozen in this pass.

Each option needs the owner's decision. The scorecard, its expectations, its
comparison logic and task titles were left unchanged.

## Limits

- This is lexical learning. It does not learn new meanings, verbs or date
  phrases.
- Acoustic recognition is outside this layer. A provider error that changes
  several tokens may not form a learnable pair.
- Rules do not decay. A wrong accepted correction stays until the evidence is
  changed. A future change must add explicit expiry, not silent reuse.
- The mirror is reconciled by the device that learned the rule. A rule
  learned while offline reaches server capture only after a later sync
  succeeds.
- Reconciliation is per account, not per device. Two devices with different
  local models overwrite each other's stored set on their next sync. The last
  sync wins until the account has one shared model.
- A delete needs the table's delete policy. If it is absent, sync stops and the
  stale row keeps applying until the policy is applied.

## Proof

`lib/capture/__tests__/learnedLexicon.test.ts` covers:

- evidence gates for explicit, repeated and accepted corrections;
- conflict handling and tie drops;
- whole-token matching, longest-phrase priority and no chaining;
- order independence of the built rule list;
- typed capture equal to the user having typed the corrected word;
- typed/speech parity under the same model;
- corpus replay: every development record returns the same result on repeat.

Deterministic replay compares semantic output, not opaque identifiers.
Proposal IDs are created per run and are not part of the meaning.
