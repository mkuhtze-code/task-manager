# Dokkit ability scorecard and improvement plan

Study only, December 2026. No app code was changed.

Main checked at `db16ad2a`. This is a source, test and document review. I did not run Vitest, Playwright or the Android app. I did not use a live owner account, a real phone, Stripe, Google or the production database. Scores say how well the repo supports each ability and how well the tests and audits cover it. A browser viewport test is not a real phone test.

The December audit (`docs/audits/DOKKIT_INTEGRATION_AUDIT_DEC_2026.md`) was written at `e019c03b`. I also checked the commits after it. One audit finding is now closed: the live migration ledger was repaired and a drift guard was added (`docs/operations/MIGRATION_LEDGER_REPAIR.md`, `scripts/check-migration-drift.mjs`). The other findings below were checked against current code.

## 1. Abilities and scores

| Ability | Score | Plain grade | Evidence looked at |
|---|---:|---|---|
| Capture of tasks and meetings (typed, voice, email, shared records) | **6/10** | Good on the web sheet; uneven on email attachments, shared records, meeting voice and native Android. | `components/CaptureSheet.tsx`, `components/MeetingCaptureDock.tsx`, `lib/capture/serverCapture.ts`, `lib/integrations/inboundEmailAttachments.ts`, `app/api/inbound/email/route.ts`, `android/app/src/main/java/com/dokkit/app/data/remote/NativeTodayRepository.kt`, `public/manifest.json`, `tests/integration/captureUnderstanding.e2e.test.ts`, `docs/audits/DOKKIT_INTEGRATION_AUDIT_DEC_2026.md`, `docs/SMARTEST_SYSTEM.md` |
| Understanding of captured text | **6/10** | Strong on clear NZ day dumps and corrections; weaker on unseen wording and document content. | `lib/capture/interpret.ts`, `lib/capture/actCapture.ts`, `lib/capture/resolve.ts`, `lib/capture/nzDateTime.ts`, `lib/capture/learnedTimePhrases.ts`, `lib/capture/serverCapture.ts`, `lib/capture/__tests__/captureScorecard.test.ts`, `docs/architecture/EVALUATION_SCORECARD.md` |
| Day view and day ring | **8/10** | Strong, connected model of the rest of the workday; a few phone and move-safety gaps. | `lib/today/dayDial.ts`, `components/today/DayDial.tsx`, `components/today/TodayPage.tsx`, `lib/today/__tests__/dayDial.test.ts`, `components/today/__tests__/dayDial.test.tsx`, `tests/visual/intelligence-connection.spec.ts`, `tests/visual/landscape.spec.ts` |
| What-next guidance | **6/10** | Good on Today; Today, the day read and MCP can still pick different tasks. | `lib/nextTaskRules.ts`, `lib/intelligence/dayIntelligence.ts`, `components/today/TodayPage.tsx`, `components/today/TodayPeriodBoard.tsx`, `app/api/claude/v1/day/route.ts`, `lib/intelligence/waitingOnServer.ts`, `components/today/__tests__/nextTaskOrder.test.tsx`, `tests/visual/intelligence-connection.spec.ts` |
| Reschedule with preview and undo | **4/10** | Strong engine behind MCP; the owner's phone moves work with no preview and no undo. | `lib/intelligence/dayIntelligence.ts`, `lib/operations/mcpExpansion.ts`, `app/api/mcp/route.ts`, `components/today/TodayPage.tsx`, `components/TodayPeriodBoard.tsx`, `app/calendar/page.tsx`, `lib/intelligence/__tests__/dayIntelligence.test.ts`, `components/transitions/__tests__/nextWorkPreview.test.tsx` |
| Dependencies and blocked tasks | **5/10** | Capture and waits block work; an MCP-set dependency can still show and plan as ready. | `lib/capture/dependencyLink.ts`, `lib/capture/commit.ts`, `lib/taskTypes.ts`, `lib/operations/mcpExpansion.ts` (`setTaskDependency`), `lib/today/dayDial.ts`, `components/today/TodayPeriodBoard.tsx`, `app/api/claude/v1/day/route.ts`, `tests/visual/intelligence-connection.spec.ts` |
| Projects and jobs | **7/10** | Good daily workspace; job date changes hide linked work and completion has two truths. | `lib/jobs/portfolioReadModel.ts`, `lib/jobs/loadJobWorkspace.ts`, `app/jobs/page.tsx`, `app/jobs/[jobId]/page.tsx`, `components/JobFilesPanel.tsx`, `app/api/transitions/job-date-preview/route.ts`, `lib/jobUtils.ts`, `lib/operations/mcpExpansion.ts`, `lib/jobs/__tests__/*` |
| Travel | **7/10** | Strong trip planning and route evidence; two sequence engines and no vault file upload. | `lib/travel/travelContext.ts`, `lib/travel/travelDaySequence.ts`, `lib/travel/travelOffline.ts`, `lib/routing/routeEvidence.ts`, `components/TravelVaultSheet.tsx`, `lib/transitions/workspaceDayTransitions.ts`, `docs/TRAVEL_ACCEPTANCE.md`, `docs/TRAVEL_VAULT.md`, `lib/travel/__tests__/*` |
| Google Calendar sync | **6/10** | Solid read-only mirror and recovery; no scheduled sync, one stale sync route, live OAuth not verified. | `lib/calendar/syncCore.ts`, `lib/calendar/providers.ts`, `lib/calendar/google/*`, `lib/calendar/recovery.ts`, `app/api/calendar/sync-now/route.ts`, `app/api/calendar/sync/route.ts`, `app/api/calendar/connections/route.ts`, `vercel.json`, `tests/visual/calendar-sync.spec.ts` |
| Google Drive | **6/10** | Folder link and folder creation work; it is not file sync or upload, and live Picker is not verified. | `components/jobs/JobDrivePanel.tsx`, `components/jobs/JobsDriveRegister.tsx`, `app/api/jobs/[jobId]/drive-link/route.ts`, `app/api/jobs/[jobId]/drive-provision/route.ts`, `lib/googleDrive/connectionState.ts`, `docs/google-drive-jobs.md`, `app/api/drive/__tests__/browse.test.ts`, `app/api/jobs/[jobId]/drive-provision/__tests__/route.test.ts` |
| MCP for AI agents | **7/10** | Broad scoped tools with good guards; `dokkit_read_day` hides promised data and there is no rate limit. | `app/api/mcp/route.ts`, `lib/operations/mcpExpansion.ts`, `lib/claudeAuth.ts`, `app/api/mcp/__tests__/route.test.ts`, `app/api/mcp/__tests__/expansion.test.ts`, `app/api/claude/v1/proposals/[proposalId]/commit/route.ts` |
| Admin console | **8/10** | Strong server-side roles, rate limits and audit; overview has stale hard-coded statuses and its test command is outside the main gate. | `lib/admin/permissions.ts`, `lib/admin/requireAdmin.ts`, `lib/admin/guards.ts`, `lib/admin/consoleData.ts`, `app/api/admin/overview/route.ts`, `app/api/admin/business/route.ts`, `app/admin/layout.tsx`, `tests/visual/admin-console.spec.ts`, `docs/ui-audit.md` |
| Billing | **5/10** | Careful Stripe plumbing; plan gates are open by default and the money routes lack direct tests. | `lib/billing/entitlements.ts`, `lib/billing/planGates.ts`, `lib/billing/serverEntitlements.ts`, `app/api/billing/checkout/route.ts`, `app/api/billing/portal/route.ts`, `app/api/billing/webhook/route.ts`, `app/account/billing/page.tsx`, `lib/billing/__tests__/*` |
| Phone portrait | **8/10** | Strong phone layout and safe areas; the 25 known faults are fixed; never verified on a real phone. | `lib/surfaceMode.ts`, `hooks/useTodayPhoneLayout.ts`, `app/layout.tsx`, `app/shell.css`, `app/surfaces.css`, `components/task-detail.css`, `docs/PEAK_FAULT_LIST.md`, `docs/ui-audit.md`, `docs/MOBILE_REDESIGN_CURRENT_STATE_AUDIT.md`, `tests/visual/*` |
| Phone landscape | **7/10** | Good two-pane Today, Calendar and Meetings; rotation is unlocked; real keyboard, notch and installed PWA are untested. | `public/manifest.json`, `hooks/usePhoneLandscape.ts`, `hooks/__tests__/usePhoneLandscape.test.tsx`, `app/surfaces.css`, `tests/visual/landscape.spec.ts`, `tests/visual/calendar-connections-incoming.spec.ts`, `docs/studies/MOBILE_LANDSCAPE_AND_WIDGETS.md` |
| Offline and PWA | **6/10** | Real installable PWA and queued writes; offline reading is thin and conflicts are last-write-wins. | `public/manifest.json`, `public/sw.js`, `lib/offline/queue.ts`, `lib/offline/syncWorker.ts`, `lib/offline/entityCache.ts`, `lib/offline/taskBridge.ts`, `lib/travel/travelOffline.ts`, `tests/visual/persistence.spec.ts`, `docs/OFFLINE_ARCHITECTURE.md`, `docs/PEAK_SPEED.md` |
| Speed | **6/10** | Measured phone gains in December; cold 4G open is still about 3.5s and the numbers are now old. | `docs/PEAK_SPEED.md`, `components/today/TodayPage.tsx`, `lib/navigation/prefetchRoutes.ts`, `app/layout.tsx`, `next.config.mjs`, `tests/visual/` |
| Data safety and backups | **4/10** | Careful deletion, export and a repaired migration ledger; no proven offsite backup or restore drill. | `docs/operations/MIGRATION_LEDGER_REPAIR.md`, `scripts/repair-migration-ledger.mjs`, `scripts/check-migration-drift.mjs`, `docs/compliance/backup-recovery.md`, `docs/compliance/launch-checklist.md`, `app/api/account/delete-account/route.ts`, `app/account/page.tsx`, `app/api/admin/users/[userId]/export/route.ts` |
| Waiting-on and follow-up timing (extra) | **8/10** | Strong shared wait model with evidence-gated learning and owner overrides; the Waiting page still does not show the ask suggestion. | `lib/intelligence/waitingOn.ts`, `lib/intelligence/waitingOnServer.ts`, `components/today/TodayLiveShell.tsx`, `app/waiting/page.tsx`, `app/api/waits/route.ts`, `docs/audits/DOKKIT_INTEGRATION_AUDIT_DEC_2026.md` |

