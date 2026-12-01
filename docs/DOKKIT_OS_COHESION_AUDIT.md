# Dokkit OS cohesion — production-tree audit

Audit base: `main` at `6801c896c5b2f1960de734b1c86e21c1efa3fa39` (includes merged #469 shell/details and #470 situational Capture).

This is a source-path audit of the authenticated production composition, not a parallel test harness. Visual severity is provisional until the required authenticated screenshot tour is complete.

## Production composition

### Shared authenticated shell

- `app/layout.tsx` imports exactly five root CSS files: `tokens.css`, `reset/base.css`, `shell.css`, `components.css`, and `surfaces.css`; it mounts `AppChrome` around the application providers and route tree.
- `components/AppChrome.tsx` is the production route-aware owner. It mounts `DesktopSidebar` + `AppShell` on desktop, and `AppShell` + `SystemDock` on authenticated mobile root surfaces.
- `components/instrument/AppShell.tsx` owns the shared shell regions. `SystemDock` delegates route order, entitlement gates and visit tracking to `SurfaceNav` while owning the dock markup and active state.
- Desktop uses `DesktopSidebar → DesktopProductNav(rail) → desk-main → AppShell → route body`; the desktop dock is intentionally absent because the persistent rail owns primary navigation.

### Today — hero, board, FAB, task sheet

- `AppChrome` mounts `TodayHeader` for the authenticated Today route; `TodayPage` owns task state, capacity derivation, `TodayLiveShell`, `TodayPeriodBoard`, Capture and Reality Check state.
- `TodayPeriodBoard` owns period selection, focus/rest presentation, Capture FAB and a first-stage task-action sheet. Deeper editing opens `TaskDetailSheet`.
- Today task actions and detail editing therefore have two intentional depth levels, but their visual language and dismissal/focus lifecycle need to read as one hierarchy.
- The board currently sends untimed rows through `deriveDayObjectSegments` into Can move / Likely later / Blocked / Needs placement. The #470 situational day-anchor uses `time_role=event`, no fixed time and a long estimate; without a dedicated board lane it can be demoted out of the period board instead of reading as an all-day commitment. This is a functional day-loop cliff, not merely a styling issue.

### Capture — dump → review → commit → Today

- `CaptureSheet` is mounted from Today and relevant object contexts. Typed and speech input enter `interpretCapture`; proposals are resolved, reviewed in the editable batch card, and written by `commitCaptureProposals`.
- The review card exposes day, time, job, place and minutes, plus split/remove controls; commit confirmation explicitly says Today was refreshed.
- The #470 situational proposal is deterministic and review-first. The Today handoff still needs explicit proof that an all-day event remains visibly represented on the board after commit.
- The sheet shares `day-act-sheet` framing with Reality Check, but its internal review layout and close-out layout have different content density and need a consistent header/footer and scroll contract.

### Jobs list → job detail → back

- List route: `app/jobs/page.tsx → JobsInstrument + ObjectRow`, with `NewJobSheet` from `JobSheets.tsx`.
- Detail route: `app/jobs/[jobId]/page.tsx`; task rows, done group, job edit, observations/files evidence, site days and linked meetings are owned by the detail route and existing panels.
- Mobile detail switches Tasks / Evidence / More tabs; desktop exposes the sections together. The route still mixes inline styles, `empty-state`, `job-head`, `job-group-label`, `task-list`, and generic TaskCard/panel treatments with the newer detail identity header. The identity has moved forward farther than the body grammar.

### Meetings list → meeting detail → back

- List route: `app/meetings/page.tsx → MeetingsInstrument` with `MeetingObjectLink` and `NewMeetingSheet`.
- Detail route: `app/meetings/[meetingId]/page.tsx`; identity/context, attendees, connections, observation/media capture, decisions, actions, notes, linked job files and export remain in the production page.
- The header uses the shared detail identity, but body sections still use `detail-section`, `meeting-pill`, `meeting-empty`, `reminder-date-row` and several inline layout rules. These read as a legacy admin form grammar beside the newer list/header instruments.

### Travel list → trip detail → back

- List route: `app/travel/page.tsx → TravelInstrument` with `TripObjectLink` and trip creation.
- Detail route: `app/travel/[tripId]/page.tsx`; trip identity, day strip, `TripDayPanel`, meetings, route/stops, map, vault, accommodation, day/date editors and offline state are all production-owned.
- The detail page still contains broad `task-list` / `empty-state` usage, `recalc-error`, route-specific legacy controls, inline styles and a large set of separately owned sheets. Its information depth is real, but its section/row/empty/error grammar is less coherent than the list and shell.

### SystemDock and desktop

- Mobile dock active state is derived from the pathname's root lens in `AppChrome`; `SystemDock` renders the four root destinations and optional contextual primary action.
- Today has its own persistent Capture FAB; peer surfaces use the dock's registered primary action. Safe-area clearance and no-overlap must be proven at 390px, including when a sheet is open.
- Desktop uses `DesktopSidebar` and `DesktopProductNav` for primary destinations, settings, layout and logout. Before this construction, `DesktopProductNav` and TodayHeader both rendered GearMenu on desktop Today. The rail's explicit Settings group is now the single desktop owner; mobile retains its one contextual GearMenu.
- Desktop detail pages retain more simultaneous content than mobile tabs, but some detail and task-depth styling still uses older `desk-detail` / `desk-pane-detail` conventions. Desktop must be the same instrument with more room, not a second visual system.

### Sheets and close-out

- Capture and Reality Check both use `sheet-backdrop` / `day-act-sheet`, but Reality Check still uses its own `day-act-header`, `gear-btn`, `reality-task-row`, `reality-outcome-grid` and `day-act-footer` grammar.
- Task detail and Reality Check use `useDialogA11y`; Capture uses `SheetDismiss` plus an explicit reduced-motion close timer. The Today first-stage task-action sheet previously owned a separate manual Escape/focus lifecycle; this PR moves it to `useDialogA11y` and the shared `SheetDismiss` control.
- Job, meeting and travel forms use several older sheet variants. A shared sheet contract must align backdrop, panel, header, scroll region, footer, focus restoration, Escape and reduced-motion behavior without replacing the domain-specific content.

## Highest-priority cliffs to construct against

1. **All-day day-anchor visibility:** #470 proposals can be treated as untimed/unplaced rows by the period segmenter. They need a first-class all-day work lane on Today, using the existing event role and estimate fields only.
2. **Body hierarchy lags header hierarchy:** Job, Meeting and Travel details have strong domain depth but retain mixed legacy sections, rows, empty states and inline styling.
3. **Sheet generation mismatch:** Capture, Reality Check, task detail and object forms share some tokens but not one complete presentation/interaction contract.
4. **Desktop menu duplication:** persistent rail includes GearMenu while desktop Today tools also include GearMenu; establish one settings/menu owner.
5. **CSS is append-history, not a single contract:** `surfaces.css` and `components.css` contain successive C0/C1/Act/Day-loop/Today/desktop/detail generations. There are repeated selectors and breakpoint overrides. Consolidate only the affected canonical components; do not add a sixth root stylesheet or blanket-delete unverified legacy rules.
6. **State grammar is inconsistent:** detail loading/error states have partial shared treatment, while loaded empty states and row-level errors frequently fall back to older `empty-state`, `recalc-error`, or ad hoc markup.
7. **Interaction lifecycle differs by sheet:** focus, Escape, restore, backdrop dismissal and reduced-motion timing are not owned through one common sheet contract.

## Scope guardrails

- No capture-pipeline redesign beyond the all-day board handoff and cohesion fixes.
- No capacity formula rewrite or second capacity model.
- No CRM, Jobs R7 or Travel day-model expansion.
- No Gemini authority; it remains advisory. Capture remains review-first.
- No Today IA/face rewrite. Preserve existing routes, mutations and domain behavior.
- Exactly five root CSS files remain. Shared tokens and presentation stay in `tokens.css`, `components.css` and `surfaces.css`.
- No proof-only routes or harnesses that bypass `AppChrome`.

## Construction corrections in this PR

- Long untimed event work (existing `time_role=event`, no intended time, estimate at least 240 minutes) is separated from flexible/unplaced segments and rendered in a first-class Today day-anchor lane. The card distinguishes **ALL DAY** from **LONG BLOCK** using the existing estimate only; it adds no persistence field and does not alter capacity calculations.
- Job, Meeting and Travel detail bodies use shared section and empty/loading/error state classes while retaining their domain sections and mobile navigation behavior.
- Capture and Reality Check share a day-act header and footer contract; Today task actions and Reality Check use the same `SheetDismiss` control, and the Today action sheet uses `useDialogA11y`. Task, Job, Meeting and Travel vault sheets use the same detail-sheet header and close control. Desktop Settings has one owner in the rail. Job task/evidence groups, Meeting sections and Travel day/stops now use the same detail-section primitive.

## Proof status

Source-path audit complete. Visual severity and acceptance are **not yet signed off**. Required proof is an authenticated/production-tree tour: 390px Today, Capture review, Today after commit, Jobs list/detail, a non-Today dock state, desktop rail + detail, and Reality Check open. The PR must remain draft until the screenshots and E2E handoff are attached.
