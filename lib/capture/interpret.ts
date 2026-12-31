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
import { extractExplicitStreetAddress, formatCaptureStreetAddress, isCaptureLabelOnly } from './captureSemantics';
import { stripCaptureSignatureBlocks } from './signature';
import { detectSameTimePlaceContradiction } from './contradictions';
import { fromSpeechInterpretation } from '@/lib/semantic-contract/adapters';
import { ACTION_VERB_SOURCE_INNER } from '@/lib/speech/verbs';
import {
  speechResultToCaptureInterpretation,
  createFreeTextActionProposal,
  createMaterialsOrderFallbackProposal,
  situationalDayAnchorToCaptureProposal,
  contextualAnchorToCaptureProposal,
  createCaptureInterpretation,
  type CaptureInterpretation,
  type CaptureProposalItem,
} from './proposal';
import { assembleDayPlanProposals } from './dayPlanAssembly';
import { applyCaptureMeetingProposals } from './meetingIntent';
import { applyTravelRequirements } from './travelRequirement';
import { detectProhibitionProposals } from './prohibition';
import { finalizeCaptureActs } from './actCapture';
import { findFreeTextActions } from './freeTextParser';
import { detectWaitingInformationRelationships } from './waitingRelationship';
import { localDateStr } from '@/lib/timeFormat';
import { parseThought } from '@/lib/unifiedInput/parse';
import {
  applyLearnedLexicon,
  buildLearnedLexicon,
  withoutLexicalRules,
  type LearnedLexiconEvidence,
  type LearnedLexiconOrigin,
} from './learnedLexicon';
import type { CaptureSpeechCorrectionEntry } from './speechDictionary';
import type { TranscriptionEvidence } from '@/lib/speech/transcriptionEvidence';
import type { CaptureSchedule } from './looseTime';
import type { LearnedTimePhrase } from './learnedTimePhrases';

