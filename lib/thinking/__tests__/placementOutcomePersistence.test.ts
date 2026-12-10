import { describe, expect, it } from 'vitest';
import {
  expireStaleOpenPredictions,
  loadPlacementOutcomeRows,
  persistPlacementOutcome,
} from '@/lib/thinking/evidence';
import { placementOutcomeRowsFromLog, summarizePlacementOutcomes } from '@/lib/thinking/v3/placementOutcomes';

type FakeOptions = {
  updateRow?: { id: string } | null;
  insertRow?: { id: string } | null;
  selectRows?: Array<Record<string, unknown>>;
  /** Columns this fake database has not migrated yet. */
  missingColumns?: string[];
};

function fakeClient(options: FakeOptions = {}) {
  const calls: Array<{ table: string; op: string; payload?: unknown; filters: unknown[] }> = [];
  const chain = (table: string, op: string, payload?: unknown) => {
    const entry = { table, op, payload, filters: [] as unknown[] };
    calls.push(entry);
    const builder: Record<string, unknown> = {};
    const missingColumnError = () => {
      for (const column of options.missingColumns ?? []) {
        const inPayload =
          !!payload &&
          typeof payload === 'object' &&
          Object.prototype.hasOwnProperty.call(payload, column);
        const inSelect =
          (op === 'select' &&
            Array.isArray(payload) &&
            payload.some((value) => typeof value === 'string' && value.includes(column))) ||
          entry.filters.some(
            (filter) =>
              Array.isArray(filter) &&
              filter.some((value) => typeof value === 'string' && value.includes(column)),
          );
        if (inPayload || inSelect) {
          return {
            data: null,
            error: {
              code: 'PGRST204',
              message: `Could not find the '${column}' column of 'prediction_log' in the schema cache`,
            },
          };
        }
      }
      return null;
    };
    const resolve = async () => {
      const missing = missingColumnError();
      if (missing) return missing;
      // A select-terminal update/insert returns rows; maybeSingle returns one.
      if (op === 'update') return { data: options.updateRow ? [options.updateRow] : [], error: null };
      if (op === 'insert') return { data: options.insertRow ? [options.insertRow] : [], error: null };
      return { data: options.selectRows ?? [], error: null };
    };
    const resolveOne = async () => {
      const missing = missingColumnError();
      if (missing) return missing;
      if (op === 'update') return { data: options.updateRow ?? null, error: null };
      if (op === 'insert') return { data: options.insertRow ?? null, error: null };
      return { data: null, error: null };
    };
    builder.eq = (...args: unknown[]) => { entry.filters.push(args); return builder; };
    builder.is = (...args: unknown[]) => { entry.filters.push(args); return builder; };
    builder.not = (...args: unknown[]) => { entry.filters.push(args); return builder; };
    builder.lt = (...args: unknown[]) => { entry.filters.push(args); return builder; };
    builder.order = (...args: unknown[]) => { entry.filters.push(args); return builder; };
    builder.limit = (...args: unknown[]) => { entry.filters.push(args); return Promise.resolve(resolve()); };
    builder.select = (...args: unknown[]) => { entry.filters.push(args); return builder; };
    builder.maybeSingle = () => resolveOne();
    builder.then = (
      onFulfilled?: (value: unknown) => unknown,
      onRejected?: (reason: unknown) => unknown,
    ) => resolve().then(onFulfilled, onRejected);
    return builder;
  };
  return {
    calls,
    from(table: string) {
      return {
        update: (payload: unknown) => chain(table, 'update', payload),
        insert: (payload: unknown) => chain(table, 'insert', payload),
        select: (...args: unknown[]) => chain(table, 'select', args),
      };
    },
  };
}

