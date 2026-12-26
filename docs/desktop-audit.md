# Dokkit desktop experience audit

**Date:** 17 December 2026  
**Repo:** `mkuhtze-code/task-manager`  
**Base commit:** `6757a5ca` (Capture clear phrases as meetings and show day-only commitments)  
**Scope:** Desktop web experience of Dokkit (signed-in app plus login and onboarding). Audit only — no app UI changed.

---

## Verdict for the owner

**Is desktop fully used? No — only the workspace surfaces are.** Jobs, Meetings and Travel become a proper three-pane desktop workspace at 1440px and wider, and they use the width well. Today is still a 920px left-aligned board: at 1920px that leaves about **768px (40% of the screen) empty on the right**. Teams and Team detail lock to a **760px centred column** at every width, and Settings is a single ~1180px column that stays **~5,000px tall**. So desktop is half-built: three surfaces use a desktop layout; the rest is a phone/tablet layout with more paper around it.

**Is it efficient? Partly — some desktop habits are there, but the main jobs are still two-step.** The good parts are real: `Ctrl/⌘ K` quick navigation with keyboard selection, `j`/`k` list navigation, a resizable context inspector, drag-to-move tasks between periods, email drop on Today, and hover/focus states across most controls. The gaps are the cost: **“Edit task details” opens the detail pane 1,549px below the current view**, so the sheet closes and nothing appears on screen until you scroll; there is **no shortcut to open Capture**; completing or starting a task takes two clicks through a tall action sheet; Meetings has **no “New meeting” button** (its primary action sends you to Today); and below 1440px the inspector drops under the canvas. There are also three blocking defects found along the way: **onboarding crashes with React #300**, **Admin has no stylesheet at all and renders inside the app sidebar**, and **the signed-out login screen still shows the app sidebar with “Log out”**.

**How well is space used? Mixed.** The best space use: Jobs/Meetings/Travel three-pane workspaces, Analytics (full width, two columns), Incoming (two-card grid), and Calendar month. The weakest: Today (fixed 920px left-aligned column, plus **374px of vertical chrome before the board** at 1440×900, leaving only 526px of board visible), Teams (760px centred), Preferences/Connections (one long column), and the sheets (Capture grows to **820 × 1015** at 1920 with ~450px of empty body, while edit dialogs stay 560px wide phone panels). The foundation is calm and well designed; it is not yet built to fully use a desktop screen.

---

## How this audit was done

- Built the app at base commit `6757a5ca` with the repo's own Playwright fixture harness (`tests/visual/support/app.ts` and `fixtures/data.ts`), which stubs Supabase REST/auth and `/api/*` with one seeded Monday (nine tasks, four jobs, three meetings, one two-day Bristol trip, plus one set of admin/team fixtures).
- Captured **light-theme screenshots at 1280×800, 1440×900 and 1920×1080** for every screen and overlay listed below. The clock is frozen at **Monday 2 March 2026, 09:00 Europe/London** (the harness fixture clock), fonts are pinned locally, and Chromium runs headless at scale 1.
- Collected DOM geometry per screen (`metrics-*.json`) and load/layout-shift measurements (`load-metrics-1280x800.json`) in the same runs.
- Evidence lives in [`docs/desktop-audit/evidence/`](desktop-audit/evidence/) — one folder per viewport with 32 PNGs each (96 screenshots), plus metrics JSON and the onboarding error log. The capture spec was temporary and was removed before commit; no product code was touched.

**Limits of this evidence:** this is a local production build with synthetic data and a stubbed local API, not live `www.dokkit.space`. Absolute load times are not production timings. CLS is a local harness measurement. The quick-switcher overlay clipping noted below was reproduced in every capture and also appears in the repo's committed evidence `docs/peak-evidence/sweep2-quick-search-fixed-1440.png`; confirm it once in a normal desktop browser before treating it as a user-facing paint bug.

---

## What is good already

These should be kept — they are the strongest desktop work in the product:

1. **The three-pane workspace frame (Jobs / Meetings / Travel at ≥1440px).** Register (224px) → canvas → contextual inspector (344px default, resizable 300–520 by pointer or arrow keys). At 1920 the panes fill the screen cleanly (224 / 1088 / 344 on Jobs list). Selection is URL-backed, cross-surface links keep a return path, and inspector width/open state persists. This is calm, purposeful desktop structure, close to how well-designed operational web apps (Linear, Notion databases) use space.
2. **Restrained, coherent visual language.** Paper/ink tokens, hairline dividers, one blue accent, quiet type. It reads as one product, not an admin template.
3. **Command surface basics.** `Ctrl/⌘ K` (or the sidebar “Jump to…” button) opens a focused 560px quick switcher with focus trap, arrow keys, Enter, Escape, focus return, destination filter and record search across Jobs, Meetings and Trips.
4. **Keyboard care in lists and sheets.** `Escape` closes sheets, `j`/`k` and arrows move through desktop registers, focus rings are visible, dialogs trap focus, `Ctrl/⌘ Enter` submits Capture and meeting edits.
5. **Pointer feedback.** 73 `:hover` rules across the core stylesheets; job cards, meeting rows, register rows, sidebar items, calendar blocks and buttons respond on hover/focus.
6. **Analytics and Incoming.** Analytics uses the full canvas with readable two-column groups; Incoming lays proposal batches out in two columns.
7. **Calendar month.** Fits the available width well (1180px shell, readable day cells) and reads like a desktop calendar.
8. **Sheets are proper centred dialogs, not phone bottom sheets.** They are vertically centred, dim the page and trap focus; the content itself is good. The issue is their sizing and density on desktop, not their type.

---

## Screen-by-screen findings

Screenshots referenced below are in `docs/desktop-audit/evidence/<viewport>/<name>.png` (for example `1440x900/today.png`). Every state has a screenshot at all three viewports.

### 1. App chrome: sidebar, top bars, navigation, header

**Evidence:** `*/today.png`, `*/meetings-list.png`, `*/preferences.png`, `*/admin-overview.png`, `*/login.png`, `*/gear-menu.png`; metrics `metrics-*.json`.

What works:
- One persistent slim sidebar (208px) with product nav (Today, Incoming, Jobs, Meetings, Travel, Teams), quick switcher, Settings group (Patterns, Connections, Preferences, Account, Contact, Admin when allowed), Layout switcher, Log out and Tools/gear. Active state is clear; hover states are present.
- At 1440+ the shell is viewport-bounded (`height: 100dvh; overflow: hidden`) and the workspace panes scroll independently — no double scrollbars on workspace routes.
- `Today` has a focused header with day, date picker, capacity ring, “Close the day” and the Capture action.

