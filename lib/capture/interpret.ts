/**
 * The single capture-text interpretation entry point.
 *
 * Typed text and speech transcripts both enter the deterministic speech
 * interpreter here. Speech may supply an already-computed artifact so learning
 * and proposal projection share one interpretation pass.
 *
 * This module only interprets. It never authorizes or persists a mutation.
 */
import {
  processCaptureSpeech,
  type CaptureSpeechResult,
  type ProcessCaptureSpeechInput,
} from '@/lib/speech/captureAdapter';
import {
  speechResultToCaptureInterpretation,
  situationalDayAnchorToCaptureProposal,
  createCaptureInterpretation,
  type CaptureInterpretation,
} from './proposal';

export type CaptureInputSource = 'text' | 'speech_transcript';

export type InterpretCaptureInput = {
  text: string;
  source: CaptureInputSource;
  todayIso?: string;
  userId?: string | null;
  understandingContext?: ProcessCaptureSpeechInput['understandingContext'];
  collectionContext?: ProcessCaptureSpeechInput['collectionContext'];
  languageModel?: ProcessCaptureSpeechInput['languageModel'];
  profile?: ProcessCaptureSpeechInput['profile'];
  /** Reuse a speech artifact only when it represents this exact utterance. */
  speechResult?: CaptureSpeechResult | null;
};

export function interpretCapture(input: InterpretCaptureInput): CaptureInterpretation {
  const rawText = input.text.trim();
  if (!rawText) {
    return { rawText: input.text, outcome: 'none', proposals: [], message: null };
  }

  const reusableSpeechResult =
    input.speechResult?.rawText.trim() === rawText ? input.speechResult : null;

  const result = reusableSpeechResult ?? processCaptureSpeech({
    text: rawText,
    todayIso: input.todayIso,
    userId: input.userId ?? undefined,
    understandingContext: input.understandingContext,
    collectionContext: input.collectionContext,
    languageModel: input.languageModel,
    profile: input.profile,
  });

  // source is explicit at the public boundary even though both sources share
  // the same deterministic interpretation rules after transcript extraction.
  void input.source;

  const interpretation = speechResultToCaptureInterpretation(result, input.todayIso);
  const dayAnchor = situationalDayAnchorToCaptureProposal(rawText, input.todayIso);
  if (!dayAnchor) return interpretation;

  return createCaptureInterpretation(
    rawText,
    [...interpretation.proposals, dayAnchor],
    interpretation.message,
  );
}
