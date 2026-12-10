/**
 * Native microphone adapter.
 *
 * A platform shell (iOS, Android, a desktop wrapper) can implement one small
 * bridge. Nothing is assumed beyond that contract:
 *
 *   window.DokkitNativeSpeech = {
 *     provider: 'platform-speech',
 *     providerVersion: '1.0',
 *     start({ language, maxDurationMs }) { ... },
 *     stop() { ... },
 *     result() { ... }, // resolves when the user stops or the shell ends
 *   }
 *
 * The adapter reports only what the bridge returned. A missing provider stays
 * `unknown`, a missing score stays `null` / band `unknown`. Evidence is
 * metadata; it never authorises a task write.
 */

import {
  transcriptionEvidenceFromNative,
  type TranscriptionEvidence,
} from './transcriptionEvidence';

export const NATIVE_SPEECH_BRIDGE_KEY = 'DokkitNativeSpeech';

export type NativeSpeechTranscript = {
  text: string;
  confidence?: number | string | null;
  language?: string | null;
  durationMs?: number | null;
  provider?: string | null;
  providerVersion?: string | null;
};

export type NativeSpeechStartOptions = {
  language: string;
  maxDurationMs: number;
};

export type NativeSpeechBridge = {
  provider?: string;
  providerVersion?: string | null;
  start(options: NativeSpeechStartOptions): Promise<void>;
  stop(): Promise<void>;
  /** Resolves with the settled transcript. Never a partial hypothesis. */
  result(): Promise<NativeSpeechTranscript>;
};

function isFunction(value: unknown): value is (...args: never[]) => unknown {
  return typeof value === 'function';
}

/**
 * Read a bridge from a host object (normally `window`). Returns null when the
 * object is absent or does not implement the whole contract.
 */
export function nativeSpeechBridgeFrom(
  source?: Record<string, unknown> | null,
): NativeSpeechBridge | null {
  const candidate = source?.[NATIVE_SPEECH_BRIDGE_KEY];
  if (!candidate || typeof candidate !== 'object') return null;
  const bridge = candidate as Partial<NativeSpeechBridge>;
  if (!isFunction(bridge.start) || !isFunction(bridge.stop) || !isFunction(bridge.result)) {
    return null;
  }
  return bridge as NativeSpeechBridge;
}

/**
 * Run one native capture. The caller starts it, then stops the bridge when the
 * user taps stop; `result()` settles at that point.
 *
 * An empty transcript is an error, not an empty success.
 */
export async function captureWithNativeMicrophone(
  bridge: NativeSpeechBridge,
  options: NativeSpeechStartOptions,
): Promise<{ text: string; evidence: TranscriptionEvidence }> {
  await bridge.start(options);
  const settled = await bridge.result();
  const text = (settled?.text ?? '').trim();
  if (!text) throw new Error('No speech recognised.');
  return {
    text,
    evidence: transcriptionEvidenceFromNative(settled, {
      language: settled.language ?? options.language,
      durationMs: settled.durationMs ?? null,
      provider: bridge.provider,
      providerVersion: bridge.providerVersion ?? null,
    }),
  };
}
