# Dokkit speed study and Phase A log

Study and delivery record, December 2026. Plan only in the first turn; Phase A changes are recorded below as they land.

## Goal

Cut the owner's daily use cost on the installed Android APK, the installed PWA, and desktop web. Targets: **2 seconds cold and 0.4 seconds warm on his phone**, and anything faster is better.

## Live numbers — real run, 28 December 2026

Public `https://www.dokkit.space/app` in a fresh cloud browser. Signed out, desktop size, no network or CPU slowdown. This is the sign-in screen, not Today with owner data.

| Measure | Result |
|---|---:|
| Server first byte | 133 ms |
| Load event | 418 ms |
| First contentful paint | 816 ms |
| First request for `/app` | 62 ms, Vercel cache HIT |
| HTML document | 26,456 bytes |
| Requests | 41 |
| JavaScript | 25 files: 463 KB compressed, 1.48 MB unpacked |
| CSS | 10 files: 129 KB compressed, 690 KB unpacked |
| Total transfer | About 595 KB compressed, 2.17 MB unpacked |
| Font faces | 25, loaded from Google Fonts |

The live `/admin` address returns 404. `/app/admin` is the working address.

## Old numbers — real run, 15 December 2026

`docs/PEAK_SPEED.md`: production build, fixture data, 390 x 844 phone profile, 4G profile (1.6 Mbps down, 150 ms round-trip delay), stubbed Supabase REST/auth.

| Measure | Result |
|---|---:|
| Today cold open to task content | 3,487 ms |
| Today warm open | 421 ms |
| Today first-load JavaScript | 311 KB compressed |
| Jobs tap to content | 297 ms |
| Mark done, row updates | 25 ms |
| Big day, 37 open tasks: scroll p95 frame | 17 ms |

These are old fixture numbers, not today's live app with the owner's data.

## Not measured yet

- Cold and warm open on the real Android APK and PWA.
- First usable Today with the owner's account.
- Time to render Jobs, Meetings, Travel, Calendar, and Teams with real data.
- Real task capture save time.
- Real Supabase query times and query plans.
- The owner's failed-day symptom and error reference.

Owner answers: the phone uses the installed Android APK and the `dokkit.space` PWA. The working admin address is `/app/admin`. The failed-day symptom and real phone run are still open and do not block Phase A.

## Code reading before Phase A

| Path | Cost found |
|---|---|
| App startup | Root layout loads many providers, splash, banners, navigation, command layer, walkthrough, and calendar sync on every page. Fonts come from Google: three families and 25 faces. |
| Today | `loadEverything` makes up to 15 Supabase reads: 12 together, then subtasks, then future travel activities. Separate calls load waits, day transitions, surface events, entitlements, and pattern actions. |
| Today idle work | The whole page rerendered every 5 seconds. Other timers ran every 5, 12, 30, and 60 seconds, including while hidden. |
| Jobs | Seven parallel queries wait for the whole set. `select('*')` reads all jobs and all linked tasks. |
| Meetings | Four sequential waves: meetings, jobs, calendar events, then open actions. Loads all meeting history and a year of calendar events. |
| Travel | Four sequential waves: trips, trip days, activities, then linked meetings and events. |
| Calendar | Six parallel reads, then a separate participants read. |
| Teams | Server loads teams, then each team one by one. Member names use one auth lookup per person. |
| Waits API | Base workspace in two waves, then evidence reads in sequence, one auth lookup per person, and possible closure writes. |
| Capture | After review, save waits for the Supabase insert and returned row before the task appears. Multiple items save one by one. |
| Load recovery | Service worker caches scripts, styles, and fonts first. No recovery for a missing old script. Auth had no timeout, so a stalled read could hold the splash. |

Core indexes appear present for tasks, meetings, calendar events, and subtasks. No index migration is proposed without real query plans and `pg_stat_statements`.

## Plan and why, in owner order

1. **Recovery and idle work.** Recover once from a missing code file; time out a stalled auth read; stop clock and polling timers while hidden; stop the 5-second full Today rerender. Freshness comes from a catch-up tick on visible/focus and the existing action and sync events.
2. **Startup bytes.** Cut the 41 startup requests, 25 scripts, 10 stylesheets, and 25 font faces. Use fewer families and faces, local or system fonts, and defer what the first screen does not need. Add a compressed JavaScript and CSS budget for the app route and fail the build over it.
3. **Data fan-out.** Cut Today's 15 reads and the four sequential waves in Meetings and Travel. Batch Teams and Waits server calls. Add request-count checks to CI.
4. **Capture local first.** Save and show the task at once, then sync behind it. Keep the review, stable task IDs, and duplicate protection.
5. **Indexes only after proof.** Use real query plans first. If one index is needed, return the migration SQL for the owner to run.

