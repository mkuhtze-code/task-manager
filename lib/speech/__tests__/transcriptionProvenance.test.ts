import { describe, expect, it } from 'vitest';
import { processCaptureSpeech } from '@/lib/speech/captureAdapter';
import {
  describeTranscriptionEvidence,
  transcriptionConfidenceBand,
  transcriptionEvidenceFromCloud,
  transcriptionEvidenceFromWebSpeech,
} from '@/lib/speech/transcriptionEvidence';
import { fromSpeechInterpretation } from '@/lib/semantic-contract/adapters';

const UTTERANCE = 'Call Sam tomorrow about the quote';

describe('transcription evidence contract', () => {
  it('bands provider scores with the same thresholds as the decision layer', () => {
    expect(transcriptionConfidenceBand(0.92)).toBe('high');
    expect(transcriptionConfidenceBand(0.6)).toBe('medium');
    expect(transcriptionConfidenceBand(0.2)).toBe('low');
    expect(transcriptionConfidenceBand(null)).toBe('unknown');
    expect(transcriptionConfidenceBand(Number.NaN)).toBe('unknown');
  });

  it('keeps the cloud provider, language and score', () => {
    const evidence = transcriptionEvidenceFromCloud(
      { text: UTTERANCE, confidence: 0.91, language: 'en-NZ', provider: 'deepgram' },
      { durationMs: 4200, capturedAt: '2026-12-10T01:00:00.000Z' },
    );
    expect(evidence).toMatchObject({
      path: 'cloud_blob',
      provider: 'deepgram',
      language: 'en-NZ',
      confidence: 0.91,
      confidenceBand: 'high',
      durationMs: 4200,
      capturedAt: '2026-12-10T01:00:00.000Z',
    });
    expect(describeTranscriptionEvidence(evidence)).toContain('provider=deepgram');
  });

  it('does not invent a provider or a confidence', () => {
    const evidence = transcriptionEvidenceFromCloud({ text: UTTERANCE });
    expect(evidence.provider).toBe('unknown');
    expect(evidence.confidence).toBeNull();
    expect(evidence.confidenceBand).toBe('unknown');
    expect(transcriptionEvidenceFromWebSpeech().confidenceBand).toBe('unknown');
  });

  it('describes the browser recogniser as its own path', () => {
    expect(transcriptionEvidenceFromWebSpeech({ confidence: 0.6, language: 'en-NZ' })).toMatchObject({
      path: 'web_speech',
      provider: 'browser-web-speech',
      confidenceBand: 'medium',
    });
  });
});

describe('microphone to semantic compiler provenance', () => {
  it('carries cloud provider evidence into the decision and the envelope', () => {
    const transcription = transcriptionEvidenceFromCloud(
      { text: UTTERANCE, confidence: 0.92, language: 'en-NZ', provider: 'deepgram', providerVersion: 'nova-2' },
      { durationMs: 3200, capturedAt: '2026-12-10T01:00:00.000Z' },
    );
    const result = processCaptureSpeech({ text: UTTERANCE, userId: 'u1', transcription });

    expect(result.transcription).toEqual(transcription);
    expect(result.confidence.transcription).toBe('high');
    expect(result.pipeline.interpretation?.transcription?.provider).toBe('deepgram');
    expect(result.evidenceTrail.join(' ')).toContain('transcriptionConfidence:high');

    const envelope = fromSpeechInterpretation(result.pipeline.interpretation!);
    expect(envelope.source.transcription).toMatchObject({
      path: 'cloud_blob',
      provider: 'deepgram',
      providerVersion: 'nova-2',
      language: 'en-NZ',
      confidence: 0.92,
      confidenceBand: 'high',
    });
  });

  it('marks a low-confidence transcript as low instead of defaulting to medium', () => {
    const transcription = transcriptionEvidenceFromCloud({
      text: UTTERANCE,
      confidence: 0.31,
      provider: 'generic',
    });
    const result = processCaptureSpeech({ text: UTTERANCE, userId: 'u1', transcription });
    expect(result.confidence.transcription).toBe('low');
    expect(result.pipeline.decision?.transcriptionConfidence).toBe('low');
  });

  it('leaves typed capture without transcription evidence', () => {
    const result = processCaptureSpeech({ text: UTTERANCE, userId: 'u1' });
    expect(result.transcription).toBeNull();
    const envelope = fromSpeechInterpretation(result.pipeline.interpretation!);
    expect(envelope.source.transcription).toBeUndefined();
  });
});
