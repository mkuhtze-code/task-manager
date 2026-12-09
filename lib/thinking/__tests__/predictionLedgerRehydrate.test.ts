// lib/thinking/__tests__/predictionLedgerRehydrate.test.ts
//
// The in-memory ledger buffer used to be the only calibration input, so a
// page reload erased all learning. These tests prove the read-back path:
// closed rows load for one user, replace the buffer, and feed calibration
// with measured minutes only.

import { describe, it, expect, beforeEach } from 'vitest';
import {
  clearBuffer,
  getBuffer,
  loadClosedPredictions,
  seedPredictionBuffer,
  hydratePredictionBuffer,
  DEFAULT_LEDGER_LIMIT,
} from '../evidence';
import { calibrateFromOutcomes } from '../calibration';
import type { PredictionLogEntry } from '../types';

type Row = Partial<PredictionLogEntry> & Record<string, unknown>;

function row(over: Row = {}): Row {
  return {
    id: over.id ?? 'p1',
    user_id: 'user-1',
    task_id: 'task-1',
    task_text: 'Fit door hardware',
    cluster_label: 'fit door',
    cluster_count: 3,
    estimated_mins: 40,
    suggested_mins: 40,
    confidence: 'medium',
    actual_mins: 50,
    actual_source: 'measured',
    logged_at: '2026-12-01T10:00:00.000Z',
    completed_at: '2026-12-01T12:00:00.000Z',
    outcome_kind: 'done',
    decision_id: 'dec_task-1',
    ...over,
  };
}

function fakeLedger(params: {
  rows?: Row[];
  error?: { message: string } | null;
  calls?: Array<Record<string, unknown>>;
}) {
  const calls = params.calls ?? [];
  const query: any = {
    select: (columns: string) => {
      calls.push({ op: 'select', columns });
      return query;
    },
    eq: (column: string, value: unknown) => {
      calls.push({ op: 'eq', column, value });
      return query;
    },
    not: (column: string, operator: string, value: unknown) => {
      calls.push({ op: 'not', column, operator, value });
      return query;
    },
    order: (column: string, options: unknown) => {
      calls.push({ op: 'order', column, options });
      return query;
    },
    limit: (value: number) => {
      calls.push({ op: 'limit', value });
      return query;
    },
    then: (resolve: any, reject: any) =>
      Promise.resolve({
        data: params.error ? null : params.rows ?? [],
        error: params.error ?? null,
      }).then(resolve, reject),
  };
  return {
    from: (table: string) => {
      calls.push({ op: 'from', table });
      return query;
    },
  };
}

beforeEach(() => {
  clearBuffer();
});

describe('loadClosedPredictions', () => {
  it('reads one user’s closed rows, newest first, capped', async () => {
    const calls: Array<Record<string, unknown>> = [];
    const rows = await loadClosedPredictions({
      userId: 'user-1',
      client: fakeLedger({ rows: [row()], calls }),
    });

    expect(rows).toHaveLength(1);
    expect(rows[0].task_id).toBe('task-1');
    expect(calls).toContainEqual({ op: 'from', table: 'prediction_log' });
    expect(calls).toContainEqual({
      op: 'eq',
      column: 'user_id',
      value: 'user-1',
    });
    expect(calls).toContainEqual({
      op: 'not',
      column: 'completed_at',
      operator: 'is',
      value: null,
    });
    expect(calls).toContainEqual({
      op: 'order',
      column: 'completed_at',
      options: { ascending: false },
    });
    expect(calls).toContainEqual({
      op: 'limit',
      value: DEFAULT_LEDGER_LIMIT,
    });
    expect(DEFAULT_LEDGER_LIMIT).toBeLessThanOrEqual(200);
  });

  it('narrows unknown provenance to a known source', async () => {
    const rows = await loadClosedPredictions({
      userId: 'user-1',
      client: fakeLedger({
        rows: [row({ actual_source: 'guessed' as never })],
      }),
    });
    expect(rows[0].actual_source).toBeNull();
  });

  it('returns no rows when the read fails', async () => {
    const rows = await loadClosedPredictions({
      userId: 'user-1',
      client: fakeLedger({ error: { message: 'network down' } }),
    });
    expect(rows).toEqual([]);
  });

  it('returns no rows without a user or a client', async () => {
    expect(
      await loadClosedPredictions({ userId: '', client: fakeLedger({}) })
    ).toEqual([]);
    expect(
      await loadClosedPredictions({ userId: 'user-1', client: null })
    ).toEqual([]);
  });
});

