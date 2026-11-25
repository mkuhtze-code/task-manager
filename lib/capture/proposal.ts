import {
  captureSchedulingFields,
  extractCaptureEstimate,
  extractCapturePlaceCandidate,
  resolveCaptureDueDate,
  stripAppliedCaptureTemporalPhrase,
  stripCaptureReminderLead,
  stripEncounterConditionPhrase,
} from './captureSemantics';
import { classifyCaptureTimeRole, isBookingForEvent } from './timeRole';
import { isEncounterCondition } from '@/lib/speech/semantic/conditions';
import { parseThought } from '@/lib/unifiedInput/parse';
import { localDateStr } from '@/lib/timeFormat';

/**
 * Canonical proposal shape for every capture utterance.
 *
 * This is an interpretation/review contract only: it does not authorize or
 * execute mutations. Typed and speech inputs converge here before C2/C3.
 */
export type CaptureOperation = 'create' | 'update' | 'link';

export type CaptureProposalItem = {
  /** Stable within this capture review; suitable for UI keys/idempotency. */
  proposalId: string;
  /** Optional bridge to existing speech act IDs. */
  actId?: string;
  operation: CaptureOperation;
  summary: string;
  /** Raw slice or source span when known. */
  sourceText?: string;
  surfaceDate?: string | null;
  dueDate?: string | null;
  intendedTime?: string | null;
  timeRole?: 'act' | 'event' | 'deadline' | 'arrival' | 'conditional' | 'unknown';
  bookingAsAct?: boolean;
  triggerCondition?: string | null;
  estimateMins?: number | null;
  existingTaskId?: string | null;
  jobId?: string | null;
  locationText?: string | null;
  blocked?: boolean;
  blockReason?: string | null;
  selected?: boolean;
  status?: 'pending' | 'created' | 'failed' | 'excluded';
  error?: string | null;
  idempotencyTaskId?: string;
  createdTaskId?: string | null;
  confidence?: number | null;
  reason?: string | null;
  /** Source-specific fields retained while existing review UI is adapted. */
  legacyFields?: Record<string, unknown>;
};

export type CaptureInterpretation = {
  rawText: string;
  outcome: 'none' | 'single' | 'multiple' | 'clarify' | 'blocked';
  proposals: CaptureProposalItem[];
  message?: string | null;
};

type SpeechProposalLike = {
  actId: string;
  kind?: string;
  summary: string;
  actionVerb?: string;
  objectText?: string;
  temporalRaw?: string;
  temporalResolvedDate?: string | null;
  temporalRelation?: string;
  entityLinks?: { entityId: string; label: string; kind: string }[];
  conditionRaw?: string;
  polarity?: string;
  actionConfidence?: string;
  blocked: boolean;
  reason: string;
};

type SpeechDecisionLike = {
  actDecisions?: Array<{ actId: string; action: string; proposedSummary?: string | null }>;
};

export type SpeechCaptureLike = {
  rawText: string;
  outcome: string;
  uiMode?: string;
  surfaceSummary?: string;
  proposals: SpeechProposalLike[];
  decision?: SpeechDecisionLike | null;
  pipeline?: {
    interpretation?: {
      semantic?: {
        acts?: Array<{ id: string; rawSpan?: string; temporalResolvedDate?: string | null }>;
      };
    } | null;
  };
};

type ReviewedProposalLike = {
  proposalId?: string;
  actId?: string;
  kind?: string;
  summary: string;
  actionVerb?: string;
  objectText?: string;
  temporalRaw?: string;
  temporalResolvedDate?: string | null;
  temporalRelation?: string;
  entityLinks?: { entityId: string; label: string; kind: string }[];
  conditionRaw?: string;
  polarity?: string;
  actionConfidence?: string;
  blocked?: boolean;
  reason?: string;
  idempotencyTaskId?: string;
  selected?: boolean;
  status?: 'pending' | 'created' | 'failed' | 'excluded';
  error?: string;
};

function stableId(rawText: string, discriminator: string): string {
  const value = `${rawText}\u0000${discriminator}`;
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `capture-${(hash >>> 0).toString(36)}`;
}

function proposalsForCanonicalCardinality(
  proposals: CaptureProposalItem[],
): CaptureProposalItem[] {
  const actionable = proposals.filter((proposal) => !proposal.blocked);
  // When there is actionable work, blocked sibling clauses are not counted as
  // proposal items. If nothing is actionable, retain blocked evidence/reasons.
  return actionable.length > 0 ? actionable : proposals;
}