What is wrong:
- **Sidebar does not fit common desktop heights.** Its content is **938px tall**. At 1280×800 and 1440×900 it is scrollable, and **Tools/gear sits below the fold** — at 800 high it is not visible at all. At 1920×1080 it fits. Evidence: sidebar height 800/900/1080 vs scrollHeight 938; bottom of `1440x900/today.png` cuts through “Tools”.
- **The logged-out screen renders the signed-in shell.** `AppChrome` returns `<DesktopSidebar />` whenever `isDesktop` is true, regardless of session. On `/app` with no session, the login card sits beside nav, Settings, “Log out” and the quick switcher. At 1920 the 400px login card floats in a huge empty canvas next to fake navigation.
- **Persistent bars stack on every surface.** The active-timer bar and travel-awareness banner sit above every page (about **120px** before content on Jobs/Meetings/Travel/Preferences/Account/etc.). On Today, the Today header adds another ~254px: **`#main-content` starts at y = 374 on all three widths** (374/900 = 42% of height at 1440×900, 35% at 1920×1080). The day board gets only **526px of visible height at 1440×900**.
- **Context strip is inconsistent.** It appears on Analytics, Preferences, Account, Contact and detail pages, but not on Today, Jobs, Meetings, Travel, Teams, Incoming or Admin, so the top of each surface starts at a different height and with different grammar.
- **Duplicated navigation on Settings routes.** The main sidebar already lists Patterns/Connections/Preferences/Account/Contact; Preferences adds a second sticky section nav, and Meetings/Jobs detail add third-level navigators. That is acceptable if the hierarchy is obvious, but the visual weight of the two left rails at 1920 is heavy.
- No “skip to main content” link was found; Tab starts at the top of the sidebar and walks all nav before reaching the page.

### 2. Today (`/app`)

**Evidence:** `*/today.png`, `*/today-scrolled.png`, `*/task-action-sheet.png`, `*/task-detail.png`, `*/task-detail-pane.png`, `*/capture-sheet.png`, `*/capture-review.png`, `*/quick-switcher.png`, `*/gear-menu.png`.

What works:
- Strong hierarchy: title, date, capacity ring, committed/workday-left readout, close-the-day, day board grouped into Morning/Midday/Afternoon/Evening with a timeline spine, load bars and counts. The Next task is clearly marked.
- Task rows are calm, readable and have hover/chevron affordances; dragging a task row between periods is supported on desktop, and dropping an email/file onto Today opens a review.
- Capture is a real primary button fixed bottom-right, and the day is readable without opening anything else.

Space use (measured):
- `.today-period-board` is **920px wide, left-aligned at x = 232**, at every viewport. Right-side empty space after the board: **128px at 1280** (main 1072), **288px at 1440** (main 1232), **768px at 1920** (main 1712) — i.e. **40% of a 1920 screen is blank on the right**, while the header/ring span wider than the board, so the two don’t line up.
- Today still needs scrolling at every width: board content is **1,270px tall inside the ≥1440 fixed shell** (526px visible at 1440×900, 706px at 1920×1080); at 1280 it is a 1,645px document. At 1440 the visible board shows Morning and part of Midday; Afternoon/Evening are below the fold. A desktop “what fits today” cockpit should show most of the working day, or use a second column (timeline + next/room/commitments).

Efficiency findings:
- **`Edit task details` opens a pane that starts at y = 1,549px in the viewport** (scrollY 0) at 1280, 1440 and 1920, after closing the action sheet. At 1440×900 the main scroll container is 526px tall; the pane is **1,063px tall and completely off-screen**. The user sees the sheet disappear and nothing happen. Evidence: `task-detail-pane.png`, `metrics-*.json` (`task-detail` → `.desk-pane-detail`).
- Clicking a task row opens a tall **560px dark action sheet** with six facet boxes, a full-width primary action, four equal period buttons, work-order buttons, carry, edit details and team. At 1440×900 the sheet overflows the viewport bottom (bottom row clipped in `1440x900/task-action-sheet.png`). Complete/Start is 2 clicks (row → action); there is no one-click check on the row.
- The detail pane itself (when scrolled to) is a good component: inline title input, notes, schedule, context — it should live in the right-side pane/inspector or scroll into view, not under the board.
- Keyboard: `j`/`k` + Escape move/open tasks via `useDesktopWorkspaceKeys`; `Ctrl/⌘ K` works; there is no shortcut for Capture, Complete, Start/Stop or moving between periods.

### 3. Capture (`Capture the day`)

**Evidence:** `*/capture-sheet.png`, `*/capture-review.png`.

What works:
- On desktop it is a centred **820px** dialog, not a bottom sheet. It traps focus, Escape closes it, `Ctrl/⌘ Enter` submits, and the review step shows editable proposals with dates/times.
- The Capture button is always available on Today; the sheet is visually consistent with the rest of the product.

What is wrong:
- **Height grows with the viewport instead of hugging content:** measured **820×752 at 1280×800**, **820×846 at 1440×900**, **820×1015 at 1920×1080**. At 1920 there is roughly **450px of empty paper** between the input area and the footer (see `1920x1080/capture-sheet.png`). At 1280 the sheet still takes almost the full height for a short form.
- It is still a phone-shaped, single-column form: no desktop optimisations such as side-by-side “what it will create” preview, date/time row laid out horizontally, or an anchored command-palette style near the top.
- **No global capture shortcut or persistent create control** on Jobs, Meetings, Travel, Preferences, etc. From any non-Today surface, capturing is: navigate to Today → click Capture → type → Review → Apply (4–5 actions).

### 4. Task detail, task action sheet, New job, Edit commitment (dialogs and sheets)

**Evidence:** `*/task-action-sheet.png`, `*/task-detail-pane.png`, `*/new-job-sheet.png`, `*/meeting-edit-sheet.png`.

- **Task action sheet:** 560px wide, dark, centred, tall; looks like a press-and-hold sheet enlarged for desktop. Works, but the period grid and metadata repeat what the task detail pane holds, and the bottom is clipped at 1440×900. See §2.
- **New job sheet:** 560×665 at 1440, single column. Fine form, but a 560px phone dialog floating in a 1440/1920 desktop leaves a lot of screen idle; fields that could pair (client + location, date + time) stay stacked.
- **Meeting edit sheet:** 560×704 at 1440, single column, same pattern. It is not a bottom sheet (good), but it is a phone-width form, not a desktop dialog. No inline edit on the Meeting Brief (Edit opens this sheet).
- **Task detail pane:** good fields; hidden below the fold as noted.

