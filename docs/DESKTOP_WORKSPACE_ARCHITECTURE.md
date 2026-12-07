# Desktop workspace architecture — v1

Status: implementation in progress — shared frame and all three domain workspace migrations

## Direction

Desktop is a purpose-built operational workspace, not a larger mobile page and not a generic project-management dashboard.

The persistent global navigation remains owned by `AppChrome` / `DesktopSidebar`. Jobs, Meetings and Travel progressively adopt one shared object-workspace frame with three optional regions:

1. **Object navigator** — the local register or hierarchy for the active surface.
2. **Workspace canvas** — the selected object and its primary work.
3. **Contextual inspector** — details and secondary actions for the current selection.

The navigator and inspector are optional. A surface should not render empty columns or invent content merely to fill the frame.

## Responsive contract

- 1440px and wider: navigator + main canvas + inspector can coexist.
- 1100–1439px: compact navigator and main canvas; inspector moves into a stacked context region below the canvas.
- 768–1099px: narrow navigator and main canvas; inspector remains in document flow below the canvas rather than obscuring work.
- Mobile mode: the desktop frame is not mounted; existing mobile route composition remains authoritative. If desktop mode is explicitly selected at a narrow viewport, the frame collapses to a single column.

Today is deliberately excluded. It remains a day cockpit with its own information hierarchy.

## Ownership and navigation

- The shell owns global product navigation and global status.
- A domain surface owns its object navigator, selection, content and inspector.
- Selection is URL-backed by the canonical Job, Meeting and Trip detail routes; browser Back/Forward restores the selected object through normal route history.
- The shared inspector open/closed state and width remain stable while moving between Jobs, Meetings and Travel inside the desktop shell.
- Cross-surface links must preserve object identity and provide a clear return path.
- The shared frame owns geometry and scroll regions, not domain data or business rules.

## Interaction contract

- Every pane has a meaningful accessible label.
- Pane scrolling is independent and bounded to the workspace viewport.
- Keyboard selection and Escape behaviour remain domain-owned until a shared contract is proven.
- Drag-and-drop is never the only way to perform an operation.
- Inspector actions must retain the same explicit confirmation and review gates as their mobile equivalents.

## Legacy replacement rule

Do not preserve a conflicting desktop-only page composition merely because it already exists. Migrate the domain surface onto the shared frame, move capabilities into the correct region, then delete obsolete wrappers and selectors. Do not remove capability or weaken permission gates during migration.

## Rollout

1. Shared frame, responsive geometry and Jobs detail reference migration: sibling Job register, anchor-based section navigation, primary Job canvas, and related site-day/meeting inspector.
2. Jobs portfolio register, tabbed evidence/connections/Drive inspector, verified existing-folder links, visual folder-tree editor and visual routing-rule builder (this pass).
3. Meetings: register, meeting canvas, linked people/actions inspector (this pass).
4. Travel: trip register, trip/day navigator, itinerary canvas, route evidence and trip-record actions in the contextual inspector (initial desktop migration).
5. Shared quick switcher, keyboard model, inspector lifecycle and URL restoration.
6. Remove superseded page-specific desktop layouts and duplicate CSS after all three migrations.
7. Authenticated desktop interaction and screenshot acceptance at 1024, 1280, 1440 and 1920px. Preserve the mobile acceptance tour.

Jobs, Meetings and Travel workspace migrations are source-level only until authenticated desktop interaction and screenshot acceptance are completed. Travel's existing stop, booking, vault, disruption and recovery workflows remain domain-owned; this pass relocates navigation and contextual access without replacing those workflows.


## Global interaction layer — object search

The desktop shell provides a global quick-navigation launcher from the settings rail and with Ctrl/Cmd+K. It supports destination filtering, permission-scoped record search across the signed-in user's Jobs, Meetings and Trips, arrow-key selection, Enter to navigate, Escape to dismiss, focus management and accessible dialog/list semantics. Record search is debounced, bounded per domain and uses the existing Supabase row-level security context; it does not build a second persistent object cache. Results open the existing canonical detail URLs.

The launcher is navigation only. It does not create, edit, complete, delete or otherwise mutate domain records. Existing route IDs remain the canonical selected-object identity, so browser history continues to own object-level back/forward navigation. Tasks, observations, meeting actions and individual Travel stops are not yet indexed; they should be added only with explicit destination semantics and the same ownership/permission guarantees.


## Shared inspector lifecycle — v1

The workspace frame now owns one inspector lifecycle across Jobs, Meetings and Travel:

- Close the inspector without losing the current route or its domain-owned selection.
- Reopen it from the main canvas using the shared **Show context** control.
- Resize it on wide desktop layouts using the divider or keyboard arrow keys; width is bounded to 300–520px.
- Keep the open/closed state and chosen width while navigating between the three workspace surfaces because the frame is mounted by the persistent application shell.
- At narrower desktop breakpoints the inspector remains in the document flow and the resize handle is hidden; mobile composition remains unchanged.

The inspector's contents, tabs and domain actions remain owned by each domain page. The frame does not mutate records or infer a new selection. The selected record remains encoded in its canonical URL, so browser history remains the source of truth for object navigation.


## Cross-surface navigation continuity — v1

Links between Jobs, Meetings and Travel preserve the originating object route in a validated `workspaceFrom` query parameter. The shared desktop workspace renders a compact return control for that originating surface. This gives related-record navigation an explicit return path without changing the canonical target record URL or creating a second selection state.

- Same-surface navigation remains ordinary canonical route navigation.
- Cross-surface links are limited to internal Jobs, Meetings and Travel destinations.
- Return paths are validated against the three workspace route families; external and unsupported destinations are rejected.
- Existing destination query parameters and fragments are retained.
- Browser Back/Forward remains available and continues to use normal route history.
- The return control navigates to the originating record route; it does not mutate data or alter domain permissions.
- The first migration covers Meeting → Job, Job → Trip, Meeting → Trip, Trip → Meeting and Job site-day → Trip links. Other cross-surface links should adopt `DesktopContextLink` as they are migrated.


## Workspace view-state continuity — v1

Workspace presentation state is restored when a user leaves and returns to a surface in the same browser tab.

- Jobs, Meetings and Travel register filters, search text and selected date continue to use their existing per-user, per-surface session snapshots.
- The return-state hook now captures independent scroll offsets for the desktop navigator, main canvas and inspector. It restores those offsets only after the surface is ready and the restored view has had a render frame to settle.
- The window scroll position remains supported for surfaces that use document scrolling, including Today.
- Desktop inspector visibility and width are stored as non-sensitive tab-scoped presentation preferences and restored when the shared workspace remounts.
- Inspector width is validated and clamped to 300–520px. Invalid or unavailable storage falls back to the existing defaults.
- No task, meeting, Job, Trip, itinerary, route or other domain data is persisted by this mechanism. It does not change authorization, confirmation or mutation behaviour.
