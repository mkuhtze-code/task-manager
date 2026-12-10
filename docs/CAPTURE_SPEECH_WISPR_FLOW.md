# Capture speech — Wispr-level day-dump flow

## Production-path audit

Audited the production implementation on `main` before construction.

| Area | Existing production path | Finding before this change |
|---|---|---|
| Capture mic | `components/CaptureSheet.tsx` renders `MicButton`; `components/MicButton.tsx` chooses Web Speech or MediaRecorder/cloud | Capture had one-shot result delivery; no visible live transcript state in the dump |
| Browser ASR | `lib/useSpeechToText.ts` wraps `SpeechRecognition` / `webkitSpeechRecognition` | Continuous recognition and interimResults were enabled, but interim hypotheses were intentionally ignored by the UI |
| Cloud ASR fallback | `lib/useBlobSpeechCapture.ts` records with MediaRecorder and submits to `/api/stt` or configured endpoint | Recording/transcribing fallback is final-only; it cannot honestly claim streaming |
| Transcript assembly | `lib/speechCaptureAssembly.ts` folds final hypotheses with replacement and overlap handling | Final assembly existed; partial display was missing |
| Speech processing | `hooks/useCaptureSpeech.ts` → `processCaptureSpeech` → `interpretCapture` | Could compute a speech interpretation before the user reviewed/edited the actual dump |
| Review/commit | `CaptureSheet.tryDock` → `interpretCapture` → `resolveCaptureProposals` → `enrichCaptureInterpretation` → editable proposal batch → `commitCaptureProposals` | Canonical typed/review/commit path already exists |
| Workspace grounding | Capture loads jobs, entity aliases and saved places into `captureGraphContext` | Enough session context exists for conservative post-ASR lexicon normalization |
| Pre-edit friction | Speech status could render a “Needs your input” clarification message | Removed from the voice hot path; transcript is editable before interpretation/review |

## Constructed

- `useSpeechToText` now publishes committed finals plus the current interim hypothesis. Interim hypotheses replace one another; they are not concatenated.
- Explicit stop flushes the latest interim hypothesis if the browser did not emit a final result.
- The Capture mic exposes start, transcript, stop, state and recognition-mode callbacks. The dump region always shows an explicit ready state and distinguishes live interim streaming from MediaRecorder's final-only transcription.
- The browser recognition path remains continuous and user-stopped by default. A 10-minute safety ceiling prevents forgotten sessions; browser silence/network restarts retain committed text.
- Capture writes streaming hypotheses into the existing textarea draft. Final text settles in place.
- `cleanCaptureTranscript` performs deterministic filler removal, conservative temporal self-correction and high-similarity unique lexicon normalization. It does not paraphrase, reorder clauses or remove `then`, `before`, `after`, or semicolon/list breaks.
- The lexicon is built from the signed-in session's job names, job aliases, saved-place names and place keywords. Matching is post-ASR, unique-only, and limited to one-edit high-similarity word matches.
- If the user edits exactly one token and the replacement is a known workspace lexicon term, Capture learns that correction in the current sheet session. Speech and typed dumps share this rule; a typed edit must also be within edit distance 1–2 of the known term. It is promoted to `capture_speech_dictionary` only after the user explicitly accepts a proposal whose own summary/source span contains that corrected workspace token. Unaccepted edits are never persisted. Conflicting source-token mappings are excluded from the correction map. Learned rules are applied once, before compilation, on both typed and speech input; see `docs/architecture/DETERMINISTIC_LEARNING.md`.
- On stop, the settled transcript is cleaned and passed straight to the shared `interpretCapture` path; deterministic proposals are resolved and staged as cards without requiring a second Review-button tap. This is review staging only, not a write. After transcript edits, the existing cards remain visible but are marked stale and cannot be committed; the same control becomes `Re-interpret day`. The new proposal set replaces the old cards in the same review surface, with selection reset to the new compiler output.
- The automatic stop path is review-only: it cannot execute a previously staged batch or apply list-only mutations. Those still require their explicit action path.
- Review remains the only route to `commitCaptureProposals`. No voice-specific writer or auto-commit exists.
- Proposal enrichment is now advisory on the review hot path: Capture may use an already-completed background enrichment result, but it does not wait for an LLM/network response before opening review. Deterministic proposals remain reviewable without it.

## Latency

No device/browser performance trace was available in the repository-editing environment. These are implementation expectations, not measured production benchmarks:

| Milestone | Result / qualification |
|---|---|
| Listening UI after tap | State is set synchronously in the click handler; expected UI transition is one React render (<100–200 ms on a responsive device) |
| First partial | Delivered on the first browser `onresult` containing an interim hypothesis. The browser/provider controls ASR startup and network latency; <500 ms cannot be guaranteed |
| Stop → settled transcript | Uses the browser's `onend` flush; no mandatory transcription request on the Web Speech path |
| Review → proposals | One deterministic `interpretCapture` pass; optional enrichment is not awaited before review |

## Platform limits

- Genuine streaming is available only where the browser exposes Web Speech interim results (notably Chromium/Chrome Android where enabled).
- Safari and some embedded WebViews do not expose a compatible Web Speech implementation. The existing MediaRecorder/cloud fallback can record and transcribe after stop, but is not streaming; the UI explicitly says that the full text appears when the user stops and never describes this path as live transcription.
- Browser speech recognition may use platform/vendor services outside Dokkit's control. This implementation does not add raw-audio client analytics or raw-audio persistence.
- Provider-side phrase hints are not supported by the Web Speech API. The workspace lexicon is therefore a conservative post-ASR correction layer, not a claim of provider dictionary injection.
- The durable dictionary stores only user-confirmed ASR token corrections, not inferred jobs or places. Job names, entity aliases, saved-place names and keywords are loaded on each Capture open. The new `20261127100000_capture_speech_dictionary.sql` migration must be applied before durable correction promotion is available; if it is absent, ordinary Capture remains available and corrections stay session-only.

## Tests and proof

- Unit fixtures cover filler removal, no-wait and scratch-maybe residue, doubled action leads, lexicon ambiguity, session correction learning, durable dictionary load/conflict rules and acceptance-gated promotion.
- Capture UI integration injects a spoken-style multi-act transcript through the mic callbacks, verifies automatic proposal cards after stop, checks edit-and-reinterpret without sheet restart, verifies durable correction promotion only after accepted proposal commit, and asserts no write occurs before review.
- `speechTypedParity.test.ts` compares canonical typed and speech-origin proposal results for representative day-dump strings.
- The `lib/speech/__tests__/composition.test.ts` discourse regression suite is included in `test:stt`, so the #491 planning-frame, nearest-antecedent and additive-act cases run with the speech gate.
- Existing `test:capture-ui` covers review-first proposal execution and explicit commit; `test:stt` now includes transcript cleanup fixtures.
- CI/typecheck/build and a real 390px device/browser capture recording must still be run on the PR head. No screenshot/video is claimed from this source-editing session.
