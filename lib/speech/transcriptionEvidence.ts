/**
 * One canonical transcription evidence contract.
 *
 * Dokkit has two input transports (browser Web Speech and cloud blob STT).
 * Both must describe themselves the same way, so the semantic compiler can
 * keep the provider, the version, the language and the confidence that the
 * microphone path actually had. Before this contract the transcript was a bare
 * string and every downstream stage reported "medium".
 *
 * Rules:
 *   - never invent a provider or a confidence that the transport did not give;
 *   - an unknown confidence stays `unknown`, not `medium`;
 *   - this is metadata only. It never authorises a task write.
 */

export type TranscriptionPath = 'web_speech' | 'cloud_blob' | 'native';

export type TranscriptionConfidenceBand = 'low' | 'medium' | 'high' | 'unknown';

export type TranscriptionEvidence = {
  /** Which transport produced the transcript. */
  path: TranscriptionPath;
  /** Provider identifier as reported. Never a credential. */
  provider: string;
  providerVersion: string | null;
  language: string | null;
  /** Provider score in 0..1, or null when the provider gave none. */
  confidence: number | null;
  confidenceBand: TranscriptionConfidenceBand;
  /** Audio length when the transport measured it. */
  durationMs: number | null;
  /** When the transcript reached the capture surface. */
  capturedAt: string;
};

/** Same bands the speech decision layer already applies. */
export function transcriptionConfidenceBand(
  score: number | null | undefined,
): TranscriptionConfidenceBand {
  if (typeof score !== 'number' || !Number.isFinite(score)) return 'unknown';
  const clamped = Math.max(0, Math.min(1, score));
  if (clamped >= 0.85) return 'high';
  if (clamped >= 0.55) return 'medium';
  return 'low';
}

function finiteOrNull(value: unknown): number | null {
  const n = typeof value === 'string' ? Number(value) : value;
  return typeof n === 'number' && Number.isFinite(n) ? n : null;
}

export type CloudTranscriptionResponse = {
  text?: string;
  confidence?: number | string | null;
  language?: string | null;
  provider?: string | null;
  providerVersion?: string | null;
};

/**
 * Build evidence from a `/api/stt` response. The response shape is the only
 * authority here; a missing provider is reported as `unknown`.
 */
export function transcriptionEvidenceFromCloud(
  body: CloudTranscriptionResponse,
  opts?: { durationMs?: number | null; capturedAt?: string },
): TranscriptionEvidence {
  const confidence = finiteOrNull(body.confidence);
  return {
    path: 'cloud_blob',
    provider: (body.provider ?? 'unknown').trim() || 'unknown',
    providerVersion: body.providerVersion ?? null,
    language: body.language ?? null,
    confidence,
    confidenceBand: transcriptionConfidenceBand(confidence),
    durationMs: finiteOrNull(opts?.durationMs),
    capturedAt: opts?.capturedAt ?? new Date().toISOString(),
  };
}

/**
 * Build evidence from the browser Web Speech API. The browser exposes one
 * final result confidence, which is the best available signal.
 */
export function transcriptionEvidenceFromWebSpeech(opts?: {
  confidence?: number | null;
  language?: string | null;
  durationMs?: number | null;
  capturedAt?: string;
}): TranscriptionEvidence {
  const confidence = finiteOrNull(opts?.confidence);
  return {
    path: 'web_speech',
    provider: 'browser-web-speech',
    providerVersion: null,
    language: opts?.language ?? null,
    confidence,
    confidenceBand: transcriptionConfidenceBand(confidence),
    durationMs: finiteOrNull(opts?.durationMs),
    capturedAt: opts?.capturedAt ?? new Date().toISOString(),
  };
}

/**
 * Build evidence from a native bridge. The bridge is the only authority: a
 * missing provider is `native-unknown` and a missing score stays unknown.
 */
export function transcriptionEvidenceFromNative(
  result: {
    provider?: string | null;
    providerVersion?: string | null;
    language?: string | null;
    confidence?: number | string | null;
  },
  opts?: {
    provider?: string | null;
    providerVersion?: string | null;
    language?: string | null;
    durationMs?: number | null;
    capturedAt?: string;
  },
): TranscriptionEvidence {
  const confidence = finiteOrNull(result.confidence);
  const provider =
    (result.provider ?? opts?.provider ?? 'native-unknown').trim() || 'native-unknown';
  return {
    path: 'native',
    provider,
    providerVersion: result.providerVersion ?? opts?.providerVersion ?? null,
    language: result.language ?? opts?.language ?? null,
    confidence,
    confidenceBand: transcriptionConfidenceBand(confidence),
    durationMs: finiteOrNull(opts?.durationMs),
    capturedAt: opts?.capturedAt ?? new Date().toISOString(),
  };
}

/** One short, stable line for evidence trails and review surfaces. */
export function describeTranscriptionEvidence(
  evidence: TranscriptionEvidence | null | undefined,
): string {
  if (!evidence) return 'transcription=not_supplied';
  const confidence =
    evidence.confidence == null ? 'unknown' : evidence.confidence.toFixed(2);
  return [
    `path=${evidence.path}`,
    `provider=${evidence.provider}`,
    `version=${evidence.providerVersion ?? 'unknown'}`,
    `language=${evidence.language ?? 'unknown'}`,
    `confidence=${confidence}`,
    `band=${evidence.confidenceBand}`,
  ].join(';');
}
