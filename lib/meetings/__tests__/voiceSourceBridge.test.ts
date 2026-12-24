// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  NATIVE_VOICE_SOURCES_BRIDGE_KEY,
  detectVoiceSources,
  nativeVoiceSourcesBridgeFrom,
  startNativeVoiceSource,
} from '../voiceSourceBridge';

afterEach(() => {
  delete (window as unknown as Record<string, unknown>)[NATIVE_VOICE_SOURCES_BRIDGE_KEY];
});

describe('device voice-source bridge (web side)', () => {
  it('reports no extra sources on the web and makes no network call', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    const result = await detectVoiceSources();
    expect(result).toEqual({ platform: 'web', options: [] });
    expect(fetchSpy).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it('reads the detected sources from an on-device bridge', async () => {
    (window as unknown as Record<string, unknown>)[NATIVE_VOICE_SOURCES_BRIDGE_KEY] = {
      list: async () => [
        { id: 'wispr-flow', label: 'Wispr Flow', kind: 'app', packageName: 'com.wispr.flowapp' },
        { id: 'recognizer:pkg/.Recognizer', label: 'Phone voice', kind: 'recognizer', returnsText: true },
      ],
    };
    const bridge = nativeVoiceSourcesBridgeFrom();
    const result = await detectVoiceSources(bridge);
    expect(result.platform).toBe('native');
    expect(result.options.map((source) => source.id)).toEqual([
      'wispr-flow',
      'recognizer:pkg/.Recognizer',
    ]);
  });

  it('falls back to Standard Android when the bridge throws', async () => {
    const result = await detectVoiceSources({
      list: async () => {
        throw new Error('boom');
      },
    });
    expect(result.options).toEqual([]);
  });

  it('returns recognised text from start() and reports an opened app without text', async () => {
    const bridge = {
      list: async () => [],
      start: vi.fn(async (sourceId: string) =>
        sourceId === 'standard'
          ? { text: '  Call Jamie about the doors  ' }
          : { opened: true, message: 'Wispr Flow opened.' },
      ),
    };
    expect(await startNativeVoiceSource(bridge, 'standard')).toEqual({
      text: 'Call Jamie about the doors',
      opened: false,
      message: null,
    });
    expect(await startNativeVoiceSource(bridge, 'wispr-flow')).toEqual({
      text: null,
      opened: true,
      message: 'Wispr Flow opened.',
    });
  });
});
