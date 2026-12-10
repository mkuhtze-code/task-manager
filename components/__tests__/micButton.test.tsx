// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const mocks = vi.hoisted(() => ({
  webStart: vi.fn(),
  webStop: vi.fn(),
  blobStart: vi.fn(),
  blobStop: vi.fn(),
}));

vi.mock('@/lib/useSpeechToText', () => ({
  useSpeechToText: () => ({
    isSupported: true,
    isListening: false,
    start: mocks.webStart,
    stop: mocks.webStop,
  }),
}));

vi.mock('@/lib/useBlobSpeechCapture', () => ({
  isBlobSpeechCaptureAvailable: () => true,
  useBlobSpeechCapture: () => ({
    isSupported: true,
    isListening: false,
    start: mocks.blobStart,
    stop: mocks.blobStop,
  }),
}));

vi.mock('@/lib/speech', () => ({
  isWebSpeechAvailable: () => true,
}));

import MicButton from '@/components/MicButton';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
  delete (window as unknown as { DokkitNativeSpeech?: unknown }).DokkitNativeSpeech;
});

describe('Capture mic recognition mode', () => {
  it('selects live streaming when Web Speech is the active path', () => {
    vi.stubEnv('NEXT_PUBLIC_DOKKIT_STT_PREFER_CLOUD', '');
    vi.stubEnv('NEXT_PUBLIC_DOKKIT_STT_ENDPOINT', '');
    const onModeChange = vi.fn();
    render(<MicButton onResult={vi.fn()} onModeChange={onModeChange} />);

    fireEvent.click(screen.getByRole('button', { name: 'Dictate by voice' }));

    expect(onModeChange).toHaveBeenCalledWith('live');
    expect(mocks.webStart).toHaveBeenCalledTimes(1);
    expect(mocks.blobStart).not.toHaveBeenCalled();
  });

  it('selects honest after-stop mode when cloud transcription is preferred', () => {
    vi.stubEnv('NEXT_PUBLIC_DOKKIT_STT_PREFER_CLOUD', '1');
    const onModeChange = vi.fn();
    render(<MicButton onResult={vi.fn()} onModeChange={onModeChange} />);

    fireEvent.click(screen.getByRole('button', { name: 'Dictate by voice' }));

    expect(onModeChange).toHaveBeenCalledWith('after-stop');
    expect(mocks.blobStart).toHaveBeenCalledTimes(1);
    expect(mocks.webStart).not.toHaveBeenCalled();
  });

  it('uses a native bridge when the platform provides one and reports after-stop mode', async () => {
    const nativeStart = vi.fn(async () => {});
    Object.defineProperty(window, 'DokkitNativeSpeech', {
      configurable: true,
      value: {
        provider: 'android-speech',
        start: nativeStart,
        stop: vi.fn(async () => {}),
        result: vi.fn(() => new Promise(() => {})),
      },
    });
    const onModeChange = vi.fn();
    render(<MicButton onResult={vi.fn()} onModeChange={onModeChange} />);

    fireEvent.click(screen.getByRole('button', { name: 'Dictate by voice' }));

    await waitFor(() => expect(nativeStart).toHaveBeenCalledTimes(1));
    expect(onModeChange).toHaveBeenCalledWith('after-stop');
    expect(mocks.blobStart).not.toHaveBeenCalled();
    expect(mocks.webStart).not.toHaveBeenCalled();
  });
});