### Why some scores are held back

- **Capture and understanding:** typed and speech web capture share `interpretCapture`, keep a raw draft when parsing fails, and review before commit. But native Android inserts the whole text as one 15-minute task due today and has no durable queue. Email attachments in PDF, image, Word and Excel are stored but not read (`extractText` returns `unsupported`). An email with no proposal is marked `informational` and gets no review card. There is no share target for shared records. Learned time phrases are local to one browser. On the held-out 33-record set, act recall was 12/18 and false task on boundary was 2/5. That set is small, so treat it as a warning, not an accuracy claim.
- **What-next:** Today loads `next_task_rules` and handles wait-blocked tasks. The day-read route builds `whatNext` without the saved order rules and without the blocked task IDs from waits. `dokkit_read_day` also returns a compact object without `whatNext`, `waitingOn` or `universalContext`, even though its description promises them.
- **Reschedule:** the preview engine and MCP preview guards are real. On Today, "Put in gap" and "Carry to another day" write immediately with no Undo. Calendar meeting moves have Undo. There is no owner-facing task preview before save.
- **Dependencies:** capture writes `depends_on_task_id` and `time_role: 'conditional'`. MCP `setTaskDependency` writes the link but not `time_role`. Display and planning checks require the conditional role, so a normal task linked through MCP can still rank, count and show as NEXT. There is no task UI to add or clear a dependency.
- **Jobs, travel, calendar, Drive:** job date preview still does not list or move linked tasks, meetings or stops. Travel and Today use two sequence engines. Calendar sync is read-only by design and has no scheduled cron in `vercel.json`. The legacy `/api/calendar/sync-now` lists Microsoft only. Drive can link and create folders, not upload or sync files.
- **MCP and billing:** `dokkit_read_day` still omits the promised fields. `app/api/mcp/route.ts` has no `checkRateLimit` call. `confirmed:true` is asserted by the agent. Plan gates return open when `NEXT_PUBLIC_PLAN_GATES_OPEN` is unset, so Pro surfaces are free by default. Billing route tests for checkout, portal and webhook were not found.
- **Phone, offline, speed:** rotation is unlocked and landscape has two-pane Today, Calendar and Meetings. These are Chromium viewport tests with fixtures. They do not prove real touch, keyboard, notch, speech or installed-PWA behaviour. Only `/app` and its assets are pre-cached. Jobs, meetings and calendar have no offline read cache. Queue replay is last-write-wins. The 3.49s cold 4G number is from 15 December, before many later changes.
- **Data safety:** the migration ledger is clean as of 19 December and the drift guard exists. But Supabase reports no downloadable backups and PITR is disabled for the project. The repo has manual dump commands, no scheduled offsite backup and no recorded restore drill. The user JSON export covers tasks, subtasks, meetings and settings, not jobs, travel, waits, calendar or media.

