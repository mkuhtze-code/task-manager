# Mobile landscape and Android home screen widgets

Study only, December 2026. No app code was changed.

## Short version

- The installed web app (PWA) is locked to portrait by the manifest. In a browser tab it rotates, but the layout uses width-only breakpoints, so a phone in landscape is treated partly as a tablet or desktop.
- The main landscape problems are short height, a hidden bottom dock at 768–959px wide, the floating Capture button, tall sheets with the keyboard open, and tall calendar drawings.
- Landscape is worth fixing for Today and the Calendar day view. Month, the day dial and edit forms should stay portrait.
- A PWA cannot add Android home screen widgets. Widgets need native Android code.
- The repository already contains a native Kotlin/Compose app in `android/` that uses the same Supabase account. It has no widgets yet.
- Best order: cheap landscape survival fixes, then a native widget foundation with a next-task/widget and a capture shortcut. Skip travel and dense list widgets for now.

## What exists today

### Web app and PWA

- Routes live under `/app` (`next.config.mjs` has `basePath: '/app'`).
- `public/manifest.json` sets `display: "standalone"`, `start_url: "/app"`, scope `/app/`, icons, and one shortcut: **Add task** to `/app?capture=1`. Today reads `capture=1` and opens Capture.
- The manifest sets `"orientation": "portrait"`. An installed PWA should not rotate to landscape. A browser tab still rotates.
- `app/layout.tsx` exports only `themeColor`. There is no `viewport-fit=cover`, so `env(safe-area-inset-*)` values are normally zero and side notches are not handled.
- `public/sw.js` is a service worker (v11). It caches the app shell and runtime assets, serves `/app/offline.html` when offline, and handles web push, FCM notifications and the active-task timer notification. Registration happens from `OfflineSyncBootstrap`.
- The Account page handles `beforeinstallprompt` and shows an Install button. This is a normal installable PWA, not a store app.

### Layout today

- Mobile shell: `AppChrome` uses `useSurfaceMode`. The shell switches to desktop at width **960px** (`DESKTOP_MIN_WIDTH_PX`). Below that it renders the mobile frame, `SystemDock` (Today, Jobs, Meetings, Travel) and, on Today/Meetings/Calendar, the floating `SurfaceCapture` button.
- The mobile dock is fixed at the bottom, minimum height 76px, plus bottom safe area. The Capture button is fixed at the bottom-right, 52px tall, 96px above the bottom. Pages with Capture get `184px + safe-area` bottom padding.
- CSS breakpoints are width-only. In `app/shell.css`, `@media (min-width: 768px)` hides `.ins-system-dock` and moves `.surface-capture-fab` to 24px from the corner. This disagrees with the 960px React breakpoint.
- Capture uses `CaptureSheet`: base sheet is bottom-aligned, `max-width: 600px`, `max-height: min(92dvh, 900px)`. At `max-width: 520px` it becomes a 96dvh tall sheet. At `min-width: 768px` it is a centered dialog, width up to 820px. The text area has `min-height: 142–144px`. Only `GearMenu` listens to `window.visualViewport`; Capture and task sheets do not.
- Calendar day is a timeline with `--calendar-hour: 56px` (60px at 900px and up). An 8-hour day is about 448px tall before the header, day rail, toolbar, layer bar and all-day band. Month cells are at least 88px tall on phones, so 5–6 rows are about 440–528px.
- Meeting and commitment phone sheets fill `100dvh` only below 768px width. There are 2D maps (`MapView`) and the full-screen `DayDial` ring sheet, but no 3D or WebGL screens.

### Android client that already exists

