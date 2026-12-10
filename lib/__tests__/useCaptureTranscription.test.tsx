// @vitest-environment happy-dom
import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useCaptureTranscription } from '@/lib/useCaptureTranscription';
import type {
  NativeSpeechBridge,
  NativeSpeechTranscript,
} from '@/lib/speech/nativeMicrophone';

function immediateBridge(transcript: NativeSpeechTranscript): NativeSpeechBridge {
  return {
    provider: 'android-speech',
    start: vi.fn(async () => {}),
    stop: vi.fn(async () => {}),
    result: vi.fn(async () => transcript),
  };
}

function stoppedBridge(transcript: NativeSpeechTranscript) {
  let resolveResult: (value: NativeSpeechTranscript) => void = () => {};
  const bridge: NativeSpeechBridge = {
    provider: 'android-speech',
    providerVersion: '2.1',
    start: vi.fn(async () => {}),
    stop: vi.fn(async () => {
      resolveResult(transcript);
    }),
    result: vi.fn(
      () =>
        new Promise<NativeSpeechTranscript>((resolve) => {
          resolveResult = resolve;
        }),
    ),
  };
  return bridge;
}

describe('useCaptureTranscription', () => {
  it('uses one native transport and returns the transcript with its evidence', async () => {
    const bridge = stoppedBridge({
      text: 'Call Ben tomorrow.',
      confidence: 0.9,
      language: 'en-NZ',
    });
    const onResult = vi.fn();
    const onStatus = vi.fn();

    const { result } = renderHook(() =>
      useCaptureTranscription({ nativeBridge: bridge, onResult, onStatus }),
    );

    expect(result.current.transport).toBe('native');
    expect(result.current.isAfterStop).toBe(true);

    act(() => result.current.start());
    await waitFor(() => expect(bridge.start).toHaveBeenCalledTimes(1));
    expect(result.current.status).toBe('recording');
    expect(result.current.isListening).toBe(true);

    act(() => result.current.stop());
    await waitFor(() => expect(onResult).toHaveBeenCalledTimes(1));

    expect(onResult.mock.calls[0][0]).toBe('Call Ben tomorrow.');
    expect(onResult.mock.calls[0][1]).toMatchObject({
      path: 'native',
      provider: 'android-speech',
      providerVersion: '2.1',
      language: 'en-NZ',
      confidence: 0.9,
      confidenceBand: 'high',
    });
    await waitFor(() => expect(result.current.isListening).toBe(false));
  });

  it('reports an empty native transcript as an error and never as a result', async () => {
    const bridge = immediateBridge({ text: '   ' });
    const onResult = vi.fn();
    const onError = vi.fn();

    const { result } = renderHook(() =>
      useCaptureTranscription({ nativeBridge: bridge, onResult, onError }),
    );

    act(() => result.current.start());
    await waitFor(() => expect(onError).toHaveBeenCalledWith('No speech recognised.'));
    expect(onResult).not.toHaveBeenCalled();
  });
});