Rules: no behavior change, no weaker auth, permission, or row-level security check, no billing change, no deploy. Each phase is its own PR, merged on green. The owner deploys the app by hand.

## Phase A log

### Phase A1 — Recovery and idle work

Status: merged in PR #911 on green checks (quality, Team RLS, Apply migrations, visual).

Changes:

| Area | Before | After |
|---|---|---|
| Today full-page clock rerender | Every 5 seconds | Every 60 seconds while visible, plus catch-up on visible/focus |
| Hidden-page timers | Active-task, offline status, Incoming (two places), sidebar, widget bridge, FCM, trip clock, period clock, Today header clock kept their intervals while hidden | All use one visibility-aware interval. They stop while hidden and refresh once on return. |
| Stalled session read | Splash could wait forever | Auth boundary settles after 5 seconds; a late session still arrives through the listener |
| Stale code chunk | Error card; manual reload | One automatic reload with a 30-second cooldown; error card if it fails again |
| Service-worker update | Registered only when no worker existed; no update check | Existing worker runs an update check after load; cache version moves v12 to v13 |

Freshness without the 5-second timer: the Today clock updates every minute while visible, and at once when the page becomes visible or the window gains focus. Task actions still update local state at once; sync, calendar, and queue events still reload data as before. Active-task, Incoming, sidebar, and offline status each refresh once on visible/focus, then resume their original interval.

Proof: 5 focused test files, 14 tests passed; `npm run typecheck` passed. Tests cover hidden/visible interval start, stop, and catch-up; auth timeout and late session; one-shot chunk reload and cooldown; and the error boundary reload state and fallback.

Not measured: real phone before/after. The phone run is still open, so this phase records code-level counts and test proof, not a claimed millisecond gain.

### Phase A2 — Startup bytes

Status: merged in PR #912 on green checks (quality, Team RLS, Apply migrations, visual).

Build-level startup assets are measured from the built `/app` HTML, so both sides use the same method. Before is the Phase A1 build; after is this phase. Dynamic chunks that load after auth (sign-in card, desktop chrome, overlays) are counted separately and do not enter this budget.

| Measure | Before | After | Change |
|---|---:|---:|---:|
| Critical startup scripts | 27 files, 472 KB gzip | 15 files, 298.5 KB gzip | -12 files, -173.5 KB (-36.8%) |
| Critical startup stylesheets | 10 files, 94 KB gzip | 5 files, 87.3 KB gzip | -5 files, -6.7 KB (-7.1%) |
| Critical startup total | 566 KB gzip | 385.8 KB gzip | -180.2 KB (-31.8%) |
| Remote font faces in startup CSS | 25 faces across 3 families from Google Fonts | 0 remote faces | Google stylesheet, 2 preconnects, and all remote faces removed |
| Local fonts | None | 1 Inter Latin variable file, 72.9 KB, with OFL licence | One family; mono stays the platform font |

What moved out of startup:

- The sign-in card, desktop sidebar/context strip/workspace/command layer, walkthrough, tutorial cue, task-move toast, open-in-Dokkit banner, motion ring, and confirm host load in their own chunks. Overlays wait for idle or the first pointer/key input.
- The desktop rail's exact width is reserved in CSS until its chunk arrives (including the collapsed state), so the main column does not jump sideways on first paint.
- Calendar auto-sync waits for idle instead of competing with first paint.
- Service worker cache version moves v13 to v14 so the old shell is replaced.
- CSP no longer allows Google font hosts; fonts are self-only plus data.

Budget gate: `scripts/check-app-bundle-budget.mjs` reads `.next/server/app/index.html`, sums gzip level 9 bytes for every script and stylesheet in the first response, and runs after `next build` in `npm run build`. Limit: **JavaScript 320 KB, CSS 92 KB**. Current: JS 298.5 KB, CSS 87.3 KB. A negative check with the old 472 KB JS / 94 KB CSS values returns both over-limit failures. The old route would fail the gate.

