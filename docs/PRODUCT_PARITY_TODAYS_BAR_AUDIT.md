# Product parity — production-tree audit

Audit branch: `construct/product-parity-todays-bar`  
Audit base: current `main` after merged #471, #472 and #473.  
Status: **construction in progress; source audit only; screenshot acceptance not yet met.**

This audit follows the authenticated production tree. It does not use a parallel page harness.

## Route and shell ownership

| Route / surface | Production composition | Header owner | Body owner | Known gaps vs Today |
|---|---|---|---|---|
| `/` Today | `app/layout.tsx → AppChrome → AppShell → app/page.tsx → TodayPage` | `AppChrome` mounts `TodayHeader` for the authenticated root route | `TodayPage → TodayLiveShell → TodayPeriodBoard` | Reference implementation. Protect period IA, capacity authority, Capture FAB clearance, task actions and Reality Check. |
| `/jobs` | `AppChrome → AppShell → app/jobs/page.tsx` | `JobsInstrument` via `SurfaceInstrument` | Jobs route; grouped open/completed `ObjectRow` streams, date/filter/search command cluster, `NewJobSheet` | Source-level overview pass now groups date/filter/search, separates open from completed in All, keeps evidence visible in mobile row context, and uses truthful loading/unstarted states; authenticated screenshot acceptance remains outstanding. |
| `/jobs/[jobId]` | `AppChrome → AppShell → app/jobs/[jobId]/page.tsx` | Route-owned `job-detail-header` + `UpLink` + JobSwitcher/title | Job route owns tasks, task detail, evidence/files, observations, site days, linked meetings and edit/capture sheets | Job identity still uses legacy `job-head`; task/evidence/more bodies mix `TaskCard`, `task-list`, legacy labels and inline styles; mobile tabs differ from desktop simultaneous sections. |
| `/meetings` | `AppChrome → AppShell → app/meetings/page.tsx` | `MeetingsInstrument` via `SurfaceInstrument` | Meetings route; filters/search, `MeetingObjectLink`, `NewMeetingSheet` | Retry used `recalc-error`; list used separate `meeting-section` grammar; date navigation originally sat outside the command cluster. |
| `/meetings/[meetingId]` | `AppChrome → AppShell → app/meetings/[meetingId]/page.tsx` | Route-owned `meeting-detail-header` + `UpLink` + ContextLine | Meeting route plus MeetingConnections, MeetingCaptureDock, MeetingObservations, decisions/actions, notes, files and export | Only Attendees currently carries the full `ins-detail-section` header grammar; Decisions and Actions use legacy `detail-section`; Notes/export/observations sit outside one consistent section rhythm. |
| `/travel` | `AppChrome → AppShell → app/travel/page.tsx` | `TravelInstrument` via `SurfaceInstrument` | Travel route; filters/search, `TripObjectLink`, trip creation sheet | The list loader originally discarded Supabase errors and showed an empty list; trip section/row grammar and date navigation needed a common contract; create sheet used older capture-sheet header treatment. |
| `/travel/[tripId]` | `AppChrome → AppShell → app/travel/[tripId]/page.tsx` | Route-owned `travel-detail-header` + `UpLink` + trip identity | Trip route, `TripDayPanel`, day strip, TripDayMeetings, stops/legs, map, vault, accommodation, offline state and domain sheets | Large body still mixes task-list/empty-state conventions and inline layout; day strip/tools/stop rows do not yet read as one section/row grammar; errors are split between route and drive-time states. |
| SystemDock | Mobile: `AppChrome → AppShell → SystemDock → SurfaceNav controller` | `AppChrome` owns global GearMenu on non-Today routes; TodayHeader owns Today header | `SystemDock` owns tab markup, active state and optional primary action | Must prove active state, 44px targets, safe-area and FAB/sheet clearance on a non-Today route. |
| Desktop rail + main | `AppChrome → DesktopSidebar → DesktopProductNav(rail) → desk-main → AppShell → route body` | TodayHeader only on Today; detail/list routes own their route headers | Same route body as mobile, with desktop layout | Rail and main stage need real desktop screenshot comparison; no second header or duplicate settings owner; detail content currently uses older desktop pane conventions. |
| Settings / gear | Mobile: AppChrome GearMenu on non-Today surfaces; desktop: DesktopSidebar settings group | Shell-owned on mobile; rail-owned on desktop | Existing Patterns, Preferences, Account, Contact routes | Verify no orphan gear menu, duplicate entry point, or unrelated menu treatment. |

## Confirmed composition invariants

