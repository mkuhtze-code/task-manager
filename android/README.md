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
  browser). Verified App Links for `www.dokkit.space` and `dokkit.space` under
  `/app` (including `/app/api/auth/...`) return the callback to the app, with a
  `dover://` custom scheme as fallback. The WebView loads the callback URL,
  including magic-link hash fragments, with its existing cookies and session
  storage. While Chrome verifies a fresh install, the web app shows an
  "Open in Dokkit" button.
- Launcher and splash icons use the real Dokkit mark on the dark brand
  background, with adaptive foreground/background, round and Android 13
  monochrome layers for every density.
- Back moves back in the WebView, then exits. Internal `/app` links stay in
  the app; `mailto:`, `tel:`, maps, Google Picker and other hosts open outside.
- Dokkit splash and token colours, pull to refresh, offline message with
  Retry, safe areas for notch/gesture bar, unlocked landscape and resized
  keyboard handling.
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
permission and voice input, camera/photo picker, pull to refresh, safe areas
and landscape, share from another app, and live Google sign-in/OAuth return
from the system browser back into the app.