Behavior proof: 6 focused test files, 16 tests passed; `npm run typecheck` passed; production build passed; budget gate passed. The Inter file is byte-identical to the file the previous Google CSS served for Latin, so text metrics match. The visual suite's 1280 shell layout-shift check passes; the stale task-detail baseline was refreshed to match the Analytics sidebar label already on main, and the help and gear checks now name or wait for the control they test. The capture helpers now load the pinned Inter and JetBrains faces, wait for finite selection motion, and wait for the trip banner before a screenshot; the full visual suite passed on the merged commit. Auth, permission, row-level security, billing, and data model code were not changed. Real phone numbers remain open.

### Phase A3 — Data fan-out

Status: merged in PR #913 on green checks (quality, Team RLS, Apply migrations, visual).

| Area | Before | After | Same result proof |
|---|---:|---:|---|
| Today `loadEverything` select reads | 15 | 13 | Meetings and calendar events each use one read for today plus the 14-day horizon, then split rows in memory with the same filters: untimed meetings and today stay in the day list; future meetings exclude `outlook`; future events keep `end_at > nextDay` and `start_at < horizonEnd`; cancelled events stay excluded. Linked tasks, subtasks, and future activities still wait for their IDs. |
| Meetings `load` | 4 calls in 4 sequential waves: meetings, jobs, calendar events, open actions | 4 calls in 1 wave | Same four queries, columns, filters, and error handling. Actions still fall back to an empty map on failure. |
| Travel `loadTrip` initial reads | 3 calls in 3 sequential waves: trip, trip days, then user settings | 3 calls in 1 wave | Same three queries and order-independent state updates. Activities and flight documents still load in their dependent order. |
| Teams team boards | One team at a time; each team waits for detail, work, offers, reports before the next starts | Every managed or member team starts together; each team's four stores start together | Same per-team data, same error-first result, and same ordering of boards, assignments, offers, and reports. |
| Team and Waits names | One `auth.admin.getUserById` call per person | One paged `listUsers` call, then parallel `getUserById` only for ids the list did not carry (or when listUsers is absent) | Same name from `full_name` then `name`, same email, same `Team member` fallback. No auth, permission, or RLS rule changed. |
| Waits evidence | Task rows, reports, meetings, participants, then identities in sequence | Tasks, reports, meetings, participants, and identities in one wave after the base workspace | Same evidence maps, same task-done filtering, same opening/closing rules, same privacy fields. |
| CI guard | None | `npm run check:requests` runs before typecheck in Web CI | Fails if Today select reads exceed 13, if split future meeting/event reads return, if the main Today wave loses a read, if Meetings or Travel initial reads leave one wave, if Teams loops teams sequentially, or if Waits loses its batched identity helper. |

Proof: `npm run check:requests` passed with Today 13 (limit 13), Meetings 4 calls in one wave, Travel 3 calls in one wave. `npx vitest run lib/server/__tests__/batchUserIdentities.test.ts lib/intelligence/__tests__/waitingOnServerPrivacy.test.ts lib/teams/__tests__` passed 13 files / 178 tests. `npm run typecheck` passed.

Not changed: no schema, RLS, permission, billing, or write path change. Real Supabase request timings and phone latency are still unmeasured.

### Phase A4 — Capture local first

Status: merged in PR #914 on green checks (quality, Team RLS, Apply migrations, visual).

| Area | Before | After |
|---|---|---|
| Task capture save | Waited for the Supabase insert and returned row before the task reached the screen | Writes the task and sync operation to device storage, shows the row, and starts one background flush. The screen does not wait for the network. |
| Capture edit | Waited for the Supabase update and returned row | Writes the cached task and queued patch locally, shows it, and flushes behind it. |
| Capture surfaces | Today, Calendar, and Job capture each waited on their own insert | All three use the same local-first task bridge and stable task id. |
| Retry and duplicate protection | Reused a stable id and checked duplicate inserts | The queued operation carries the same stable id and client operation id; replay is an idempotent upsert through the existing sync worker. |
| Missing or failed device save | Error was shown only after a failed network write | Device storage failure is reported at once and nothing is shown as saved. Server sync failures stay in the existing queue and offline status. |

Behavior proof: local task rows persist with the same stable task id and row payload; offline tests confirm the cache keeps unsynced local rows across a refresh until sync. Existing Capture Dock tests still confirm review, selection, meeting/list paths, and duplicate protection. The Gate 2 page slice now checks the new path: a failed server insert still shows the saved task at once, shows the queued retry, recovers with Retry sync, and leaves exactly one row after reload. The onboarding Capture check now names the Capture dialog, and the Jobs dark 360 baselines were refreshed to the current deterministic rendering. No auth, permission, row-level security, billing, schema, or deploy change.

