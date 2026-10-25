# Dokkit Stage 5 — Reliable capture

**Status:** In progress; implementation close-out slice, not exit-complete.
**Tracking:** [Issue #357](https://github.com/mkuhtze-code/task-manager/issues/357)
**Authority:** `docs/architecture/NON_NEGOTIABLES.md`, this document, `docs/experience/STAGE4_LIVE_DAY_MODEL.md`, strict Stages 2–6 close-out prompt.

## Shipped in this PR

- `timeRole` classification is wired through single capture and multi-item review into the existing Today task-create path.
- Temporal role is persisted on the task as `time_role`, including the local durable/offline task object and the remote insert path. The additive migration is `20261025153000_capture_time_role.sql`.
- Multi-item review displays the role for each proposal; select/edit/commit and per-item failed-item retry remain in place. The batch create path keeps Capture mounted across individual inserts, refreshes the authoritative day model after each accepted task, and persists a stable task ID per proposal for retry safety.
- Follow-up implementation adds explicit `due_date` storage separate from `surface_date` (hide-until), stated-duration extraction into `estimate_mins`, conservative place candidates in multi-item review, and full-job-name matching before a batch proposal may inherit a job link.
- Successful single-item and fully successful selected-batch commits dismiss Capture through the existing `onClose` / `SheetDismiss` path. Partial failures keep the review open and retryable.
- The deterministic multi-clause verb inventory now includes common independent actions such as draft, write, prepare, print, buy, purchase, and measure so those clauses can be classified and reviewed rather than collapsed into a single action.
- Booking phrases such as “Book a table for 7pm Friday at Sky City” classify as `act`; the booked event's date/time is not copied into the task's scheduling fields by the capture path.
- Capture can offer “Save as a place?” for a user-entered place. The user must explicitly choose **Save place**; **Not now** dismisses without a library write. Name is required; keywords and note are optional. No coordinates are created.
- Saved places load into capture and can be suggested by exact deterministic name/keyword matching only when the match is unambiguous; the person must select “Use saved place” to apply it. Existing Settings panel supports listing, rename, and delete.
- Added focused regression coverage for booking-as-act, role display, confirm-only place writes, and dismiss-without-write.

## Acceptance checklist

- [x] `timeRole` visible in multi-item review.
- [x] `timeRole` passed through CaptureSheet → Today create path and represented in the task model/persistence payload.
- [x] Booking-for-event time is not assigned as the booking task's date/time.
- [x] Save as a place is explicit-confirm-only; Not now does not write.
- [x] Saved place matching is deterministic and ambiguous matches do not silently select a place.
- [x] Applied temporal phrases are stripped from single-item and reviewed-batch titles when their date is successfully mapped to scheduling fields; unresolved temporal wording is preserved.
- [x] Existing reviewed batch retains per-item created/failed states and retries only selected pending/failed items in the current review.
- [ ] Full batch failure/retry acceptance on device, including reload-boundary retry and no duplicate task rows.
- [ ] Follow-up device acceptance: successful capture dismisses without reload; deadlines remain visible with `due_date`; estimate and applied temporal titles are cleaned; place offer is confirm-only; weak job match is denied; D/E/F produce 3/3/4 tasks. Fixture F title cleanup is covered by a deterministic regression test but still requires live-device re-run.
- [ ] Verify accepted create refreshes Today via the existing `refreshDayModel` / authoritative task-array path on the integration head and device.
- [ ] Verify direct and durable-queue draft clearing/pending/failed states end to end.
- [ ] `npm run test:capture-ui`, `npm run typecheck`, `node scripts/check-non-negotiables.mjs`, and production build green on this PR head; attach this PR's workflow evidence.
- [ ] Apply/verify the new Supabase migration in the target project.
- [ ] Device acceptance record for capture, queue pending/failed/retry, and capacity refresh.

## Safety contract

- Interpretation is not permission. Task creation requires the explicit Dock or reviewed batch commit; Saved Places writes require **Save place**.
- Multi-item proposals are reviewed before any batch task write.
- A locally queued task is pending until remote persistence is confirmed; a failed write is not described as saved.
- Failed proposals remain visible and retryable; already-created proposals are not blindly resubmitted within the current review.
- No first-person agent voice, guilt copy, scores, autonomous calendar mutation, or invented coordinates.
- Stage 4's existing `refreshDayModel` / `deriveTodayCapacity` remains the only capacity path; this PR does not introduce parallel capacity math.

## Residuals — owner/date/acceptance

| Residual | Owner | Target date | Acceptance / evidence | Tracking |
|---|---|---|---|---|
| 5.1, 5.9 focused tests, typecheck, non-negotiables guard, production build | @mkuhtze-code | 2026-11-08 | Attach green run links for this PR head | [#357](https://github.com/mkuhtze-code/task-manager/issues/357) |
| Batch failure/retry device acceptance | @mkuhtze-code | 2026-11-08 | Force one persistence failure after one accepted row; reload; retry only the failed row; prove no duplicate; verify Today capacity changes | [#357](https://github.com/mkuhtze-code/task-manager/issues/357) |
| Stage 5 follow-up: dismiss, due dates, estimates, applied temporal title cleanup, place offer, job confidence, D/E/F | @mkuhtze-code | 2026-11-08 | Green CI, verify due_date migration, then record live D/E/F results; F title must omit “tomorrow” while preserving its due date and 4-task count; verify successful/partial-failure dismiss behavior | [#357](https://github.com/mkuhtze-code/task-manager/issues/357) |
| Single-item draft honesty and durable queue states | @mkuhtze-code | 2026-11-08 | Verify direct success, queued pending, failed remote retry and that draft clears only after accepted persistence | [#357](https://github.com/mkuhtze-code/task-manager/issues/357) |
| Supabase migration apply/verify | @mkuhtze-code | 2026-11-08 | Apply `20261025153000_capture_time_role.sql` and verify `tasks.time_role` plus saved_places RLS/table in the target project | [#357](https://github.com/mkuhtze-code/task-manager/issues/357) |
| Device capture / pending-failed-retry / capacity acceptance | @mkuhtze-code | 2026-11-08 | Record named device or high-fidelity lab, viewport, account/project migration state, steps, and outcome | [#357](https://github.com/mkuhtze-code/task-manager/issues/357) |

**Exit rule:** Stage 5 is not exit-complete until every acceptance item is checked with evidence or each remaining item is explicitly accepted as a dated residual under the strict close-out runbook. This PR does not claim device acceptance, and it does not close Stages 2, 3, 4, or 6.

## Scope exclusions

No Stage 2 device screenshots, Stage 6 return-state journeys, Stage 7 CSS/visual quietness, corpus work, native Android redesign, or new capacity pipeline.