### 5. Meetings (`/app/meetings`, `/app/meetings/[id]`)

**Evidence:** `*/meetings-list.png`, `*/meeting-detail.png`, `*/meeting-edit-sheet.png`.

What works:
- At 1440/1920 this is a real workspace: register navigator (224px) with search, filters and counts → main canvas with the Meeting Brief and outcomes → 344px context inspector. At 1920 the canvas is 1,088px and uses the width well; at 1440 it is 608px and still comfortable. Panes scroll independently at ≥1440.
- Meeting detail has clear Brief facts, Next step actions and tabs in the inspector; hover/focus states are present; inspector can be resized by keyboard.

What is wrong:
- **No create action on Meetings.** The only primary action is “Capture on Today”, which leaves Meetings and opens Today’s capture (`components/meetings/MeetingsInstrument.tsx`). There is no “New meeting / Record” on the meetings list; the desktop `DesktopMeetingsHeader` with a Record button is not the header used by `/meetings`. Adding a meeting starts from Today capture instead.
- **At 1280×800 the inspector is no longer beside the canvas.** The workspace collapses to 196px register + 828px main, with `CONTEXT` inspector stacked full-width below. Meeting list becomes 1,302px tall and detail 1,396px, with a large blank `CONTEXT` heading visible at the bottom of the first viewport (`1280x800/meetings-list.png`).
- Minor repetition: the meeting navigator shows “Brief” as the section and again as a sub-heading (“Brief / Brief”); the list has a large empty area under three rows at 1920, which is acceptable with sparse data but the canvas does not use the room for anything (e.g., a compact timeline/next-meeting context).
- Inspector at 344px with 10–11px type is dense next to the huge blank canvas.

### 6. Calendar (`/app/calendar`)

**Evidence:** `*/calendar-day.png`, `*/calendar-week.png`, `*/calendar-month.png`.

What works:
- Desktop shell is capped at 1180px and centred; month view is strong (clean grid, readable chips, fits width at 1440 and 1920).
- Day view uses a two-column layout at ≥1080: timeline on the left, day summary/rail on the right. Layers and view controls are clear and have selected states.
- Week and month views are immediately readable; calendar is one of the calmer, more desktop-appropriate screens.

What is wrong:
- **Day view does not fit the viewport vertically.** `.calendar-shell` is **1,438px tall at every width**; at 1440×900 the scroll container is 775px and at 1920×1080 it is 955px, so only about 07:00–11:00/12:00 is visible before scrolling. A desktop day calendar should show the working day at a glance or scroll inside the timeline while keeping the day summary fixed.
- **Week view stacks four header/control bands** before the grid (title, view/nav toolbar, layer bar, day rail headers) — the actual grid starts around y ≈ 330 and shows only the first hours at 900/1080 height.
- Calendar is **not inside the desktop workspace frame**: no register/navigator or inspector; the `Today` sidebar item is highlighted as active on `/calendar` (because the calendar lens maps to Today), which is slightly confusing.
- 1280 width: shell is 1024 wide, side margins 24; day stage still two columns (timeline + 360 summary) making the timeline narrow.

### 7. Jobs (`/app/jobs`, `/app/jobs/[id]`)

**Evidence:** `*/jobs-list.png`, `*/job-detail.png`, `*/new-job-sheet.png`.

What works:
- Best example of desktop space use in the app. Register with search/filter counts → job cards with open-task count, context line, next task, evidence summary → context inspector. At 1920: 224 / 1088 / 344 with jobs-shell at 1056px; at 1440: 224 / 608 / 344 with jobs-shell 576px. Three columns read well; “New job” is one click in the main column hero (`data-testid="jobs-create-primary"`).
- Inspector has job sections and linked meetings; resize handle and keyboard resize exist; selection is URL-backed.

What is wrong:
- **At 1280×800 the inspector drops below the canvas** (same frame rule as Meetings): navigator 196 + main 828, page height 1,403px for the list and 1,698px for job detail. The inspector (including meetings/sections) is below the fold.
- Register typography is very small on a desktop monitor: labels are 9–11px (`.desk-jobs-register__heading>span` 9px; rows 11px; filters 10px). At 1920 the left register reads like fine print next to a 1,088px canvas.
- At 1920 job cards stretch to ~1,056px wide with lots of blank horizontal space in each card; a max-width or two-column card grid inside the canvas would read better.
- Job detail layout at 1440 is a 608px column in a 608px canvas, which works, but the top header still begins after the 120px global bars.

### 8. Travel (`/app/travel`, `/app/travel/[id]`)

**Evidence:** `*/travel-list.png`, `*/trip-detail.png`.

What works:
- Same strong three-pane frame: trip register (search, date picker, filters, “+ Plan a trip”) → main → “Travel at a glance” inspector (in motion / upcoming / completed / planned stops, position, day impact, daily movement). At 1440 and 1920 it fills the screen sensibly; trip detail is well structured inside the canvas.
- Readability and hover/focus states are consistent with Jobs and Meetings.

What is wrong:
- Same **inspector-below-canvas at 1280** issue: trip detail becomes a 1,782px document; the overview sits under the main canvas.
- At 1440 the main canvas is 608px wide; with one fixture trip it is mostly empty below the card — fine for sparse data, but it shows the canvas has no extra desktop affordance (e.g., map/timeline side-by-side) when the inspector is open.
- Register uses the same tiny 9–11px type as Jobs.

### 9. Analytics / Patterns (`/app/analytics`)

**Evidence:** `*/analytics.png`; metrics `analytics` (scroll height 1,525px at 1440/1920, inner viewport 738/955).

What works:
- One of the best uses of desktop width: full-width header, two-column content groups, charts/cards sized to the canvas, no cramped centred column. The learning content is presented with restraint (no gamified scoreboard feel).
- Good hierarchy between “what it has learned” and the estimate comparison; hover/focus states and contrast are good.

What is wrong:
- Still a long vertical scroll (1,525px) with sections stacked; at 1920 some lines run wide, but this is minor. Could add a sticky section jump or a two-column layout for lower sections.
- Shares the 120px global bar stack at the top.

### 10. Teams (`/app/teams`, `/app/teams/[id]`)

**Evidence:** `*/teams-home.png`, `*/team-detail.png`; `teams-home.css:13,45`; `team.css:16`.

What works:
- Copy and controls are clear, the card/fold pattern for team work is readable, and the empty/loading/error states are handled. At 1440 it reads cleanly.