Not measured: real phone capture save time. Code path no longer awaits network, but the phone run is still open.

### Phase A5 — Indexes only after query plans prove a read is slow

Status: merged in PR #915 on green checks (quality, Team RLS, Apply migrations, visual). No index migration added. No production query plans are available in this workspace: there is no database connection, no local Postgres, and no `pg_stat_statements` output. Adding an index without that proof would break the phase rule.

What was checked:

- Existing migrations already index capture idempotency, meeting planned dates, meeting trips, calendar trips, task dependencies, team offers, work reports, and Waiting open/closed rows.
- Today and Waits now make fewer calls after Phase A3, so index work should wait for plans from the smaller query set.
- `docs/studies/SPEED_QUERY_PLANS.sql` is a read-only owner-run SQL pack. It lists existing indexes on speed-critical tables and captures `EXPLAIN (ANALYZE, BUFFERS)` plans for Today, Meetings, Travel, and Waits reads, plus a `pg_stat_statements` summary when available.

Decision rule for the owner run: if a plan shows a sequential scan or large filtered row count with real time above a few milliseconds, return one focused `CREATE INDEX CONCURRENTLY IF NOT EXISTS` migration for that table and predicate. If plans show index scans or small times, no migration. No index SQL is proposed before that evidence.

No app code, schema, RLS, permission, billing, or deploy change in this phase. `docs/studies/SPEED_QUERY_PLANS.sql` contains only read-only catalog, `SELECT`, and `EXPLAIN` statements. `npm run typecheck`, `npm run check:requests`, production build, and budget gate pass.

## Final Phase A numbers (code and build proof)

| Phase | Measure | Before | After |
|---|---|---:|---:|
| A1 | Today full-page clock | 5 s | 60 s while visible, plus visible/focus catch-up |
| A1 | Hidden timers | Ran while hidden | Stop while hidden, one catch-up on return |
| A2 | Startup JS | 27 files, 472 KB gzip | 15 files, 298.5 KB gzip |
| A2 | Startup CSS | 10 files, 94 KB gzip | 5 files, 87.3 KB gzip |
| A2 | Startup total | 566 KB gzip | 385.8 KB gzip |
| A2 | Remote font faces | 25 from Google Fonts | 0 remote, 1 local Inter file |
| A3 | Today select reads | 15 | 13 |
| A3 | Meetings load | 4 calls in 4 waves | 4 calls in 1 wave |
| A3 | Travel load | 3 calls in 3 waves | 3 calls in 1 wave |
| A3 | Teams/Waits names | One auth lookup per person | One batched lookup, fallback per missing id |
| A4 | Capture save | Awaited network before showing task | Local write and show first, sync behind |
| A5 | Index migration | None proven needed | None added; owner plan SQL provided |

Checks run across the phases: focused unit tests, `npm run typecheck`, production `next build`, bundle budget gate, request-count gate, and CI checks. Real phone cold/warm timings and the failed-day symptom remain open and were not waited on.

## Phase B — Instant primary screens

Goal: a tap on Today, Jobs, Meetings or Travel paints the screen with its last good data at once, then fresh data lands behind it without a jump. No capture gate, schema, auth, RLS, billing, permission or visual redesign change.

What changed:

- **Paint first.** Jobs, Meetings and Travel hydrate from a typed local snapshot (`lib/speed/screenCache.ts`, key `dokkit.screen-cache.v1:<userId>:<screen>`) in `useLayoutEffect` before paint. Today hydrates from the existing offline task cache. If there is no cache, the route loading shell (`PrimaryLoadingShell`) paints in the same frame.
- **Refresh behind.** Pages start the shared loader (`lib/speed/screenData.ts`) after the cached paint. A silent swap keeps the last good list on failure and shows the existing quiet retry button. Travel keeps its trips above the retry. No spinner replaces cached content.
- **Idle prefetch.** `PrimaryScreenPrefetcher` (mounted in `AppChrome`) listens for `dokkit:screen-settled`, waits for idle, then warms the other primary screens one at a time and asks the router to prefetch their route payloads. It skips offline, save-data, `slow-2g` and `2g` connections, skips fresh caches (30 s), and skips pro screens for a free account. Today's onboarding data is prefetched through the existing task bridge.
- **Blocking removed.** Primary pages take auth from `useAuth()` instead of each page's own `getSession()` effect before paint. Where a page used a spinner gate before its first view, the cached list or shell now paints first.
- **No lost taps or duplicate reads.** `loadJobsScreen`, `loadMeetingsScreen` and `loadTravelScreen` share an in-flight promise per user and screen. Route taps call `beginScreenSwitch` before navigation, so a tap during a refresh still changes the screen.
- **Speed panel.** Settings → Speed (owner only) has a read-only “Screen speed” row. It shows the last launch cold start and the last 20 switches: screen, from screen, tap to first paint, tap to fresh data, cache use, and failed refresh. Records stay in `dokkit.speed.v1` on the device. There is no user id, task text, email, analytics upload or new network call. The owner can open Settings → Speed → Show on the phone; the phone's own numbers appear after switches.