## 2. The five worst attributes, in daily-use order

### 1. Reschedule with preview and undo — 4/10

**What is wrong:** Moving work on the phone saves straight away. "Put in gap" changes the time in one tap. "Carry to another day" changes the date in one tap. Neither shows the effect and neither offers Undo.

**Why:** `pullTaskIntoGap` in `components/today/TodayPage.tsx` calls `updateTask` directly. `onCarry` writes `surface_date` directly. The preview engine (`suggestReschedule`) and Undo pattern (`moveMeeting` / `undoMove` in `app/calendar/page.tsx`) exist, but they are not wired into these Today actions.

**What it costs him:** A wrong tap moves a task, clears its fixed time or hides it on another day. He has to remember the old value and edit it back. Fixed-time risk is guarded in MCP only, not in the owner's main app.

### 2. Dependencies and blocked tasks — 5/10

**What is wrong:** A task can depend on another task through MCP and still look ready on Today and in what-next.

**Why:** `setTaskDependency` in `lib/operations/mcpExpansion.ts` stores `depends_on_task_id` but leaves `time_role` unchanged. `isWaitingForTrigger` and the planner checks treat only `time_role === 'conditional'` as waiting. The day route also does not pass blocked IDs into `buildWhatNext`. The owner has no control on a task to set or clear a dependency.