describe('placement outcome persistence', () => {
  it('closes an open prediction without writing measured minutes', async () => {
    const client = fakeClient({ updateRow: { id: 'row-1' } });
    const result = await persistPlacementOutcome({
      userId: 'u1',
      taskId: 't1',
      taskText: 'Site walk',
      estimateMins: 60,
      outcomeKind: 'carry',
      source: 'reality_check',
      client,
    });

    expect(result).toEqual({
      persisted: true,
      reason: 'closed_open_prediction',
      rowId: 'row-1',
      sourceRecorded: true,
    });
    const update = client.calls.find((call) => call.op === 'update');
    expect(update?.payload).toMatchObject({ outcome_kind: 'carry', outcome_source: 'reality_check' });
    expect(update?.payload).not.toHaveProperty('actual_mins');
    expect(client.calls.some((call) => call.op === 'insert')).toBe(false);
  });

  it('writes an outcome-only row when no prediction is open', async () => {
    const client = fakeClient({ updateRow: null, insertRow: { id: 'row-2' } });
    const result = await persistPlacementOutcome({
      userId: 'u1',
      taskId: 't2',
      taskText: 'Reduce skirting',
      estimateMins: 45,
      outcomeKind: 'skip',
      source: 'reality_check',
      client,
    });

    expect(result).toEqual({
      persisted: true,
      reason: 'outcome_only_row',
      rowId: 'row-2',
      sourceRecorded: true,
    });
    const insert = client.calls.find((call) => call.op === 'insert');
    expect(insert?.payload).toMatchObject({
      outcome_kind: 'skip',
      outcome_source: 'reality_check',
      actual_mins: null,
      actual_source: null,
      model_version: 'outcome-only-v1',
    });
  });

  it('never reports success without a ledger client', async () => {
    const result = await persistPlacementOutcome({
      userId: 'u1',
      taskId: 't3',
      taskText: 'Order hinges',
      outcomeKind: 'partial',
      client: null,
    });
    expect(result).toEqual({
      persisted: false,
      reason: 'no_ledger_client',
      rowId: null,
      sourceRecorded: false,
    });
  });

  it('still records an outcome when the outcome columns are not migrated yet', async () => {
    const client = fakeClient({
      updateRow: { id: 'row-4' },
      missingColumns: ['outcome_source', 'outcome_recorded_at'],
    });
    const result = await persistPlacementOutcome({
      userId: 'u1',
      taskId: 't4',
      taskText: 'Order flashing',
      estimateMins: 30,
      outcomeKind: 'carry',
      source: 'reality_check',
      client,
    });

    expect(result).toEqual({
      persisted: true,
      reason: 'closed_open_prediction',
      rowId: 'row-4',
      sourceRecorded: false,
    });
    const updates = client.calls.filter((call) => call.op === 'update');
    expect(updates).toHaveLength(3);
    // The last attempt keeps the outcome but drops the unmigrated columns.
    expect(updates[2].payload).toEqual({
      outcome_kind: 'carry',
      completed_at: expect.any(String),
    });
  });

  it('inserts an outcome-only row without the unmigrated columns', async () => {
    const client = fakeClient({
      updateRow: null,
      insertRow: { id: 'row-5' },
      missingColumns: ['outcome_source', 'outcome_recorded_at'],
    });
    const result = await persistPlacementOutcome({
      userId: 'u1',
      taskId: 't5',
      taskText: 'Collect keys',
      outcomeKind: 'skip',
      source: 'reality_check',
      client,
    });

    expect(result).toEqual({
      persisted: true,
      reason: 'outcome_only_row',
      rowId: 'row-5',
      sourceRecorded: false,
    });
    const inserts = client.calls.filter((call) => call.op === 'insert');
    expect(inserts).toHaveLength(3);
    expect(inserts[2].payload).not.toHaveProperty('outcome_source');
    expect(inserts[2].payload).not.toHaveProperty('outcome_recorded_at');
    expect(inserts[2].payload).toMatchObject({ outcome_kind: 'skip', actual_mins: null });
  });

  it('reads outcome rows when the database has no outcome_source column', async () => {
    const client = fakeClient({
      missingColumns: ['outcome_source'],
      selectRows: [
        { task_text: 'B', cluster_label: 'Site', outcome_kind: 'carry', actual_mins: null, completed_at: '2026-12-09T02:00:00.000Z' },
      ],
    });
    const rows = await loadPlacementOutcomeRows({ userId: 'u1', client });

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ outcome_kind: 'carry', outcome_source: null });
    const reads = client.calls.filter((call) => call.op === 'select');
    expect(reads).toHaveLength(2);
  });

  it('expires without the unmigrated columns and still closes the row', async () => {
    const client = fakeClient({
      updateRow: { id: 'row-6' },
      missingColumns: ['outcome_source', 'outcome_recorded_at'],
    });
    const count = await expireStaleOpenPredictions({
      userId: 'u1',
      asOf: '2026-12-10T00:00:00.000Z',
      client,
    });

    expect(count).toBe(1);
    const updates = client.calls.filter((call) => call.op === 'update');
    expect(updates[2].payload).toEqual({
      completed_at: '2026-12-10T00:00:00.000Z',
      outcome_kind: 'expired',
    });
  });

  it('marks an expired prediction as an outcome, not a measurement', async () => {
    const client = fakeClient({ updateRow: { id: 'row-3' } });
    const count = await expireStaleOpenPredictions({
      userId: 'u1',
      asOf: '2026-12-10T00:00:00.000Z',
      client,
    });
    expect(count).toBe(1);
    const update = client.calls.find((call) => call.op === 'update');
    expect(update?.payload).toMatchObject({
      outcome_kind: 'expired',
      outcome_source: 'expiry',
      completed_at: '2026-12-10T00:00:00.000Z',
    });
    expect(update?.payload).not.toHaveProperty('actual_mins');
  });

  it('reads outcome rows by outcome, then counts all five kinds', async () => {
    const client = fakeClient({
      selectRows: [
        { task_text: 'A', cluster_label: 'Site', outcome_kind: 'done', actual_mins: 30, completed_at: '2026-12-09T01:00:00.000Z' },
        { task_text: 'B', cluster_label: 'Site', outcome_kind: 'carry', actual_mins: null, completed_at: '2026-12-09T02:00:00.000Z' },
        { task_text: 'C', cluster_label: 'Site', outcome_kind: 'skip', actual_mins: null, completed_at: '2026-12-09T03:00:00.000Z' },
        { task_text: 'D', cluster_label: 'Calls', outcome_kind: 'expired', actual_mins: null, completed_at: '2026-12-09T04:00:00.000Z' },
        { task_text: 'E', cluster_label: 'Calls', outcome_kind: 'partial', actual_mins: null, completed_at: '2026-12-09T05:00:00.000Z' },
      ],
    });
    const rows = await loadPlacementOutcomeRows({ userId: 'u1', client });
    const summary = summarizePlacementOutcomes(placementOutcomeRowsFromLog(rows));

    expect(rows).toHaveLength(5);
    expect(summary).toMatchObject({
      total: 5,
      done: 1,
      partial: 1,
      carry: 1,
      skip: 1,
      expired: 1,
      cleanDurationCount: 1,
      carryOrSkipRate: 2 / 5,
      unresolvedRate: 3 / 5,
    });
  });
});
