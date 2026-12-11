# Dokkit Web Completion Plan

**Status:** Plan for approval. No code changes until the owner says start.
**Date:** 2026-12-11
**Repo:** `mkuhtze-code/task-manager`, branch `main`
**Authority:** `README.md`, `Dokkit — Design System & Product Principles.md`, `docs/EXPERIENCE_RECONSTRUCTION_BLUEPRINT.md`, `docs/architecture/NON_NEGOTIABLES.md`, and the answers in this planning interview.

## 1. Goal

Finish the web application at `/app` and make it accepted.

`next.config.mjs` sets `basePath: '/app'`, so every route below is served under `/app`.

"Accepted" means:

- the four lenses (Today, Jobs, Meetings, Travel) read as one system;
- capture works for one item and for a day dump;
- existing engines, data, permissions, and entitlements are preserved;
- teams is finished;
- automated browser evidence covers the release journeys;
- the owner signs off device and assistive-technology checks.

## 2. Decisions locked in the interview

| Decision | Answer |
|---|---|
| Scope | Web app at `/app`, fully shipped and accepted |
| Surface scope | Core product and teams only |
| Out of scope | Native Android, desktop adaptation, billing surfaces, admin surfaces |
| Live services | Do not run live flows. Use mocks and test doubles. |
| Git | Branches and pull requests only. The owner deploys. |
| Acceptance | Automated browser evidence is enough for me. The owner signs off device and assistive technology. |
| Design authority | Full authority, following the design system. The current app is the base: keep the look, make it consistent. |
| Gate 2 | The blueprint 7-step vertical slice must pass first |
| Order after Gate 2 | Visual coherence first, then the known gaps |
| PR cadence | One PR per layer, in blueprint order |

## 3. Current state (from the repo)

- The app has 53 page routes under `app/`, including Today, Jobs, Meetings, Travel, account, admin, and integrations.
- The four-lens navigation and a shared capture sheet already exist.
- `docs/experience/STAGE5_RELIABLE_CAPTURE.md` says multi-item review and batch commit are largely implemented. Device acceptance is still open.
- `lib/engine/__tests__/verticalSlice.test.ts` proves capture at engine level, not at page level.
- There are no `app/teams` routes. Team tables exist in `supabase/schema.sql`. Team phases T1-T4 are not built.
- `docs/BILLING_AND_TEAMS.md` lists invite, capabilities, team jobs, task offers, and seat billing as later phases. Billing is out of scope, so seats will be modelled as entitlements only unless the owner changes that.
- CI runs many focused Vitest suites plus `typecheck` and `build`. Playwright visual tests exist.

## 4. Delivery order

### Phase 0 - Baseline proof

**PR 0: Baseline and Gate 2 harness**
- Record the current `main` SHA, CI state, and build state.
- Build a test-mode page harness with mocked auth and mocked Supabase data.
- Add a page-level integration test that follows the 7-step slice:
  1. open Today and understand the day;
  2. capture a multi-item dump;
  3. review and edit one item;
  4. follow a job or meeting relationship;
  5. return to the exact previous state;
  6. force a controlled save failure;
  7. recover with no loss and no duplicate.
- **Exit:** the slice test fails on a real gap, or passes and records the evidence.

### Phase 1 - Gate 2 vertical slice

**PR 1: Close the Gate 2 gaps**
- Fix what PR 0 finds, using the existing capture, task, day-model, and routing engines.
- Add per-item success and failure state, safe retry, and no-duplicate rules if they are missing.
- **Exit:** the 7-step slice passes in the test-mode browser, and the existing engine regressions stay green.

### Phase 2 - Visual coherence (Gate 3, one PR per layer)

Keep the current look. Unify hierarchy, spacing, rows, filters, and state cues. Do not invent a new visual language.

