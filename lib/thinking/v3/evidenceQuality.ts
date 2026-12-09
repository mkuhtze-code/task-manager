// lib/thinking/v3/evidenceQuality.ts
//
// Phase 5.5 — evidence quality is not sample count.
//
// Two of the quality signals cannot be read off a sample count:
//   * contradiction — the timings for this work disagree with each other.
//   * staleness     — the newest reading is old enough to be out of date.
// Both are measured here, and both lower the strength of the evidence.

import type {
  Confidence,
  ConfidenceProfile,
  ContradictionStatus,
  StalenessStatus,
} from './types';

export type EvidenceQuality = {
  volume: number;
  independentCount: number;
  recency: number | null;
  consistency: number | null;
  diversity: number | null;
  contextCoverage: number | null;
  outcomeQuality: number | null;
  contradiction: ContradictionStatus;
  staleness: StalenessStatus;
  strength: number;
  confidence: Confidence;
};

export type EvidenceQualityInput = {
  volume: number;
  independentCount?: number;
  recency?: number | null;
  consistency?: number | null;
  diversity?: number | null;
  contextCoverage?: number | null;
  outcomeQuality?: number | null;
  contradiction?: ContradictionStatus;
  staleness?: StalenessStatus;
};

/** A reading inside this band around the median agrees with it. */
const AGREEMENT_LOW = 0.5;
const AGREEMENT_HIGH = 2;
/** Below this many readings, one odd job is not a contradiction. */
const MIN_SAMPLES_FOR_CONTRADICTION = 3;
/** Past this age, the newest reading no longer describes the work. */
export const STALE_AFTER_DAYS = 180;

const CONTRADICTION_PENALTY: Record<ContradictionStatus, number> = {
  none: 0,
  partial: 0.12,
  full: 0.25,
};

const STALENESS_PENALTY: Record<StalenessStatus, number> = {
  current: 0,
  stale: 0.2,
};

export function independentFromEpisodes(
  episodeCount: number,
  distinctTaskDays: number
): number {
  if (episodeCount <= 0) return 0;
  return Math.max(1, Math.min(episodeCount, distinctTaskDays));
}

/**
 * How much the timed samples of one kind of work disagree with each other.
 * A reading counts as disagreeing when it sits below half the median, or above
 * twice the median. Two of five disagreeing reads as `partial`, and the signal
 * reads `full` from two in five upward.
 */
export function contradictionFromSamples(
  mins: readonly number[]
): ContradictionStatus {
  const clean = mins.filter((m) => Number.isFinite(m) && m > 0);
  if (clean.length < MIN_SAMPLES_FOR_CONTRADICTION) return 'none';
  const sorted = [...clean].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const med =
    sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
  if (!(med > 0)) return 'none';
  const disagree = clean.filter(
    (m) => m < med * AGREEMENT_LOW || m > med * AGREEMENT_HIGH
  ).length;
  const share = disagree / clean.length;
  if (share >= 0.4) return 'full';
  if (share >= 0.2) return 'partial';
  return 'none';
}

/**
 * How old the newest reading is. `nowMs` must come from the caller, so the
 * result is the same on every run. With no clock, or no date, evidence is not
 * called stale.
 */
export function stalenessFromDate(
  newestIso: string | null | undefined,
  nowMs: number
): StalenessStatus {
  if (!newestIso) return 'current';
  const t = Date.parse(newestIso);
  if (!Number.isFinite(t) || !Number.isFinite(nowMs)) return 'current';
  const ageDays = (nowMs - t) / 86_400_000;
  return ageDays > STALE_AFTER_DAYS ? 'stale' : 'current';
}

export function assessEvidenceQuality(
  input: EvidenceQualityInput
): EvidenceQuality {
  const volume = Math.max(0, input.volume);
  const independent = Math.max(0, input.independentCount ?? volume);
  const recency = input.recency ?? null;
  const consistency = input.consistency ?? null;
  const diversity = input.diversity ?? null;
  const contextCoverage = input.contextCoverage ?? null;
  const outcomeQuality = input.outcomeQuality ?? null;
  const contradiction = input.contradiction ?? 'none';
  const staleness = input.staleness ?? 'current';

  const volumeScore = Math.min(1, independent / 7);
  const recencyScore = recency ?? 0.5;
  const consistencyScore = consistency ?? 0.5;
  const diversityScore = diversity ?? 0.4;
  const contextScore = contextCoverage ?? 0.4;
  const outcomeScore = outcomeQuality ?? 0.7;

  const raw =
    volumeScore * 0.35 +
    recencyScore * 0.15 +
    consistencyScore * 0.2 +
    diversityScore * 0.1 +
    contextScore * 0.1 +
    outcomeScore * 0.1;
  const penalty =
    CONTRADICTION_PENALTY[contradiction] + STALENESS_PENALTY[staleness];
  const strength = Math.max(0, Math.min(1, raw - penalty));

  let confidence: Confidence = 'low';
  if (strength >= 0.7 && independent >= 5) confidence = 'high';
  else if (strength >= 0.4 && independent >= 2) confidence = 'medium';

  return {
    volume,
    independentCount: independent,
    recency,
    consistency,
    diversity,
    contextCoverage,
    outcomeQuality,
    contradiction,
    staleness,
    strength,
    confidence,
  };
}

export function propagateConfidence(
  identityConfidence: Confidence,
  durationConfidence: Confidence
): Confidence {
  const rank = { low: 0, medium: 1, high: 2 };
  const r = Math.min(rank[identityConfidence], rank[durationConfidence]);
  return (['low', 'medium', 'high'] as const)[r];
}

export function confidenceProfileFromQuality(
  quality: EvidenceQuality,
  opts?: { specificity?: number | null }
): ConfidenceProfile {
  return {
    overall: quality.confidence,
    sampleStrength:
      quality.independentCount >= 7
        ? 'high'
        : quality.independentCount >= 3
          ? 'medium'
          : 'low',
    effectStrength: quality.confidence,
    consistencyStrength:
      quality.consistency == null
        ? 'low'
        : quality.consistency >= 0.75
          ? 'high'
          : quality.consistency >= 0.5
            ? 'medium'
            : 'low',
    recencyWeight: quality.recency,
    specificity: opts?.specificity ?? quality.contextCoverage,
    contradiction: quality.contradiction,
    staleness: quality.staleness,
  };
}