- `android/` is a standalone Kotlin + Jetpack Compose app (`com.dokkit.app`, minSdk 26, targetSdk 36), not a WebView or wrapper.
- It uses the same Supabase project with the public anon key and row-level security. It has email/password sign-in, Today open-task list, simple capture, Start/Stop, Complete, a read-only Travel overview and a Jobs placeholder.
- Capture is a direct insert of the raw text as a 15-minute task due today (`NativeTodayRepository.captureTask`). It does not run the web Capture interpreter.
- `AuthRepository` has magic-link/Google hooks, but `AndroidManifest.xml` has no OAuth/OTP deep-link intent filter and `MainActivity` does not call `handleDeeplink`.
- CI (`.github/workflows/main.yml`) runs Android unit tests, builds a debug APK and attaches it to tag releases. There is no release signing or Play Store listing.
- The repo cannot tell which client is on the owner's phone: installed PWA, browser tab, or the debug APK. An older audit also found a Vercel project named `task-manager-capacitor-test`, but no Capacitor source is in this repo.

## 1. Horizontal viewing

### What goes wrong on a phone in landscape

Assume a typical phone at about 844 × 390 CSS pixels in a browser, or lower with browser bars.

1. **Installed app: no landscape at all.** `orientation: portrait` blocks rotation.
2. **Chrome tab: width breakpoints misfire.** At 768–959px wide the React shell is still handheld, so the dock is rendered, but CSS hides it. The bottom nav disappears while the Capture button stays. At 960px and wider (large phones, foldables, tablets), the desktop rail and desktop workspace appear in a 390px-tall window.
3. **Very little content height.** Dock (~76px) plus Capture button (~52px plus gap) reserve about 180px, before browser chrome. The workspace padding that lets the last card scroll clear is 184px, nearly half the screen. With an active timer or Incoming signal, Today's header, capacity block and period selector fill most of the viewport. The first task is below the fold.
4. **Floating Capture sits over content.** On Today, Meetings and Calendar the FAB covers the lower-right list or timeline. In landscape the FAB is close to the dock or, at ≥768px, sits alone in the corner.
5. **Capture and the keyboard.** At 844px wide the ≤520px full-height sheet rule no longer applies. The sheet is capped at 92dvh (~359px) while the text area, header and sticky footer already need most of that height. The keyboard shrinks or covers the remaining area, and nothing scrolls the focused field into view. The Dock button can be hidden behind the keyboard.
6. **Calendar.** The day timeline needs 450–675px of vertical height; only one to three hours fit below the header in landscape. Month is a tall grid. Week scrolls inside its stage, which works but is tight. At ≥900px the day summary becomes a 360px side panel, which is helpful only if the timeline is also shortened and the dock does not eat the width.
7. **Today.** The date heading is up to 2.8rem, with the period selector below it. This is designed for 844px of height, not 390px. A two-pane layout would use the width much better.
8. **Meetings, Jobs, Travel.** List screens survive with scrolling. Detail and record sheets (forms, notes, photos, capture dock) are designed around full-height portrait sheets and two-column forms that switch on width; landscape is cramped, especially with the keyboard. The 2D map and DayDial ring are better in portrait or full-screen landscape without the dock.

### Options

| Option | What it gives | Cost | Screens |
| --- | --- | --- | --- |
| Make layouts survive short heights | Dock stays, compact header, smaller FAB or dock action, shorter sheets, safe-area insets | Low–medium | All mobile screens |
| Two-pane landscape for Today | What-next/task list on one side, selected task or day plan on the other | Medium | Today, task detail |
| Two-pane landscape for Calendar day | Timeline beside the day agenda/detail, like the existing ≥1080px rule but for short landscape | Medium | Calendar day; maybe Meetings list/detail later |
| Proper desktop layout in landscape | Do not do this | — | Wrong tool for a 390px-tall window |

Keep these portrait (or show a quiet "rotate back" hint): Calendar month, DayDial, sign-in/onboarding, settings/preferences forms, meeting evidence capture, Travel day editing. Allow landscape for Today, Calendar day, Meetings list, Jobs list and read-only detail views.

### Concrete rules