What is wrong:
- **Hard-coded narrow centred column:** `width: min(760px, 100%); margin: 0 auto` at every width. At 1440, the content occupies about 760px of a 1,232px main area (~480px blank). At 1920, about **1,020px of the 1,712px main area is blank** (roughly 1,050px of the 1,920px screen after the sidebar). The page looks like a tablet card floating in a desktop monitor, and there is no multi-column use of the room (e.g., team summary + activity/assignments side by side).
- Uses the app-wide 120px top bars on top of that, so the content starts low and narrow.

### 11. Preferences (Settings) (`/app/preferences`)

**Evidence:** `*/preferences.png`; `preferences.css:188–199`.

What works:
- The in-page sticky section nav (196px) + content grid is sensible, and controls are consistent and labelled. At 1440/1920 the nav stays put while content scrolls.

What is wrong:
- **Single-column, extremely long:** `.prefs-page > .prefs-body` is `min(1180px, 100%)` centred, and the content is **~4,950px tall** at every width (inner viewport 738px at 1440 / 918px at 1920; side scrollbar appears at ≥1440 because `desk-main-body` scrolls). At 1920 the content still sits in a ~1180px centre column with ~270px blank on each side inside main, and every settings card is one stack.
- Large desktop opportunities are not taken: two-column settings groups (Appearance/Work hours | Home/Work/Task order), collapsible sections, or wider form rows. The page requires ~6–7 screens of scrolling on a 1080p monitor.
- The sidebar “Settings” group duplicates the in-page nav; the “Done” button is at the top-left of the page, far from the bottom of a very long form.

### 12. Account, Connections, Incoming, Contact

**Evidence:** `*/account.png`, `*/connections.png`, `*/incoming.png`.

- **Account:** readable max-width layout with section tabs; uses the width acceptably at 1440/1920. Shows an “Install Dokkit” card on desktop where installing a PWA is less relevant (minor). Section tabs are clear.
- **Connections:** one long single column (**2,786px tall** at 1440/1920) in ~980px of main; forms are large and airy, could be two-column for paired fields (address/sender rule, folder/routing rule) and section jump nav. The global 120px bars sit on top even though the page is unrelated to the active timer/trip.
- **Incoming:** two-column proposal card grid uses desktop width well; 1,319px tall at 1440/1920; good hierarchy.

### 13. Admin (`/app/admin`, `/app/admin/users`)

**Evidence:** `*/admin-overview.png`, `*/admin-users.png`; `app/admin/layout.tsx:70`.

**Critical finding:** Admin has **no stylesheet**. There are no `.adm-*` rules in any CSS file in the repo (`find app -name "*.css"` shows no admin CSS; `grep adm-shell app/*.css` returns nothing), and `app/admin/layout.tsx` renders `adm-*` class names without importing any admin CSS. Screenshots show unstyled browser-default lists/links/buttons/inputs, the admin navigation as a plain bulleted list, and no grid.

It is also mounted **inside the main Dokkit app shell** (because `app/admin/layout.tsx` lives under the root layout at line 72, `<div className="adm-shell">` and `AppChrome` renders the desktop sidebar for `isDesktop`), so the page shows the normal sidebar (Today, Incoming, Jobs, …, Preferences, Account, Admin) plus an unstyled admin sidebar buried in the content. At 1280×800 the app sidebar itself is cut off at the bottom (Layout/Admin partially visible) and the admin content starts below the travel banner. The admin overview content (metrics, panels, activity) is present in the DOM and the data loads correctly with complete fixtures, but the surface is not usable as designed.

### 14. Login, onboarding, welcome

**Evidence:** `*/login.png`, `*/onboarding.png`, `*/onboarding-errors.txt`, `*/welcome.png`.

- **Login (`/app` signed out):** the 400px auth card is clear (Google sign-in, password form, magic link/sign-up), but it renders **inside the desktop app shell** — sidebar nav, quick switcher, Settings links and a “Log out” button are visible while signed out. At 1920 the card is a tiny centred island in a large empty page. Inputs rely on placeholders (no visible labels).
- **Onboarding:** **fixed after this audit.** The three `useMemo` hooks (`todayCapacity`, `multiDayAllocation`, `captureContextSnapshot`) now sit above the early returns, and the setup is a standalone full-screen card on the shared tokens with a regression test (`desktop-batch-1.spec.ts` and the `onboarding` project). See `docs/ui-audit.md` Batch 10. The original finding was a React #300 crash for `settings.onboarded === false`; evidence is kept in `onboarding-errors.txt`.
- **Welcome (`/welcome`):** the public landing page is visually strong and uses width well (dark hero, two-column compare), but when opened while signed in it is rendered inside the desktop app sidebar. Its page height is 5,626px inside main. Not a core desktop app surface, but the shell/navigation treatment is the same signed-out chrome issue as Login.

### 15. Search and command surfaces

**Evidence:** `*/quick-switcher.png`, `*/quick-switcher-metrics.json`, `*/gear-menu.png`.

What works:
- Quick switcher layout is a clean 560px command dialog; list options are 48px, with glyph, label, description, group headings, keyboard footer hints; destinations filtered immediately; record search is debounced and bounded (6 per domain); Escape closes; focus returns to the trigger.
- Gear menu is available from the sidebar Tools area and from some surface headers; it opens a consistent settings menu.

What is wrong:
- **Overlay paint/clipping:** in every capture, the dim backdrop and dialog paint only in the top-left region (at 1440: dim region ~1000×375, dialog visibly cut off after the first few results; bottom and right of the page remain undimmed/uncovered). DOM measurement says the backdrop rect is the full viewport (1440×900, `position: fixed`, z-index 10000), and disabling `backdrop-filter` did not change it. The same clipping is present in the committed `docs/peak-evidence/sweep2-quick-search-fixed-1440.png`, so it is reproducible in this Chromium capture pipeline. **Verify in a normal browser;** if it reproduces, render the switcher through a document-level portal (outside `.desk-sidebar`) and drop the nested fixed overlay.
- **Search scope is navigation-only:** destinations + Jobs/Meetings/Trips. Tasks, task actions (complete, start, reschedule), “Capture a thought”, and settings values are not searchable or runnable. There are no recent items and no quick actions.
- At 1280 or 1440×900, the sidebar “Jump to…” button is in the sidebar between nav and Settings; at 800 height it is visible, but Tools/gear below it is not.
- `gearmenu` at 1440 opens upward from the sidebar bottom; it works but is cramped against the clipped sidebar footer.

---

## Cross-cutting: desktop efficiency

