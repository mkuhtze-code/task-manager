import { describe, expect, it, vi } from 'vitest';
import {
  NATIVE_SPEECH_BRIDGE_KEY,
  captureWithNativeMicrophone,
  nativeSpeechBridgeFrom,
  type NativeSpeechBridge,
  type NativeSpeechTranscript,
} from '../nativeMicrophone';

function fakeBridge(
  transcript: NativeSpeechTranscript,
  overrides: Partial<NativeSpeechBridge> = {},
): NativeSpeechBridge {
  return {
    provider: 'android-speech',
    providerVersion: '2.1',
    start: vi.fn(async () => {}),
    stop: vi.fn(async () => {}),
    result: vi.fn(async () => transcript),
    ...overrides,
  };
}

describe('native microphone adapter', () => {
  it('reads a complete bridge from the host object only', () => {
    const bridge = fakeBridge({ text: 'Call Ben' });
    expect(nativeSpeechBridgeFrom({ [NATIVE_SPEECH_BRIDGE_KEY]: bridge })).toBe(bridge);
    expect(nativeSpeechBridgeFrom({ [NATIVE_SPEECH_BRIDGE_KEY]: { start: () => {} } })).toBeNull();
    expect(nativeSpeechBridgeFrom(null)).toBeNull();
  });

  it('reports the transcript with native evidence and the bridge provider', async () => {
    const bridge = fakeBridge({
      text: '  Call Ben tomorrow.  ',
      confidence: 0.91,
      language: 'en-NZ',
      durationMs: 4200,
    });

    const result = await captureWithNativeMicrophone(bridge, {
      language: 'en-NZ',
      maxDurationMs: 60_000,
    });

    expect(result.text).toBe('Call Ben tomorrow.');
    expect(result.evidence).toMatchObject({
      path: 'native',
      provider: 'android-speech',
      providerVersion: '2.1',
      language: 'en-NZ',
      confidence: 0.91,
      confidenceBand: 'high',
      durationMs: 4200,
    });
  });

  it('keeps a missing score unknown instead of inventing medium', async () => {
    const bridge = fakeBridge({ text: 'Email Sarah.' });
    const result = await captureWithNativeMicrophone(bridge, {
      language: 'en-NZ',
      maxDurationMs: 60_000,
    });
    expect(result.evidence.confidence).toBeNull();
    expect(result.evidence.confidenceBand).toBe('unknown');
  });

  it('treats an empty transcript as an error, not a success', async () => {
    const bridge = fakeBridge({ text: '   ' });
    await expect(
      captureWithNativeMicrophone(bridge, { language: 'en-NZ', maxDurationMs: 60_000 }),
    ).rejects.toThrow('No speech recognised.');
  });
});