1. **Unlock rotation only after layout fixes.** Remove `"orientation": "portrait"` from the manifest (or use `"any"`), otherwise landscape cannot be tested in the installed app.
2. **Enable safe areas.** Add `viewportFit: 'cover'` to the `viewport` export in `app/layout.tsx` (Next.js viewport metadata). Consider `interactiveWidget: 'resizes-content'` so the keyboard shrinks layout height instead of overlaying fields. Define and use:
   ```css
   :root {
     --safe-top: env(safe-area-inset-top, 0px);
     --safe-right: env(safe-area-inset-right, 0px);
     --safe-bottom: env(safe-area-inset-bottom, 0px);
     --safe-left: env(safe-area-inset-left, 0px);
   }
   ```
   Apply left/right insets to the dock, FAB, sheets, workspace padding and full-screen overlays. In landscape the notch is on a side, not the bottom.
3. **One breakpoint authority.** Tie dock/capture visibility and desktop padding to `html[data-surface="desktop"]` rather than `@media (min-width: 768px)`. Also make `useSurfaceMode` require enough height (for example width ≥960 and height ≥520), or update the media query, so a 390px-tall phone never becomes desktop. Add a short-landscape override that keeps the handheld shell.
4. **Short-height rules.** For example:
   ```css
   @media (orientation: landscape) and (max-height: 480px) {
     .ins-system-dock { min-height: 56px; }
     .experience-mobile-frame__workspace[data-surface-capture="true"] {
       padding-bottom: calc(132px + var(--safe-bottom));
     }
     .today-day-object-header__date h1 { font-size: 1.6rem; }
     .today-day-object-header { padding-block: 8px; }
   }
   ```
   Keep touch targets at 44px. Do not only shrink controls; reduce empty vertical space first.
5. **Bottom nav and Capture in landscape.** Keep the dock (compact, 56px, labels hidden below 480px height or icons plus short labels). Prefer moving Capture into the dock action slot: `SystemDock` already accepts `onAdd`/`addLabel`; pass it in short landscape and hide `.surface-capture-fab`. That removes one floating layer. A 56px left rail is the alternative if vertical space is still too tight, but it needs a two-pane layout to pay off.
6. **Sheets in landscape.** Let sheets use nearly full height and width (safe insets included), with a fixed header, a scrolling body (`min-height: 0; overflow-y: auto`) and the primary action kept above the keyboard. Add `scrollIntoView` on focus or a small `visualViewport` helper, shared with Capture. Consider a side-by-side layout for Today two-pane and a compact side sheet for task detail.
7. **Today and Calendar two-pane.** Use `(orientation: landscape) and (min-height: 320px) and (max-height: 500px)` or a width/height ratio. Today: list/what-next left, selected task right. Calendar day: timeline left, day summary right. Both should scroll independently (`min-height: 0`).
8. **Testing.** Existing Playwright visual tests run at 390 × 844 only. Add 844 × 390 and 740 × 360, plus 932 × 430. Check: dock visible and reachable, Capture not covering content, last card scrolls clear, no horizontal overflow, sheet primary action visible with the keyboard open, safe-area padding, calendar timeline scroll works, and the page does not switch to desktop. Use Chrome device toolbar rotation and an Android emulator with a cutout. Real-device checks are still needed for keyboard, notch, browser bars and installed-PWA rotation.

## 2. Android home screen widgets

### Platform truth

A PWA cannot register an Android home screen widget. Android widgets are native `AppWidgetProvider`/Glance components inside an installed APK. A WebView cannot be embedded in a home screen widget because widget layouts use RemoteViews, which do not support WebView or unrestricted web content. A widget can only open an activity (which is a shortcut, not a live widget).

Real paths:

- **Native companion app**: a small installed Kotlin app signs in to Supabase, stores a session, fetches data and draws Glance widgets. Best fit for real widgets. The repository already has a native app; adding widgets to it is cheaper than a second app, but that app is currently a debug APK and its feature set is thin.
- **Native widgets fed by an API**: same as above, but widget layouts call a small Dokkit API using the device session (or Supabase directly with RLS). This is the right shape; avoid putting long-lived integration tokens in widget storage.
- **Android-only wrapper (TWA/WebView/Capacitor)**: wraps `/app` in a Chrome Custom Tab/TWA or WebView. It adds store distribution and deep links, but not widgets. You still need native widget code, native auth/session access and native network code. It is extra work with no widget shortcut.
- **Inline WebView widget**: not supported. Do not plan around it.

