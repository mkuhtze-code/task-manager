// lib/thinking/ledgerCalls.ts
//
// Reads the decision id on a ledger row, so one call of the engine counts once
// even when it was re-estimated. A call holds when the real time lands within
// the tolerance of the time Dokkit said.
//
// Pure. No I/O.

export type LedgerCallRow = {
  /** Prediction row id. */
  id: string;
  /** Decision id, or null on rows written before the column was read. */
  decisionId: string | null;
  text: string;
  predicted: number;
  actual: number;
  when: string;
};

export type LedgerCall = {
  decisionId: string;
  text: string;
  predicted: number;
  actual: number;
  ratio: number;
  held: boolean;
  /** 'long' took more time than said; 'short' took less. */
  direction: 'long' | 'short';
  when: string;
};

export type LedgerCallScore = {
  calls: LedgerCall[];
  total: number;
  held: number;
  tooLong: number;
  tooShort: number;
  /** Calls that had more than one estimate; only the newest one counts. */
  reEstimated: number;
  share: number | null;
};

/** A call holds inside this band around the estimate. Same rule as the ledger. */
export const CALL_TOLERANCE = 0.2;

export function scoreCalls(rows: readonly LedgerCallRow[]): LedgerCallScore {
  const byDecision = new Map<string, LedgerCallRow[]>();
  for (const row of rows) {
    const key = row.decisionId?.trim() || row.id;
    const bucket = byDecision.get(key);
    if (bucket) bucket.push(row);
    else byDecision.set(key, [row]);
  }

  const calls: LedgerCall[] = [];
  let reEstimated = 0;
  for (const [decisionId, bucket] of byDecision) {
    if (bucket.length > 1) reEstimated += 1;
    const ordered = [...bucket].sort(
      (a, b) => Date.parse(a.when) - Date.parse(b.when)
    );
    const last = ordered[ordered.length - 1];
    const ratio = last.predicted > 0 ? last.actual / last.predicted : 1;
    calls.push({
      decisionId,
      text: last.text,
      predicted: last.predicted,
      actual: last.actual,
      ratio,
      held: Math.abs(ratio - 1) <= CALL_TOLERANCE,
      direction: ratio > 1 ? 'long' : 'short',
      when: last.when,
    });
  }

  calls.sort((a, b) => Date.parse(b.when) - Date.parse(a.when));

  const held = calls.filter((c) => c.held).length;
  return {
    calls,
    total: calls.length,
    held,
    tooLong: calls.filter((c) => !c.held && c.direction === 'long').length,
    tooShort: calls.filter((c) => !c.held && c.direction === 'short').length,
    reEstimated,
    share: calls.length > 0 ? held / calls.length : null,
  };
}
