import { textLevelSafety } from '@/lib/speech/semantic/safety';

/**
 * Hybrid capture comprehension: a model may propose act spans, but only the
 * deterministic verifier decides what survives. The model never mutates state
 * and its output is never trusted as text.
 */

export const ACT_PROPOSAL_KINDS = ['action', 'question', 'observation', 'condition', 'unknown'] as const;
export type ActProposalKind = (typeof ACT_PROPOSAL_KINDS)[number];

export type DeterministicAct = {
  rawSpan: string;
  kind: string;
  blocksTaskCreation?: boolean;
};

export type ProposedAct = {
  span: string;
  kind: ActProposalKind;
  confidence: number;
};

export type VerifiedAct = ProposedAct & {
  /** Always true: a verified model act is evidence for review, never a write. */
  advisory: true;
};

export type ActRejectionReason =
  | 'invalid_shape'
  | 'not_verbatim'
  | 'too_short'
  | 'too_long'
  | 'low_confidence'
  | 'blocked_overlap'
  | 'duplicate'
  | 'over_limit'
  | 'unsafe_span';

export type RejectedAct = {
  span: string;
  reason: ActRejectionReason;
};

export type ActVerification = {
  accepted: VerifiedAct[];
  rejected: RejectedAct[];
};

const MAX_ACTS = 8;
const MAX_MODEL_ACTS = 24;
const MIN_CONFIDENCE = 0.8;
const MIN_SPAN = 3;
const MAX_SPAN = 180;

type Range = { start: number; end: number };

function rangeOf(rawText: string, span: string): Range | null {
  const trimmed = span.trim();
  if (!trimmed) return null;
  const start = rawText.indexOf(trimmed);
  if (start < 0) return null;
  return { start, end: start + trimmed.length };
}

function overlaps(a: Range, b: Range) {
  return a.start < b.end && b.start < a.end;
}

function isKind(value: unknown): value is ActProposalKind {
  return typeof value === 'string' && (ACT_PROPOSAL_KINDS as readonly string[]).includes(value);
}

/**
 * Accept only verbatim spans that do not duplicate or override a deterministic
 * act. A blocked deterministic act is authoritative inside its own span: the
 * model cannot turn a question, hedge, negation or report into work.
 */
export function verifyActProposals(
  rawText: string,
  value: unknown,
  deterministicActs: DeterministicAct[] = [],
): ActVerification {
  const accepted: VerifiedAct[] = [];
  const rejected: RejectedAct[] = [];
  if (!Array.isArray(value)) return { accepted, rejected };

  const blocked = deterministicActs
    .filter((act) => act.blocksTaskCreation && act.rawSpan.trim())
    .map((act) => rangeOf(rawText, act.rawSpan))
    .filter((range): range is Range => range !== null);
  const covered = deterministicActs
    .filter((act) => act.rawSpan.trim())
    .map((act) => rangeOf(rawText, act.rawSpan))
    .filter((range): range is Range => range !== null);
  const acceptedRanges: Range[] = [];

  for (const item of value.slice(0, MAX_MODEL_ACTS)) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      rejected.push({ span: '', reason: 'invalid_shape' });
      continue;
    }
    const record = item as Record<string, unknown>;
    const span = typeof record.span === 'string' ? record.span.trim() : '';
    const range = span ? rangeOf(rawText, span) : null;
    if (!span) {
      rejected.push({ span, reason: 'invalid_shape' });
      continue;
    }
    if (!range) {
      rejected.push({ span, reason: 'not_verbatim' });
      continue;
    }
    if (range.end - range.start < MIN_SPAN) {
      rejected.push({ span, reason: 'too_short' });
      continue;
    }
    if (range.end - range.start > MAX_SPAN) {
      rejected.push({ span, reason: 'too_long' });
      continue;
    }
    if (!isKind(record.kind)) {
      rejected.push({ span, reason: 'invalid_shape' });
      continue;
    }
    if (
      typeof record.confidence !== 'number' ||
      !Number.isFinite(record.confidence) ||
      record.confidence < MIN_CONFIDENCE ||
      record.confidence > 1
    ) {
      rejected.push({ span, reason: 'low_confidence' });
      continue;
    }
    if (accepted.length >= MAX_ACTS) {
      rejected.push({ span, reason: 'over_limit' });
      continue;
    }
    if (blocked.some((blockedRange) => overlaps(range, blockedRange))) {
      rejected.push({ span, reason: 'blocked_overlap' });
      continue;
    }
    if (covered.some((coveredRange) => overlaps(range, coveredRange))) {
      rejected.push({ span, reason: 'duplicate' });
      continue;
    }
    if (acceptedRanges.some((acceptedRange) => overlaps(range, acceptedRange))) {
      rejected.push({ span, reason: 'duplicate' });
      continue;
    }
    if (record.kind === 'action' && textLevelSafety(span).mustNotCreateTask) {
      rejected.push({ span, reason: 'unsafe_span' });
      continue;
    }

    accepted.push({
      span,
      kind: record.kind,
      confidence: record.confidence,
      advisory: true,
    });
    acceptedRanges.push(range);
  }

  return { accepted, rejected };
}