| Area | What exists | Measured / observed gap |
| --- | --- | --- |
| Keyboard shortcuts | `Ctrl/⌘ K` switcher; `Esc` close; `j`/`k`/arrows in workspace registers; `Ctrl/⌘ Enter` in Capture and meeting edit; arrow keys resize inspector | No shortcut for Capture, Complete, Start/Stop, new job/meeting, switching top-level surfaces, or opening task detail; no shortcut help overlay; no skip-to-content |
| Focus order | Dialogs trap focus, return focus; sidebar links first in tab order | Sidebar sits before main in tab order; long nav at 800 height requires scrolling while tabbing |
| Mouse hover / focus | 73 `:hover` rules across core CSS; visible focus rings; buttons/cards/rows respond | Some 9–11px register rows have small hit areas; bottom rows hidden by scroll |
| Right-click / long-hold | Row click opens the action sheet; context menus are explicitly `preventDefault`ed on Today rows, job rows, meeting links | No desktop context menu replacement; right-click does nothing on rows |
| Inline editing | Task title and notes editable inline in the TaskDetail pane; most other records use edit sheets | Job/meeting always open a modal edit sheet; no inline title/notes in Meeting Brief or job canvas |
| Bulk actions / multi-select | Incoming proposals support checkbox selection and batch approve | No multi-select or bulk complete/move/delete on Today, Jobs, Meetings or Travel |
| Drag and drop | Today tasks can be dragged between periods on desktop; dropping email/files on Today opens capture review; calendar moves use buttons/Alt+arrows | No visible drag handle or hint on Today rows; calendar cards set `draggable={false}`; no drag in Jobs/Travel lists |
| Quick add | Capture button on Today; “New job” on Jobs; “+ Plan a trip” on Travel | No quick add on Meetings; no inline quick-add on Today (`Ctrl+K` cannot create) |
| Search | Quick switcher (destinations + records); local search in Jobs/Meetings/Travel registers | No task search, no action search, no command creation |
| Resizing | Inspector resize 300–520 via pointer and arrow keys; width/open state persists | Only the inspector is resizable; workspace navigator fixed 224/196; no layout presets or sidebar collapse |
| Clicks to common jobs | See table below | Several core jobs take 2–4 actions plus navigation |
| Load / layout shift | Local build marker ready in 91–319ms with stubbed data | CLS at 1280×800: Today **0.191**, Jobs **0.198**, Meetings **0.193**, Travel **0.184**, Calendar **0.082**, Analytics **0.080** (poor >0.1). Shifts came from `.instrument-shell` and `.desk-sidebar-nav` as content filled in. |
| Large data sets | Code maps all rows/tasks in Today boards and registers; no virtualisation library in `package.json` | Risk of long pages and slow first render with hundreds of tasks/jobs; not measured with a large dataset |

### Clicks to common jobs (desktop, from the default signed-in state)

| Job | Path now | Actions (approx.) | Notes |
| --- | --- | --- | --- |
| Capture a thought | Today → Capture → type → Review → Apply | 1 click to open + 2 to commit (3 total) | From other surfaces: navigate to Today first (4–5) unless the user presses nothing — no global shortcut |
| Complete a task | Click task row → “Mark as done” | 2 clicks | No row checkbox; tall action sheet opens first |
| Start/stop a task | Click task row → Start/Stop | 2 clicks | Same sheet |
| Reschedule to a period | Row → choose Morning/Midday/Afternoon/Evening or Move earlier/later | 2–3 clicks | Detail pane has Schedule but is off-screen below board |
| Open a job | Today row job link → job; or Jobs → card | 1 from Today, 2 from nav | Good once in the 3-pane workspace |
| Add a meeting | Meetings has no create button; primary links “Capture on Today” | 1 click to leave + Today capture (3) | No dedicated New meeting action on Meetings; NewMeetingSheet is wired to email-drop capture |
| New job | Jobs → “New job” → fill → create | 1 click to open | Good |
| Search / jump | `Ctrl/⌘ K` or sidebar “Jump to…” | 1 key | Destinations + jobs/meetings/trips only |
| Open task details | Row → “Edit task details” | 2 clicks + scroll ~1,000–1,550px | Pane opens below the fold at y=1,549 |

---

## Cross-cutting: consistency

- **Widths are inconsistent by surface:** Today board 920px left-aligned; Calendar 1180px centred; Teams and Team detail 760px centred; Preferences 1180px centred; Connections ~980px; Account max-width; workspace surfaces fill available width; Analytics/Incoming full width. There is no shared “desktop content width” rule.
- **Header behaviour differs:** Today has its own large header inside the scroll body; Jobs/Meetings/Travel have an instrument hero inside the workspace main; Analytics/Preferences/Account get a small `DesktopContextStrip`; Teams/Incoming have their own page headers; Admin has none. Starting y and type scale change between routes even at the same width.
- **Type scale stays mobile-sized on desktop:** 9–11px mono labels and 10–11px register text are used in wide desktop panes (Jobs/Meetings/Travel registers), while page bodies use 13–15px. At 1920 the registers look under-scaled.
- **Sheet widths:** 560px for task action, new job, meeting edit; 820px for Capture. All use the same single-column mobile form, so on desktop they are centred phone forms rather than purpose-built desktop dialogs.
- **Chrome weight:** the global timer bar and travel banner appear on every route, including Preferences, Account, Connections and Admin, even when unrelated; the Today header and page hero stack underneath them.

---

## Ranked top fixes

Ranked by user impact on desktop, then value for effort. Effort: **S** = small, **M** = medium, **L** = large.