### Phase B measured numbers

Method: Playwright browser with the visual fixture backend, measured from the speed record (tap to first paint, tap to fresh data) plus an independent rAF content check. The preview browser reaches the local Next server through a proxy, so cold route reads are slower here than on a local loopback CI run. Local Playwright Chromium cannot start in this workspace (missing system libraries), so the committed `tests/visual/speed-switch.spec.ts` project runs these same checks in CI and logs each line with `[speed]`.

Warm, 360x800 (first paint ms / fresh ms):

| Switch | Before | After |
|---|---:|---:|
| Today → Jobs | 21 / 104 | 24 / 190 |
| Jobs → Meetings | 32 / 105 | 25 / 94 |
| Meetings → Travel | 14 / 176 | 18 / 183 |
| Travel → Today | 326 / 389 | 29 / 250 |

Warm, 1440x900 (first paint ms / fresh ms):

| Switch | Before | After |
|---|---:|---:|
| Today → Jobs | 317 / 386 | 41 / 88 |
| Jobs → Meetings | 21 / 91 | 39 / 71 |
| Meetings → Travel | 17 / 186 | 27 / 170 |
| Travel → Today | 322 / 398 | 35 / 206 |

Cold, 360x800 (panel first paint ms / fresh ms; shell visible earlier):

| Switch | Before | After | Shell visible |
|---|---:|---:|---:|
| Today → Jobs | 224 / 304 | 220 / 263 | — |
| Jobs → Meetings | 199 / 259 | 481 / 521 | 180 |
| Meetings → Travel | 247 / 410 | 496 / 622 | 191 |
| Travel → Today | 339 / 398 | 474 / 629 | 173 |

Cold, 1440x900 (panel first paint ms / fresh ms; shell visible earlier):

| Switch | Before | After | Shell visible |
|---|---:|---:|---:|
| Today → Jobs | 324 / 375 | 353 / 411 | — |
| Jobs → Meetings | 187 / 248 | 555 / 594 | 242 |
| Meetings → Travel | 193 / 364 | 523 / 850 | 217 |
| Travel → Today | 342 / 412 | 538 / 756 | 234 |

Cold is slower in this preview because idle prefetch is disabled for the cold proof and the route code is fetched over the preview proxy. Warm first paint and fresh data meet the targets (under 100 ms / under 400 ms) in both sizes.

Other checks:

- Network blocked after warm-up: Jobs painted from cache in 25 ms, kept its job rows, showed the quiet retry state, and recorded the refresh as failed. The browser rejected the aborted Supabase reads after about 7 s here; the screen stays usable during that wait.
- Rapid Jobs → Meetings → Jobs taps during a held refresh ended on Jobs and made one full Jobs list read; the in-flight promise was shared.
- Unit tests (7) cover cache scope, malformed storage, the 20-record cap, no personal data in timings, prefetch skip rules and the read-only panel with no `fetch` call.
- Route payloads for all four screens are warmed on idle, and `DesktopWorkspace` (about 5 KB) now loads with the desktop app shell so the first Jobs/Meetings/Travel tap on desktop does not wait for its chunk. Startup budget passes at JS 304.7 KB (limit 320 KB), CSS 87.3 KB (limit 92 KB).

Still slow or open:

- Cold first paint still waits on the route code when the preview proxy is slow; the shell is visible at about 170–240 ms there, but the panel records the component's own first paint later. Local CI loopback and real phones should be measured from the panel.
- Real Android APK and dokkit.space PWA numbers are not captured in this workspace. The owner should switch screens, then open Settings → Speed → Show and report the last rows and cold start.
- A direct launch on Travel or another secondary screen, with Today never loaded this launch, still compiles/starts the Today module on the first return. In the normal flow that starts on Today, returning to Today was 29–35 ms.
- Real failed-day data and production Supabase query plans from Phase A remain open; no index migration was added.