### Widget ranking for the owner's day

Value and effort assume the native widget foundation (sign-in, session storage, refresh/cache, widget provider) already exists.

| Rank | Widget | Value | Effort | Notes |
| --- | --- | --- | --- | --- |
| 1 | **One-tap capture shortcut** | High | Low–medium | Opens quick capture (text or voice) directly. A widget button to an activity is reliable; an inline text field is limited in widgets. Capture must stay non-blocking and no questions on the widget. |
| 2 | **Next task / what-next** | High | Low–medium | One compact card: next task, time or duration, one reason line. Needs the shared ranking from `dokkit_what_next` or a small API, not a separate rule set. |
| 3 | **Today list** | High | Medium | Scrollable list of open tasks due today, with checkboxes. Needs task data and stable refresh/caching. |
| 4 | **Quick complete** | High | Medium | Complete the next task from the widget or notification. Must show pending/failure and refresh; an Undo path is valuable. |
| 5 | **Waiting-on counter** | Medium | Low | Count plus the most late wait. Good use of the existing `/api/waits` output. |
| 6 | **Travel leave-by reminder** | Medium | High | Needs trip/timezone/travel projection and on-time delivery. A scheduled notification is a better fit than a widget that refreshes every 30 minutes. |

Capture note: the existing native capture writes a plain 15-minute task due today and skips web Capture interpretation. A capture widget that uses it will be less smart than the web Capture bar. The lowest-risk first version launches the web `/app?capture=1` or a native quick-capture screen that uses the same pipeline. Direct inline capture should wait for a shared server capture endpoint.

### Data, auth, refresh and risks

- **Auth on the device.** Widgets need a signed-in session. The native app uses Supabase email/password today. Magic link and Google sign-in need deep-link intent handling first. A separate companion app would ask the owner to sign in again.
- **Token storage.** Supabase sessions include refresh tokens. Store them with Android Keystore-backed encrypted storage and never store the service role key. Avoid using a long-lived `dkt_live_` integration token on the phone; if it is unavoidable, use a narrow read scope and make it revocable. Widget code runs outside the screen composable, so it must create or restore its own Supabase client, not rely on in-memory app state.
- **Refresh and caching.** Launcher `updatePeriodMillis` is at least 30 minutes and is unreliable in Doze; WorkManager periodic work is at least 15 minutes and is deferrable. Refresh on widget tap, app open, after a widget action, and on a bounded background interval. Cache the last good payload with a timestamp and show "last updated" or "offline" rather than pretending it is current. Do not promise minute-level travel reminders from widget refresh.
- **Actions.** Quick complete or capture from a widget must run through a receiver/activity plus WorkManager (`goAsync` is not for long network calls). Show pending and error state; refresh after success.
- **Keeping in step with the web app.** Both clients read and write the same Supabase tables under RLS, so data stays shared. But logic can drift: native capture is already a simplified direct insert, and native complete writes task fields directly. Prefer shared server endpoints for "what next", waits and capture interpretation.
- **Battery and cost.** Each periodic refresh is a network call and a Supabase/API read. Two widgets at 30-minute refresh is about 96 reads per day per user, which is small, but background work, retries and stale caches add up. Avoid wake locks and polling when the screen is off.
- **Play Store and distribution.** There is no signed release or store listing today. Play Console has a one-off fee, review requirements, a data-safety declaration and a privacy policy. Sideloading a signed APK to the owner's phone is much cheaper, but updates are manual and Play Protect warnings appear. PWA installation stays free and immediate.
- **Risk of two apps.** A separate companion app means two icons, two sign-ins and two update paths. The owner may not want that; adding widgets to the existing native app avoids it only if that app becomes a release-quality daily client.

### Existing Dokkit endpoints that can serve widget data

