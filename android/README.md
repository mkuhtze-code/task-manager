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
  scheme as fallback. Only the `www` host is declared, because the apex domain
  redirects to `www` and Android rejects a redirected assetlinks.json. Native
  code reads the Supabase tokens from the App Link hash/query (or `dover://session`)
  and writes the `sb-<project-ref>-auth-token` localStorage entry into the
  WebView on the Dokkit origin before the web app boots, so sign-in works even
  when the deployed web bundle has no native bridge. The session survives app
  restarts. While Chrome verifies a fresh install, the web app shows an
  "Open in Dokkit" button that carries the session to the app.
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
`window.DokkitVoiceSources` bridge surface.

## What still needs a real phone

The repository has no emulator or device. Verify manually: microphone
permission and voice input, camera/photo picker, scrolling up and down in long
lists, safe areas and landscape, share from another app, and live Google
sign-in/OAuth return from the system browser back into the app.