| # | Priority | What is wrong | Why it matters | Fix | Effort | Evidence / files |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | **P0** | Onboarding crashes for not-onboarded users with React #300 | New desktop users never reach the app; the onboarding surface is completely unusable | Move the three `useMemo` hooks (`todayCapacity`, `multiDayAllocation`, `captureContextSnapshot`) above the `if (!session)` / `if (showOnboarding)` early returns, and add a regression test that renders Today with `onboarded: false` | S | `*/onboarding.png`, `*/onboarding-errors.txt`, `components/today/TodayPage.tsx:2570,2621,2680,2729`, `HOTFIX.md` |
| 2 | **P0** | Admin has no CSS and sits inside the signed-in app shell/sidebar | Admin is unreadable and unusable at every desktop size; a real desktop admin surface is expected to be dense and clear | Add/import a dedicated admin stylesheet (`.adm-*` layout: top bar, 240px sidebar, content grid), give Admin its own layout that does not render the Dokkit app sidebar, and check at 1280/1440/1920 | M | `*/admin-overview.png`, `*/admin-users.png`, `app/admin/layout.tsx:72` (`.adm-shell`), no admin CSS in repo |
| 3 | **P0** | Signed-out login shows the desktop sidebar, quick switcher, Settings and “Log out” | Confusing and looks broken on first contact; a signed-out user can see navigation that does not work | Render the desktop shell/sidebar only when a session exists; keep AuthScreen (and Welcome) on a clean standalone background | S | `*/login.png`, `components/AppChrome.tsx` desktop branch, `components/DesktopSidebar.tsx` |
| 4 | **P0/P1** | “Edit task details” opens the detail pane at y=1,549px, off-screen, after closing the action sheet | The main way to edit a task appears to do nothing; adds a blind 1,000px+ scroll on every use | Open task detail in the right-side pane/inspector (or as a desktop dialog) beside the board, or scroll and focus it after opening; keep the selected task visible | S/M | `*/task-detail.png`, `*/task-detail-pane.png`, `metrics-*.json` (`task-detail`), `components/today/TodayPage.tsx`, `components/TaskDetailSheet.tsx` |
| 5 | **P0/P1** | Quick-switcher overlay paints clipped to the top-left region (dim + dialog cut off after first results) in every capture and in the repo's committed evidence | The command surface is a highlight of the desktop build; if it clips in a normal browser it blocks navigation and looks broken | Verify in a normal browser; if reproduced, portal the dialog/backdrop to `document.body` (outside `.desk-sidebar`), avoid nested fixed inside the scrollable sidebar, and add a visual regression test for the full overlay | S/M | `*/quick-switcher.png`, `quick-switcher-metrics.json`, `docs/peak-evidence/sweep2-quick-search-fixed-1440.png`, `components/DesktopQuickSwitcher.tsx`, `app/shell.css:1138` |
| 6 | **P1** | Today board is fixed at 920px, left-aligned: 288px blank right at 1440, **768px (40%) at 1920**; persistent chrome + hero push the board down to y=374, leaving 526px of board at 1440×900 | Today is the primary surface; the app’s core question (“what fits today?”) is squeezed into a phone-width strip and requires scrolling the day | Make the Today content max-width responsive (e.g. centre/raise to 1200–1360px at ≥1440) and use a second column for the timeline + next/room/commitments; slim the sticky header (compact hero on desktop) and move the timer/travel banners out of the flow or collapse them | M/L | `*/today.png`, `*/today-scrolled.png`, `metrics-*.json` (`today`), `app/surfaces.css:1508`, Today layout rules in `app/shell.css` / `app/surfaces.css` |
| 7 | **P1** | Workspace inspector drops below the canvas below 1440px (i.e. at 1280×800) | A very common laptop width loses the three-pane benefit: register + canvas only, CONTEXT stacked underneath, page grows to 1,300–1,800px | Lower the three-pane breakpoint to ~1180–1200px (or allow the inspector as a collapsible right drawer at 1100–1439) instead of stacking it in flow | M | `1280x800/meetings-list.png`, `1280x800/jobs-list.png`, `1280x800/trip-detail.png`, `app/shell.css:623–640`, `docs/DESKTOP_WORKSPACE_ARCHITECTURE.md` |
| 8 | **P1** | Sidebar content is 938px tall; at 800/900 height Tools/gear is cut off or hidden and the nav scrolls | Desktop users cannot reach the gear menu without scrolling the rail; the sidebar looks broken at the bottom edge | Tighten sidebar vertical rhythm / reduce item heights (42 → 36px on desktop), collapse secondary groups, keep the Tools row pinned and always visible | S | `*/today.png` (bottom edge), `metrics-*.json` (`desk-sidebar` h 800/900 vs scrollH 938), `app/shell.css:216` |
| 9 | **P1** | Teams home/detail lock to a 760px centred column at all widths; Preferences stays a 1,180px single column ~4,950px tall; Connections is a ~2,786px single column | These are desktop screens with huge unused side columns and long scrolls; they feel like tablet layouts stretched out | Let Teams use a two-column desktop layout (summary/board + activity/people) with a wider max-width (~1200–1280); make Preferences and Connections two-column at ≥1280 (paired cards/fields), add collapsible sections or wider grouping | M | `1920x1080/teams-home.png`, `1440x900/teams-home.png`, `*/preferences.png`, `1440x900/connections.png`, `app/teams/teams-home.css:13,45`, `app/teams/[teamId]/team.css:16`, `app/preferences/preferences.css:188–199` |
| 10 | **P1** | Capture sheet grows to 820×1015 at 1920 (about 450px of empty paper); New job / Edit meeting stay 560px single-column phone dialogs | Sheets dominate or float in dead space on large monitors; forms that could be two columns are stacked | Size the Capture sheet to its content (max-height with internal scroll, not viewport-scaled height), align it near the top on desktop, and use a 640–720px two-column desktop dialog for New job / Edit meeting (or a side panel) | M | `*/capture-sheet.png`, `*/capture-review.png`, `*/new-job-sheet.png`, `*/meeting-edit-sheet.png`, `components/CaptureSheet.tsx`, `components/JobSheets.tsx`, `components/meetings/MeetingEditSheet.tsx`, capture-sheet rules in `app/surfaces.css` |
| 11 | **P1** | No “New meeting / Record” action on the Meetings list — its primary button sends the user to Today capture | Adding a meeting, a core job, has no direct desktop entry point on the Meetings surface | Add a Record/New meeting primary in the Meetings desktop header that opens the existing NewMeetingSheet (or meeting capture), keeping “Capture on Today” secondary | M | `*/meetings-list.png`, `components/meetings/MeetingsInstrument.tsx`, `components/MeetingSheets.tsx`, `components/DesktopMeetingsHeader.tsx` |
| 12 | **P1** | Calendar day view is 1,438px tall and overflows every desktop viewport; week view stacks four header bands before the grid | The day view can’t show a working day at a glance; scrolling moves the header/summary away | Fit the working day to the viewport with an internal timeline scroll and a compact hour scale option; collapse the layer bar/date rail in week view and keep the day summary sticky | M | `*/calendar-day.png`, `*/calendar-week.png`, `metrics-*.json` (`calendar-day` scrollH 1438 vs inner 775/955), `app/calendar/calendar.css:1188–1260` |
| 13 | **P1** | Task action sheet is a tall 560px phone panel (bottom clipped at 1440×900); completing/starting requires opening it first | Every task action costs 2 clicks and a large overlay covers the day; no quick complete | Put a one-click complete/start checkbox or hover action on desktop task rows; make the secondary actions a compact popover/context menu or reuse the right-side task pane | M | `*/task-action-sheet.png`, `*/today.png`, `components/today/TodayPeriodBoard.tsx`, `components/today/TodayPage.tsx` |
| 14 | **P1** | Persistent timer and travel bars stack above every surface (~120px; Today 374px before content) | Wastes vertical space on every page and pushes work down on laptops; they show even on Settings/Admin | Show contextual bars only when relevant/active; on desktop make them compact (single line) or collapsible; keep Today’s compact header inside the scroll or sticky slim | S/M | All `*/…` screenshots top edge, `components/AppChrome.tsx`, shell rules in `app/shell.css` |
| 15 | **P2** | Limited keyboard/command actions: no global Capture shortcut, no shortcut help, no action search, no right-click menu, no bulk actions outside Incoming | Power desktop use stays slower than it should be; repeated tasks remain mouse-heavy | Add global shortcuts (e.g. `c` capture, `g` then surface, `/` search, `?` help), make quick switcher run actions (complete/start/capture) not just navigate, add right-click context menus, add multi-select/bulk actions on Today/Jobs/Meetings | L | `components/DesktopQuickSwitcher.tsx`, `components/today/TodayPage.tsx`, grep of context menus; `*/quick-switcher.png` |
| 16 | **P2** | Page-load layout shift is high at 1280×800 (CLS ~0.19 on Today/Jobs/Meetings/Travel) | Visible jump as the shell/sidebar and content fill in makes the product feel less solid; also hurts perceived speed | Reserve stable heights for the shell/sidebar and hero, render a skeleton/placeholder for the workspace, and avoid changing the shell when settings/entitlements resolve | M | `load-metrics-1280x800.json` (CLS 0.1911 Today, 0.1977 Jobs, 0.1925 Meetings, 0.1835 Travel, 0.0824 Calendar, 0.0803 Analytics; shift sources `instrument-shell`, `desk-sidebar-nav`) |
| 17 | **P2** | Long lists have no virtualisation or pagination in Today/registers | At real data volumes the board and registers may become long and slow | Add windowing or paginated/load-more lists for tasks, jobs, meetings and trips; cap register rendering while keeping search | L | `components/today/TodayPeriodBoard.tsx`, `app/jobs/page.tsx`, `app/meetings/page.tsx`, `app/travel/page.tsx`; no virtualisation package in `package.json` |
| 18 | **P2** | Inconsistent widths, header grammar and desktop type scale across surfaces; 9–11px register text at 1920 | The app still feels like separate phone pages on wide monitors rather than one desktop system | Define shared desktop max-widths and header bands; step register/body type up at ≥1440; align Today board, Calendar, Teams, Preferences and workspace paddings to one scale | M | `*/today.png`, `*/calendar-day.png`, `*/teams-home.png`, `*/preferences.png`, `*/jobs-list.png`, `app/shell.css`, `app/surfaces.css`, `app/meetings/meetings.css` |