| PR | Layer | Scope | Exit |
|---|---|---|---|
| 2 | App frame | One navigation spine, safe areas, one capture entry, stable selected state | Frame contract tests plus browser check at narrow and wide widths |
| 3 | Today | Day instrument, commitments, capacity, next work, carry | Today contract tests plus browser evidence |
| 4 | Jobs | Job list and detail in the shared row and detail grammar | Job contract tests plus browser evidence |
| 5 | Meetings | Meeting list and detail in the shared grammar | Meeting contract tests plus browser evidence |
| 6 | Travel | Travel list and detail in the shared grammar | Travel contract tests plus browser evidence |
| 7 | Calendar as a time lens | Calendar events counted once in capacity, mocked Microsoft data | Calendar policy tests plus browser evidence |

**Exit for Phase 2:** all four lenses use the same object, context, navigation, and recovery grammar. Legacy CSS is removed only after its replacement is verified.

### Phase 3 - Known gaps

**PR 8: Persistence and offline recovery**
- Cover each mutation family, not only task creation: task, job, meeting, travel, and capture draft.
- Make pending, saved, failed, and retry states truthful.
- **Exit:** forced-failure tests for each family, plus browser evidence.

**PR 9: Calendar and notification mocks**
- Finish the provider-independent calendar path against mocked Microsoft data.
- Keep web push and Firebase paths behind mocks.
- **Exit:** mocked sync, selection, recovery, and capacity reflection pass.

### Phase 4 - Teams

Teams needs new routes, new UI, and new data flows. It is split so each PR is reviewable.

| PR | Scope | Exit |
|---|---|---|
| 10 | Team read model and entitlements | Schema and RLS tests, no UI |
| 11 | Create team and invite members | Mocked invite flow and browser evidence |
| 12 | Members, roles, and removal | Permission tests and browser evidence |
| 13 | Team jobs and shared work | Team-scoped job and task tests |
| 14 | Task offers | Offer lifecycle tests |
| 15 | Team UI inside the four lenses | Browser evidence, shared grammar |
| 16 | Seats as entitlements | Entitlement tests, no Stripe |

**Decision needed before PR 16:** seats are entitlement-only because billing is out of scope. Say if seats must use Stripe.

### Phase 5 - Gate 4 acceptance

**PR 17: Acceptance evidence**
- Playwright runs at narrow and wide viewports, light and dark themes, and enlarged text.
- Check touch targets, focus order, focus return, contrast, non-colour state, and reduced motion against WCAG 2.2 AA where automation can observe them.
- Record what passed, what failed, and what only the owner can verify.
- **Exit:** no known data-loss, duplication, or obstruction defect. Unverified items are listed as dated residuals.

## 5. What I need from the owner

- The 7-step slice uses mocks, so no keys are needed. If you later want live calendar or push proof, add those keys as project secrets.
- The owner deploys. I push branches and open pull requests only.
- The owner signs off real-device, screen-reader, and OAuth checks. I will give a short checklist for each.
- One decision before Teams seats: entitlement-only, or Stripe-backed.

## 6. Risks

- **Teams is mostly unbuilt.** The plan sizes it as six PRs. If it must be smaller, say what to cut.
- **Mocks can hide real integration faults.** Live OAuth, calendar sync, and push stay unverified until the owner runs them.
- **CSS debt.** The audit documents heavy `!important` use. Removal must be scoped and checked, not bulk.
- **Capture is large.** Stage 5 is close, but its device acceptance items are still open.

## 7. Definition of done

The web app is complete when:

- all Phase 0-5 PRs are merged;
- the 7-step slice passes in the test-mode browser;
- the four lenses read as one system at narrow and wide widths;
- each mutation family recovers from a forced failure without loss or duplication;
- teams works end to end, with seats as agreed;
- automated WCAG 2.2 AA evidence is attached;
- the owner has signed off device, screen-reader, and any live-service checks;
- no native, desktop, billing, or admin scope has crept in.

## 8. Start point

On approval, I start with **PR 0** and show the baseline and the failing 7-step slice before I change product code.