function outcomeFor(proposals: CaptureProposalItem[], clarify = false): CaptureInterpretation['outcome'] {
  const actionableCount = proposals.filter((proposal) => !proposal.blocked).length;
  if (actionableCount > 1) return 'multiple';
  if (actionableCount === 1) return 'single';
  if (proposals.length > 0) return 'blocked';
  return clarify ? 'clarify' : 'none';
}

/** Map the existing deterministic speech result into the shared contract. */
function canonicalTaskFields(input: {
  title: string;
  sourceText?: string;
  temporalRaw?: string;
  temporalResolvedDate?: string | null;
  conditionRaw?: string;
  todayIso?: string;
}): Pick<CaptureProposalItem, 'summary' | 'surfaceDate' | 'dueDate' | 'intendedTime' | 'timeRole' | 'triggerCondition' | 'estimateMins' | 'bookingAsAct'> {
  const source = input.sourceText?.trim() || input.title.trim();
  const temporalRaw = input.temporalRaw?.trim();
  const itemText = temporalRaw && !source.toLocaleLowerCase().includes(temporalRaw.toLocaleLowerCase())
    ? `${source} ${temporalRaw}`
    : source;
  const estimate = extractCaptureEstimate(itemText);
  const cleanSource = estimate.text || source;
  const triggerCondition = input.conditionRaw && isEncounterCondition(input.conditionRaw)
    ? input.conditionRaw
    : null;
  const conditional = !!triggerCondition;
  const bookingAsAct = isBookingForEvent(itemText);
  const timeRole = conditional ? 'conditional' : classifyCaptureTimeRole(itemText);
  const parsed = parseThought(
    stripCaptureReminderLead(cleanSource),
    input.todayIso ?? localDateStr(new Date()),
  );
  const resolvedDate = conditional || bookingAsAct
    ? null
    : resolveCaptureDueDate(
        itemText,
        parsed.date ?? input.temporalResolvedDate ?? null,
        input.todayIso ?? localDateStr(new Date()),
      );
  const scheduling = captureSchedulingFields({
    timeRole,
    date: resolvedDate ?? input.temporalResolvedDate ?? null,
    bookingAsAct,
  });
  const dateWasApplied = !!(scheduling.dueDate || scheduling.surfaceDate);
  const titleWithoutReminderLead = stripCaptureReminderLead(input.title.trim());
  // Effort is a structured proposal field, not part of the task's identity.
  // Extract it from the semantic title too, because the title may retain the
  // estimate even when the source-span estimate was already projected above.
  const titleWithoutEstimate = extractCaptureEstimate(titleWithoutReminderLead).text;
  const summary = stripEncounterConditionPhrase(
    stripAppliedCaptureTemporalPhrase(titleWithoutEstimate || titleWithoutReminderLead, itemText, dateWasApplied)
      .replace(/\s+(?:for|on|at|by)$/i, '')
      .trim(),
    triggerCondition ?? '',
  );
  return {
    summary: summary || input.title.trim() || cleanSource,
    surfaceDate: conditional || bookingAsAct ? null : scheduling.surfaceDate,
    dueDate: conditional || bookingAsAct ? null : scheduling.dueDate,
    intendedTime: conditional || bookingAsAct ? null : (parsed.time?.label ?? null),
    timeRole,
    bookingAsAct,
    triggerCondition,
    estimateMins: estimate.estimateMins ?? null,
  };
}

export function speechResultToCaptureInterpretation(
  result: SpeechCaptureLike,
  todayIso?: string,
): CaptureInterpretation {
  const acts = result.pipeline?.interpretation?.semantic?.acts ?? [];
  const actById = new Map(acts.map((act) => [act.id, act]));
  const decisions = new Map(
    (result.decision?.actDecisions ?? []).map((decision) => [decision.actId, decision])
  );

  const proposals = result.proposals.map((proposal, index): CaptureProposalItem => {
    const act = actById.get(proposal.actId);
    const decision = decisions.get(proposal.actId);
    const operation: CaptureOperation =
      decision?.action === 'update_task' ? 'update' : 'create';
    const title = decision?.proposedSummary || proposal.summary;
    const canonicalFields = canonicalTaskFields({
      title,
      sourceText: act?.rawSpan,
      temporalRaw: proposal.temporalRaw,
      temporalResolvedDate: proposal.temporalResolvedDate ?? act?.temporalResolvedDate ?? null,
      conditionRaw: proposal.conditionRaw,
      todayIso,
    });
    return {
      proposalId: stableId(result.rawText, `${index}:${act?.rawSpan ?? proposal.summary}`),
      actId: proposal.actId,
      operation,
      ...canonicalFields,
      sourceText: act?.rawSpan,
      jobId: proposal.entityLinks?.find((link) => link.kind === 'job')?.entityId ?? null,
      locationText: proposal.entityLinks?.find((link) => link.kind === 'place')?.label ?? extractCapturePlaceCandidate(proposal.summary),
      blocked: proposal.blocked,
      blockReason: proposal.blocked ? proposal.reason : null,
      confidence: null,
      reason: proposal.reason,
      legacyFields: {
        kind: proposal.kind,
        actionVerb: proposal.actionVerb,
        objectText: proposal.objectText,
        temporalRaw: proposal.temporalRaw,
        temporalRelation: proposal.temporalRelation,
        entityLinks: proposal.entityLinks,
        polarity: proposal.polarity,
        actionConfidence: proposal.actionConfidence,
      },
    };
  });

  const canonicalProposals = proposalsForCanonicalCardinality(proposals);
  const clarify = result.uiMode === 'ask_clarification' ||
    result.uiMode === 'collection_clarification' ||
    result.outcome === 'ASK_CLARIFICATION';
  const blockedOnly = canonicalProposals.length > 0 && canonicalProposals.every((proposal) => proposal.blocked);
  const outcome = blockedOnly ? 'blocked' : outcomeFor(canonicalProposals, clarify);

  return {
    rawText: result.rawText,
    outcome,
    proposals: canonicalProposals,
    message: result.surfaceSummary || null,
  };
}

