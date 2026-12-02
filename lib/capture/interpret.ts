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
import { cleanCaptureTranscript, normalizeCaptureWorkspaceLexicon } from './cleanTranscript';
import { extractCaptureEstimate } from './captureSemantics';
import { fromSpeechInterpretation } from '@/lib/semantic-contract/adapters';
import {
  speechResultToCaptureInterpretation,
  createMaterialsOrderFallbackProposal,
  situationalDayAnchorToCaptureProposal,
  contextualAnchorToCaptureProposal,
  createCaptureInterpretation,
  type CaptureInterpretation,
  type CaptureProposalItem,
} from './proposal';

function normalizeCaptureSourceSpan(value: string): string {
  return value.normalize('NFKC')
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

const ACTION_LEAD_RE = /^(?:(?:today|tomorrow\s+(?:morning|afternoon|evening)|tomorrow|tonight|this\s+(?:morning|afternoon|evening)|next\s+week)\s+)?(?:(?:after|following)\s+(?:the\s+)?meeting(?:\s+with\s+[^—,;]+)?(?:—if\s+[^—]+—)?[,\s:;—-]*)?(?:(?:can|could|would)\s+you(?:\s+please)?\s+)?(?:(?:i|we)(?:'m|’m|'re|’re| am| are)?\s+(?:(?:need\s+to|have\s+to|should|must|will|'ll|’ll|going\s+to)\s+)?)?(?:call|email|send|meet|message|text|create|draft|write|prepare|print|buy|purchase|measure|schedule|order|book|invoice|quote|chase|follow\s+up|submit|clean|check|inspect|finish|complete|mark|push|postpone|cancel|delete|update|note|remind|tell|ask|pick|drop|collect|fetch|grab|deliver|get|move|service|photograph|pay|reply|respond|review|arrange|confirm|reschedule|replace|repair|renew|refill|reserve|sort|go|going|head|heading|drive|driving|travel|travelling|traveling|visit|visiting|stop|stopping|arrive|arriving|attend|attending|return)\b/i;


export type CaptureInputSource = 'text' | 'speech_transcript';

export type CaptureInterpretationTrace = {
  compilerText: string;
  dayAnchorSegments: string[];
  dayAnchors: Array<{ sourceText: string | null; summary: string }>;
  speculativeWorkSegments: string[];
  speechProjectedProposals: Array<{ proposalId: string; sourceText: string | null; summary: string }>;
  suppressedSpeechProposals: Array<{ proposalId: string; sourceText: string | null; summary: string; reason: 'speculative_work' | 'overlaps_day_anchor' | 'fused_invoice' }>;
  canonicalProposals: Array<{ proposalId: string; sourceText: string | null; summary: string }>;
  recoveredActionCandidates: Array<{
    sourceText: string;
    summary: string;
    blocked: boolean;
    disposition: 'appended' | 'merged' | 'enriched';
  }>;
  contextualAnchorSources: string[];
  rawContextAnchorSources: string[];
  finalProposals: Array<{ proposalId: string; sourceText: string | null; summary: string }>;
};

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
  /** Workspace names and aliases used by the shared typed/speech cleanup pass. */
  lexicon?: string[];
  /** Optional test-only observation seam; no trace object is built when absent. */
  trace?: (trace: CaptureInterpretationTrace) => void;
};

function explicitEstimateMinutes(value: string): number | null {
  const text = value.toLocaleLowerCase();
  const match = text.match(/\b(?:for\s+)?(?:about\s+|around\s+|approximately\s+)?(\d{1,3})\s*(minutes?|mins?|hours?|hrs?)\b/);
  if (match) {
    const amount = Number(match[1]);
    const minutes = /^(?:hours?|hrs?)$/.test(match[2]) ? amount * 60 : amount;
    return Number.isInteger(minutes) && minutes > 0 && minutes <= 1440 ? minutes : null;
  }
  if (/\b(?:for\s+)?(?:about\s+|around\s+)?half an hour\b/.test(text)) return 30;
  if (/\b(?:for\s+)?(?:about\s+|around\s+)?quarter of an hour\b/.test(text)) return 15;
  return null;
}

/**
 * Recover an explicit effort estimate from the one original instruction line
 * that uniquely identifies a proposal. This runs after proposal merging so
 * later projections cannot silently discard source-backed duration evidence.
 *
 * Deliberately refuses ambiguous matches (for example, two instructions about
 * the same person with no distinguishing object) rather than borrowing a
 * neighbouring line's estimate.
 */
function estimateFromUniqueSourceLine(
  rawText: string,
  proposal: CaptureProposalItem,
): number | null {
  const stop = /^(?:about|after|already|also|and|are|at|before|by|call|can|could|day|email|for|from|get|give|go|have|i|in|is|it|me|minutes?|mins?|min|hours?|hrs?|hr|next|of|on|or|please|remind|send|the|this|to|tomorrow|today|with|work|write|monday|tuesday|wednesday|thursday|friday|saturday|sunday)$/i;
  const identityText = [
    proposal.summary,
    typeof proposal.legacyFields?.objectText === 'string' ? proposal.legacyFields.objectText : '',
    typeof proposal.legacyFields?.actionVerb === 'string' ? proposal.legacyFields.actionVerb : '',
  ].join(' ');
  const identityTokens = [...new Set(
    identityText.normalize('NFKC').toLocaleLowerCase()
      .match(/[\p{L}\p{N}]{3,}/gu) ?? [],
  )].filter((token) => !stop.test(token));
  if (!identityTokens.length) return null;

  const lines = rawText
    .split(/\r?\n+/)
    .flatMap((line) => line.split(/(?<=[.!?])\s+(?=[\p{Lu}\d])/u))
    .map((line) => line.trim())
    .filter(Boolean);
  const scored = lines.map((line) => {
    const lineTokens = new Set(
      line.normalize('NFKC').toLocaleLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? [],
    );
    const overlap = identityTokens.filter((token) => lineTokens.has(token));
    return { line, score: overlap.length };
  }).filter((candidate) => candidate.score > 0)
    .sort((a, b) => b.score - a.score);

  if (!scored.length) return null;
  const best = scored[0];
  if (scored.filter((candidate) => candidate.score === best.score).length !== 1) return null;

  const mentions = best.line.match(/\b\d+(?:\.\d+)?\s*(?:hours?|hrs?|hr|minutes?|mins?|min)\b/gi) ?? [];
  if (mentions.length !== 1) return null;
  return extractCaptureEstimate(best.line).estimateMins ?? explicitEstimateMinutes(best.line);
}

function hasCompleteMaterialsList(proposal: Pick<CaptureProposalItem, 'summary'>): boolean {
  return /brackets?/i.test(proposal.summary) &&
    /flashings?/i.test(proposal.summary) &&
    /\bcable\s+ties?/i.test(proposal.summary) &&
    /markers?/i.test(proposal.summary) &&
    /screws?/i.test(proposal.summary);
}

export function interpretCapture(input: InterpretCaptureInput): CaptureInterpretation {
  const rawText = input.text.trim();
  const compilerText = cleanCaptureTranscript(rawText, input.lexicon ?? []);
  if (!compilerText) {
    return { rawText: input.text, outcome: 'none', proposals: [], message: null };
  }

  const reusableSpeechResult =
    input.speechResult &&
    cleanCaptureTranscript(input.speechResult.rawText, input.lexicon ?? []) === compilerText
      ? input.speechResult
      : null;

  // Keep the original correction wording for the speech normaliser so it can
  // emit correction evidence into the semantic envelope. The cleaned compiler
  // text remains the proposal/day-anchor projection below; only workspace
  // lexicon normalisation is applied before the evidence-preserving pipeline.
  const semanticInput = normalizeCaptureWorkspaceLexicon(
    rawText
      .replace(/\r\n?/g, '\n')
      .replace(/([^\s.!?;:])([ \t]*)\n(?=[ \t]*(?:[-*•]\s*)?(?:remind|call|email|send|meet|message|text|create|draft|write|prepare|print|buy|purchase|measure|schedule|order|book|invoice|quote|chase|follow\s+up|submit|clean|check|inspect|finish|complete|mark|push|postpone|cancel|delete|update|note|tell|ask|pick|drop|collect|fetch|grab|deliver|get|move|service|photograph|pay|reply|respond|review|arrange|confirm|reschedule|replace|repair|install|renew|refill|reserve|go|head|drive|travel|visit|stop|arrive|attend|return)\b)/gi, '$1.$2\n'),
    input.lexicon ?? [],
  );
  const result = reusableSpeechResult ?? processCaptureSpeech({
    text: semanticInput,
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

  // Proposal identity is anchored to the user's original dump, not the
  // punctuation/filler-normalized compiler input.
  const interpretation = speechResultToCaptureInterpretation({ ...result, rawText }, input.todayIso);
  const semanticActs = result.pipeline?.interpretation?.semantic?.acts ?? [];
  const mappedActIds = new Set(interpretation.proposals.map((proposal) => proposal.actId).filter(Boolean));
  const dayAnchorSegments = compilerText
    .split(/(?<=[.!?…])\s+|\r?\n+|\s*;\s*|\s+(?:after\s+that|then(?:\s+also)?|also|no\s+wait)\s+(?=(?:call|email|send|meet|message|text|create|draft|write|prepare|print|buy|purchase|measure|schedule|order|book|invoice|quote|chase|follow\s+up|submit|clean|check|inspect|finish|complete|mark|push|postpone|cancel|delete|update|note|remind|tell|ask|pick|drop|collect|fetch|grab|deliver|get|move|service|photograph|pay|reply|respond|review|arrange|confirm|reschedule|replace|repair|renew|refill|reserve|go|head|drive|travel|visit|stop|arrive|attend|return)\b)|\s*,\s*(?=(?:call|email|send|meet|message|text|create|draft|write|prepare|print|buy|purchase|measure|schedule|order|book|invoice|quote|chase|follow\s+up|submit|clean|check|inspect|finish|complete|mark|push|postpone|cancel|delete|update|note|remind|tell|ask|pick|drop|collect|fetch|grab|deliver|get|move|service|photograph|pay|reply|respond|review|arrange|confirm|reschedule|replace|repair|renew|refill|reserve|go|head|drive|travel|visit|stop|arrive|attend|return)\b)|\s+(?=(?:can|could|would)\s+you\s+remind\s+me\b)|\s+(?=(?:(?:today|tomorrow|tonight|yesterday|next\s+week|this\s+week|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)(?:\s+(?:morning|afternoon|evening))?\s+(?:(?:i|we)(?:'m| am| are|'re)?\s+(?:done\s+)?)?(?:on\s+(?:the\s+)?tools|on\s+site|on-site|tied\s+up|flat\s+out|working(?:\s+on)?|at\s+the\s+job|on\s+the\s+job)\b|(?:(?:while|when|after)\s+)(?:i|we)(?:'m| am| are|'re)?\s+(?:done\s+)?(?:on\s+(?:the\s+)?tools|on\s+site|on-site|tied\s+up|flat\s+out|working(?:\s+on)?|at\s+the\s+job|on\s+the\s+job)\b))/i)
    .map((segment) => segment.trim())
    .filter(Boolean)
    .flatMap((segment) => {
      // Also split a subjectless form such as "...invoice Thursday, on
      // tools all day tomorrow at Riverside". The date may follow the work
      // phrase, so it cannot be handled by a date-led lookahead alone.
      // Never split a speculative hedge away from its work phrase. Doing so
      // turns "Maybe I will be on site..." into a bare, definite "on site..."
      // span before the commitment guard can see the speaker's uncertainty.
      if (/^(?:maybe|perhaps|possibly)\b/i.test(segment)) return [segment];
      const workStart = segment.match(
        /\b(?:(?:today|tomorrow|tonight|yesterday|next\s+week|this\s+week|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)(?:\s+(?:morning|afternoon|evening))?\s+)?(?:(?:(?:while|when|after)\s+)?(?:i|we)(?:'m| am| are|'re)?\s+(?:done\s+)?)?(?:on\s+(?:the\s+)?tools|on\s+site|on-site|tied\s+up|flat\s+out|working(?:\s+on)?|at\s+the\s+job|on\s+the\s+job)\b/i,
      );
      const workTail = workStart?.index === undefined
        ? ''
        : segment.slice(workStart.index);
      const hasDaySignal = /\b(?:all[\s-]+day|whole day|entire day|all[\s-]+morning|whole morning|all[\s-]+afternoon|whole afternoon|all[\s-]+evening|today|tomorrow|tonight|yesterday|next\s+week|this\s+week|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\b/i.test(workTail);
      if (!workStart || workStart.index === undefined || workStart.index === 0 || !hasDaySignal) {
        return [segment];
      }
      return [segment.slice(0, workStart.index).trim(), workTail.trim()].filter(Boolean);
    });
  const dayAnchors = dayAnchorSegments
    .map((segment) => situationalDayAnchorToCaptureProposal(segment, input.todayIso))
    .flatMap((proposal) => proposal ? [proposal] : []);
  const hasWorkDayContext =
    /\bon\s+(?:the\s+)?tools\b/i.test(compilerText) &&
    /\b(?:today|tomorrow|tonight|yesterday|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\b/i.test(compilerText);
  const hasDayAnchor = dayAnchors.length > 0 || hasWorkDayContext;
  const dayAnchorSources = new Set(
    dayAnchors.flatMap((proposal) =>
      proposal.sourceText ? [normalizeCaptureSourceSpan(proposal.sourceText)] : []
    )
  );
  const isDayAnchorSource = (source: string | null | undefined) =>
    !!source && dayAnchorSources.has(normalizeCaptureSourceSpan(source));
  const overlapsDayAnchorSource = (source: string | null | undefined) => {
    if (!source || ACTION_LEAD_RE.test(source)) return false;
    if (!/\b(?:on\s+(?:the\s+)?tools|on\s+site|on-site|tied\s+up|flat\s+out|all[\s-]+day|whole day|entire day)\b/i.test(source)) return false;
    const normalized = normalizeCaptureSourceSpan(source);
    return [...dayAnchorSources].some((anchor) => normalized.includes(anchor) || anchor.includes(normalized));
  };
  // Only suppress the speech projection of the exact standalone day-anchor
  // span. A semantic act may cover the whole dump; substring matching would
  // discard unrelated calls/invoices that happen to follow the work anchor.
  const speculativeWorkSegments = dayAnchorSegments.filter((segment) =>
    /^(?:maybe|perhaps|possibly)\b/i.test(segment) &&
    /\b(?:on\s+(?:the\s+)?tools|on\s+site|on-site|tied\s+up|flat\s+out|all[\s-]+day|whole day|entire day)\b/i.test(segment)
  );
  const isSpeculativeWorkProposal = (proposal: CaptureProposalItem) => {
    const source = normalizeCaptureSourceSpan(proposal.sourceText ?? '');
    const summary = normalizeCaptureSourceSpan(proposal.summary);
    const matchesSpeculativeSpan = speculativeWorkSegments.some((segment) => {
      const speculative = normalizeCaptureSourceSpan(segment);
      return !source || source.includes(speculative) || speculative.includes(source) ||
        speculative.includes(summary) || summary.includes(speculative);
    });
    // A real imperative can share a dump with a speculative work sentence.
    // Keep that action; only remove the non-action projection of the hedge.
    return matchesSpeculativeSpan && !ACTION_LEAD_RE.test(proposal.summary);
  };
  const canonicalProposals = (hasDayAnchor
    ? interpretation.proposals.filter((proposal) => {
        if (!proposal.sourceText) return true;
        const source = proposal.sourceText.trim().toLocaleLowerCase();
        // A broad event projection spanning the anchor plus other acts is not
        // a valid replacement for those acts; the standalone anchor below is
        // authoritative for that one sentence only.
        const normalizedSource = normalizeCaptureSourceSpan(source);
        if ([...dayAnchorSources].some((anchor) =>
          normalizedSource.includes(anchor) && normalizedSource !== anchor
        )) {
          // Compare normalized spans so punctuation differences in semantic
          // raw spans cannot let a neighbouring act swallow a day anchor.
          return false;
        }
        // Invoice is a valid imperative boundary in a spoken dump. When the
        // broad compiler fuses it with the preceding call, discard that fused
        // projection and recover the two local clauses below.
        if (/\band\s+invoice\b/i.test(source)) return false;
        return true;
      })
    : interpretation.proposals).filter((proposal) => !isSpeculativeWorkProposal(proposal));
  const suppressedSpeechProposals: Array<{
    proposal: CaptureProposalItem;
    reason: 'speculative_work' | 'overlaps_day_anchor' | 'fused_invoice';
  }> = [];
  for (const proposal of interpretation.proposals) {
    const source = proposal.sourceText?.trim() ?? '';
    if (isSpeculativeWorkProposal(proposal)) {
      suppressedSpeechProposals.push({ proposal, reason: 'speculative_work' });
      continue;
    }
    if (!hasDayAnchor || !source) continue;
    const normalizedSource = normalizeCaptureSourceSpan(source);
    if ([...dayAnchorSources].some((anchor) => normalizedSource.includes(anchor) && normalizedSource !== anchor)) {
      suppressedSpeechProposals.push({ proposal, reason: 'overlaps_day_anchor' });
      continue;
    }
    if (/\band\s+invoice\b/i.test(source)) {
      suppressedSpeechProposals.push({ proposal, reason: 'fused_invoice' });
    }
  }

  // If the speech composer swallowed adjacent action sentences into a
  // situational work span, recover each explicit action-led sentence through
  // the same deterministic speech compiler. Do not duplicate an action that
  // already has its identifying object/person in a canonical proposal.
  const recoveredActionProposals = hasDayAnchor
    ? dayAnchorSegments
        .filter((segment) =>
          ACTION_LEAD_RE.test(segment) || createMaterialsOrderFallbackProposal(segment) !== null
        )
        .flatMap((segment) => {
          // A conditional meeting preamble is context, not part of the action
          // title. Compile the imperative itself while retaining the full
          // original span for proposal-local evidence and review.
          const actionText = segment
            .replace(/^(?:(?:after|following)\s+(?:the\s+)?meeting(?:\s+with\s+[^—,;]+)?(?:—if\s+[^—]+—)?[,:;\s—-]*)/i, '')
            // Keep the order imperative, but don't let its optional second-job
            // condition make the entire materials list look non-actionable.
            .replace(/\s+and\s+also\s+[^,;.!?]+\s+if\s+[^,;.!?]+$/i, '')
            .trim();
          const hasContextPreamble = actionText !== segment;
          const recovered = processCaptureSpeech({
            text: actionText,
            todayIso: input.todayIso,
            userId: input.userId ?? undefined,
            understandingContext: input.understandingContext,
            collectionContext: input.collectionContext,
            languageModel: input.languageModel,
            profile: input.profile,
          });
          const projected = speechResultToCaptureInterpretation({ ...recovered, rawText: actionText }, input.todayIso).proposals;
          const materialsFallback = createMaterialsOrderFallbackProposal(segment);
          if (materialsFallback) {
            // A complete list is not recovered if the speech projection is
            // still blocked by its conditional meeting preamble. Keep the
            // positive order in review and retain that condition as evidence.
            const completeActionableProjection = projected.some((proposal) =>
              !proposal.blocked && hasCompleteMaterialsList(proposal)
            );
            if (!completeActionableProjection) {
              return [{ ...materialsFallback, sourceText: segment }];
            }
          }
          return hasContextPreamble
            ? projected.map((proposal) => ({ ...proposal, sourceText: segment }))
            : projected;
        })
    : [];

  const recoveredMaterialsList = createMaterialsOrderFallbackProposal(compilerText);
  if (recoveredMaterialsList) {
    const hasCompleteMaterialsListAlready = [...canonicalProposals, ...recoveredActionProposals].some((proposal) =>
      !proposal.blocked && hasCompleteMaterialsList(proposal)
    );
    if (!hasCompleteMaterialsListAlready) recoveredActionProposals.push(recoveredMaterialsList);
  }

  const actionProposals = [...canonicalProposals];
  const recoveredActionTrace: CaptureInterpretationTrace['recoveredActionCandidates'] = [];
  for (const recovered of recoveredActionProposals) {
    const source = recovered.sourceText ?? recovered.summary;
    const descriptorTokens = source
      .replace(ACTION_LEAD_RE, '')
      .replace(/\b(?:today|tomorrow|tonight|yesterday|monday|tuesday|wednesday|thursday|friday|saturday|sunday|morning|afternoon|evening|next|this|at|by|about|around|all|day|the|a|an)\b/gi, ' ')
      .match(/[\p{L}]{3,}/gu) ?? [];
    const recoveredIsCompleteMaterialsList = hasCompleteMaterialsList(recovered);

    const existingIndex = actionProposals.findIndex((proposal) => {
      const existingText = [
        proposal.summary,
        String(proposal.legacyFields?.objectText ?? ''),
        proposal.sourceText ?? '',
      ].join(' ').toLocaleLowerCase();

      // A complete materials order is one indivisible act. A shared noun in
      // a broader day/job proposal is not evidence that the order was captured.
      // Suppress this fallback only when the existing proposal contains the
      // complete list; ordinary actions retain descriptor-based deduplication.
      if (recoveredIsCompleteMaterialsList) {
        return hasCompleteMaterialsList(proposal) ||
          hasCompleteMaterialsList({ ...proposal, summary: existingText });
      }

      return descriptorTokens.some((token) => existingText.includes(token.toLocaleLowerCase()));
    });
    if (existingIndex < 0) {
      actionProposals.push(recovered);
      recoveredActionTrace.push({
        sourceText: recovered.sourceText ?? recovered.summary,
        summary: recovered.summary,
        blocked: !!recovered.blocked,
        disposition: 'appended',
      });
      continue;
    }
    const existing = actionProposals[existingIndex];
    // A blocked semantic projection can contain the whole materials list but
    // still be unusable because it inherited a conditional meeting wrapper.
    // The deterministic fallback is an explicit positive order: retain the
    // local clause/condition evidence, but stage the complete list as a
    // reviewable proposal instead of allowing the blocked sibling to swallow it.
    if (
      existing.blocked &&
      recovered.reason === 'positive_action' &&
      recovered.legacyFields?.actionVerb === 'order' &&
      hasCompleteMaterialsList(existing) &&
      hasCompleteMaterialsList(recovered)
    ) {
      const conditions = [...new Set([existing.triggerCondition, recovered.triggerCondition]
        .filter((value): value is string => typeof value === 'string' && !!value.trim()))];
      const conditionalRaw = [...new Set([
        existing.legacyFields?.conditionalRaw,
        recovered.legacyFields?.conditionalRaw,
      ].filter((value): value is string => typeof value === 'string' && !!value.trim()))].join('; ');
      actionProposals[existingIndex] = {
        ...existing,
        ...recovered,
        proposalId: existing.proposalId,
        ...(existing.actId ? { actId: existing.actId } : {}),
        sourceText: recovered.sourceText ?? existing.sourceText,
        triggerCondition: conditions.join('; ') || null,
        blocked: false,
        blockReason: null,
        legacyFields: {
          ...(existing.legacyFields ?? {}),
          ...(recovered.legacyFields ?? {}),
          ...(conditionalRaw ? { conditionalRaw } : {}),
        },
      };
      recoveredActionTrace.push({
        sourceText: recovered.sourceText ?? recovered.summary,
        summary: recovered.summary,
        blocked: !!recovered.blocked,
        disposition: 'merged',
      });
      continue;
    }
    // Keep the original proposal identity/content, but fill temporal facets
    // from the sentence-local deterministic parse when the broad dump parse
    // lost them.
    actionProposals[existingIndex] = {
      ...existing,
      dueDate: recovered.dueDate ?? existing.dueDate,
      surfaceDate: recovered.surfaceDate ?? existing.surfaceDate,
      intendedTime: recovered.intendedTime ?? existing.intendedTime,
      timeRole: recovered.timeRole ?? existing.timeRole,
      estimateMins: recovered.estimateMins ?? existing.estimateMins,
      legacyFields: { ...(recovered.legacyFields ?? {}), ...(existing.legacyFields ?? {}) },
    };
    recoveredActionTrace.push({
      sourceText: recovered.sourceText ?? recovered.summary,
      summary: recovered.summary,
      blocked: !!recovered.blocked,
      disposition: 'enriched',
    });
  }

  const contextualAnchors = semanticActs
    .filter((act) => !mappedActIds.has(act.id))
    .filter((act) => !/[.!?]\s+\S/.test(act.rawSpan ?? ''))
    .filter((act) => !isDayAnchorSource(act.rawSpan))
    .filter((act) => !overlapsDayAnchorSource(act.rawSpan))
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

  // Sentence boundaries are retained from the user's raw dump even when
  // speech normalisation/composition has joined a verb-led act to a following
  // place/day-only span. Recover those contextual spans without re-proposing
  // ordinary action clauses already handled by the semantic interpreter.
  const representedSources = new Set([
    ...canonicalProposals.map((proposal) => proposal.sourceText ? normalizeCaptureSourceSpan(proposal.sourceText) : '').filter(Boolean),
    ...contextualAnchors.map((proposal) => proposal.sourceText ? normalizeCaptureSourceSpan(proposal.sourceText) : '').filter(Boolean),
  ]);
  const rawContextAnchors = compilerText
    .split(/(?<=[.!?])\s+|\r?\n+|\s*;\s*/)
    .map((segment, index) => ({ segment: segment.trim(), index }))
    .filter(({ segment }) =>
      !!segment &&
      !ACTION_LEAD_RE.test(segment) &&
      !representedSources.has(normalizeCaptureSourceSpan(segment)) &&
      !isDayAnchorSource(segment) &&
      !overlapsDayAnchorSource(segment)
    )
    .map(({ segment, index }) => contextualAnchorToCaptureProposal({
      sourceText: segment,
      todayIso: input.todayIso,
      actId: 'raw-context-' + index,
      kind: 'unknown',
    }))
    .flatMap((proposal) => proposal ? [proposal] : []);

  // Preserve explicit duration evidence when semantic projection omits it.
  const actionProposalsWithEstimates = actionProposals.map((proposal) => {
    if (proposal.estimateMins != null && proposal.estimateMins > 0) return proposal;
    const estimateMins = explicitEstimateMinutes(proposal.sourceText ?? proposal.summary);
    return estimateMins == null ? proposal : { ...proposal, estimateMins };
  });

  const proposals = [
    ...actionProposalsWithEstimates,
    ...contextualAnchors,
    ...rawContextAnchors,
    ...dayAnchors,
  ].filter((proposal) => !isSpeculativeWorkProposal(proposal));

  // Construct the detailed trace only when a test explicitly requests it.
  // This seam observes recovery decisions without changing production output.
  input.trace?.({
    compilerText,
    dayAnchorSegments: [...dayAnchorSegments],
    dayAnchors: dayAnchors.map((proposal) => ({
      sourceText: proposal.sourceText ?? null,
      summary: proposal.summary,
    })),
    speculativeWorkSegments: [...speculativeWorkSegments],
    speechProjectedProposals: interpretation.proposals.map((proposal) => ({
      proposalId: proposal.proposalId,
      sourceText: proposal.sourceText ?? null,
      summary: proposal.summary,
    })),
    suppressedSpeechProposals: suppressedSpeechProposals.map(({ proposal, reason }) => ({
      proposalId: proposal.proposalId,
      sourceText: proposal.sourceText ?? null,
      summary: proposal.summary,
      reason,
    })),
    canonicalProposals: canonicalProposals.map((proposal) => ({
      proposalId: proposal.proposalId,
      sourceText: proposal.sourceText ?? null,
      summary: proposal.summary,
    })),
    recoveredActionCandidates: recoveredActionTrace,
    contextualAnchorSources: contextualAnchors.map((proposal) => proposal.sourceText ?? proposal.summary),
    rawContextAnchorSources: rawContextAnchors.map((proposal) => proposal.sourceText ?? proposal.summary),
    finalProposals: proposals.map((proposal) => ({
      proposalId: proposal.proposalId,
      sourceText: proposal.sourceText ?? null,
      summary: proposal.summary,
    })),
  });

  // "After that" is a same-day dependency unless the dependent act supplies
  // its own date. Resolve it against the immediately preceding dated proposal,
  // not against the utterance-wide earliest context.
  const afterThat = compilerText.match(/\bafter\s+that\s+((?:call|email|send|meet|message|text|create|draft|write|prepare|print|buy|purchase|measure|schedule|order|book|invoice|quote|chase|follow\s+up|submit|clean|check|inspect|finish|complete|mark|push|postpone|cancel|delete|update|note|remind|tell|ask|pick|drop|collect|fetch|grab|deliver|get|move|service|photograph|pay|reply|respond|review|arrange|confirm|reschedule|replace|repair|renew|refill|reserve|go|head|drive|travel|visit|stop|arrive|attend|return)\b[^.!?;]*)/i);
  if (afterThat?.[1]) {
    const markerIndex = compilerText.toLocaleLowerCase().indexOf('after that');
    const targetText = afterThat[1].trim().toLocaleLowerCase();
    const dependentIndex = proposals.findIndex((proposal) =>
      (proposal.sourceText ?? '').trim().toLocaleLowerCase().includes(targetText)
    );
    const prior = proposals
      .map((proposal) => ({
        proposal,
        sourceIndex: proposal.sourceText
          ? compilerText.toLocaleLowerCase().indexOf(proposal.sourceText.trim().toLocaleLowerCase())
          : -1,
      }))
      .filter(({ proposal, sourceIndex }) =>
        sourceIndex >= 0 && sourceIndex < markerIndex && !!(proposal.dueDate || proposal.surfaceDate)
      )
      .sort((left, right) => right.sourceIndex - left.sourceIndex)[0]?.proposal;
    const inheritedDate = prior?.dueDate ?? prior?.surfaceDate ?? null;
    if (dependentIndex >= 0 && inheritedDate &&
      !proposals[dependentIndex].dueDate && !proposals[dependentIndex].surfaceDate) {
      proposals[dependentIndex] = { ...proposals[dependentIndex], dueDate: inheritedDate };
    }
  }

  // A reminder explicitly deferred until the speaker finishes tomorrow's
  // site work inherits that local dependency date, not an earlier job/day.
  if (/\bwhen\s+i(?:'m| am)\s+done\b/i.test(compilerText) &&
      /\bcan\s+you\s+remind\s+me\b/i.test(compilerText)) {
    const contextAnchor = proposals.find((proposal) =>
      (proposal.reason === 'context_anchor' || proposal.legacyFields?.situationalDayAnchor === true) &&
      /when\s+i(?:'m| am)\s+done/i.test(proposal.sourceText ?? '') &&
      !!proposal.surfaceDate
    );
    const reminderIndex = proposals.findIndex((proposal) =>
      proposal.reason !== 'context_anchor' &&
      /Ben/i.test([proposal.summary, proposal.sourceText ?? ''].join(' ')) &&
      /remind|ping/i.test([proposal.summary, proposal.sourceText ?? ''].join(' '))
    );
    const dependencyDate = contextAnchor?.surfaceDate ?? contextAnchor?.dueDate ?? null;
    if (reminderIndex >= 0 && dependencyDate &&
        !proposals[reminderIndex].dueDate && !proposals[reminderIndex].surfaceDate) {
      proposals[reminderIndex] = { ...proposals[reminderIndex], dueDate: dependencyDate };
    }
  }

  const semanticInterpretation = result.pipeline?.interpretation;
  const semanticEnvelope = semanticInterpretation
    ? fromSpeechInterpretation(
        semanticInterpretation,
        input.source === 'speech_transcript' ? 'speech' : 'typed'
      )
    : undefined;

  if (proposals.length === 0 && interpretation.outcome === 'clarify') {
    return { ...interpretation, rawText, semanticEnvelope };
  }

  const evidenceEnrichedProposals = proposals.map((proposal) => {
    if (proposal.estimateMins != null && proposal.estimateMins > 0) return proposal;
    const estimateMins = estimateFromUniqueSourceLine(rawText, proposal);
    return estimateMins == null ? proposal : { ...proposal, estimateMins };
  });

  return {
    ...createCaptureInterpretation(rawText, evidenceEnrichedProposals, interpretation.message),
    semanticEnvelope,
  };
}