Small polish items worth noting but not ranked: duplicate “Brief” heading in the meeting navigator; `Today` sidebar item appears active while on Calendar; Account shows an “Install Dokkit” card on desktop; the 560px quick-switcher/gear menu is still tiny relative to a 1920 canvas; Welcome renders in the app shell when signed in.

---

## Evidence index

All files are committed under `docs/desktop-audit/evidence/`.

| Viewport | Screenshots | Notes |
| --- | --- | --- |
| `1280x800` | 32 PNGs: `today`, `today-scrolled`, `task-action-sheet`, `task-detail`, `task-detail-pane`, `capture-sheet`, `capture-review`, `quick-switcher`, `gear-menu`, `meetings-list`, `meeting-detail`, `meeting-edit-sheet`, `calendar-day`, `calendar-week`, `calendar-month`, `jobs-list`, `job-detail`, `new-job-sheet`, `travel-list`, `trip-detail`, `analytics`, `teams-home`, `team-detail`, `preferences`, `account`, `incoming`, `connections`, `admin-overview`, `admin-users`, `welcome`, `login`, `onboarding` | `metrics-1280x800.json`, `login-metrics.json`, `onboarding-metrics.json`, `onboarding-errors.txt`, plus `load-metrics-1280x800.json` |
| `1440x900` | Same 32 PNGs | `metrics-1440x900.json`, `login-metrics.json`, `onboarding-metrics.json`, `onboarding-errors.txt`, `quick-switcher-metrics.json` |
| `1920x1080` | Same 32 PNGs | `metrics-1920x1080.json`, `login-metrics.json`, `onboarding-metrics.json`, `onboarding-errors.txt`, `quick-switcher-metrics.json` |

Key geometry summary (from the captured runs):

| Measure | 1280×800 | 1440×900 | 1920×1080 |
| --- | --- | --- | --- |
| Sidebar | 208 × 800 (scrollH 938) | 208 × 900 (scrollH 938) | 208 × 1080 (fits) |
| Main area width | 1,072 | 1,232 | 1,712 |
| Today board width / x | 920 / x 232 | 920 / x 232 | 920 / x 232 |
| Blank right of Today board | 128 | 288 | 768 (40% of viewport) |
| `#main-content` top / visible height (Today) | y 374 / 1,270 (document scroll) | y 374 / 526 (inner scroll, content 1,270) | y 374 / 706 (inner scroll, content 1,270) |
| Jobs/Meetings/Travel panes | 196 + 828, inspector stacked below | 224 + 608 + 344 | 224 + 1,088 + 344 |
| Calendar shell | 1,024 × 1,438 | 1,180 × 1,438 | 1,180 × 1,438 |
| Teams/Team detail content | 760 centred | 760 centred | 760 centred |
| Preferences body height | ~4,950 | ~4,950 | ~4,950 |
| Capture sheet | 820 × 752 | 820 × 846 | 820 × 1,015 |
| Edit dialogs (new job / meeting edit) | 560 wide | 560 wide | 560 wide |
| Quick-switcher dialog | 560 × 576 | 560 × 620 | 560 × 620 |

---

## Method notes and caveats

- **Data:** all screens use the repo's visual fixture day (Monday 2 March 2026, Europe/London) with stubbed auth/REST and complete admin/team fixtures. Empty/sparse areas in screenshots reflect one seeded day (one trip, three meetings, four jobs), so absence of content is not itself a finding; fixed widths, alignment and scroll heights are.
- **Screenshots:** Chromium headless shell 159, Linux, light theme, device scale 1, animations disabled during capture. The quick-switcher overlay clipping is reproducible in these captures and is present in the repo's earlier committed evidence; confirm once in a normal desktop browser before fixing.
- **CLS:** measured in the 1280×800 fixture run with a `PerformanceObserver` for `layout-shift`; local stub backend, local fonts. It proves shift sources and relative order, not production network timing.
- **Not exercised in this pass:** dark theme, mid/right-click menus (none exist), real multi-user/team data volumes, real Supabase/Stripe latency, mobile layouts (unchanged; out of scope), and the `/dev/*` preview routes.

