# Dokkit Stage 6 — Object grammar and return state

**Status:** In progress — audit baseline only; implementation and acceptance remain open  
**Authority:** `docs/architecture/NON_NEGOTIABLES.md`, `docs/EXPERIENCE_CANONICAL_OBJECT_GRAMMAR.md`, `docs/LAYOUT_SYSTEM.md`, `docs/EXPERIENCE_SCAN_CONTRACT.md`, Stage 4 and Stage 5 contracts  
**Scope:** Mobile web at `/app`; no native Android or desktop parity claim

## 1. Audit baseline

The canonical grammar is already present and must be extended rather than rebuilt:

- `app/experience-objects.css` centrally owns title, glance, context, focus and responsive summary rhythm for task/job/meeting/trip objects.
- `components/TaskCard.tsx`, the Jobs overview, `components/MeetingObjectLink.tsx`, and `components/TripObjectLink.tsx` expose canonical object/state landmarks.
- `components/ExperienceFilterBar.tsx` provides shared filter geometry for Jobs, Meetings and Travel.
- `components/__tests__/canonicalObjectVisualGrammar.test.ts` guards shared CSS ownership and the four object types.
- PR #268 previously addressed restoring surface view state after navigation; PR #302 added focused task-to-Job/Meeting route checks and return-state snapshots including date/filter/search/scroll/open/expanded task state.

These are source and focused-test foundations. They do **not** prove all complete relationship journeys in a running mobile browser or on a physical device.

## 2. Return-state contract to verify

Each originating surface must restore the values it actually supports and owns:

| Key | Required behavior | Audit result |
|---|---|---|
| Selected date | Restore Today/date-scoped list date without silently falling back to today | Existing date-jump regression is recorded; full relationship round-trip remains unverified |
| Filter | Restore the selected Jobs/Meetings/Travel filter | Shared filter component exists; end-to-end preservation across all relationship routes is unverified |
| Search query | Restore the exact query where search exists | Return-state snapshots exist; full journey coverage is unverified |
| Scroll position | Restore the originating list position after returning | Prior surface-state work exists; device/browser round-trip evidence is missing |
| Open object | Restore the originating object ID where supported | Task open/expanded state is represented in focused snapshots; full journey proof is missing |
| Expanded/collapsed | Restore the exact state where the surface supports expansion | Focused task snapshot coverage exists; other supported objects and real navigation remain to verify |
| Canonical identity | Relationship links use existing entity IDs and existing authoritative records | Existing route tests cover selected links; all journeys below need end-to-end verification |

Do not introduce a replacement global history framework if existing surface-state hooks can be extended. Do not persist presentation state into domain records.

## 3. Required journey audit

| Journey | Current evidence | Stage 6 acceptance |
|---|---|---|
| Today task → Job → back | Focused route/state snapshot tests exist | Verify the same job ID, original Today date/scroll/open task and expansion state |
| Today task → Meeting → back | Focused route/state snapshot tests exist | Verify the same meeting ID and exact Today context |
| Job → related task on Today → back | Relationship and state contracts are documented; complete journey not proven | Verify original Job filter/search/scroll/open context |
| Meeting → job link → back | Meeting object exposes existing linked-job route | Verify same job ID and exact Meeting context |
| Travel trip → stop/detail → back | Trip identity/route and separate delete action are covered at component level | Verify same trip/day/scroll/open detail context |

For every journey, assert that navigation does not create a duplicate record, change the canonical ID, or silently discard the date, filter, query or expansion state.

## 4. Grammar and accessibility review

Existing CSS/test evidence supports centralized typography and object landmarks. Remaining acceptance is visual, not inferred from selectors:

- [ ] Compare Task, Job, Meeting and Trip overview rows at 320 px, 360 px and common mobile widths.
- [ ] Verify dark mode and enlarged text: state remains understandable from text/landmarks, never colour alone.
- [ ] Verify keyboard navigation and visible focus; sheets preserve modal/non-modal distinctions and accessible focus restoration.
- [ ] Verify reduced motion does not hide essential state or actions.
- [ ] Verify touch targets and safe-area behavior on an actual mobile-web session.
- [ ] Record one complete relationship round-trip with exact return-state results.