**What it costs him:** He can start or plan work that is waiting on someone else. An agent's answer and Today's list can disagree about what is blocked. The trust rule "if it shows as next, it is ready" is broken.

### 3. What-next guidance — 6/10

**What is wrong:** Today gives one next task. MCP and the day-read route can give another.

**Why:** `components/today/TodayPage.tsx` loads saved `next_task_rules`; `app/api/claude/v1/day/route.ts` calls `buildWhatNext` without them and without wait-blocked task IDs. `lib/intelligence/waitingOnServer.ts` builds its own "next on Today" without owner rules. `dokkit_read_day` hides `whatNext`, `waitingOn` and `universalContext` in its compact response.

**What it costs him:** He asks an agent what to do next and gets a different task from the one his phone marks NEXT. Saved order rules and waits are ignored on that path, so he has to check twice.

### 4. Capture away from the web sheet — 6/10

**What is wrong:** The web sheet is the good path. Native Android, shared records, email attachments and meeting voice notes do not reach it properly.

**Why:** `NativeTodayRepository.captureTask` inserts raw text as one 15-minute task due today and has no durable queue. Email `extractText` handles text, CSV and HTML only; PDF and image content is stored but ignored. `app/api/inbound/email/route.ts` does not pass attachment text to staging, and an email with no proposal creates no review card. `public/manifest.json` has no `share_target`, and Android has no share intent. Meeting voice notes stay audio; transcription is only an export hook.

