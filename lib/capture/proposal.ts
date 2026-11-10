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
export function speechResultToCaptureInterpretation(
  result: SpeechCaptureLike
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
    return {
      proposalId: stableId(result.rawText, `${index}:${act?.rawSpan ?? proposal.summary}`),
      actId: proposal.actId,
      operation,
      summary: decision?.proposedSummary || proposal.summary,
      sourceText: act?.rawSpan,
      surfaceDate: proposal.temporalResolvedDate ?? act?.temporalResolvedDate ?? null,
      timeRole: proposal.conditionRaw ? 'conditional' : undefined,
      triggerCondition: proposal.conditionRaw ?? null,
      jobId: proposal.entityLinks?.find((link) => link.kind === 'job')?.entityId ?? null,
      locationText: proposal.entityLinks?.find((link) => link.kind === 'place')?.label ?? null,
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
  message?: string | null
): CaptureInterpretation {
  const mappedProposals = reviewed.map((proposal, index): CaptureProposalItem => ({
    proposalId: proposal.proposalId ?? stableId(rawText, `${index}:${proposal.actId ?? proposal.summary}`),
    ...(proposal.actId ? { actId: proposal.actId } : {}),
    operation: 'create',
    summary: proposal.summary,
    surfaceDate: proposal.temporalResolvedDate ?? null,
    timeRole: proposal.conditionRaw ? 'conditional' : undefined,
    triggerCondition: proposal.conditionRaw ?? null,
    jobId: proposal.entityLinks?.find((link) => link.kind === 'job')?.entityId ?? null,
    locationText: proposal.entityLinks?.find((link) => link.kind === 'place')?.label ?? null,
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
    temporalResolvedDate: proposal.surfaceDate ?? null,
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