- `app/layout.tsx` imports exactly five root CSS files: `tokens.css`, `reset/base.css`, `shell.css`, `components.css`, `surfaces.css`.
- `AppChrome` is the production route-aware shell owner. It mounts the desktop rail and `AppShell`, or the mobile `AppShell` and `SystemDock`.
- Detail routes are not mounted under TodayHeader. They own their own identity header and explicit `UpLink`.
- Today remains the visual and behavioural reference. No Today-only restyle is in scope.

## Three construction gaps per area

### Lists — Jobs, Meetings, Travel
1. Error/retry surfaces still use the legacy `recalc-error` treatment instead of the shared instrument state language.
2. Each list has its own section/row composition (`job-list`, `meeting-section`, `trip-section`); common row scan, section rhythm and responsive controls need one canonical contract.
3. Date pickers, filters, search and primary action are not yet proven as one full-width control composition at 390px and desktop.

### Details — Job, Meeting, Trip
1. Header identity has advanced further than the body: legacy job-head, detail-section, task-list, meeting-empty and trip/day structures remain mixed.
2. Section headers, actions, empty states and row treatments are inconsistent across each route and embedded panels.
3. Loading, missing-object, section-empty and retry/error states are not consistently composed under the same detail hierarchy.

### Shell — dock, desktop, shared sheets
1. Dock visual/interaction quality, active state, touch target and safe-area clearance have not been proven on a non-Today authenticated route.
2. Desktop rail/main composition has not been proven with a real authenticated detail/list route at desktop width; TodayHeader must remain Today-only.
3. Sheets use several legacy panel/header/close-control variants; panel material, focus/dismissal, scroll and footer clearance need one shared contract without replacing domain content.

## Construction applied on this branch (source-level; visual acceptance still open)

### Lists
- Jobs, Meetings and Travel now expose the shared `ins-object-list` hook and use the existing `ObjectRow` presentation owner.
- All three list routes use the shared `InstrumentLoadingState` skeleton; loading is no longer a text-only placeholder.
- Jobs and Meetings retry actions now use the common recoverable surface-state treatment. Travel now preserves the Supabase trips-query error and exposes a retry action instead of silently converting a failed query into an empty result.
- Meetings and Travel date navigation now sits inside the same command cluster as filters and search. Filter/search/date controls use the 44px interaction floor; the primary steel action is owned by the shared `SurfaceInstrument`.

### Details
- Job identity and task sections now use the shared detail section grammar; the Tasks section has an explicit heading, open count and steel Add task action.
- Meeting Decisions, Actions and Meeting notes now use the shared detail section and empty-state grammar.
- Trip detail now gives the selected day sequence an explicit section heading and count.
- Job, Meeting and Trip routes use the same accessible `InstrumentLoadingState` detail skeleton owner. Job Observations and Files are peer detail sections with shared loading/empty treatment; Observations and TripDayMeetings expose recoverable section-level retry states.

### Shell and shared sheets
- The existing AppChrome/AppShell production path remains the only route composition; TodayHeader remains Today-only. Mobile SystemDock and desktop rail continue to be owned by the same shared shell components.
- Existing sheet implementations retain their domain content and dialog lifecycle. The shared panel finish now normalizes non-instrument headers, close-button targets, action targets, paper elevation and safe-area bottom padding.
- The 44px dock/tab/section action and safe-area contracts are guarded by source tests.

These are implementation changes, not visual acceptance claims. The screenshot tour must still verify that the rendered production paths meet the Today reference at 390px and desktop widths.

## Scope guardrails

- No Capture pipeline redesign; preserve #473's interpret → resolve → enrich → review → commit path.
- No capacity-engine rewrite or second capacity model.
- No ApexMap CRM, Jobs R7 or Travel day-model epic.
- Preserve filters, search, create/record/plan, detail data and mutations.
- Exactly five root CSS files. Consolidate in existing `surfaces.css`, `components.css` and tokens.
- No Today regression, proof-only route, or harness bypassing AppShell.

## Required merge-gate evidence

- [ ] Authenticated 390px Today reference screenshot.
- [ ] Authenticated 390px Jobs list screenshot.
- [ ] Authenticated 390px Job detail screenshot.
- [ ] Authenticated 390px Meetings list screenshot.
- [ ] Authenticated 390px Meeting detail screenshot.
- [ ] Authenticated 390px Travel list screenshot.
- [ ] Authenticated 390px Trip detail screenshot.
- [ ] Desktop screenshot showing rail + Jobs or a detail route.
- [ ] Non-Today SystemDock screenshot.
- [ ] Three gaps closed per area (lists / details / shell) with source/test references.
- [ ] Typecheck, focused tests, CSS contract/cascade checks and production build pass.
- [ ] Today/Capture invariants verified.

**This document is not a declaration of parity.** Source ownership is mapped; visual acceptance remains open until the complete authenticated screenshot tour is attached and reviewed.