**What it costs him:** A 7am ute dump on Android becomes one vague task with no split, job link or date parse, and a signal drop can lose it. Quotes or instructions sent as PDFs and images are not turned into work. Shared files and meeting voice notes have to be re-typed. This is worst if his phone or crew phones run the native APK; the repo cannot confirm which client is installed.

### 5. Data safety and backups — 4/10

**What is wrong:** There is no proven backup he can restore from. The migration ledger is now repaired, but the data itself is not protected by a tested offsite copy.

**Why:** `docs/operations/MIGRATION_LEDGER_REPAIR.md` says Supabase reports no downloadable backups and PITR is disabled for this project. `docs/compliance/backup-recovery.md` has manual steps and a drill plan but no recorded result. There is no scheduled dump workflow in the repo. The user export in `app/account/page.tsx` omits jobs, travel, waits, calendar data and media.

**What it costs him:** If production data is lost or damaged, his tasks, jobs, meetings, travel and history may not come back to the last day. This is not daily friction, but it is the largest single loss risk. Offline and PWA (6/10) is next in line.

## 3. Plan for the five worst

Order: daily trust and move safety first, then capture, then backup proof. The owner can take the backup dump in parallel before any schema change.

### Step 1 — Add one-tap Undo to immediate task moves on Today

- **Goal:** "Put in gap", "Carry to another day" and period moves can be taken back in one tap.
- **Change:** In `components/today/TodayPage.tsx` and `components/today/TodayPeriodBoard.tsx`, store the task's previous `surface_date`, `intended_time`, `time_role`, `status`, `started_at` and `due_today` before the write. Reuse the `MoveNotice` Undo pattern from `app/calendar/page.tsx`. On Undo, restore the old fields with the same optimistic update and rollback path. Apply first to `pullTaskIntoGap`, then carry and period moves.
- **Size:** Small.
- **Proof:** Component test for Undo restoring the exact old fields and showing a failure if the restore fails. Playwright test: move a task into a gap, Undo, and check Today and the ring return. Phone check: one gap move then Undo.
- **Closes:** The fixed-time move safety gap in the December audit section 5.2 for the owner app and supports Programme 4 (end-to-end verification). No migration.

### Step 2 — Preview task moves before save, using the existing engine

- **Goal:** Before a task moves, the owner sees the new day and time, clashes, deadline warning and next-work effect.
- **Change:** Expose read-only `suggestReschedule` and the next-work preview through a small app route or server action. Use it from the task sheet for "Carry", "Edit task details" and ring gap moves. Reuse `TransitionImpactReviewDialog` for before/after next work. Keep the save as a separate confirmed click.
- **Size:** Medium.
- **Proof:** Tests for preview with no write, clash names, deadline warning and confirm-save. Playwright preview-then-save flow. Phone check that the sheet fits and the keyboard does not cover Confirm.
- **Closes:** The preview part of the reschedule gap, December audit Programme 3 (operational consistency) and Programme 4. No migration.

### Step 3 — One blocked rule everywhere