describe('seedPredictionBuffer', () => {
  it('replaces the buffer, newest first, and drops duplicate ids', () => {
    seedPredictionBuffer([
      {
        id: 'old',
        user_id: 'user-1',
        task_text: 'old',
        cluster_label: null,
        cluster_count: 0,
        estimated_mins: 10,
        suggested_mins: 10,
        confidence: 'low',
        actual_mins: 12,
        actual_source: 'measured',
        logged_at: '2026-11-01T10:00:00.000Z',
        completed_at: '2026-11-01T11:00:00.000Z',
      },
    ]);

    const count = seedPredictionBuffer([
      { ...(row({ id: 'a' }) as PredictionLogEntry), logged_at: '2026-12-01T10:00:00.000Z' },
      { ...(row({ id: 'b' }) as PredictionLogEntry), logged_at: '2026-12-02T10:00:00.000Z' },
      { ...(row({ id: 'a' }) as PredictionLogEntry), logged_at: '2026-12-01T10:00:00.000Z' },
    ]);

    expect(count).toBe(2);
    expect(getBuffer().map((e) => e.id)).toEqual(['b', 'a']);
  });

  it('never holds more than the ledger limit', () => {
    const rows = Array.from({ length: 250 }, (_, i) =>
      row({ id: `p${i}` }) as PredictionLogEntry
    );
    expect(seedPredictionBuffer(rows)).toBe(DEFAULT_LEDGER_LIMIT);
  });
});

describe('hydratePredictionBuffer', () => {
  it('makes calibration work after a reload', async () => {
    const before = calibrateFromOutcomes(getBuffer(), 30);
    expect(before.sampleCount).toBe(0);
    expect(before.phase).toBe('prior');

    const rows = [
      row({ id: 'a', actual_mins: 60, suggested_mins: 40 }),
      row({ id: 'b', actual_mins: 50, suggested_mins: 40 }),
    ];
    const count = await hydratePredictionBuffer({
      userId: 'user-1',
      client: fakeLedger({ rows }),
    });

    expect(count).toBe(2);
    const after = calibrateFromOutcomes(getBuffer(), 30);
    expect(after.sampleCount).toBe(2);
    expect(after.phase).toBe('early');
    expect(after.blendScale).toBeGreaterThan(1);
  });

  it('keeps inferred minutes out of calibration but keeps the row', async () => {
    const count = await hydratePredictionBuffer({
      userId: 'user-1',
      client: fakeLedger({
        rows: [
          row({ id: 'a', actual_mins: 60, actual_source: 'lifecycle' }),
          row({ id: 'b', actual_mins: 50, actual_source: 'measured' }),
        ],
      }),
    });

    expect(count).toBe(2);
    expect(getBuffer()).toHaveLength(2);
    expect(calibrateFromOutcomes(getBuffer(), 30).sampleCount).toBe(1);
  });

  it('rehydrates a carry row without letting it move calibration', async () => {
    const count = await hydratePredictionBuffer({
      userId: 'user-1',
      client: fakeLedger({
        rows: [
          row({ id: 'carry', actual_mins: null, outcome_kind: 'carry' }),
          row({ id: 'done', actual_mins: 50, suggested_mins: 40 }),
        ],
      }),
    });

    expect(count).toBe(2);
    expect(getBuffer()).toHaveLength(2);
    expect(calibrateFromOutcomes(getBuffer(), 30).sampleCount).toBe(1);
  });

  it('treats a legacy row with no provenance as measured', async () => {
    await hydratePredictionBuffer({
      userId: 'user-1',
      client: fakeLedger({
        rows: [
          row({ id: 'a', actual_source: null }),
          row({ id: 'b', actual_source: null, suggested_mins: 30 }),
        ],
      }),
    });
    expect(calibrateFromOutcomes(getBuffer(), 30).sampleCount).toBe(2);
  });

  it('leaves existing buffer entries alone when the read returns nothing', async () => {
    seedPredictionBuffer([row({ id: 'a' }) as PredictionLogEntry]);
    const count = await hydratePredictionBuffer({
      userId: 'user-1',
      client: fakeLedger({ rows: [] }),
    });
    expect(count).toBe(0);
    expect(getBuffer()).toHaveLength(1);
  });
});
