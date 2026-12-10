/**
 * Which microphone transport should capture use?
 *
 * One pure decision, so the UI does not repeat it and tests can pin it.
 * The transport only describes how audio becomes text. It never authorises a
 * task write and it never invents a confidence score.
 *
 * Priority:
 *   1. native bridge (a platform shell that owns recording and recognition);
 *   2. cloud blob STT when it is preferred or Web Speech is missing;
 *   3. browser Web Speech;
 *   4. cloud blob as the last fallback;
 *   5. unavailable.
 */

export type CaptureTransport =
  | 'native'
  | 'cloud_blob'
  | 'web_speech'
  | 'unavailable';

export type CaptureTransportInput = {
  nativeAvailable: boolean;
  preferCloud: boolean;
  endpointConfigured: boolean;
  webSpeechAvailable: boolean;
  blobAvailable: boolean;
};

export function resolveCaptureTransport(
  input: CaptureTransportInput,
): CaptureTransport {
  if (input.nativeAvailable) return 'native';
  if (
    input.blobAvailable &&
    (input.preferCloud || input.endpointConfigured || !input.webSpeechAvailable)
  ) {
    return 'cloud_blob';
  }
  if (input.webSpeechAvailable) return 'web_speech';
  if (input.blobAvailable) return 'cloud_blob';
  return 'unavailable';
}

/**
 * True when the transcript settles only after the user stops.
 * The Capture surface uses this to say so, instead of pretending to stream.
 */
export function captureTransportIsAfterStop(
  transport: CaptureTransport,
): boolean {
  return transport === 'native' || transport === 'cloud_blob';
}
