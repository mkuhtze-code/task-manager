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
  contextualAnchorToCaptureProposal,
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
  const semanticActs = result.pipeline?.interpretation?.semantic?.acts ?? [];
  const mappedActIds = new Set(interpretation.proposals.map((proposal) => proposal.actId).filter(Boolean));
  const dayAnchor = situationalDayAnchorToCaptureProposal(rawText, input.todayIso);
  const canonicalProposals = dayAnchor
    ? interpretation.proposals.filter((proposal) => !/\b(?:all\s+day|whole\s+day|on\s+the\s+tools|on\s+site|tied\s+up|flat\s+out)\b/i.test(proposal.sourceText ?? ''))
    : interpretation.proposals;
  const contextualAnchors = semanticActs
    .filter((act) => !mappedActIds.has(act.id))
    .filter((act) => !(dayAnchor && /\b(?:all\s+day|whole\s+day|on\s+the\s+tools|on\s+site|tied\s+up|flat\s+out)\b/i.test(act.rawSpan ?? '')))
    .map((act) => contextualAnchorToCaptureProposal({
      sourceText: act.rawSpan ?? '',
      todayIso: input.todayIso,
      actId: act.id,
      kind: act.kind,
      polarity: act.polarity,
      blocksTaskCreation: act.blocksTaskCreation,
      entityLinks: act.entityLinks?.map((link) => ({
        entityId: link.entityId,
        matchedSpan: link.matchedSpan,
        kind: link.kind,
      })),
    }))
    .flatMap((proposal) => proposal ? [proposal] : []);

  return createCaptureInterpretation(
    rawText,
    [...canonicalProposals, ...contextualAnchors, ...(dayAnchor ? [dayAnchor] : [])],
    interpretation.message,
  );
}