---

## Follow-up: desktop experience pass (26 December 2026)

This pass acted on the desktop findings above. Phone layouts are unchanged; the three-pane Jobs, Meetings and Travel workspaces, Help, walkthrough, trade welcome and billing were kept.

### What changed per screen

- **Today (≥1280px):** the timeline now sits beside a 320–360px sticky context pane ("Next and open work") with What's next, Coming up and Open work. The pane stops above the Capture button, has its own scroll and its own 44px targets. Opening a task detail hides the pane and lets the existing right-hand task pane take over. Phone Today is untouched.
- **Task detail (Today desktop):** URL-backed with `?task=<id>&open=1`. Refresh keeps the pane, switching tasks replaces the history entry, and Back or Esc closes it and clears the URL. Focus returns to the open task's row (including after arrow-key switching). Esc dismisses the pane without running the save/review path; the Close button still saves.
- **Jobs / Meetings / Travel:** registers and navigators support ArrowUp/Down, Home/End and Enter; focus rings and selection states are consistent; the active meeting now shows in the related-meetings navigator.
- **Capture and overlays:** the floating Capture control keeps an 80px+ reserved strip below Today content; no pane row sits under it. Workspace sheets keep their measured desktop widths.
- **Other surfaces (Calendar, Teams, Help, admin, quick switcher, gear menu):** audited at 1280–2560; layouts and the desktop sidebar were already sound and were left as they were.
- **Motion:** short (140–200ms) fades and row/selection transitions using the existing easing and tokens, all switched off under `prefers-reduced-motion`. No transform is put on workspace roots, so fixed sheets keep the viewport as their containing block.

### Tests added or updated

- `tests/visual/desktop-pass.spec.ts` (project `desktop-pass`): Today timeline + context pane at 1280/1440/1728/1920/2560, phone single column, task pane deep link/refresh/Back/Esc/focus return, arrow-key flow, Jobs and Meetings list/detail panes with Back and keyboard flow, reduced motion, screenshot baseline.
- `lib/today/__tests__/taskPaneUrl.test.ts`, `lib/desktop/__tests__/listKeyboard.test.ts`, `components/today/__tests__/TodayLiveShell.test.tsx` (existing), `tests/visual/desktop-batch-2.spec.ts` (Today at 1920), `tests/visual/onboarding.spec.ts` (scoped task text), updated Today 1440 baselines (`today-capture`, `today-meetings-polish`).

### Still weak / known limits

- Jobs and Meetings rows keep the native link right-click menu; no custom "..." context menu was added there (Today rows already had one).
- The related-meetings navigator only has siblings when the fixtures share a job; the active-row style is covered by code and direct-link tests, not by a multi-meeting fixture screenshot.
- Today context pane height is tuned to the current header height (`calc(100dvh - 470px)`); a much taller Today header would need that value revisited.
- A phone-width dark Jobs baseline is occasionally sensitive to top-bar text wrapping under heavy parallel load; it passes alone and on CI's two-worker run.
- Visual evidence is still the fixture day with a stubbed backend and local fonts, not live data.

---

## Follow-up: second desktop space pass (26 December 2026)

Small screen-space changes at desktop widths only, judged per screen. Phone and portrait styles are unchanged.

### What changed per screen

- **Patterns / Analytics (≥1280px):** the shell gets the shared desktop measure plus 12px outer padding on each side (1,368px max) so the header and lesson cards line up with other desktop pages. Lesson cards now sit in two columns; the empty-state card stays capped at 820px so its reading measure does not stretch. The Intro copy was not widened.
- **Help (≥1280px; 3 columns from ≥1600px):** the page widens from the old 900px measure to the shared desktop width, tutorials use two columns at 1280/1440 and three from 1600 up (six cards fit two rows at 2560), and the hero keeps a 72ch reading measure.
- **Preferences (≥1280px):** the Close / Preferences header now shares the centred body width, so the title and Close button align with the settings content instead of stretching to the edge on wide screens.
- **Account:** the portal uses the shared desktop width (`--desktop-content-max`, 1,320px) instead of its old 1,160px cap. At 1440 it was already bounded by the available column, so only wider screens change.
- **Incoming:** the review queue uses the shared desktop width instead of its old 980px cap, so two-column cards and the information list use the same measure as Account and Connections.
- **Calendar (≥1800px):** the calendar shell widens to a 1,680px cap, matching Today's ultrawide cap, so the day grid and the day rail get room at 1800 and 2560. Below 1800 the 1,320px cap is unchanged.
- **Jobs / Meetings / Travel workspaces (≥1800px):** the navigator/register column grows from 224px to 260px so record names fit on one line instead of wrapping at 1800 and 2560. The detail pane keeps the remaining width.
- **Left as they were:** Today, Jobs/Meetings/Travel three-pane layout at 1280–1440, Teams, Connections, Capture sheets, quick switcher, gear menu, Contact (reading-form cap), and the settings content layouts.

### Tightened or removed

- No new boxes, cards or data were added. The only wide-screen changes are width caps, column counts, header alignment and the workspace register width; no chart, card or row is stretched to fill space.

### Tests added or updated

- `tests/visual/desktop-pass.spec.ts`: new assertions across 1280, 1440, 1800 and 2560 for Help width and 2/3-column tutorials, Patterns width and two-column cards, Preferences header/body alignment, Account and Incoming shared width, Calendar width at 1800/2560, workspace register width at 1800/2560, and no horizontal overflow; phone checks at 390x844 keep single columns and full-width pages.
- New baselines in `tests/visual/__screenshots__/desktop-pass.spec.ts/`: `help-desktop-2560`, `patterns-desktop-2560`, `preferences-desktop-1800`, `calendar-desktop-1800`, `jobs-register-1800`.
- Regenerated 1440 baselines for changed screens: `surfaces.spec.ts` (`analytics`, `incoming`, light and dark), `calendar-connections-incoming.spec.ts` (`incoming`, light and dark), and `analytics-teams-public.spec.ts` (`analytics`, light and dark). `preferences` and `account` 1440 baselines did not change because those widths were already bounded by the available column.
- Local verification: typecheck, CSS cascade audit and Vitest pass; full Playwright run (395 tests, 2 workers) had only the expected `analytics-teams-public` 1440 baseline diffs, which were regenerated, and one unrelated dark 360 Jobs baseline flake that passed on rerun (4/4 baseline tests in `jobs-capture`). The `analytics-teams-public` visual baselines test then passed without updates.
