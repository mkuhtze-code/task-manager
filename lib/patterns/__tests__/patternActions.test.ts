import { describe, expect, it } from 'vitest';
import {
  applyPatternAction,
  loadPatternActions,
  undoPatternAction,
  type PatternClient,
} from '@/lib/patterns/patternActions';
import type { PatternActionRow, PatternCard } from '@/lib/patterns/generatePatterns';

type Row = Record<string, any>;

function makeFakeClient(seed: Record<string, Row[]> = {}) {
  const db: Record<string, Row[]> = {
    pattern_actions: [],
    tasks: [],
    ...seed,
  };
  let nextId = 1;

  const client: PatternClient = {
    from(table: string) {
      const filters: Array<[string, unknown]> = [];
      let operation: 'select' | 'insert' | 'upsert' | 'delete' = 'select';
      let payload: Row | Row[] | null = null;

      const run = async (): Promise<{ data: unknown; error: unknown }> => {
        const rows = db[table] ?? (db[table] = []);
        const matches = (row: Row) =>
          filters.every(([column, value]) => row[column] === value);
        if (operation === 'select') {
          return { data: rows.filter(matches), error: null };
        }
        if (operation === 'insert') {
          const incoming = Array.isArray(payload) ? payload : [payload as Row];
          const created = incoming.map((row) => ({ id: `t-${nextId++}`, ...row }));
          rows.push(...created);
          return { data: created, error: null };
        }
        if (operation === 'upsert') {
          const incoming = Array.isArray(payload) ? payload : [payload as Row];
          const saved: Row[] = [];
          for (const row of incoming) {
            const index = rows.findIndex(
              (existing) =>
                existing.user_id === row.user_id && existing.pattern_key === row.pattern_key
            );
            if (index >= 0) {
              rows[index] = { ...rows[index], ...row };
              saved.push(rows[index]);
            } else {
              const created = { id: `a-${nextId++}`, ...row };
              rows.push(created);
              saved.push(created);
            }
          }
          return { data: saved, error: null };
        }
        // delete
        const before = rows.length;
        const remaining = rows.filter((row) => !matches(row));
        db[table] = remaining;
        return { data: null, error: null, deleted: before - remaining.length };
      };

      const builder: any = {
        select() { return builder; },
        insert(value: Row | Row[]) { operation = 'insert'; payload = value; return builder; },
        upsert(value: Row | Row[]) { operation = 'upsert'; payload = value; return builder; },
        delete() { operation = 'delete'; return builder; },
        eq(column: string, value: unknown) { filters.push([column, value]); return builder; },
        single() { return run().then((res) => ({ data: Array.isArray(res.data) ? res.data[0] ?? null : res.data, error: res.error })); },
        then(resolve: any, reject: any) { return run().then(resolve, reject); },
      };
      return builder;
    },
  };

  return { client, db };
}

const card: Pick<PatternCard, 'id' | 'label' | 'claim' | 'consequence' | 'action'> = {
  id: 'duration:site-visit',
  label: 'site visit',
  claim: 'Site visit takes about 1h 40m, not the 1h you usually allow.',
  consequence: 'Days with site visit run about 40m over.',
  action: {
    kind: 'duration_rule',
    buttonLabel: 'Use 1h 40m for site visit',
    preview: 'Capture will offer 1h 40m for tasks like “Site visit at Matakana”.',
    payload: { tokens: ['site', 'visit'], mins: 100, label: 'site visit' },
  },
};

