# Hybrid act proposals

Status: contract and verifier only. The model path is off by default and is not
wired to the UI.

## Contract

1. The deterministic compiler stays the source of task acts.
2. A model may propose extra act spans only when `CAPTURE_ACTS_ENABLED=true`.
3. Every proposal must be a verbatim span from the supplied text. A paraphrase,
   rewrite, translation or inferred date is rejected.
4. A proposal that overlaps a blocked deterministic act is rejected. Questions,
   hedges, negations, reported speech and do-not-change instructions stay
   blocked inside their own span.
5. A proposal that overlaps an existing deterministic act is rejected as a
   duplicate. The model fills gaps; it does not replace the compiler.
6. Accepted proposals are `advisory: true`. They can appear in review as extra
   evidence, but they never write a task, move a date or change a job link.
7. At most 8 acts are accepted. Confidence below 0.8 is rejected.

The verifier is `lib/enrichment/actProposals.ts`. The provider call is
`lib/enrichment/requestActProposals.ts`. The route mode is `mode: "acts"` on
`POST /api/enrich-capture`.

## Enablement gate

The feature sends capture text to Gemini. Free-tier Gemini data may be used by
Google to improve its products. Do not enable it for real user captures without
an explicit privacy and terms review. Enabling it also needs a product decision
because the UI does not consume the acts yet.

Until then, the route returns an empty act list and does not call the provider.

## What this does not do

- It does not improve the scorecard by itself. The scorecard measures the
  deterministic compiler.
- It does not review or accept a model proposal. That needs UI work and a
  separate evidence-backed change.
- It does not create a release gate.