- **Goal:** A task with an unfinished blocker is always treated as blocked, however the dependency was set.
- **Change:** Add one pure helper such as `isBlockedTask(task, tasks, openWaitTaskIds)` in `lib/taskTypes.ts` or `lib/today/blocked.ts`. A task is blocked if `depends_on_task_id` points to an unfinished task, has an open wait, or is conditional without its trigger ready. Use it in `components/today/TodayPage.tsx`, `TodayPeriodBoard.tsx`, `lib/today/dayObject.ts`, `lib/today/dayCapacity.ts`, `app/api/claude/v1/day/route.ts` and `buildWhatNext`. Do not require `time_role` for a direct task-to-task link. Make `setTaskDependency` set or clear `time_role` consistently, or stop relying on it.
- **Size:** Small to medium.
- **Proof:** Unit tests for a normal task with a blocker (not NEXT, not counted, shown as waiting with the blocker name). Route test for `whatNext` with blocked IDs. Extend `tests/visual/intelligence-connection.spec.ts` to set the link through the MCP path and check Today, the ring and the day read. Phone check: row says "Waiting for …" and is not NEXT.
- **Closes:** December audit Trace A blocked part and Programme 3. No migration.

### Step 4 — Make what-next one answer on Today, the day read and MCP

- **Goal:** Today, MCP `dokkit_what_next` and wait "next on Today" pick the same task from the same rules and blockers.
- **Change:** Load `next_task_rules` once in `lib/context/workspaceContext.ts` or in the day route. Pass rules and `blockedTaskIds` to `buildWhatNext` in `app/api/claude/v1/day/route.ts` and `lib/intelligence/waitingOnServer.ts`. In `app/api/mcp/route.ts`, make `dokkit_read_day` return `whatNext`, `waitingOn` and bounded `universalContext` as described, or change the description to match the compact object.
- **Size:** Small.
- **Proof:** Route test where a saved order rule changes the day-read pick exactly as Today. Test where an open wait removes the same task on both. Playwright/route comparison of Today's NEXT id and the day-read `whatNext` task id under one saved rule. Phone/agent check: same first task on both.
- **Closes:** December audit Trace A order part, F-09 and Programme 3. No migration.

### Step 5 — Show emails that produce no proposal

- **Goal:** Every accepted email is visible in review or an information queue, even when no task can be suggested.
- **Change:** In `app/api/inbound/email/route.ts` and `lib/integrations/emailCapture.ts`, create a visible review or Inbox entry for a no-proposal email instead of only `status: 'informational'`. Keep it unselected and read-only until the owner acts.
- **Size:** Small.
- **Proof:** Extend `app/api/inbound/email/__tests__/route.test.ts` and Inbox UI tests. Phone check: forward an email that says only "Inspection is complete" and see it in Inbox or review.
- **Closes:** December audit finding 10, F-06 and Programme 4. No migration.

### Step 6 — Read text from email PDF and image attachments

- **Goal:** A PDF or image quote or instruction produces reviewable proposals from its content.
- **Change:** In `lib/integrations/inboundEmailAttachments.ts`, add bounded PDF text extraction and OCR for images, or call a small extraction service. Keep `unsupported` explicit when extraction fails. In `app/api/inbound/email/route.ts`, combine the body with extracted attachment text before `stageInboundEmail`.
- **Size:** Medium. OCR may need an owner-supplied key.
- **Proof:** Extraction and route tests for PDF and image success, unsupported failure and size limit. Phone check: forward a PDF quote and see one review card with the quote wording.
- **Closes:** F-05, December audit finding 10 and Programme 4. No migration.

### Step 7 — Put native Android capture on the shared path with a durable queue

- **Goal:** A typed or spoken capture on Android is saved on the device first, then reviewed and committed through the same rules as the web.
- **Change:** In `android/app/src/main/java/com/dokkit/app/ui/today/TodayScreen.kt` and `data/remote/NativeTodayRepository.kt`, save raw capture locally before any network call. Send it to a server proposal endpoint that uses `interpretServerCapture` and `resolveCaptureProposals`. Show review cards. Replay with the same request ID. Remove the direct raw insert path.
- **Size:** Large.
- **Proof:** Android unit tests for queue, kill-and-reopen and retry idempotency. Server integration test showing the same proposals as web. Phone check: capture in airplane mode, kill the app, reconnect and see exactly one reviewed task.
- **Closes:** `docs/SMARTEST_SYSTEM.md` Move 1 and the Android half of capture parity. No migration.

### Step 8 — Take and verify one full logical dump now