## Phase C — Today warm load (December 2026)

Owner report: Today still took more than 2 seconds on a warm load on the Android phone/PWA. Scope kept to Today; no visual redesign, no auth/RLS/billing/data-rule change.

What changed:

- **Parallel critical reads.** Today's first-screen reads (tasks, settings, today + 14-day meetings/events in single reads, jobs) start together. Supabase builders are wrapped in `Promise.resolve` so the task-first await does not serialise the other reads. Subtasks start as soon as tasks resolve.
- **Day on screen first, learning behind.** `setTodayDataReady` and the settled speed record now fire after the critical day wave and subtasks. History (250 rows), aliases, done-job ids, next-task rules, future trip days/trips and future activities load after that and update behind the visible day.
- **Day snapshot cache.** `lib/speed/todayDayCache.ts` stores today's meetings, calendar events, jobs, subtasks, work hours, sort mode and locations in device storage (`dokkit.today-day.v1:<userId>`), written after a fully onboarded fresh load. The existing layout effect hydrates it with the offline task cache before paint, so warm Today shows the complete day, then refreshes behind it.
- **Non-critical reads deferred.** Surface events/gravity, pattern actions, prediction buffer hydration and waiting-on run after paint via an idle callback (350 ms fallback); event travel waits for the day to be ready.
- **Hot-path work cut.** Cached `Intl.DateTimeFormat` instances (`lib/thinking/v3/temporal.ts`, `lib/travel/travelTime.ts`) and local date formatting; bounded token/discriminative-token/meaningful-token caches and shared cluster models in `lib/thinking/v3/*`, `lib/thinking/runtimeObservations.ts`, `lib/dayFit.ts`, `lib/taskIntelligence.ts`; memoised same-day rate and fallback estimates. A desktop benchmark of runtime observations over 250 history rows dropped from about 951 ms to about 288–439 ms.
- **Gates.** Today select reads stay at 13 (limit 13); the request-count gate now asserts the critical wave and post-paint background work. Bundle budget unchanged and passing: JS 305.3 KB (limit 320 KB), CSS 88.0 KB (limit 92 KB).

### Measured before and after

Method: local production build (`next build` + `next start`, stubbed Supabase/API fixtures), 360 x 800, mobile/touch, 4x CPU throttle, 150 ms RTT, 200 KB/s down / 100 KB/s up, gzip transfer sizes, warm static assets cached. Supabase/API fixture responses carry 150 ms RTT plus gzip transfer time. Fixture dates are shifted to the measurement day. Each run is a fresh browser context; warm runs warm the snapshot and reload. Time is from navigation start until the first open task is visible inside Today (at least 3 runs each).

Large fixture: 150 open tasks, 250 completed history rows, 30 jobs, 30 meetings, 120 calendar events.

| Run | Before (3 runs, ms) | After (3 runs, ms) | Median change |
|---|---:|---:|---:|
| Cold | 2789 / 2534 / 2535 | 2541 / 2541 / 2512 | 2535 → 2541 ms (flat) |
| Warm | 1697 / 1580 / 1681 | 1162 / 1151 / 1171 | 1681 → 1162 ms (−31%) |

Small fixture: 9 tasks, 4 jobs, 3 meetings, 23 history rows.

| Run | Before (3 runs, ms) | After (3 runs, ms) | Median change |
|---|---:|---:|---:|
| Cold | 2447 / 2503 / 2451 | 2433 / 2436 / 2414 | 2451 → 2433 ms (flat) |
| Warm | 1032 / 1031 / 1024 | 1015 / 1010 / 1073 | 1031 → 1015 ms (flat) |

Reading the numbers honestly:

- Warm Today with the large fixture moved from about 1.7 s to about 1.2 s on this throttled profile, mainly by showing the cached day and not waiting for history/learning.
- Small-fixture warm Today did not move: its task cache already painted the screen quickly and it has little history to compute.
- Cold Today did not move: on this profile cold time is dominated by downloading the unchanged shell assets and the first task read. Trimming Today's client JavaScript and splitting the shell further is the next cold lever; this pass kept the 305.3 KB budget unchanged.
- Live signed-in Today with the owner's Supabase data could not be measured here (no owner session). The live unsigned `/app` screen was measured separately earlier (FCP 584–3452 ms across 3 runs on the same throttle), which is the sign-in page, not Today.
- The owner must redeploy in Vercel so the live site picks up the merged build; then check Settings → Speed on the phone for real cold/warm numbers.
