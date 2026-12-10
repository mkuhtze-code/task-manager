/**
 * Placement outcome read model.
 *
 * Reality Check already tells us whether work was done, partial, carried or
 * skipped. This module turns those outcomes into one bounded summary. It is a
 * read model only: it never writes, moves a task or trains duration.
 *
 * Duration training stays restricted to clean done rows with measured minutes.
 */

export type PlacementOutcomeKind =
  | 'done'
  | 'partial'
  | 'carry'
  | 'skip'
  | 'expired'
  | 'unknown';

export type PlacementOutcomeRow = {
  taskText?: string | null;
  clusterLabel?: string | null;
  outcomeKind?: string | null;
  actualMins?: number | null;
  completedAt?: string | null;
};

export type PlacementOutcomeCounts = {
  total: number;
  done: number;
  partial: number;
  carry: number;
  skip: number;
  /** Closed by the expiry horizon without an expressed outcome. */
  expired: number;
  unknown: number;
};

export type PlacementOutcomeSummary = PlacementOutcomeCounts & {
  /** Done rows with usable measured minutes only. */
  cleanDurationCount: number;
  /** (carry + skip) / total, or null when there are no rows. */
  carryOrSkipRate: number | null;
  /** (carry + skip + expired) / total, or null when there are no rows. */
  unresolvedRate: number | null;
  byCluster: Record<
    string,
    PlacementOutcomeCounts & {
      cleanDurationCount: number;
      carryOrSkipRate: number | null;
      unresolvedRate: number | null;
    }
  >;
};

export function normalizePlacementOutcome(
  kind: string | null | undefined,
): PlacementOutcomeKind {
  if (kind === 'done') return 'done';
  if (kind === 'partial') return 'partial';
  if (kind === 'carry' || kind === 'carried') return 'carry';
  if (kind === 'skip' || kind === 'skipped') return 'skip';
  if (kind === 'expired') return 'expired';
  return 'unknown';
}

/**
 * A row may train duration only when the work was done and the minutes were
 * measured above zero. Partial, carry, skip and unknown never qualify.
 */
export function isCleanDurationOutcome(row: PlacementOutcomeRow): boolean {
  return (
    normalizePlacementOutcome(row.outcomeKind) === 'done' &&
    typeof row.actualMins === 'number' &&
    Number.isFinite(row.actualMins) &&
    row.actualMins > 0
  );
}

function emptyCounts(): PlacementOutcomeCounts {
  return { total: 0, done: 0, partial: 0, carry: 0, skip: 0, expired: 0, unknown: 0 };
}

function addRow(counts: PlacementOutcomeCounts, kind: PlacementOutcomeKind) {
  counts.total += 1;
  counts[kind] += 1;
}

function rate(counts: PlacementOutcomeCounts): number | null {
  if (counts.total === 0) return null;
  return (counts.carry + counts.skip) / counts.total;
}

function unresolvedRate(counts: PlacementOutcomeCounts): number | null {
  if (counts.total === 0) return null;
  return (counts.carry + counts.skip + counts.expired) / counts.total;
}

export function summarizePlacementOutcomes(
  rows: readonly PlacementOutcomeRow[],
): PlacementOutcomeSummary {
  const overall = emptyCounts();
  let cleanDurationCount = 0;
  const clusterCounts = new Map<string, PlacementOutcomeCounts>();
  const clusterClean = new Map<string, number>();

  for (const row of rows) {
    const kind = normalizePlacementOutcome(row.outcomeKind);
    addRow(overall, kind);
    if (isCleanDurationOutcome(row)) cleanDurationCount += 1;

    const label = row.clusterLabel?.trim() || 'unclustered';
    const counts = clusterCounts.get(label) ?? emptyCounts();
    addRow(counts, kind);
    clusterCounts.set(label, counts);
    if (isCleanDurationOutcome(row)) {
      clusterClean.set(label, (clusterClean.get(label) ?? 0) + 1);
    }
  }

  const byCluster: PlacementOutcomeSummary['byCluster'] = {};
  for (const [label, counts] of clusterCounts) {
    byCluster[label] = {
      ...counts,
      cleanDurationCount: clusterClean.get(label) ?? 0,
      carryOrSkipRate: rate(counts),
      unresolvedRate: unresolvedRate(counts),
    };
  }

  return {
    ...overall,
    cleanDurationCount,
    carryOrSkipRate: rate(overall),
    unresolvedRate: unresolvedRate(overall),
    byCluster,
  };
}

/**
 * Adapter for prediction-log rows once outcome-only rows are persisted.
 * Rows without `outcome_kind` stay unknown, so a missing writer cannot look
 * like a successful carry outcome.
 */
export function placementOutcomeRowsFromLog(
  rows: ReadonlyArray<{
    task_text?: string | null;
    cluster_label?: string | null;
    outcome_kind?: string | null;
    actual_mins?: number | null;
    completed_at?: string | null;
  }>,
): PlacementOutcomeRow[] {
  return rows.map((row) => ({
    taskText: row.task_text ?? null,
    clusterLabel: row.cluster_label ?? null,
    outcomeKind: row.outcome_kind ?? null,
    actualMins: row.actual_mins ?? null,
    completedAt: row.completed_at ?? null,
  }));
}
