/**
 * Decide whether a day-impact preview needs the owner before saving.
 *
 * A clean change saves in one step. Unknown route or travel evidence is an
 * honest note, not a risk the owner must approve. Real conflict and tight
 * arrival warnings, new overlaps, and date-only Job anchor reviews still show.
 */
export type ImpactReviewResult = {
  impacts?: Array<{
    transitionId?: string;
    changeType?: string;
    before?: { status?: string } | null;
    after?: { status?: string } | null;
  }>;
  baselineStatusCounts?: Record<string, number>;
  projectedStatusCounts?: Record<string, number>;
  dateOnlyChanges?: unknown[];
  overlaps?: unknown[];
  baselineOverlaps?: unknown[];
  days?: Array<{
    beforeStatusCounts?: Record<string, number>;
    projectedStatusCounts?: Record<string, number>;
  }>;
};

function count(counts: Record<string, number> | undefined, key: 'conflict' | 'tight'): number {
  const value = counts?.[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function addsRisk(result: ImpactReviewResult): boolean {
  if (count(result.projectedStatusCounts, 'conflict') > count(result.baselineStatusCounts, 'conflict')) {
    return true;
  }
  if (count(result.projectedStatusCounts, 'tight') > count(result.baselineStatusCounts, 'tight')) {
    return true;
  }
  for (const day of result.days ?? []) {
    if (count(day.projectedStatusCounts, 'conflict') > count(day.beforeStatusCounts, 'conflict')) {
      return true;
    }
    if (count(day.projectedStatusCounts, 'tight') > count(day.beforeStatusCounts, 'tight')) {
      return true;
    }
  }
  if (Array.isArray(result.baselineOverlaps) && Array.isArray(result.overlaps) &&
      result.overlaps.length > result.baselineOverlaps.length) {
    return true;
  }
  return (result.impacts ?? []).some((impact) => {
    const status = impact.after?.status;
    if (status !== 'conflict' && status !== 'tight') return false;
    return impact.before?.status !== status;
  });
}

export function impactNeedsReview(result: ImpactReviewResult | null | undefined): boolean {
  if (!result) return false;
  if (Array.isArray(result.dateOnlyChanges) && result.dateOnlyChanges.length > 0) return true;
  return addsRisk(result);
}
