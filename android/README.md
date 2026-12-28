# Dokkit Android

Android shell for Dokkit (Kotlin, WebView-based). The app loads the live
Dokkit web app and keeps it as the single source of truth for screens,
features and data. Parity with the PWA is automatic on every web deploy.

## What the shell adds

- WebView with JavaScript, DOM storage, cookies and the Android file picker
  (photos and files for capture).
- Runtime camera and microphone permission asks, plus
  `WebChromeClient.onPermissionRequest` grant handling for `getUserMedia`.
- `window.DokkitVoiceSources` native bridge for meeting notes (`+Voice`):
  detects installed Wispr Flow (`com.wispr.flowapp`), Granola (`ai.granola`)
  and Android speech recognition services on the device only, then opens the
  chosen app or starts Standard Android voice input and returns the text.
- ACTION_SEND share target for text, images and PDFs. Shared items open the
  web app's `/app/share` page and stage into Incoming for review.
- Auth return: Google/Supabase auth pages open in a Custom Tab (or the system
  browser). Verified App Links for `www.dokkit.space` under `/app` (including
  `/app/api/auth/...`) return the callback to the app, with a `dover://` custom
  scheme as internal-navigation fallback only. Only the `www` host is declared,
  because the apex domain redirects to `www` and Android rejects a redirected
  assetlinks.json. Native code reads the Supabase tokens only from a verified
  HTTPS App Link on the Dokkit host and writes the
  `sb-<project-ref>-auth-token` localStorage entry into the WebView on the
  Dokkit origin before the web app boots, so sign-in works even when the
  deployed web bundle has no native bridge. The custom `dover://` scheme never
  carries credentials or codes. The session survives app restarts. While Chrome
  verifies a fresh install, the web app shows an "Open in Dokkit" button that
  carries the session to the app.
- Launcher and splash icons use the real Dokkit mark on the dark brand
  background, with adaptive foreground/background, round and Android 13
  monochrome layers for every density.
- Back moves back in the WebView, then exits. Internal `/app` links stay in
  the app; `mailto:`, `tel:`, maps, Google Picker and other hosts open outside.
- One launch splash: the Android 12+ system splash (dark brand background,
  Dokkit mark) flows straight into the WebView on the same dark background.
  The native shell draws no second logo/wordmark overlay, and the web app's own
  splash is suppressed inside the shell. Offline message with Retry, safe areas
  for notch/gesture bar, unlocked landscape and resized keyboard handling.
  There is no pull-to-refresh gesture in the shell: scrolling lives in the web
  app's inner lists, and a shell reload would lose scroll position and open
  sheets.
- No "add to home screen" banners are shown in the shell.
- Home-screen widgets (`com.dokkit.app.widgets`), built as native RemoteViews:
  - **Today** (2x2 compact and 4x2 list): the open count, the next few
    open tasks with their duration/time, the next meeting (kind and time
    state: `Now`, `in 40m`, `Tomorrow 9a`), and an offline/queued footer.
    Tap anywhere to open Today; tap the ring to check a task off. The list
    size also shows the date, up to four tasks, and the last update time.
  - **Day Ring** (2x2, resizable): today's rest-of-workday ring from the same
    committed minutes and workday minutes left that Today's day dial uses.
    The centre shows the percentage and a short state line (`Day clear`,
    `2h 40m room`, `Full`, `45m over`, `Day done`, `Not a work day`). One
    line below shows the next fixed commitment today (`Next: Call Julian 2p`)
    or the next open task. Tap anywhere to open Today.
  - **Quick capture** (4x1): tap the widget to open a small native capture
    sheet (it never loads the WebView). Press Add and the words are saved
    to the queue and shown in Today straight away, with a short "Added to
    Today" confirmation in the sheet and on the widget. Capture never
    blocks and never asks questions: whitespace is tidied quietly and
    empty input simply closes.
  - Both widgets are signed-in only. Signed out, they show a clean prompt
    ("Sign in to see your day") that opens the app. Offline, they keep the
    last known tasks and meetings, show queued captures with "Saving…",
    and send the queue on the next refresh. They follow the system light
    and dark theme, use rounded 24dp surfaces for Android 12+ rounded
    widget corners, and carry static `previewLayout` previews in the
    widget picker.

## Widget data and auth

The widgets read and write live Dokkit data with the signed-in user's own
Supabase session, kept in app-private storage (`dokkit_widgets`
SharedPreferences) with the session JSON encrypted by an Android Keystore
AES-GCM key. Android backup is off, and the token is never readable by page
JavaScript through the bridge. They never call the service-role key and never
put tokens in a widget, a RemoteViews payload or a PendingIntent.

- The web app shares the current session with the shell through the
  `window.DokkitWidgetsNative` bridge (`components/AndroidWidgetBridge.tsx`,
  `lib/android/widgetBridge.ts`) and asks the shell to refresh widget data
  when the session changes or the app becomes visible. `MainActivity` also
  reads the Supabase entry from the WebView's localStorage after a trusted app
  page load, so the widgets work even before the updated web bundle is deployed.
  The bridge is registered only while the main frame is on the Dokkit `/app`
  origin, and it has no method that returns the stored session.
- Native sync (`WidgetSyncEngine`, `SupabaseWidgetClient`) refreshes the
  session when it is near expiry, flushes the capture/completion queue,
  fetches open tasks, upcoming meetings, today's calendar events and the
  work window (`user_settings`) through the Supabase REST API, and builds the
  Today snapshot with the same rules the unit tests cover: open tasks visible
  today, sorted active → due today → Today order, the next live/upcoming
  meeting, and the Day Ring numbers (isWorkDay, committed minutes, workday
  minutes left, next fixed commitment today).
