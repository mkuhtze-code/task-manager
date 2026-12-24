/**
 * Device voice-source bridge (web → native shell).
 *
 * A browser or PWA cannot list installed Android apps, so on the web this
 * returns no extra sources and the meeting page goes straight to standard
 * voice input. A native shell can expose:
 *
 *   window.DokkitVoiceSources = {
 *     list() { ... },              // array (or JSON) of { id, label, kind, ... }
 *     start(id, { language }) { ... } // { text } | { opened: true, message }
 *   }
 *
 * The check stays on the device. Nothing here sends a request off the device.
 */

import {
  STANDARD_VOICE_SOURCE,
  sanitizeDetectedVoiceSources,
  type VoiceSource,
} from '@/lib/meetings/voiceSource';

export const NATIVE_VOICE_SOURCES_BRIDGE_KEY = 'DokkitVoiceSources';

export type NativeVoiceStartResult = {
  text?: string | null;
  opened?: boolean;
  message?: string | null;
};

export type NativeVoiceSourcesBridge = {
  list(): unknown | Promise<unknown>;
  start?(
    sourceId: string,
    options?: { language?: string },
  ): unknown | Promise<unknown>;
};

export function nativeVoiceSourcesBridgeFrom(
  source?: Record<string, unknown> | null,
): NativeVoiceSourcesBridge | null {
  const host =
    source ?? (typeof window !== 'undefined' ? (window as unknown as Record<string, unknown>) : null);
  const candidate = host?.[NATIVE_VOICE_SOURCES_BRIDGE_KEY];
  if (!candidate || typeof candidate !== 'object') return null;
  const bridge = candidate as Partial<NativeVoiceSourcesBridge>;
  if (typeof bridge.list !== 'function') return null;
  return bridge as NativeVoiceSourcesBridge;
}

export type VoiceDetectionResult = {
  platform: 'native' | 'web';
  options: VoiceSource[];
};

/**
 * Ask the on-device shell what speech-to-text options exist. Without a bridge
 * (web, PWA, a plain browser on Android) the only option is Standard Android.
 * A bridge failure also falls back to Standard Android.
 */
export async function detectVoiceSources(
  bridge?: NativeVoiceSourcesBridge | null,
): Promise<VoiceDetectionResult> {
  const resolved = bridge === undefined ? nativeVoiceSourcesBridgeFrom() : bridge;
  if (!resolved) return { platform: 'web', options: [] };
  try {
    const raw = await resolved.list();
    return { platform: 'native', options: sanitizeDetectedVoiceSources(raw) };
  } catch {
    return { platform: 'native', options: [] };
  }
}

export async function startNativeVoiceSource(
  bridge: NativeVoiceSourcesBridge | null,
  sourceId: string,
  options?: { language?: string },
): Promise<NativeVoiceStartResult | null> {
  if (!bridge?.start) return null;
  try {
    const raw = await bridge.start(sourceId, options ?? { language: 'en-NZ' });
    if (!raw || typeof raw !== 'object') return {};
    const value = raw as Record<string, unknown>;
    return {
      text: typeof value.text === 'string' ? value.text.trim() : null,
      opened: value.opened === true,
      message: typeof value.message === 'string' ? value.message.trim() : null,
    };
  } catch {
    return null;
  }
}

export function isStandardVoiceSource(source: Pick<VoiceSource, 'id'>): boolean {
  return source.id === STANDARD_VOICE_SOURCE.id;
}