/** Map CaptureSheet's reviewed speech proposals into the canonical shape. */
export function reviewedProposalsToCaptureInterpretation(
  rawText: string,
  reviewed: ReviewedProposalLike[],
  message?: string | null,
  todayIso?: string,
): CaptureInterpretation {
  const mappedProposals = reviewed.map((proposal, index): CaptureProposalItem => ({
    proposalId: proposal.proposalId ?? stableId(rawText, `${index}:${proposal.actId ?? proposal.summary}`),
    ...(proposal.actId ? { actId: proposal.actId } : {}),
    operation: 'create',
    ...canonicalTaskFields({
      title: proposal.summary,
      sourceText: proposal.summary,
      temporalRaw: proposal.temporalRaw,
      temporalResolvedDate: proposal.temporalResolvedDate ?? null,
      conditionRaw: proposal.conditionRaw,
      todayIso,
    }),
    jobId: proposal.entityLinks?.find((link) => link.kind === 'job')?.entityId ?? null,
    locationText: proposal.entityLinks?.find((link) => link.kind === 'place')?.label ?? extractCapturePlaceCandidate(proposal.summary),
    blocked: proposal.blocked ?? false,
    blockReason: proposal.blocked ? proposal.reason ?? 'Blocked by interpretation' : null,
    selected: proposal.selected,
    status: proposal.status,
    error: proposal.error ?? null,
    idempotencyTaskId: proposal.idempotencyTaskId,
    reason: proposal.reason ?? null,
    legacyFields: {
      kind: proposal.kind,
      actionVerb: proposal.actionVerb,
      objectText: proposal.objectText,
      temporalRaw: proposal.temporalRaw,
      temporalRelation: proposal.temporalRelation,
      entityLinks: proposal.entityLinks,
      polarity: proposal.polarity,
      actionConfidence: proposal.actionConfidence,
    },
  }));
  const proposals = proposalsForCanonicalCardinality(mappedProposals);
  return { rawText, outcome: outcomeFor(proposals), proposals, message: message ?? null };
}

/** Rehydrate fields consumed by the current CaptureSheet review surface. */
export function captureProposalToReviewed<T extends ReviewedProposalLike>(
  proposal: CaptureProposalItem
): T {
  return {
    ...(proposal.legacyFields ?? {}),
    proposalId: proposal.proposalId ?? stableId(proposal.summary, proposal.actId ?? 'reviewed'),
    ...(proposal.actId ? { actId: proposal.actId } : {}),
    summary: proposal.summary,
    temporalResolvedDate: proposal.surfaceDate ?? proposal.dueDate ?? null,
    conditionRaw: proposal.triggerCondition ?? undefined,
    blocked: proposal.blocked ?? false,
    reason: proposal.reason ?? proposal.blockReason ?? '',
    idempotencyTaskId: proposal.idempotencyTaskId,
    selected: proposal.selected ?? true,
    status: proposal.status ?? 'pending',
    error: proposal.error ?? undefined,
  } as T;
}

/** A day dump and a single item are the same model; only cardinality differs. */
export function createCaptureInterpretation(
  rawText: string,
  proposals: CaptureProposalItem[],
  message?: string | null
): CaptureInterpretation {
  const canonicalProposals = proposalsForCanonicalCardinality(proposals);
  return {
    rawText,
    outcome: outcomeFor(canonicalProposals),
    proposals: canonicalProposals,
    message: message ?? null,
  };
}