- **Goal:** A current, checksummed copy of the database exists outside the repo before any further production change.
- **Change:** Use the session pooler connection string and the `supabase db dump` commands in `docs/operations/MIGRATION_LEDGER_REPAIR.md`. Save roles, schema and data outside Git. Record UTC time, size and checksums.
- **Size:** Small. Owner-assisted.
- **Proof:** Dump files exist, checksums verify, and row counts are recorded. Do not put the connection string in the repo.
- **Closes:** The backup prerequisite in `docs/operations/MIGRATION_LEDGER_REPAIR.md` and the unchecked backup item in `docs/compliance/launch-checklist.md`.

### Step 9 — Schedule recurring offsite backups and make failures loud

- **Goal:** A daily backup runs without the owner remembering and reports a failure.
- **Change:** Add a small script or workflow that runs the logical dump on a schedule to private storage. Store timestamp, checksum and size. Use a secret for the database URL. Alert on failure.
- **Size:** Medium.
- **Proof:** One successful scheduled run and one failure-path test. No secret in the repo.
- **Closes:** December audit Programme 1 (production health) and the backup target in `docs/compliance/backup-recovery.md`.

### Step 10 — Run and record a restore drill

- **Goal:** Prove the backup can bring Dokkit back, not just that a file exists.
- **Change:** Restore a dump into a fresh Supabase project or local Postgres. Check login-equivalent data, one task, one job, one meeting, storage policy and an app query. Write the result, RPO/RTO and gaps into `docs/compliance/backup-recovery.md`.
- **Size:** Medium. Owner-assisted.
- **Proof:** A dated drill result with row and record checks. No claim of recovery until this passes.
- **Closes:** The restore drill in `docs/compliance/backup-recovery.md` and the audit's production verification gap.

### Step 11 — Extend the user export and state what is excluded

- **Goal:** The owner's own download includes the records he uses, or clearly says what it leaves out.
- **Change:** In `app/account/page.tsx`, add jobs, travel, waits, calendar summaries and a media manifest, or print the exact exclusions on the page. This does not replace backups.
- **Size:** Small to medium.
- **Proof:** Export test or a checked downloaded bundle. Phone check: download and open the bundle.
- **Closes:** The incomplete user export noted in this scorecard. No migration.

## 4. What I would not touch yet

Do not add another planner or what-next engine. Reuse `buildNextWorkProjection`, `buildWhatNext` and `suggestReschedule`. Do not add multi-blocker dependencies, new AI enrichment, a new billing product, new admin features or native home screen widgets yet. Do not rebuild the day ring. Do not loosen review, confirmation or MCP gates to raise capture. Do not run `supabase db push` until the drift guard is clean in the live environment.

## 5. What needs the owner

- **A live phone check:** say which client is on the phone and crew phones (installed PWA, browser tab, or native APK). Check portrait, landscape, soft keyboard, notch, offline and the gap move with Undo. Browser viewport tests do not prove these.
- **A Google reconnect:** Calendar with read-only scopes, and Drive with `drive.file` plus Picker root selection. Then run one live event edit and one folder create check.
- **Database access and plan details:** Supabase connection string for the dump, and the project plan/PITR state for `docs/compliance/backup-recovery.md`. Restore drill needs a scratch project or local database.
- **Billing decision and keys:** decide whether `NEXT_PUBLIC_PLAN_GATES_OPEN` should stay open or be set false. A live Stripe test needs the owner's keys and webhook secret.
- **Optional keys:** an OCR/document extraction key if Step 6 uses a service, `DOKKIT_STT_API_KEY` if meeting voice or capture transcription needs cloud speech, and a scoped MCP token for a live `dokkit_read_day` / preview / write check.

## 6. Source checks not done

No Vitest, Playwright, Next build or Android Gradle run was made in this study. `node_modules` is not installed in this checkout. The scores above come from current source, test files, existing audit results and study documents. Run the named tests when each step is built; do not count this report as a test pass.