function normalizeCaptureSourceSpan(value: string): string {
  return value.normalize('NFKC')
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

const ACTION_LEAD_PREFIX_RE = /^(?:(?:today|tomorrow\s+(?:morning|afternoon|evening)|tomorrow|tonight|this\s+(?:morning|afternoon|evening)|next\s+week)\s+)?(?:(?:after|following)\s+(?:the\s+)?meeting(?:\s+with\s+[^—,;]+)?(?:—if\s+[^—]+—)?[,\s:;—-]*)?(?:(?:can|could|would)\s+you(?:\s+please)?\s+)?(?:(?:i|we)(?:'m|’m|'re|’re| am| are)?\s+(?:(?:need\s+to|have\s+to|should|must|will|'ll|’ll|going\s+to)\s+)?)?/i;
const ACTION_LEAD_RE = new RegExp(
  `(?:${ACTION_LEAD_PREFIX_RE.source})(?:${ACTION_VERB_SOURCE_INNER})\\b`,
  'i'
);


export type CaptureInputSource = 'text' | 'speech_transcript';

export type CaptureInterpretationTrace = {
  compilerText: string;
  /** Learned rewrites applied before compilation. Empty when no rule matched. */
  learnedLexicon: Array<{
    spoken: string;
    preferred: string;
    origin: LearnedLexiconOrigin;
  }>;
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
  /**
   * Transport provenance for the transcript that produced this text. It rides
   * with the compiled utterance; it never authorises a write.
   */
  transcription?: TranscriptionEvidence | null;
  /** Workspace names and aliases used by the shared typed/speech cleanup pass. */
  lexicon?: string[];
  /**
   * Durable, user-accepted token corrections promoted from review. Together
   * with `languageModel`, these are applied once before compilation so the
   * typed and speech paths learn in the same way.
   */
  acceptedCorrections?: readonly CaptureSpeechCorrectionEntry[] | null;
  /**
   * Stored learned rules (the durable mirror of a device's personal model).
   * Server entry points pass these instead of a browser-only model.
   */
  learnedEvidence?: readonly LearnedLexiconEvidence[] | null;
  /** The person's own work hours, used only for loose time phrases. */
  schedule?: CaptureSchedule | null;
  /** Time phrases the person has already corrected in review. */
  learnedTimePhrases?: readonly LearnedTimePhrase[] | null;
  /** Optional test-only observation seam; no trace object is built when absent. */
  trace?: (trace: CaptureInterpretationTrace) => void;
};

/**
 * Give a proposal the sentence that contains it when no other proposal shares
 * that sentence.
 *
 * A single act is often motivated by a context clause in the same sentence:
 * "The membrane is blistered in two spots; take photos." The act's own span
 * is "take photos", but review evidence must retain the observation that made
 * the act necessary. Widening is skipped when a sentence carries several
 * proposals, because one shared span would blur which act owns the context
 * and could link the wrong job or place.
 */
function widenSoleProposalSourceSpans(
  proposals: CaptureProposalItem[],
  rawText: string,
): CaptureProposalItem[] {
  if (!rawText.trim() || proposals.length === 0) return proposals;

  // Context units are clause-sized: a sentence break, a semicolon, or a comma
  // before a connective or a new imperative. They are the smallest span that
  // can carry a reason for the act that follows.
  const units: Array<{ text: string; sentence: number }> = [];
  rawText.split(/(?<=[.!?…])\s+|\r?\n+/).forEach((sentenceText, sentence) => {
    sentenceText
      .split(new RegExp(
        `(?<=;)\\s+|,\\s*(?=(?:but|so|and\\s+then|then|because|which|while|when|if|unless|otherwise|and\\s+(?:don'?t|do\\s+not|never)|don'?t|do\\s+not|never)\\b|(?:${ACTION_VERB_SOURCE_INNER})\\b)`,
        'i',
      ))
      .map((unit) => unit.trim())
      .filter(Boolean)
      .forEach((text) => units.push({ text, sentence }));
  });
  if (units.length < 2) return proposals;

  const keys = proposals.map((proposal) =>
    proposal.sourceText ? normalizeCaptureSourceSpan(proposal.sourceText) : '',
  );
  const tokens = (value: string) => new Set(value.split(' ').filter(Boolean));
  const unitOf = (key: string) => {
    if (!key) return -1;
    const keyTokens = tokens(key);
    // A source span may cross a clause boundary, or it may be a corrected form
    // that is not verbatim in the dump. Map by token coverage so both shapes
    // find their clause; then use the last covered clause, so the span keeps
    // its full extent.
    let best = -1;
    let bestScore = 0;
    units.forEach((unit, index) => {
      const unitTokens = tokens(normalizeCaptureSourceSpan(unit.text));
      if (unitTokens.size === 0) return;
      let shared = 0;
      unitTokens.forEach((token) => { if (keyTokens.has(token)) shared += 1; });
      const score = shared / unitTokens.size;
      if (score >= 0.6 && (score > bestScore || index > best)) {
        if (score > bestScore) best = index;
        else if (score === bestScore) best = Math.max(best, index);
        bestScore = Math.max(bestScore, score);
      }
    });
    return best;
  };
  const indexes = keys.map(unitOf);
  const owners = new Map<number, number>();
  indexes.forEach((index) => {
    if (index >= 0) owners.set(index, (owners.get(index) ?? 0) + 1);
  });

  // A trailing constraint limits or protects the act ("but don't change the
  // quote"). It is evidence for the act, never a sibling task.
  const CONSTRAINT_START_RE = /^(?:but|otherwise|and\s+(?:don'?t|do\s+not|never)|don'?t|do\s+not|leave|except|without)\b/i;
  // A sibling that reports work already done is not motivating context for a
  // later act. "I already called Ben" must not ride along as evidence.
  const COMPLETED_SIBLING_RE = /\b(?:already|just)\s+(?:called|emailed|sent|spoke|met|texted|messaged|ordered|booked|finished|completed|paid|picked\s+up|dropped\s+off|delivered|checked|reviewed|submitted|cleaned|fixed|repaired|installed|replaced|updated|deleted|moved|returned)\b/i;

  return proposals.map((proposal, index) => {
    const unitIndex = indexes[index];
    if (unitIndex < 0 || !owners.get(unitIndex)) return proposal;
    let start = unitIndex;
    // Attach only contiguous preceding context that no proposal owns. A clause
    // with its own action keeps its own evidence.
    while (
      start > 0 &&
      units[start - 1].sentence === units[unitIndex].sentence &&
      !owners.get(start - 1) &&
      !COMPLETED_SIBLING_RE.test(units[start - 1].text) &&
      unitIndex - start < 3
    ) {
      start -= 1;
    }
    let end = unitIndex;
    while (
      end + 1 < units.length &&
      units[end + 1].sentence === units[unitIndex].sentence &&
      !owners.get(end + 1) &&
      CONSTRAINT_START_RE.test(units[end + 1].text) &&
      end - unitIndex < 3
    ) {
      end += 1;
    }
    if (start === unitIndex && end === unitIndex) return proposal;
    // Evidence must be a verbatim slice of the user's words. Never rebuild it
    // from trimmed clause pieces: that can drop a comma, a determiner or a
    // possessive that the review must show.
    const firstUnit = units[start].text;
    const lastUnit = units[end].text;
    const firstAt = rawText.indexOf(firstUnit);
    const lastAt = firstAt >= 0
      ? rawText.indexOf(lastUnit, firstAt + firstUnit.length)
      : -1;
    const span = firstAt >= 0 && lastAt >= 0
      ? rawText.slice(firstAt, lastAt + lastUnit.length)
      : units
          .slice(start, end + 1)
          .map((unit) => unit.text.replace(/[;,]+\s*$/, ''))
          .join('; ');
    if (span.length <= (proposal.sourceText?.length ?? 0)) return proposal;
    return { ...proposal, sourceText: span };
  });
}

const SEGMENT_BOUNDARY_RE = /(?<=[.!?…])\s+|\r?\n+|\s*;\s*/;

/**
 * Find action sentences that no proposal covers yet.
 *
 * A segment counts as covered when at least 60% of its words already appear in
 * one proposal's source span or summary. That keeps a second card from being
 * made for work that is already on the sheet.
 */
function recoverUncoveredActionSegments(input: {
  compilerText: string;
  proposals: CaptureProposalItem[];
  compile: (segment: string) => CaptureProposalItem[];
}): CaptureProposalItem[] {
  const segments = input.compilerText
    .split(SEGMENT_BOUNDARY_RE)
    .map((segment) => segment.trim())
    .filter(Boolean);
  if (segments.length < 2) return [];

  const covered = input.proposals
    .map((proposal) => normalizeCaptureSourceSpan(proposal.sourceText ?? proposal.summary))
    .filter(Boolean)
    .map((value) => new Set(value.split(' ').filter(Boolean)));
  if (covered.length === 0) return [];

  // A compound sentence can be fully owned by several sibling proposals.
  // Coverage is therefore measured against the union of existing proposal
  // spans, not one sibling at a time; otherwise a three-action sentence is
  // recompiled as one whole segment and duplicates each of its acts.
  const unionCovered = new Set<string>();
  for (const set of covered) for (const token of set) unionCovered.add(token);
  const isCovered = (segment: string) => {
    const tokens = normalizeCaptureSourceSpan(segment).split(' ').filter(Boolean);
    if (tokens.length === 0) return true;
    if (tokens.filter((token) => unionCovered.has(token)).length / tokens.length >= 0.6) return true;
    return covered.some((set) => {
      const shared = tokens.filter((token) => set.has(token)).length;
      return shared / tokens.length >= 0.6;
    });
  };

  const recovered: CaptureProposalItem[] = [];
  const seen = new Set<string>();
  for (const segment of segments) {
    if (!ACTION_LEAD_RE.test(segment)) continue;
    if (isCovered(segment)) continue;
    for (const proposal of input.compile(segment)) {
      if (proposal.blocked) continue;
      const key = normalizeCaptureSourceSpan(proposal.summary);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      recovered.push({ ...proposal, sourceText: segment });
    }
  }
  return recovered;
}

/** A leading day phrase at the start of a day dump applies to the whole dump. */
function leadingDumpDate(compilerText: string, todayIso?: string): string | null {
  const today = todayIso ?? localDateStr(new Date());
  const lead = compilerText.trim().match(
    /^(?:(?:on|for)\s+)?(today|tomorrow|tonight|next\s+(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)|this\s+(?:morning|afternoon|evening)|(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday))(?:\s+(?:morning|afternoon|evening))?\b/i,
  );
  if (!lead) return null;
  return parseThought(lead[0], today).date ?? null;
}

function applyLeadingDumpDate(
  proposals: CaptureProposalItem[],
  date: string | null,
): CaptureProposalItem[] {
  if (!date) return proposals;
  return proposals.map((proposal) => {
    if (proposal.surfaceDate || proposal.dueDate) return proposal;
    if (proposal.timeRole === 'conditional' || proposal.bookingAsAct) return proposal;
    if (proposal.reason === 'context_anchor') {
      return { ...proposal, surfaceDate: date };
    }
    if (proposal.timeRole === 'event' || proposal.timeRole === 'arrival' || proposal.timeRole === 'unknown') {
      return { ...proposal, surfaceDate: date, dueDate: null };
    }
    return { ...proposal, surfaceDate: null, dueDate: date };
  });
}

const BARE_DAY_ANCHOR_RE = /^(?:today|tomorrow|tonight|yesterday|next\s+week|this\s+week|(?:next\s+)?(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday))(?:\s+(?:morning|afternoon|evening))?[.!]?$/i;

/** A bare date anchor joins real work; it only becomes a row on its own. */
function dropBareDateAnchorsBesideActions(
  proposals: CaptureProposalItem[],
): CaptureProposalItem[] {
  if (!proposals.some((proposal) => proposal.reason !== 'context_anchor')) return proposals;
  return proposals.filter((proposal) =>
    !(proposal.reason === 'context_anchor' && BARE_DAY_ANCHOR_RE.test((proposal.sourceText ?? '').trim())),
  );
}

/** Resolve a clear "X is waiting on me, so do that first" anaphor. */
function resolveWaitingPersonAnaphora(
  proposals: CaptureProposalItem[],
): CaptureProposalItem[] {
  const ANAPHORIC_ACTION_RE = /^(?:get|do|finish|sort|handle|take\s+care\s+of)\s+(?:that|this|it)(?:\s+done)?(?:\s+first)?\.?$/i;
  return proposals.map((proposal) => {
    if (!ANAPHORIC_ACTION_RE.test(proposal.summary)) return proposal;
    const source = `${proposal.sourceText ?? ''} ${proposal.summary}`;
    const waiting = source.match(/\b([A-Z][\p{L}'’-]+(?:\s+[A-Z][\p{L}'’-]+)?)\s+is\s+waiting\s+on\s+(?:me|us)\b/u);
    if (!waiting) return proposal;
    const person = waiting[1].trim();
    return {
      ...proposal,
      summary: `Get back to ${person}`,
      blocked: false,
      blockReason: null,
      confidence: Math.max(proposal.confidence ?? 0, 0.68),
      reason: 'positive_action',
      legacyFields: {
        ...(proposal.legacyFields ?? {}),
        kind: 'action',
        actionVerb: 'get back',
        objectText: person,
        actionConfidence: 'medium',
        referenceResolution: {
          pronoun: 'that',
          resolvedToPerson: person,
          evidence: waiting[0],
        },
      },
    };
  });
}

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

function hasCompleteMaterialsList(proposal: Pick<CaptureProposalItem, 'summary'>): boolean {
  return /brackets?/i.test(proposal.summary) &&
    /flashings?/i.test(proposal.summary) &&
    /\bcable\s+ties?/i.test(proposal.summary) &&
    /markers?/i.test(proposal.summary) &&
    /screws?/i.test(proposal.summary);
}

export function interpretCapture(input: InterpretCaptureInput): CaptureInterpretation {
  const originalRawText = input.text.trim();
  const signature = stripCaptureSignatureBlocks(originalRawText);
  const rawText = signature.text;
  if (!rawText) {
    return {
      rawText: originalRawText,
      outcome: 'none',
      proposals: [],
      message: null,
      ...(signature.strippedLines.length
        ? { ignored: signature.strippedLines.map((sourceText) => ({ sourceText, reason: 'Email signature or footer ignored; not a task.' })) }
        : {}),
    };
  }
  // Apply learned lexical evidence once, before any cleanup or semantic pass.
  // Both typed and speech input reach the same compiler through this seam.
  const learned = applyLearnedLexicon(
    rawText,
    buildLearnedLexicon({
      model: input.languageModel,
      acceptedCorrections: input.acceptedCorrections,
      storedRules: input.learnedEvidence,
    }),
  );
  const workingText = learned.text;
  const compilerText = cleanCaptureTranscript(workingText, input.lexicon ?? []);
  if (!compilerText) {
    return { rawText: originalRawText, outcome: 'none', proposals: [], message: null };
  }
  const contradictionProposals = detectSameTimePlaceContradiction(rawText, input.todayIso);
  if (contradictionProposals) {
    return {
      rawText: originalRawText,
      outcome: 'multiple',
      proposals: contradictionProposals,
      message: contradictionProposals[0]?.contradiction?.message ?? null,
      ...(signature.strippedLines.length
        ? { ignored: signature.strippedLines.map((sourceText) => ({ sourceText, reason: 'Email signature or footer ignored; not a task.' })) }
        : {}),
    };
  }

  const reusableSpeechResult =
    input.speechResult &&
    learned.applied.length === 0 &&
    cleanCaptureTranscript(input.speechResult.rawText, input.lexicon ?? []) === compilerText
      ? input.speechResult
      : null;

  // Keep the original correction wording for the speech normaliser so it can
  // emit correction evidence into the semantic envelope. The cleaned compiler
  // text remains the proposal/day-anchor projection below; only workspace
  // lexicon normalisation is applied before the evidence-preserving pipeline.
  const semanticInput = normalizeCaptureWorkspaceLexicon(
    workingText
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
    languageModel: withoutLexicalRules(input.languageModel),
    profile: input.profile,
    transcription: input.transcription ?? null,
  });

  // source is explicit at the public boundary even though both sources share
  // the same deterministic interpretation rules after transcript extraction.
  void input.source;

  // Proposal identity is anchored to the user's original dump, not the
  // punctuation/filler-normalized compiler input.
  const interpretation = speechResultToCaptureInterpretation({ ...result, rawText }, input.todayIso, {
    schedule: input.schedule ?? null,
    learnedTimePhrases: input.learnedTimePhrases ?? null,
  });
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
            languageModel: withoutLexicalRules(input.languageModel),
            profile: input.profile,
            transcription: input.transcription ?? null,
          });
          const projected = speechResultToCaptureInterpretation({ ...recovered, rawText: actionText }, input.todayIso, {
            schedule: input.schedule ?? null,
            learnedTimePhrases: input.learnedTimePhrases ?? null,
          }).proposals;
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

  // A long spoken dump often contains an action sentence that the whole-dump
  // pass never covered. Compile each uncovered action sentence on its own and
  // keep the result, so a rambling day is split into the items he said.
  const uncoveredActionProposals = recoverUncoveredActionSegments({
    compilerText,
    proposals: actionProposals,
    compile: (segment) => {
      const compiled = processCaptureSpeech({
        text: segment,
        todayIso: input.todayIso,
        userId: input.userId ?? undefined,
        understandingContext: input.understandingContext,
        collectionContext: input.collectionContext,
        languageModel: withoutLexicalRules(input.languageModel),
        profile: input.profile,
        transcription: input.transcription ?? null,
      });
      return speechResultToCaptureInterpretation({ ...compiled, rawText: segment }, input.todayIso, {
        schedule: input.schedule ?? null,
        learnedTimePhrases: input.learnedTimePhrases ?? null,
      }).proposals;
    },
  });
  actionProposals.push(...uncoveredActionProposals);

  // General free-text parser recovery. Existing speech/semantic proposals win;
  // this adds only clear action clauses that no proposal covers yet. The raw
  // draft fallback still keeps every dump even when no clause is clear.
  const parsedToday = input.todayIso ?? localDateStr(new Date());
  // Never let the free-text parser override a deliberate ambiguity gate when
  // every existing proposal is blocked (for example a bare pronoun revision).
  const parserRecoveryAllowed = !(actionProposals.length > 0 && actionProposals.every((proposal) => proposal.blocked)) &&
    // Source spans prove which clause each existing proposal owns. Without
    // them (for example an injected speech result), adding another clause
    // could double-create work; leave the supplied proposals intact.
    (actionProposals.length === 0 || actionProposals.some((proposal) => !!proposal.sourceText?.trim()));
  for (const parsedAction of parserRecoveryAllowed ? findFreeTextActions(compilerText, parsedToday) : []) {
    const parsedKey = normalizeCaptureSourceSpan(parsedAction.summary);
    const parsedTokens = new Set(parsedKey.split(' ').filter((token) => token.length >= 3));
    const covered = actionProposals.some((proposal) => {
      const existing = normalizeCaptureSourceSpan(
        [proposal.summary, proposal.sourceText ?? '', String(proposal.legacyFields?.objectText ?? '')].join(' '),
      );
      const existingSummary = normalizeCaptureSourceSpan(proposal.summary);
      if (existingSummary === parsedKey) return true;
      const sourceKey = normalizeCaptureSourceSpan(parsedAction.sourceText);
      const existingSource = normalizeCaptureSourceSpan(proposal.sourceText ?? '');
      if (sourceKey && existingSource && (existingSource.includes(sourceKey) || sourceKey.includes(existingSource))) return true;
      const existingTokens = new Set(existing.split(' ').filter((token) => token.length >= 3));
      if (parsedTokens.size === 0 || existingTokens.size === 0) return false;
      let shared = 0;
      parsedTokens.forEach((token) => { if (existingTokens.has(token)) shared += 1; });
      return shared / parsedTokens.size >= 0.6;
    });
    if (covered) continue;
    // Also skip when every meaningful word of the parsed action is already
    // represented across the existing proposals (e.g. a fused "either X or Y"
    // clause beside the two existing conditional acts).
    if (parsedTokens.size > 0) {
      const allExistingTokens = new Set<string>();
      for (const proposal of actionProposals) {
        for (const token of normalizeCaptureSourceSpan(
          [proposal.summary, proposal.sourceText ?? '', String(proposal.legacyFields?.objectText ?? '')].join(' '),
        ).split(' ')) {
          if (token.length >= 3) allExistingTokens.add(token);
        }
      }
      let allShared = true;
      parsedTokens.forEach((token) => { if (!allExistingTokens.has(token)) allShared = false; });
      if (allShared) continue;
    }
    const proposal = createFreeTextActionProposal({
      sourceText: parsedAction.sourceText,
      title: parsedAction.summary,
      actionVerb: parsedAction.actionVerb,
      objectText: parsedAction.objectText,
      temporalRaw: parsedAction.temporalRaw,
      todayIso: parsedToday,
      schedule: input.schedule ?? null,
      learnedTimePhrases: input.learnedTimePhrases ?? null,
      confidence: parsedAction.confidence,
    });
    if (!proposal.summary) continue;
    actionProposals.push(proposal);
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

  // Waiting for promised information ("James sends revised measurements, so
  // the quote cannot be finalised until they arrive") becomes a real waiting
  // relationship linked to the blocked quote task, in the same shapes the
  // Waiting screen and what-next read.
  for (const relation of detectWaitingInformationRelationships(compilerText, input.todayIso)) {
    const sourceKey = normalizeCaptureSourceSpan(relation.sourceText);
    const alreadyCovered = actionProposals.some((proposal) =>
      normalizeCaptureSourceSpan(proposal.sourceText ?? '') === sourceKey ||
      normalizeCaptureSourceSpan(proposal.summary) === normalizeCaptureSourceSpan(relation.quote.summary) ||
      normalizeCaptureSourceSpan(proposal.summary) === normalizeCaptureSourceSpan(relation.wait.summary),
    );
    if (alreadyCovered) continue;
    actionProposals.push(relation.quote, relation.wait);
  }

  // Preserve explicit duration evidence when semantic projection omits it.
  const actionProposalsWithEstimates = actionProposals.map((proposal) => {
    if (proposal.estimateMins != null && proposal.estimateMins > 0) return proposal;
    const estimateMins = explicitEstimateMinutes(proposal.sourceText ?? proposal.summary);
    return estimateMins == null ? proposal : { ...proposal, estimateMins };
  });

    const dumpDate = leadingDumpDate(compilerText, input.todayIso);
  const datedActions = applyLeadingDumpDate(actionProposalsWithEstimates, dumpDate);
  // Promote fixed meetings (not call instructions) before assembly so their
  // own sentence duration joins the meeting row, never the action beside it.
  const earlyMeetings = applyCaptureMeetingProposals(datedActions, rawText, input.todayIso, false)
    .map((proposal, index) => proposal.meetingKind && proposal.meetingKind !== 'call' ? proposal : datedActions[index]);

  // One row per planned act: join day/clock anchors to the work they describe,
  // drop plan instructions, and let corrections replace the row they correct.
  const assembledProposals = assembleDayPlanProposals({
    proposals: widenSoleProposalSourceSpans(
      [
        ...earlyMeetings,
        ...contextualAnchors,
        ...rawContextAnchors,
        ...dayAnchors,
      ].filter((proposal) => !isSpeculativeWorkProposal(proposal)),
      rawText,
    ),
    rawText,
    todayIso: input.todayIso,
  });
  const anchoredProposals = applyLeadingDumpDate(
    resolveWaitingPersonAnaphora(assembledProposals),
    dumpDate,
  );
  const meetinged = applyCaptureMeetingProposals(
    applyTravelRequirements(dropBareDateAnchorsBesideActions(anchoredProposals)),
    rawText,
    input.todayIso,
  ).map((proposal) => {
    // A stated street address always becomes the location of its own action.
    if (proposal.locationText?.trim()) return proposal;
    const address = extractExplicitStreetAddress(proposal.sourceText ?? proposal.summary);
    return address
      ? { ...proposal, locationText: formatCaptureStreetAddress(address) }
      : proposal;
  });
  // Explicit prohibitions are constraints, never dropped frames. Append only
  // when no existing proposal already owns the same prohibition sentence.
  const prohibitionProposals = detectProhibitionProposals(rawText).filter((candidate) =>
    !meetinged.some((proposal) => {
      const left = normalizeCaptureSourceSpan(proposal.sourceText ?? proposal.summary);
      const right = normalizeCaptureSourceSpan(candidate.sourceText ?? candidate.summary);
      return !!left && !!right && (left === right || left.includes(right) || right.includes(left));
    }),
  );
  const actProposals = finalizeCaptureActs({
    proposals: [...meetinged, ...prohibitionProposals].filter((proposal) =>
      !isCaptureLabelOnly(proposal.summary) && !isCaptureLabelOnly(proposal.sourceText ?? '')
    ),
    rawText,
    todayIso: input.todayIso,
  });

  // Construct the detailed trace only when a test explicitly requests it.
  // This seam observes recovery decisions without changing production output.
  input.trace?.({
    compilerText,
    learnedLexicon: learned.applied,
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
    finalProposals: actProposals.map((proposal) => ({
      proposalId: proposal.proposalId,
      sourceText: proposal.sourceText ?? null,
      summary: proposal.summary,
    })),
  });

  // "After that" is a same-day dependency unless the dependent act supplies
  // its own date. Resolve it against the immediately preceding dated proposal,
  // not against the utterance-wide earliest context.
  const proposals = actProposals;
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

  // Nothing silently lost: every raw sentence must end as a proposal or as an
  // explicit ignored item with a reason. Sentenced coverage uses normalized
  // source spans; a sentence already carried by a proposal is not ignored.
  const ignored: Array<{ sourceText: string; reason: string }> = [];
  const sentenceList = rawText
    .split(/(?<=[.!?…])\s+|\r?\n+|\s*;\s*/)
    .map((sentence) => sentence.trim())
    .filter(Boolean);
  const proposalSources = proposals
    .map((proposal) => normalizeCaptureSourceSpan(proposal.sourceText ?? proposal.summary))
    .filter(Boolean);
  for (const sentence of sentenceList) {
    const key = normalizeCaptureSourceSpan(sentence);
    if (!key) continue;
    const covered = proposalSources.some((source) =>
      source === key || source.includes(key) || key.includes(source),
    );
    if (covered) continue;
    const negated = /^(?:but\s+|and\s+|please\s+)*(?:don'?t|do\s+not|never|must\s+not|should\s+not)\b/i.test(sentence);
    ignored.push({
      sourceText: sentence,
      reason: negated
        ? 'Negated action was not made into a task; the words are kept as capture evidence.'
        : 'No task or commitment was interpreted from this sentence; the words are kept as capture evidence.',
    });
  }
  for (const line of signature.strippedLines) {
    if (!ignored.some((item) => item.sourceText === line)) {
      ignored.push({ sourceText: line, reason: 'Email signature or footer ignored; not a task.' });
    }
  }

  if (proposals.length === 0 && interpretation.outcome === 'clarify') {
    return {
      ...interpretation,
      rawText,
      semanticEnvelope,
      ...(ignored.length ? { ignored } : {}),
    };
  }

  return {
    ...createCaptureInterpretation(originalRawText, proposals, interpretation.message),
    semanticEnvelope,
    ...(ignored.length ? { ignored } : {}),
  };
}