Do not introduce full-row brand colour bands or duplicate shared typography/focus rules in lens-specific CSS. Do not bulk-delete legacy CSS; change only verified, scoped ownership.

## 5. Upstream residuals — still open

Stage 6 may proceed independently, but the wider sequence is not release-complete while these items remain unresolved.

### Stage 2
- [ ] Record device cold-open comprehension within five seconds.
- [ ] Record large-text, light/dark and safe-area checks.

### Stages 3–4
- [ ] Prove Reality Check in at most two taps and visibly verify Reshape on Today and the next day.
- [ ] Record start/stop/complete/carry/estimate and intended-time capacity/list refresh on device.
- [ ] Force queue/remote failure and verify visible, recoverable status.
- [ ] Verify partial-batch Reality Check retry on device.
- [ ] Confirm intended-time editor maps to the field Today consumes.
- [ ] Update `docs/experience/STAGE4_LIVE_DAY_MODEL.md` when evidence or dated ownership changes.

### Stage 5
- [ ] Run `test:capture-ui`, typecheck, non-negotiables guard and production build on the relevant PR head.
- [ ] Exercise dump → review → edit → partial failure → retry with real Today/Capture wiring and no duplicates.
- [ ] Confirm accepted creates trigger Stage 4 `refreshDayModel` through the same task-array path and capacity updates on device.
- [ ] Implement and verify explicit `timeRole` review for act/event/deadline/arrival/unknown.
- [ ] Verify “Save as a Place?” requires explicit confirmation before library write.
- [ ] Verify single-item draft clears only after accepted persistence.
- [ ] Record capture pending/failed/retry and capacity-refresh device acceptance.
- [ ] Keep `docs/experience/STAGE5_RELIABLE_CAPTURE.md` marked in progress until its checklist is honestly closed or residuals have dated owners.



## 6. Implementation sequence

1. Inspect the existing surface-state hooks and their tests; identify which keys are persisted, restored, or only asserted in snapshots.
2. Add only missing restore behavior, extending existing hooks and preserving route/domain contracts.
3. Add automated relationship journey tests for all paths in §3, using actual page/router wiring where feasible rather than only synthetic snapshots.
4. Fix only high-visibility grammar divergences that violate the shared object contract.
5. Run focused object/navigation suites, non-negotiables guard, typecheck and production build; inspect both Vercel projects.
6. Record mobile-browser/device evidence and refresh upstream residual tracking.

## 7. Exit status

Stage 6 is **not complete** until the required relationship journeys restore exact context, canonical IDs remain stable without duplicate records, source checks pass, and narrow-width/dark-mode/large-text/keyboard/reduced-motion/device acceptance is recorded.

A green CI run alone is not visual acceptance. Stage 5 remains open until its own acceptance contract is satisfied. Overall Phase A–E readiness must not be claimed while Part 5 upstream residuals are silent or unowned.


## 8. Close-out residual ownership — issue #357

**Status:** Stage 6 remains open. The owner/date below tracks outstanding work; it does not represent completed acceptance.

| Residual | Owner | Target date | Plan / acceptance | Tracking |
|---|---|---|---|---|
| Return-state implementation and automated relationship journeys (§3) | @mkuhtze-code | 2026-11-08 | Extend existing hooks, cover all required routes, assert exact originating context and stable canonical IDs/no duplicates | [Close-out #357](https://github.com/mkuhtze-code/task-manager/issues/357) |
| Mobile visual/accessibility acceptance (§4) | @mkuhtze-code | 2026-11-08 | Record 320–360px, dark mode, enlarged text, keyboard/focus, reduced-motion and real relationship round-trip evidence | [Close-out #357](https://github.com/mkuhtze-code/task-manager/issues/357) |
| Stage 6 exit record and source/CI checks | @mkuhtze-code | 2026-11-08 | Update this document and the canonical grammar doc only after evidence is linked; run guard, focused suites, typecheck and production build | [Close-out #357](https://github.com/mkuhtze-code/task-manager/issues/357) |

Target date: 2026-11-08. If work is blocked or split, create linked issues with named owners, exact dates, and explicit acceptance criteria. Stage 7 remains on hold until the close-out issue is resolved or all remaining work is separately dated and tracked.
