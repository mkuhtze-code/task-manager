# Gate 2 baseline

**Date:** 2026-12-11
**Repository:** `mkuhtze-code/task-manager`
**Work branch:** `freebuff/05a8373133ced866496e8f37`
**Plan:** `docs/WEB_COMPLETION_PLAN.md`, PR 0

## Repository baseline

| Item | Value |
|---|---|
| Branch base | `eae22da00ca1895bebf87bcd23025abff0f5c54a` |
| Base Web CI | Success, run 48718173836 |
| Remote `main` at baseline | `d7db09ec05dd0d1f6dd6d14c0ec9e1e815fb33c2` |
| Remote `main` Web CI at baseline | **Failure**, run 48809669417 |
| Remote `main` after fix | `7155aea19fa91b2080c817ecb28f16126e2e039e` (PR #693), Web CI success |
| Failing check | `lib/calendar/__tests__/tokens.test.ts:54` — swapped user id returns `user-a` instead of `null` |
| `npm run typecheck` | Pass |
| `npx next build` | Pass |
| Existing `interactions` Playwright project | 8/8 pass |

The failing test belonged to `d7db09ec` ("Sign OAuth user ID cookies for Drive
and Microsoft"), one commit after this branch's base. PR 0 did not cause it.
The test changed the last character of the signature. That character can carry
only padding bits, so the tampered value sometimes decoded to the same
signature. The test now changes the first character. PR #693 is merged as
`7155aea1`, and Web CI is green on `main`. This branch includes that commit.

## Gate 2 evidence

The page-level slice is `tests/visual/gate2-slice.spec.ts`. It runs against the
production build with mocked auth and mocked Supabase, and covers:

1. open Today and read the day context, capacity and seeded work;
2. capture a two-item dump and reach review;
3. edit one proposal title and link it to a Job;
4. follow that Job relationship and see the captured task on the Job;
5. return to Today and restore the same open task detail;
6. force a rejected task write and keep the review available for retry;
7. retry, then reload and prove one row, one insert, one visible task.

Command:

```
npx playwright test --project=gate2-slice --reporter=list
```

Result: **1 passed (2.9s)**.

The slice did not expose a product-code gap. Gate 2 therefore has no failing
step at this layer, and PR 1 ("close the Gate 2 gaps") has no confirmed work
until a deeper assertion fails or the owner names a gap.

## Local environment note

This VM lacks the X/nss/glib system libraries that Chromium needs. The run used
a temporary private library set and fontconfig file outside the repository.
CI installs those dependencies with `npx playwright install --with-deps
chromium`, so the committed test needs no environment changes.

## Not run

- `npm test` (full suite) and `npm run build` (its validation wrapper). The
  focused slice, the existing interaction suite, typecheck and `next build`
  passed.
- Live services. All providers stay mocked.