/** Deterministic interpretation for day-level work commitments. */
export function situationalDayAnchorToCaptureProposal(
  rawText: string,
  todayIso?: string,
): CaptureProposalItem | null {
  const source = rawText.trim();
  if (!source) return null;
  if (
    /\?\s*$/.test(source) ||
    /^(?:maybe|perhaps|possibly|i(?:'m| am) wondering|i wonder|i might|i may|i could|not sure|unsure|hmm)\b/i.test(source) ||
    /\b(?:not working|not on site|won't be working|will not be working|can't work|cannot work|don't work|didn't work|cancel(?:led|ed)?)\b/i.test(source) ||
    /\b[A-Z][\p{L}'’-]+\s+(?:said|says|told|tells)\b/u.test(source)
  ) return null;

  const spanMatch = source.match(
    /\b(all[\s-]+day|the whole day|whole day|entire day|all[\s-]+morning|the whole morning|whole morning|all[\s-]+afternoon|the whole afternoon|whole afternoon|all[\s-]+evening|most of (?:the )?day|most of (?:the )?morning)\b/i,
  );
  const tiedUp = /\b(?:tied\s+up|flat\s+out|on\s+the\s+tools|on\s+site|on-site)\b/i.test(source);
  const workingOn = source.match(
    /\bworking\s+on\s+(?:the\s+)?(.+?)(?=\s+\b(?:all[\s-]+day|the whole day|whole day|entire day|all[\s-]+morning|the whole morning|whole morning|all[\s-]+afternoon|the whole afternoon|whole afternoon|all[\s-]+evening|most of (?:the )?day|most of (?:the )?morning|today|tomorrow|this morning|this afternoon|this evening)\b|\s+at\s+|$)/i,
  );
  const onTools = /\bon\s+the\s+tools\b/i.test(source);
  const onSite = /\b(?:on\s+site|on-site)\b/i.test(source);
  const place = extractCapturePlaceCandidate(source);
  const hasWorkFrame = !!workingOn || onTools || onSite || tiedUp ||
    /\b(?:working|work|at\s+the\s+job|on\s+the\s+job)\b/i.test(source);
  if (!spanMatch && !(place && hasWorkFrame)) return null;
  if (!hasWorkFrame && !place) return null;

  const temporalLabel = spanMatch?.[1]?.replace(/\s+/g, ' ').toLocaleLowerCase() ?? null;
  const normalizedSpan = temporalLabel?.replace(/^(?:the )/, '') ?? null;
  const estimateMins = normalizedSpan
    ? /day/.test(normalizedSpan) && !/morning|afternoon|evening/.test(normalizedSpan)
      ? (/most/.test(normalizedSpan) ? 360 : 480)
      : /most/.test(normalizedSpan) ? 210 : 240
    : tiedUp ? 360 : null;

  let workObject = workingOn?.[1]?.trim() ?? '';
  workObject = workObject
    .replace(/^(?:the|a|an)\s+/i, '')
    .replace(/\s+(?:at|on)\s+.*$/i, '')
    .replace(/[.,;:!?]+$/g, '')
    .trim();
  if (onTools && !workingOn) workObject = 'tools';

  const titleCase = (value: string) =>
    value ? value.charAt(0).toLocaleUpperCase() + value.slice(1) : value;
  let summary: string;
  if (workObject) summary = titleCase(workObject) + (place ? ' at ' + place : '');
  else if (onSite) summary = 'On site' + (place ? ' at ' + place : '');
  else if (tiedUp) summary = 'Work commitment' + (place ? ' at ' + place : '');
  else summary = 'Work' + (place ? ' at ' + place : '');

  const today = todayIso ?? localDateStr(new Date());
  const parsed = parseThought(source, today);
  const date = parsed.date ?? today;
  return {
    proposalId: stableId(source, 'situational-day-anchor:' + source.toLocaleLowerCase()),
    operation: 'create',
    summary,
    sourceText: source,
    surfaceDate: date,
    dueDate: null,
    intendedTime: null,
    timeRole: 'event',
    estimateMins,
    jobId: null,
    locationText: place,
    blocked: false,
    confidence: 0.68,
    reason: 'commitment_signal',
    selected: true,
    status: 'pending',
    legacyFields: {
      kind: 'commitment',
      actionVerb: 'work',
      temporalRaw: temporalLabel ?? (parsed.date ? 'today' : 'work block'),
      temporalRelation: 'on',
      actionConfidence: 'medium',
      situationalDayAnchor: true,
      dayAnchorKind: normalizedSpan ?? 'work_block',
    },
  };
}
