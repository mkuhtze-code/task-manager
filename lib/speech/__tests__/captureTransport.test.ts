import { describe, expect, it } from 'vitest';
import {
  captureTransportIsAfterStop,
  resolveCaptureTransport,
  type CaptureTransportInput,
} from '../captureTransport';

const base: CaptureTransportInput = {
  nativeAvailable: false,
  preferCloud: false,
  endpointConfigured: false,
  webSpeechAvailable: true,
  blobAvailable: true,
};

describe('capture transport resolution', () => {
  it('prefers the native bridge when a shell provides one', () => {
    expect(resolveCaptureTransport({ ...base, nativeAvailable: true })).toBe('native');
    expect(captureTransportIsAfterStop('native')).toBe(true);
  });

  it('uses cloud blob when it is preferred, even if Web Speech exists', () => {
    expect(resolveCaptureTransport({ ...base, preferCloud: true })).toBe('cloud_blob');
    expect(captureTransportIsAfterStop('cloud_blob')).toBe(true);
  });

  it('uses cloud blob when an STT endpoint is configured', () => {
    expect(resolveCaptureTransport({ ...base, endpointConfigured: true })).toBe('cloud_blob');
  });

  it('uses Web Speech when no cloud path is requested', () => {
    expect(resolveCaptureTransport(base)).toBe('web_speech');
    expect(captureTransportIsAfterStop('web_speech')).toBe(false);
  });

  it('falls back to cloud blob when Web Speech is missing', () => {
    expect(resolveCaptureTransport({ ...base, webSpeechAvailable: false })).toBe('cloud_blob');
  });

  it('reports unavailable instead of pretending a transport exists', () => {
    expect(
      resolveCaptureTransport({ ...base, webSpeechAvailable: false, blobAvailable: false }),
    ).toBe('unavailable');
    expect(captureTransportIsAfterStop('unavailable')).toBe(false);
  });
});
