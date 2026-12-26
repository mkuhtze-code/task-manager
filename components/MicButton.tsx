'use client';

import { useRef, useState } from 'react';
import { useCaptureTranscription } from '@/lib/useCaptureTranscription';
import type { TranscriptionEvidence } from '@/lib/speech/transcriptionEvidence';

function MicIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
      <path d="M12 15a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3Z" fill="currentColor" />
      <path d="M19 11a7 7 0 0 1-14 0M12 18v3" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" fill="none" />
    </svg>
  );
}

/**
 * Mic for Capture.
 * - Default: Web Speech live recognition (fast, free).
 * - Fallback / preferred cloud: MediaRecorder → POST /api/stt (or configured endpoint).
 * - Native: a platform shell bridge, when it is present.
 *
 * One hook resolves the transport and returns the transcript with its
 * evidence. This component only renders the button and maps state.
 */
export default function MicButton({
  onResult,
  onEvidence,
  size = 'default',
  onTranscript,
  onStart,
  onStateChange,
  onModeChange,
}: {
  /** Settled transcript, plus the transport evidence when it is available. */
  onResult: (text: string, evidence: TranscriptionEvidence) => void;
  onEvidence?: (evidence: TranscriptionEvidence) => void;
  onTranscript?: (text: string) => void;
  onStart?: () => void;
  onStateChange?: (state: 'idle' | 'listening' | 'processing' | 'error' | 'denied' | 'unsupported') => void;
  /** Identifies whether this transport streams interim text or transcribes after stop. */
  onModeChange?: (mode: 'live' | 'after-stop') => void;
  size?: 'default' | 'small';
}) {
  const [modeError, setModeError] = useState<string | null>(null);
  const modeErrorRef = useRef<string | null>(null);
  const [stopPending, setStopPending] = useState(false);

  const transcription = useCaptureTranscription({
    onResult: (text, evidence) => {
      onEvidence?.(evidence);
      onResult(text, evidence);
    },
    onTranscript,
    onStopped: () => {
      setStopPending(false);
      onStateChange?.('idle');
    },
    onStatus: (next) => {
      if (next === 'idle') setStopPending(false);
      if (next === 'idle' && modeErrorRef.current) return;
      onStateChange?.(next === 'recording' ? 'listening' : next === 'transcribing' ? 'processing' : 'idle');
    },
    onError: (err) => {
      if (err === 'not-allowed') {
        console.warn('Dokkit: microphone permission was denied.');
      }
      setModeError(err);
      modeErrorRef.current = err;
      setStopPending(false);
      onStateChange?.(err === 'not-allowed' || err === 'service-not-allowed' ? 'denied' : 'error');
    },
  });

  const { status, isSupported, isListening, isAfterStop } = transcription;
  const start = transcription.start;
  const stop = transcription.stop;

  const classes = [
    'mic-btn',
    size === 'small' ? 'mic-btn-small' : '',
    isListening ? 'listening' : '',
    status === 'transcribing' ? 'transcribing' : '',
  ]
    .join(' ')
    .trim();

  const label =
    status === 'transcribing'
      ? 'Transcribing…'
      : isListening
        ? 'Stop dictation'
        : 'Dictate by voice';

  return (
    <button
      type="button"
      className={classes}
      onClick={() => {
        setModeError(null);
        modeErrorRef.current = null;
        if (isListening) {
          setStopPending(true);
          onStateChange?.('processing');
          stop();
        } else if (isSupported) {
          setStopPending(false);
          onStart?.();
          onModeChange?.(isAfterStop ? 'after-stop' : 'live');
          onStateChange?.('listening');
          start();
        } else {
          onStateChange?.('unsupported');
        }
      }}
      aria-label={isListening ? 'Stop dictation' : isSupported ? 'Dictate by voice' : 'Voice dictation unavailable'}
      aria-pressed={isListening}
      title={modeError || (isSupported ? label : 'Voice dictation is unavailable in this browser. You can still type.')}
      disabled={status === 'transcribing' || stopPending}
    >
      <MicIcon />
      {isListening && status !== 'transcribing' && <span className="mic-btn-pulse" />}
    </button>
  );
}