describe('pattern actions and undo', () => {
  it('saves a standing duration rule and removes it on undo', async () => {
    const { client, db } = makeFakeClient();
    const applied = await applyPatternAction({ client, userId: 'u1', card });
    expect(applied.ok).toBe(true);
    expect(db.pattern_actions).toHaveLength(1);
    expect(db.pattern_actions[0].kind).toBe('duration_rule');
    expect(db.pattern_actions[0].payload.mins).toBe(100);
    expect(db.pattern_actions[0].summary).toMatch(/Capture now offers 1h 40m for site visit/);

    const loaded = await loadPatternActions(client, 'u1');
    expect(loaded).toHaveLength(1);

    const undone = await undoPatternAction({ client, userId: 'u1', action: loaded[0] });
    expect(undone.ok).toBe(true);
    expect(db.pattern_actions).toHaveLength(0);
  });

  it('creates the planned task for a routine and undo deletes that task too', async () => {
    const { client, db } = makeFakeClient();
    const weekdayCard: Pick<PatternCard, 'id' | 'label' | 'claim' | 'consequence' | 'action'> = {
      id: 'weekday:quote',
      label: 'quote',
      claim: 'You usually do quote on Sunday night.',
      consequence: 'Sundays run heavy.',
      action: {
        kind: 'weekday_task',
        buttonLabel: 'Plan quote for Monday',
        preview: 'Adds the task “Plan quote” to Monday 28 Dec, 45m.',
        payload: { text: 'Plan quote', date: '2026-12-28', mins: 45, label: 'quote' },
      },
    };
    const applied = await applyPatternAction({ client, userId: 'u1', card: weekdayCard });
    expect(applied.ok).toBe(true);
    expect(applied.taskId).toBeTruthy();
    expect(db.tasks).toHaveLength(1);
    expect(db.tasks[0]).toMatchObject({
      user_id: 'u1',
      text: 'Plan quote',
      estimate_mins: 45,
      surface_date: '2026-12-28',
      status: 'pending',
    });
    expect(db.pattern_actions[0].payload.task_id).toBe(applied.taskId);

    const loaded = await loadPatternActions(client, 'u1');
    const undone = await undoPatternAction({ client, userId: 'u1', action: loaded[0] });
    expect(undone.ok).toBe(true);
    expect(db.tasks).toHaveLength(0);
    expect(db.pattern_actions).toHaveLength(0);
  });

  it('dismisses into the archive and restores it on undo', async () => {
    const { client, db } = makeFakeClient();
    const applied = await applyPatternAction({
      client,
      userId: 'u1',
      card,
      action: { kind: 'dismiss', buttonLabel: 'Not true', preview: '', payload: {} },
    });
    expect(applied.ok).toBe(true);
    expect(db.pattern_actions[0].kind).toBe('dismissed');
    expect(db.pattern_actions[0].payload.claim).toBe(card.claim);

    const loaded = await loadPatternActions(client, 'u1');
    const restored = await undoPatternAction({ client, userId: 'u1', action: loaded[0] });
    expect(restored.ok).toBe(true);
    expect(db.pattern_actions).toHaveLength(0);
  });

  it('returns a calm error and leaves no orphan task when the rule save fails', async () => {
    const db: Record<string, Row[]> = { tasks: [], pattern_actions: [] };
    let failActions = false;
    const client: PatternClient = {
      from(table: string) {
        const filters: Array<[string, unknown]> = [];
        let operation = 'select';
        let payload: Row | null = null;
        const run = async (): Promise<{ data: unknown; error: unknown }> => {
          if (table === 'pattern_actions' && failActions && operation === 'upsert') {
            return { data: null, error: { message: 'table missing' } };
          }
          const rows = db[table] ?? (db[table] = []);
          const matches = (row: Row) => filters.every(([c, v]) => row[c] === v);
          if (operation === 'insert') {
            const created = { id: 't1', ...payload };
            rows.push(created);
            return { data: created, error: null };
          }
          if (operation === 'upsert') {
            const created = { id: 'a1', ...payload };
            rows.push(created);
            return { data: created, error: null };
          }
          if (operation === 'delete') {
            db[table] = rows.filter((row) => !matches(row));
            return { data: null, error: null };
          }
          return { data: rows.filter(matches), error: null };
        };
        const builder: any = {
          select() { return builder; },
          insert(v: Row) { operation = 'insert'; payload = v; return builder; },
          upsert(v: Row) { operation = 'upsert'; payload = v; return builder; },
          delete() { operation = 'delete'; return builder; },
          eq(c: string, v: unknown) { filters.push([c, v]); return builder; },
          single() { return run().then((r) => ({ data: r.data, error: r.error })); },
          then(resolve: any, reject: any) { return run().then(resolve, reject); },
        };
        return builder;
      },
    };

    failActions = true;
    const applied = await applyPatternAction({
      client,
      userId: 'u1',
      card: {
        ...card,
        id: 'weekday:quote',
        action: {
          kind: 'weekday_task',
          buttonLabel: 'Plan quote for Monday',
          preview: 'Adds the task “Plan quote”.',
          payload: { text: 'Plan quote', date: '2026-12-28', mins: 45 },
        },
      },
    });
    expect(applied.ok).toBe(false);
    expect(applied.error).toBeTruthy();
    expect(db.tasks).toHaveLength(0);
  });

  it('returns an empty list when the actions table is not there yet', async () => {
    const broken: PatternClient = {
      from() {
        throw new Error('relation does not exist');
      },
    };
    expect(await loadPatternActions(broken, 'u1')).toEqual([]);
  });
});

export type { PatternActionRow };
