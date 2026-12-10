'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { DEFAULT_SPEECH_LOCALE, normalizeSpeechLocale } from '@/lib/speech/locale';
import {
  applySpeechRecognitionEvent,
  mergeSpeechFinal,
  type SpeechRecognitionEventLike,
} from '@/lib/speechCaptureAssembly';
import {
  transcriptionEvidenceFromWebSpeech,
  type TranscriptionEvidence,
} from '@/lib/speech/transcriptionEvidence';

// Thin wrapper around the browser's native SpeechRecognition API. Chrome
// (including Chrome for Android) supports this under the webkit-prefixed
// name; there's no official cross-browser standard yet, so unsupported
// browsers keep the text editor available and expose a recoverable mic state.
//
// continuous=true: keep listening until the user taps stop.
// Final transcripts are assembled with *replacement* semantics for progressive
// hypotheses so "check" → "check on" → "check on Monday" does not become
// "check check on check on Monday". The UI receives live interim hypotheses
// and one settled final string when the user stops.

type SpeechToTextHandlers = {
  /** The settled transcript and the browser-recognition evidence behind it. */
  onResult: (text: string, evidence: TranscriptionEvidence) => void;
  /** Live committed + interim hypothesis for the editable Capture dump. */
  onTranscript?: (text: string) => void;
  onStopped?: () => void;
  onError?: (error: string) => void;
  /** Safety ceiling for a forgotten mic; explicit stop remains the normal endpoint. Default 10 minutes. */
  maxDurationMs?: number;
  language?: string;
};

const DEFAULT_MAX_DURATION_MS = 10 * 60_000;

