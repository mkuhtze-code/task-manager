# Speech capture safety regression

The former V4 test referenced `lib/speech/adversarial/corpus.json` (530 cases), but that corpus is no longer tracked in this repository. The active, versioned dataset is `data/intelligence-corpus/examples/*.jsonl`.

The test now:
- Loads development-split examples only.
- Checks unique record IDs and non-empty utterances.
- Runs every example through the deterministic Capture speech adapter.
- Enforces the invariant that speech interpretation never mutates data without the explicit review/commit boundary.

The corpus manifest currently marks these records as draft development material. Their semantic labels are **not** treated as gold truth, and this test does not claim a speech-quality pass rate.

Run:

```bash
npx vitest run lib/speech/__tests__/adversarial.v4.test.ts
```
