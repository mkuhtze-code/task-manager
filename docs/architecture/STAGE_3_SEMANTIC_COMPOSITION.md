# Stage 3 — Cross-domain semantic action composition

**Status:** focused deterministic vocabulary/composition repair prepared; CI has not yet been triggered.  
**Parent:** Stage 2 merge `e70dc9ecc20c12c2201440f197a10435e641a290`.  
**Branch:** `intelligence/stage-3-semantic-composition`.

## Evidence and scope

Stage 1/2 triage isolated a concrete semantic-recognition cluster: explicit instructions beginning with `compare`, `save`, `sketch`, `find out`, `add`, and `put` were absent from the speech act recogniser and the multi-clause segmenter's action vocabulary. This accounts for first-order unknown-act failures in research, creative, vocabulary and spatial-placement examples.

This change updates the shared speech action vocabulary and segmentation boundaries together. It does not add a new policy path, bypass review, change authority defaults, or create tasks directly.

## Safety controls

- Question, negation, speculation, reported speech and correction precedence remain evaluated before positive action classification.
- Multi-action segmentation is limited to an explicit second action verb after a coordinating boundary; compound objects remain intact.
- The existing proposal path still requires user review/confirmation before persistence.
- Existing-object cancellation, movement and deletion behavior is unchanged.
- No external model, network call or probabilistic classifier is introduced.

## Regression coverage

- Coordinated research actions (`compare` + `save`) produce two distinct proposals.
- `find out` verification retains its `before` dependency.
- Creative `sketch` and vocabulary `add` are recognised with their object spans; a quoted `I call X a “term”` definition is context, not a second task.
- Spatial `put` retains the positive placement and the rejected alternative in the source/object span.
- Negated, speculative and informational controls remain non-executable.

## Remaining work

This is a narrow first repair, not a claim that the 48-case baseline is fixed. Separate work remains for:
- Dock/authority false negatives for already-valid actions, especially date-only or update operations;
- operation-aware target resolution for cancel/move/delete (destructive operations remain confirmation-gated);
- adjacent-act context propagation and local pronoun resolution;
- end-to-end typed/speech replay through `interpretCapture → resolveCaptureProposals → review`;
- email extraction/deadline ownership, Incoming linkage, Day placement/capacity, and task-time provenance.

## Validation policy

Review the source diff and test intent before spending Actions minutes. Once the PR is coherent, run the blocking workflow once on the exact PR head. The old Dock-only Phase B score is not end-to-end Capture accuracy.
