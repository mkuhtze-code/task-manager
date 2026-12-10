// @vitest-environment happy-dom
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useSpeechToText } from '@/lib/useSpeechToText';

class FakeRecognition {
  static latest: FakeRecognition | undefined;
  lang = '';
  continuous = false;
  interimResults = false;
  maxAlternatives = 1;
  onresult: ((event: unknown) => void) | null = null;
  onerror: ((event: unknown) => void) | null = null;
  onend: (() => void) | null = null;
  start = vi.fn();
  stop = vi.fn(() => this.onend?.());
  abort = vi.fn();
  constructor() { FakeRecognition.latest = this; }
}

afterEach(() => {
  delete (window as unknown as { webkitSpeechRecognition?: unknown }).webkitSpeechRecognition;
  vi.restoreAllMocks();
});

describe('useSpeechToText live transcript', () => {
  it('publishes interim text and settles it on explicit stop without duplicate hypotheses', async () => {
    Object.defineProperty(window, 'webkitSpeechRecognition', { configurable: true, value: FakeRecognition });
    const onTranscript = vi.fn();
    const onResult = vi.fn();
    const onStopped = vi.fn();
    const { result } = renderHook(() => useSpeechToText({ onResult, onTranscript, onStopped }));

    await waitFor(() => expect(result.current.isSupported).toBe(true));
    act(() => result.current.start());
    act(() => FakeRecognition.latest?.onresult?.({
      resultIndex: 0,
      results: [
        { isFinal: true, 0: { transcript: 'Call Ben', confidence: 0.72 } },
        { isFinal: false, 0: { transcript: 'tomorrow' } },
      ],
    }));
    expect(onTranscript).toHaveBeenLastCalledWith('Call Ben tomorrow');

    act(() => result.current.stop());
    // The settled transcript carries the browser recogniser's own evidence.
    expect(onResult).toHaveBeenCalledWith(
      'Call Ben tomorrow',
      expect.objectContaining({
        path: 'web_speech',
        provider: 'browser-web-speech',
        confidence: 0.72,
        confidenceBand: 'medium',
      }),
    );
    expect(onStopped).toHaveBeenCalledTimes(1);
  });

  it('preserves permission-denied state through the recognition end event', async () => {
    Object.defineProperty(window, 'webkitSpeechRecognition', { configurable: true, value: FakeRecognition });
    const onError = vi.fn();
    const onStopped = vi.fn();
    const { result } = renderHook(() => useSpeechToText({ onResult: vi.fn(), onError, onStopped }));

    await waitFor(() => expect(result.current.isSupported).toBe(true));
    act(() => result.current.start());
    act(() => FakeRecognition.latest?.onerror?.({ error: 'not-allowed' }));
    act(() => FakeRecognition.latest?.onend?.());

    expect(onError).toHaveBeenCalledWith('not-allowed');
    expect(onStopped).not.toHaveBeenCalled();
  });
});
