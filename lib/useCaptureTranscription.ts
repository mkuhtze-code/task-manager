'use client';

/**
 * The one Capture transcription hook.
 *
 * Capture, Meeting and Task surfaces call this. It picks exactly one transport
 * (native bridge, cloud blob STT, or browser Web Speech), runs it, and hands
 * back the settled transcript together with the evidence that produced it.
 *
 * The individual transports stay separate on purpose: Web Speech streams and
 * the cloud path transcribes after stop. That difference is real, so it is
 * labelled instead of hidden. What they must not do is disagree about
 * provenance, so both report through one `TranscriptionEvidence` contract.
 *
 * It never invents a transcript, a provider or a confidence score. It never
 * writes a task.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DEFAULT_SPEECH_LOCALE, normalizeSpeechLocale } from '@/lib/speech/locale';
import {
  isBlobSpeechCaptureAvailable,
  useBlobSpeechCapture,
} from '@/lib/useBlobSpeechCapture';
import { useSpeechToText } from '@/lib/useSpeechToText';
import {
  captureTransportIsAfterStop,
  resolveCaptureTransport,
  type CaptureTransport,
} from '@/lib/speech/captureTransport';
import {
  captureWithNativeMicrophone,
  nativeSpeechBridgeFrom,
  type NativeSpeechBridge,
} from '@/lib/speech/nativeMicrophone';
import {
  transcriptionEvidenceFromNative,
  type TranscriptionEvidence,
} from '@/lib/speech/transcriptionEvidence';

export type CaptureTranscriptionStatus = 'idle' | 'recording' | 'transcribing';

export type CaptureTranscriptionHandlers = {
  /** Settled transcript plus the transport evidence behind it. */
  onResult: (text: string, evidence: TranscriptionEvidence) => void;
  /** Live committed + interim text. Only Web Speech produces this today. */
  onTranscript?: (text: string) => void;
  onStopped?: () => void;
  onError?: (error: string) => void;
  onStatus?: (status: CaptureTranscriptionStatus) => void;
  language?: string;
  maxDurationMs?: number;
  endpoint?: string;
  /**
   * Native bridge override. `undefined` reads `window.DokkitNativeSpeech`;
   * `null` disables the native path (useful in tests and on the web).
   */
  nativeBridge?: NativeSpeechBridge | null;
};

const DEFAULT_MAX_DURATION_MS = 10 * 60_000;

function readWindowBridge(): NativeSpeechBridge | null {
  if (typeof window === 'undefined') return null;
  return nativeSpeechBridgeFrom(window as unknown as Record<string, unknown>);
}

function preferCloudBlob(): boolean {
  if (typeof process === 'undefined') return false;
  const flag = process.env.NEXT_PUBLIC_DOKKIT_STT_PREFER_CLOUD;
  return flag === '1' || flag === 'true';
}

function endpointFromEnv(): string {
  if (typeof process === 'undefined') return '/api/stt';
  const configured = process.env.NEXT_PUBLIC_DOKKIT_STT_ENDPOINT?.trim();
  return configured || '/api/stt';
}