- **Supabase tables directly** (as the native app does): `tasks`, `waiting_items`, `trips` and related tables with the anon key plus the user's session; RLS enforces ownership.
- **`GET /api/waits`**: accepts a normal Supabase session Bearer token (`verifyUser`) and returns the waiting-on view. Good for a waiting counter.
- **`GET /api/claude/v1/day`**: returns capacity, what-next and waiting-on, but `authenticateClaudeRequest` accepts only a `dkt_live_` integration token or an OAuth MCP access token. It rejects an ordinary browser session token.
- **`/api/mcp`**: JSON-RPC tools including `dokkit_read_day_compact`, `dokkit_what_next`, `dokkit_waiting_on`, `dokkit_list_tasks`, `dokkit_complete_task`, `dokkit_create_tasks`, `dokkit_start_task` and `dokkit_stop_task`. Useful for an agent, but its OAuth/token flow is heavier than a widget needs.
- **`/app?capture=1`**: the manifest shortcut target that opens Today Capture. A capture widget can open this URL or a native equivalent.
- **Travel routes** under `/api/travel/...` and `/api/mobility/...` exist for trip days, recovery and day assessment; they need the user session and would be the base for a later leave-by widget/notification.

## Recommendation

Build landscape first, then widgets.

1. **Landscape pass 1 (about 1–2 days)**: unlock manifest orientation, add `viewportFit: 'cover'` and keyboard resize handling, make the handheld/desktop switch agree, keep the dock in landscape, move Capture into the dock in short landscape, compact Today's header and sheet spacing. This makes landscape usable immediately.
2. **Landscape pass 2 (about 3–5 days)**: two-pane Today and Calendar day only. Leave Month, DayDial, settings and forms portrait.
3. **Widget foundation (about 3–5 days)**: decide native-app vs companion, get a signed release path, wire encrypted session restore for background code, add Glance, WorkManager refresh and cached data.
4. **First widgets (about 2–3 days after foundation)**: next-task/what-next card and a capture shortcut that opens quick capture. Add waiting counter (about 1 day) if `/api/waits` is used directly.
5. **Later (about 2–4 days each)**: Today list with quick complete. Travel leave-by should be a notification feature, not a widget.
6. **Skip for now**: inline-text capture widget, WebView/wrapper widgets, Calendar month in landscape, DayDial landscape, full native Jobs/Travel, Play Store launch before the owner confirms the install route.

Questions only the owner can answer:

1. Which client do you use on your phone today: installed PWA, Chrome tab, or the debug APK?
2. Would you install and keep a second Android app for widgets, or only if widgets live in the existing native app?
3. Is sideloading a signed APK acceptable, or must it be on the Play Store?
4. Which widget would help most on your home screen: capture shortcut, next task, Today list, quick complete or waiting counter?
5. For capture: is opening quick capture in two taps acceptable, or do you need a true one-tap direct save even if it skips the smart Capture review?
6. Do you want travel leave-by as a notification instead of a widget?

## What I read and what I could not check

Read: `public/manifest.json`, `public/sw.js`, `lib/offline/serviceWorker.ts`, `app/layout.tsx`, `app/shell.css`, `app/surfaces.css`, `app/components.css`, `app/calendar/calendar.css`, `app/meetings/meetings.css`, `components/today/DayDial.css`, `components/AppChrome.tsx`, `components/instrument/SystemDock.tsx`, `components/instrument/SurfaceCapture.tsx`, `components/CaptureSheet.tsx`, `components/calendar/CalendarViews.tsx`, `hooks/useSurfaceMode.ts`, `lib/surfaceMode.ts`, `app/account/page.tsx`, API routes `app/api/mcp/route.ts`, `app/api/claude/v1/day/route.ts`, `app/api/waits/route.ts`, `lib/verifyUser.ts`, `lib/claudeAuth.ts`, the `android/` README, manifest, Gradle file, auth, Today repository and Today screen, `docs/MOBILE_REDESIGN_CURRENT_STATE_AUDIT.md`, and the Android workflow.

Could not check: the actual installed client on the owner's phone, real-device rendering and rotation, keyboard behavior, safe-area values on a cutout phone, launcher/Android version limits for widgets, live Supabase permissions, or CI/device tests. I did not run the app or tests because this was a study with no code changes.