export function useSpeechToText({
  onResult,
  onTranscript,
  onStopped,
  onError,
  maxDurationMs = DEFAULT_MAX_DURATION_MS,
  language = DEFAULT_SPEECH_LOCALE,
}: SpeechToTextHandlers) {
  const [isListening, setIsListening] = useState(false);
  const [isSupported, setIsSupported] = useState(() =>
    typeof window !== 'undefined' && !!((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition)
  );
  const recognitionRef = useRef<any>(null);
  /** Committed finals only — never interim hypotheses. */
  const committedRef = useRef('');
  const interimRef = useRef('');
  const maxTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // True while we intentionally called stop() — suppresses restart onend
  const stoppingRef = useRef(false);
  // Prevent double-flush if onend fires more than once after stop
  const flushedRef = useRef(false);
  const failedRef = useRef(false);
  // Last final-result confidence and recording start, so the transcript keeps
  // its own provenance instead of a default band.
  const finalConfidenceRef = useRef<number | null>(null);
  const startedAtRef = useRef<number | null>(null);

  const onResultRef = useRef(onResult);
  const onTranscriptRef = useRef(onTranscript);
  const onStoppedRef = useRef(onStopped);
  const onErrorRef = useRef(onError);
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
    const SpeechRecognitionCtor =
      typeof window !== 'undefined' &&
      ((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);
    setIsSupported(!!SpeechRecognitionCtor);
  }, []);

  const clearMaxTimer = useCallback(() => {
    if (maxTimerRef.current != null) {
      clearTimeout(maxTimerRef.current);
      maxTimerRef.current = null;
    }
  }, []);

  const flushResult = useCallback(() => {
    if (flushedRef.current) return;
    flushedRef.current = true;
    const text = [committedRef.current, interimRef.current].filter(Boolean).join(' ').trim();
    committedRef.current = '';
    interimRef.current = '';
    if (!text) return;
    const startedAt = startedAtRef.current;
    onResultRef.current(
      text,
      transcriptionEvidenceFromWebSpeech({
        confidence: finalConfidenceRef.current,
        language: normalizeSpeechLocale(language ?? DEFAULT_SPEECH_LOCALE),
        durationMs: startedAt != null ? Date.now() - startedAt : null,
      }),
    );
  }, [language]);

  const stop = useCallback(() => {
    stoppingRef.current = true;
    clearMaxTimer();
    try {
      recognitionRef.current?.stop();
    } catch {
      // already stopped
    }
  }, [clearMaxTimer]);

  const start = useCallback(() => {
    const SpeechRecognitionCtor =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognitionCtor) return;

    stoppingRef.current = false;
    flushedRef.current = false;
    failedRef.current = false;
    committedRef.current = '';
    interimRef.current = '';
    finalConfidenceRef.current = null;
    startedAtRef.current = Date.now();
    clearMaxTimer();

    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // already stopped, ignore
      }
    }

    const recognition = new SpeechRecognitionCtor();
    recognition.continuous = true;
    // interimResults true is fine for engine state; we never commit interims
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;
    recognition.lang = normalizeSpeechLocale(language);

    recognition.onresult = (event: SpeechRecognitionEventLike) => {
      committedRef.current = applySpeechRecognitionEvent(committedRef.current, event);
      for (let i = Math.max(0, event.resultIndex | 0); i < event.results.length; i += 1) {
        const piece = event.results[i];
        const score = piece?.[0]?.confidence;
        if (piece?.isFinal && typeof score === 'number' && Number.isFinite(score)) {
          finalConfidenceRef.current = score;
        }
      }
      // Interim results are replacement hypotheses. Keep finals committed and
      // publish only the current interim suffix; never append every hypothesis.
      const interim: string[] = [];
      for (let i = Math.max(0, event.resultIndex | 0); i < event.results.length; i += 1) {
        const piece = event.results[i];
        if (piece && !piece.isFinal) {
          const value = piece[0]?.transcript?.trim();
          if (value) interim.push(value);
        }
      }
      interimRef.current = interim.join(' ');
      const liveText = [committedRef.current, interimRef.current].filter(Boolean).join(' ').trim();
      onTranscriptRef.current?.(liveText);
    };

    recognition.onerror = (event: any) => {
      const err = event?.error as string | undefined;
      // no-speech / aborted are normal when continuous and the user pauses
      // or taps stop — do not treat as hard failures.
      if (err === 'aborted' || err === 'no-speech') {
        return;
      }
      failedRef.current = true;
      setIsListening(false);
      clearMaxTimer();
      if (err) onErrorRef.current?.(err);
    };

    recognition.onend = () => {
      // Chrome sometimes ends continuous sessions after network blips or
      // long silence. Restart unless the user explicitly stopped — committed
      // text is kept and merged with replacement semantics across restarts.
      if (!stoppingRef.current && !failedRef.current && recognitionRef.current === recognition) {
        // A browser may end a segment on silence before marking its last
        // hypothesis final. Promote it once, then overlap-merge the next
        // recognition session so a long dump does not lose that phrase.
        if (interimRef.current) {
          committedRef.current = mergeSpeechFinal(committedRef.current, interimRef.current);
          interimRef.current = '';
          onTranscriptRef.current?.(committedRef.current);
        }
        try {
          recognition.start();
          return;
        } catch {
          // cannot restart — fall through to idle
        }
      }
      recognitionRef.current = null;
      setIsListening(false);
      clearMaxTimer();
      flushResult();
      stoppingRef.current = false;
      if (!failedRef.current) onStoppedRef.current?.();
    };

    recognitionRef.current = recognition;
    setIsListening(true);
    try {
      recognition.start();
    } catch (e) {
      setIsListening(false);
      recognitionRef.current = null;
      onErrorRef.current?.(String(e));
      return;
    }

    maxTimerRef.current = setTimeout(() => {
      stop();
    }, maxDurationMs);
  }, [clearMaxTimer, flushResult, language, maxDurationMs, stop]);

  useEffect(() => {
    return () => {
      stoppingRef.current = true;
      clearMaxTimer();
      try {
        recognitionRef.current?.stop();
      } catch {
        /* ignore */
      }
    };
  }, [clearMaxTimer]);

  return { isSupported, isListening, start, stop };
}