export function useCaptureTranscription({
  onResult,
  onTranscript,
  onStopped,
  onError,
  onStatus,
  language = DEFAULT_SPEECH_LOCALE,
  maxDurationMs = DEFAULT_MAX_DURATION_MS,
  endpoint,
  nativeBridge,
}: CaptureTranscriptionHandlers) {
  const speechLanguage = normalizeSpeechLocale(language, DEFAULT_SPEECH_LOCALE);
  const sttEndpoint = endpoint ?? endpointFromEnv();

  const [bridge, setBridge] = useState<NativeSpeechBridge | null>(() =>
    nativeBridge !== undefined ? nativeBridge : readWindowBridge(),
  );
  const [status, setStatus] = useState<CaptureTranscriptionStatus>('idle');
  const [nativeListening, setNativeListening] = useState(false);

  const onResultRef = useRef(onResult);
  const onTranscriptRef = useRef(onTranscript);
  const onStoppedRef = useRef(onStopped);
  const onErrorRef = useRef(onError);
  const onStatusRef = useRef(onStatus);
  const nativeRunRef = useRef(0);
  useEffect(() => {
    onResultRef.current = onResult;
  }, [onResult]);
  useEffect(() => {
    onTranscriptRef.current = onTranscript;
  }, [onTranscript]);
  useEffect(() => {
    onStoppedRef.current = onStopped;
  }, [onStopped]);
  useEffect(() => {
    onErrorRef.current = onError;
  }, [onError]);
  useEffect(() => {
    onStatusRef.current = onStatus;
  }, [onStatus]);

  // A platform shell can inject the bridge after first paint.
  useEffect(() => {
    if (nativeBridge !== undefined) {
      setBridge(nativeBridge);
      return;
    }
    setBridge(readWindowBridge());
  }, [nativeBridge]);

  const publishStatus = useCallback((next: CaptureTranscriptionStatus) => {
    setStatus(next);
    onStatusRef.current?.(next);
  }, []);

  const startNative = useCallback(async () => {
    if (!bridge) return;
    const runId = ++nativeRunRef.current;
    setNativeListening(true);
    publishStatus('recording');
    try {
      await bridge.start({ language: speechLanguage, maxDurationMs });
      const settled = await bridge.result();
      if (runId !== nativeRunRef.current) return;
      const text = (settled?.text ?? '').trim();
      if (!text) throw new Error('No speech recognised.');
      onResultRef.current(
        text,
        transcriptionEvidenceFromNative(settled, {
          language: settled.language ?? speechLanguage,
          durationMs: settled.durationMs ?? null,
          provider: bridge.provider,
          providerVersion: bridge.providerVersion ?? null,
        }),
      );
      publishStatus('idle');
      onStoppedRef.current?.();
    } catch (err) {
      if (runId !== nativeRunRef.current) return;
      publishStatus('idle');
      onErrorRef.current?.(err instanceof Error ? err.message : String(err));
    } finally {
      if (runId === nativeRunRef.current) setNativeListening(false);
    }
  }, [bridge, maxDurationMs, publishStatus, speechLanguage]);

  const web = useSpeechToText({
    onResult: (text, evidence) => {
      publishStatus('idle');
      onResultRef.current(text, evidence);
    },
    onTranscript: (text) => onTranscriptRef.current?.(text),
    onStopped: () => {
      publishStatus('idle');
      onStoppedRef.current?.();
    },
    onError: (err) => {
      publishStatus('idle');
      onErrorRef.current?.(err);
    },
    language: speechLanguage,
    maxDurationMs,
  });

  const blob = useBlobSpeechCapture({
    onResult: (text, evidence) => onResultRef.current(text, evidence),
    onError: (err) => onErrorRef.current?.(err),
    onStatus: (next) => publishStatus(next),
    endpoint: sttEndpoint,
    language: speechLanguage,
    maxDurationMs,
  });

  const transport = useMemo<CaptureTransport>(
    () =>
      resolveCaptureTransport({
        nativeAvailable: !!bridge,
        preferCloud: preferCloudBlob(),
        endpointConfigured: !!(
          typeof process !== 'undefined' &&
          process.env.NEXT_PUBLIC_DOKKIT_STT_ENDPOINT?.trim()
        ),
        webSpeechAvailable: web.isSupported,
        blobAvailable: blob.isSupported || isBlobSpeechCaptureAvailable(),
      }),
    [bridge, blob.isSupported, web.isSupported],
  );

  const start = useCallback(() => {
    if (transport === 'native' && bridge) {
      void startNative();
      return;
    }
    if (transport === 'cloud_blob') {
      void blob.start();
      return;
    }
    if (transport === 'web_speech' && web.isSupported) {
      web.start();
      return;
    }
    if (blob.isSupported) void blob.start();
  }, [blob, bridge, startNative, transport, web]);

  const stop = useCallback(() => {
    if (transport === 'native' && bridge) {
      publishStatus('transcribing');
      void bridge.stop().catch(() => {
        /* the result() promise reports the failure */
      });
      return;
    }
    if (transport === 'cloud_blob') {
      blob.stop();
      return;
    }
    if (transport === 'web_speech' && web.isSupported) {
      web.stop();
      return;
    }
    blob.stop();
  }, [blob, bridge, publishStatus, transport, web]);

  const isListening =
    transport === 'native'
      ? nativeListening || status === 'transcribing'
      : transport === 'cloud_blob'
        ? blob.isListening || status === 'transcribing'
        : web.isListening;

  return {
    transport,
    /** True when the transcript settles only after the user stops. */
    isAfterStop: captureTransportIsAfterStop(transport),
    isSupported: transport !== 'unavailable',
    isListening,
    status,
    start,
    stop,
  };
}