- A session refreshed natively is handed back to the WebView on the next
  app open (or adopted live by the web bridge), so the two never fight over
  the refresh token.
- Refresh happens on widget change (capture, check-off), when the app opens
  or resumes, every 45 seconds while the app is visible, every 30 minutes
  from the system widget update, and through an `AlarmManager` wake-up at
  the next meeting start/end, midnight or 15 minutes, whichever comes
  first.
- Public Supabase URL and publishable (anon) key live as `BuildConfig`
  defaults (overridable in `local.properties` as `dokkit.supabase.url` and
  `dokkit.supabase.anonKey`). They are the same two public values the web
  bundle ships; RLS protects the data.

Widget code lives in `android/app/src/main/java/com/dokkit/app/widgets/`
with pure models/rules in `WidgetModels.kt`, `WidgetRenderModel.kt`,
`WidgetQueue.kt`, `WidgetSession.kt` and `WidgetSync.kt`, plus JVM tests in
`android/app/src/test/java/com/dokkit/app/widgets/`.

## Widgets on the phone

1. Open Dokkit once so the WebView has the signed-in session.
2. Long-press the home screen → Widgets → Dokkit.
3. Pick Today (2x2), Today list (4x2), Day Ring (2x2) or Quick capture (4x1).
4. On Android 12+ the picker shows the live preview layout.

## Notifications on the phone

1. Open Dokkit once, sign in, and allow notifications when Android asks.
2. In Preferences on the web app (or in the Android WebView), set the alert
   types, quiet hours and times. The app picks changes up within about 15
   minutes, or at the next app open.
3. Check that a task due today or planned for a time reminds you, a meeting
   reminds you before it starts, Snooze delays one, and Done clears it on the
   web and in the widgets.

The APK is published on the `android-latest` GitHub release tag as
`dokkit-android.apk`. The web-side bridge is in the repo; the owner deploys
the web app by hand.

## Notifications

Native reminders use the same account session and cached Today data as the
widgets, so they work without a server push or Firebase on Android. Code lives
in `android/app/src/main/java/com/dokkit/app/notifications/`.

- Alert types: tasks due today, planned for a time or overdue; a meeting
  reminder a short time before the start; new work a teammate shares; and one
  short morning plan for the day. Copy is calm and brief.
- Actions: Done, Snooze (short and later) and tap to open the exact task sheet
  or meeting page. Done for a task goes through the same widget queue as a
  widget check-off, so the task and every widget stay in step. Done for a
  meeting is patched to Supabase, queued and retried if the phone is offline.
- Rules are pure Kotlin in `NotificationPlanner.kt` and mirror
  `lib/notifications/planner.ts`: one alert per task per local day, one per
  meeting start, one per incoming offer, one morning plan per day. A moved,
  cancelled or completed item cancels its active alert. Quiet hours stay quiet
  (same-day deferrals move to quiet end; overnight alerts wait for the next
  day's normal reminder). Nothing fires while the app is on screen; anything
  due counts as handled.
- Controls come from the web Preferences screen (`user_settings` columns
  `notify_*`, `quiet_hours_enabled`, `quiet_start`, `quiet_end`,
  `daily_plan_time`, `task_reminder_time`, `meeting_reminder_mins`), fetched on
  the same 15-minute cadence as widgets and cached for offline use. Defaults:
  all types on, quiet hours 21:00–07:00, morning plan 08:00, task reminders
  09:00, meeting reminder 15 minutes before.
- Signed out cancels active notifications and clears the ledger. Offline keeps
  the last cache and settings and queues writes, so nothing breaks.
- Android 13+ asks for notification permission on first launch. Channels are
  per type with `IMPORTANCE_HIGH`, so new reminders pop up as heads-up banners
  and show on the lock screen when the person allows it. Silent variants use
  `IMPORTANCE_LOW` for the Silent notification style selected in Preferences.
- Each notification uses a white monochrome Dokkit mark (`ic_notification`) as
  the status bar small icon and the full Dokkit logo (`splash_logo`) as the
  large icon.
- An `AlarmManager` wake-up runs every 5 minutes; it triggers a widget sync
  first when the Today cache is stale. Receivers re-schedule after reboot.

Notification code lives in `android/app/src/main/java/com/dokkit/app/notifications/`
with JVM tests in `android/app/src/test/java/com/dokkit/app/notifications/`.

## Configuration

`android/local.properties` (gitignored) can set the app URL:

```properties
dokkit.app.url=https://www.dokkit.space/app
```

The default is `https://www.dokkit.space/app`. It is exposed as
`BuildConfig.APP_URL`.

## Building & testing

```bash
cd android
./gradlew :app:assembleDebug
./gradlew :app:testDebugUnitTest
```

Unit tests cover the shell URL rules (internal vs external, auth URLs),
share URL building, back handling, the voice-source choice rules and the
`window.DokkitVoiceSources` bridge surface, plus the widget and notification
planning, dedupe, quiet-hours and snooze rules.

## What still needs a real phone

The repository has no emulator or device. Verify manually: microphone
permission and voice input, camera/photo picker, scrolling up and down in long
lists, safe areas and landscape, share from another app, and live Google
sign-in/OAuth return from the system browser back into the app.
