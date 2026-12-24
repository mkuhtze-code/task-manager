# Meeting voice sources

When a user is inside a meeting, opens a note and taps **+ Voice**, Dokkit
checks which speech-to-text options exist on the device before recording
starts.

## Behaviour

- Detection is device-only. It never sends a request off the device.
- Standard Android is always an option.
- If at least one other source is found, Dokkit shows its own chooser with the
  detected sources plus **Standard Android** and **Just once** / **Always**.
- **Always** stores the choice on this device in `localStorage` under
  `dokkit-meeting-voice-source:v1`. **Just once** does not store or clear it.
- A remembered source starts directly on later + Voice taps.
- A **Voice source: ... Change** line in the note voice toolbar clears the
  remembered choice and opens the chooser again.
- If no other source is found, or detection fails, Dokkit goes straight to
  Standard Android. No chooser is shown.
- A saved note that used a voice source goes through
  `stageMeetingVoiceNote` → `POST /api/capture/stage` with
  `source: meeting_voice` and the meeting link, the same path as other
  meeting voice notes.

## Web and PWA

A browser or installed PWA cannot list installed Android apps. On the web the
detector reports no extra sources, so the page goes straight to standard voice
input and never pretends to scan installed apps.

## Android shell contract

The web meeting page reads `window.DokkitVoiceSources` when a native shell
provides it:

```js
window.DokkitVoiceSources = {
  list() { /* array or JSON of { id, label, kind, packageName, returnsText, hint } */ },
  start(sourceId, { language }) { /* { text } for recognisers, or { opened: true, message } */ },
}
```

The native helpers live in `android/app/src/main/java/com/dokkit/app/data/voice/`:

- `VoiceSourceDetector` — device-only check.
- `VoiceSourceLauncher` — builds the intent and reads `EXTRA_RESULTS`.
- `VoiceSourceChoices` — pure choice rules (unit tested).

The current native Compose client has no meetings screen or WebView, so the
bridge still has to be wired by a shell that hosts the meeting page.

## Declared package visibility (`AndroidManifest.xml`)

| Query | Why | Confirmed? |
| --- | --- | --- |
| `<package android:name="com.wispr.flowapp" />` | Wispr Flow | Yes — Google Play listing (`com.wispr.flowapp`). No public dictation-and-return-text intent found. |
| `<package android:name="ai.granola" />` | Granola | Yes — Google Play listing (`ai.granola`). No public dictation-and-return-text intent found. |
| `<intent><action android:name="android.speech.action.RECOGNIZE_SPEECH" /></intent>` | Detect and launch installed speech recognisers that answer the public recogniser intent | Yes — public Android intent. |
| `<intent><action android:name="android.speech.RecognitionService" /></intent>` | Reserved for detecting recognition services | Yes — public Android service action. Services detected this way are not shown unless they also resolve a launchable `RECOGNIZE_SPEECH` activity. |

Other speech-to-text apps and keyboards were not declared because their exact
package names could not be confirmed. `QUERY_ALL_PACKAGES` was deliberately
not used. If a source is hidden by package visibility, it is not listed and
Dokkit falls back to Standard Android.
