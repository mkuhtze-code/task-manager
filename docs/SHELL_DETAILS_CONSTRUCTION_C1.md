# Shell + details construction C1

## Production composition audit

### Mobile

- `app/layout.tsx` mounts `AppChrome` around the authenticated application tree.
- `components/AppChrome.tsx` derives the active root lens from the production pathname and mounts `AppShell`.
- On authenticated root and peer routes, `AppChrome` mounts exactly one `SystemDock` in the `AppShell` dock slot.
- `SystemDock` owns the dock markup and active state. `SurfaceNav` supplies the established route order, entitlement redirect, and visit tracking through `useSurfaceNavController`.
- `AppChrome` owns the mobile global GearMenu. Detail pages no longer mount their own GearMenu or hidden legacy SurfaceNav.
- Today retains its TodayHeader owner in AppChrome. Jobs, Meetings and Travel list instruments remain page-owned.

### Desktop

- `AppChrome` mounts `DesktopSidebar` beside `desk-main`.
- `DesktopSidebar` now composes `DesktopProductNav variant="rail"` above the existing Settings/system links.
- `DesktopProductNav` remains the owner of product destinations, Pro billing affordances, nav-order preference, contextual primary action and the shared GearMenu.
- The duplicate horizontal product-navigation bar has been removed from the main stage. Active Timer and DesktopContextStrip remain in the main stage; TodayHeader remains scoped to `/` only.
- The main stage and rail use the existing paper/ink/steel tokens and the existing `app/shell.css` foundation.

### Detail routes

| Route | Header/body ownership | Parent navigation |
|---|---|---|
| `app/jobs/[jobId]/page.tsx` | Page-owned identity, task/evidence/more sections, existing task and job sheets | `UpLink → /jobs` |
| `app/meetings/[meetingId]/page.tsx` | Page-owned identity, retryable loading/error state, attendees, connections, capture, observations, decisions/actions, media and export | `UpLink → /meetings` |
| `app/travel/[tripId]/page.tsx` | Page-owned trip identity, day strip, TripDayPanel, stops and travel tools | `UpLink → /travel` |
| Task detail | `components/TaskDetailSheet.tsx`, transient sheet / desktop pane; no separate full-page route found | Shared identity/readout treatment strengthened; existing sheet dismissal and focus lifecycle retained |

### Composition seams found and corrected

1. Job and Meeting detail pages mounted their own GearMenu while AppChrome also mounted global GearMenu. Removed page-owned duplicates so mobile and desktop each have one shared owner.
2. Job, Meeting and Travel detail pages retained hidden legacy SurfaceNav markup while AppChrome mounted SystemDock. Removed those redundant route-navigation instances; route, entitlement, visit tracking and Add behavior remain with the existing shared controller.
3. Desktop product navigation was a horizontal top bar separate from the settings sidebar. Moved the existing DesktopProductNav into DesktopSidebar as a rail presentation and removed the duplicate top bar. Product order, Pro gating, primary action and GearMenu remain in DesktopProductNav.

## Three obvious differences vs pre-PR

1. Detail routes now use the shared `ins-detail-instrument` identity-header grammar and keep their explicit parent UpLink visible through loading states.
2. Mobile detail routes have one global dock and one global GearMenu owner; hidden legacy navigation and duplicate page GearMenus are removed.
3. Desktop product destinations, Settings links and shared utility entry now live in one persistent rail; the separate product top bar is gone.

## Scope and invariants

- No Capture pipeline or capacity-engine changes.
- No Jobs R7, CRM, or Travel day-model epic work.
- Existing data loading, mutations, task actions, meeting capture/media/export, trip/day logic and route paths remain page-owned and unchanged.
- Task detail remains a transient sheet/pane, not a new route.
- Only the existing root `app/surfaces.css` was extended. The five-file root CSS import contract in `app/layout.tsx` is unchanged.
- Dock safe-area padding, active state, focus-visible treatment and reduced-motion behavior are covered by source-level regression tests.

## Visual proof still required

Attach production-path screenshots at 390px for Today, Jobs, Job detail, Meeting detail and Trip detail, plus a desktop detail view showing the rail and main stage. Do not use proof routes that bypass AppChrome. Browser/device screenshots are a merge gate and must be captured from the deployed PR build.
