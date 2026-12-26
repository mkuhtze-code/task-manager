import { describe, expect, it } from 'vitest';
import {
  clearStepDone,
  isStepDone,
  loadTutorialProgress,
  markStepDone,
  normalizeProgressRows,
  overallProgress,
  setStepInMap,
  tutorialStepCounts,
  type ProgressClient,
} from '../progress';
import { tutorials } from '../tutorials';
import {
  clearTutorialIntent,
  readPendingCompletions,
  readTutorialIntent,
  recordPendingCompletion,
  setTutorialIntent,
  signalHelpActivity,
  takePendingCompletions,
} from '../activity';

const USER = '00000000-0000-4000-8000-000000000001';

function fakeProgressClient() {
  const calls: any[] = [];
  const client: ProgressClient = {
    from(table: string) {
      calls.push(['from', table]);
      return {
        select(columns: string) {
          calls.push(['select', columns]);
          return {
            eq(column: string, value: string) {
              calls.push(['eq', column, value]);
              return Promise.resolve({
                data: [
                  { tutorial_slug: 'capture-anything', step_id: 'open' },
                  { tutorial_slug: 'capture-anything', step_id: 'add' },
                  { tutorial_slug: 'offline-sync', step_id: 'online' },
                ],
                error: null,
              });
            },
          };
        },
        upsert(row: Record<string, unknown>, options: Record<string, unknown>) {
          calls.push(['upsert', row, options]);
          return Promise.resolve({ error: null });
        },
        delete() {
          calls.push(['delete']);
          const chain = {
            eq(column: string, value: string) {
              calls.push(['eq', column, value]);
              return chain;
            },
            then(resolve: (value: { error: null }) => unknown) {
              return Promise.resolve({ error: null }).then(resolve);
            },
          };
          return chain;
        },
      };
    },
  };
  return { client, calls };
}

function fakeStore() {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
    removeItem: (key: string) => {
      data.delete(key);
    },
  };
}

describe('tutorial progress calculations', () => {
  it('normalises rows and collapses duplicates', () => {
    const map = normalizeProgressRows([
      { tutorial_slug: 'capture-anything', step_id: 'open' },
      { tutorial_slug: 'capture-anything', step_id: 'open' },
      { tutorial_slug: 'offline-sync', step_id: 'online' },
    ]);
    expect(map).toEqual({
      'capture-anything': { open: true },
      'offline-sync': { online: true },
    });
    expect(isStepDone(map, 'capture-anything', 'open')).toBe(true);
    expect(isStepDone(map, 'capture-anything', 'type')).toBe(false);
  });

  it('sets and clears a step without mutating the previous map', () => {
    const base = {};
    const one = setStepInMap(base, 'capture-anything', 'open', true);
    expect(base).toEqual({});
    expect(isStepDone(one, 'capture-anything', 'open')).toBe(true);
    expect(setStepInMap(one, 'capture-anything', 'open', true)).toBe(one);

    const two = setStepInMap(one, 'capture-anything', 'type', true);
    expect(tutorialStepCounts(tutorials[0], two)).toEqual({ done: 2, total: 4, complete: false });

    const back = setStepInMap(two, 'capture-anything', 'open', false);
    expect(isStepDone(back, 'capture-anything', 'open')).toBe(false);
    expect(isStepDone(back, 'capture-anything', 'type')).toBe(true);

    const empty = setStepInMap(back, 'capture-anything', 'type', false);
    expect(empty).toEqual({});
  });

  it('reports per-tutorial and overall progress', () => {
    let map = {};
    for (const step of tutorials[0].steps) map = setStepInMap(map, tutorials[0].slug, step.id, true);
    expect(tutorialStepCounts(tutorials[0], map)).toEqual({ done: 4, total: 4, complete: true });

    const overall = overallProgress(map);
    expect(overall.doneSteps).toBe(4);
    expect(overall.totalSteps).toBe(29);
    expect(overall.completedTutorials).toBe(1);
    expect(overall.totalTutorials).toBe(6);
    expect(overall.percent).toBe(Math.round((4 / 29) * 100));
  });
});

describe('tutorial progress persistence', () => {
  it('loads the signed-in person’s rows from tutorial_progress', async () => {
    const { client, calls } = fakeProgressClient();
    const map = await loadTutorialProgress(USER, client);
    expect(calls).toEqual([
      ['from', 'tutorial_progress'],
      ['select', 'tutorial_slug, step_id'],
      ['eq', 'user_id', USER],
    ]);
    expect(map).toEqual({
      'capture-anything': { open: true, add: true },
      'offline-sync': { online: true },
    });
  });

  it('saves a completed step with one upsert keyed by user, tutorial and step', async () => {
    const { client, calls } = fakeProgressClient();
    await markStepDone(USER, 'capture-anything', 'add', client, '2026-12-26T09:00:00.000Z');
    expect(calls).toEqual([
      ['from', 'tutorial_progress'],
      [
        'upsert',
        {
          user_id: USER,
          tutorial_slug: 'capture-anything',
          step_id: 'add',
          completed_at: '2026-12-26T09:00:00.000Z',
        },
        { onConflict: 'user_id,tutorial_slug,step_id' },
      ],
    ]);
  });

  it('removes a step tick by hand for the same row only', async () => {
    const { client, calls } = fakeProgressClient();
    await clearStepDone(USER, 'capture-anything', 'add', client);
    expect(calls).toEqual([
      ['from', 'tutorial_progress'],
      ['delete'],
      ['eq', 'user_id', USER],
      ['eq', 'tutorial_slug', 'capture-anything'],
      ['eq', 'step_id', 'add'],
    ]);
  });

  it('refuses to save without an account', async () => {
    const { client } = fakeProgressClient();
    await expect(markStepDone('', 'capture-anything', 'open', client)).rejects.toThrow(/signed-in/);
    await expect(clearStepDone('', 'capture-anything', 'open', client)).rejects.toThrow(/signed-in/);
  });
});

describe('tutorial activity detection', () => {
  it('records a pending completion when the real action matches the Try it intent', () => {
    const session = fakeStore();
    const local = fakeStore();
    setTutorialIntent({ slug: 'capture-anything', stepId: 'add', kind: 'capture' }, session);
    expect(readTutorialIntent(session)).toMatchObject({ slug: 'capture-anything', stepId: 'add' });

    // A different real action does not tick the step.
    expect(signalHelpActivity('meeting', { session, local })).toBe(false);
    expect(readPendingCompletions(local)).toEqual([]);

    expect(signalHelpActivity('capture', { session, local, now: () => new Date('2026-12-26T09:00:00.000Z') })).toBe(true);
    expect(readTutorialIntent(session)).toBeNull();
    expect(readPendingCompletions(local)).toEqual([
      { slug: 'capture-anything', stepId: 'add', at: '2026-12-26T09:00:00.000Z' },
    ]);

    // The same action twice does not duplicate the pending row.
    recordPendingCompletion({ slug: 'capture-anything', stepId: 'add', at: '2026-12-26T09:01:00.000Z' }, local);
    expect(readPendingCompletions(local)).toHaveLength(1);
    expect(takePendingCompletions(local)).toHaveLength(1);
    expect(readPendingCompletions(local)).toEqual([]);
  });

  it('clears the intent without recording when the person leaves the tutorial', () => {
    const session = fakeStore();
    const local = fakeStore();
    setTutorialIntent({ slug: 'call-to-job', stepId: 'job', kind: 'job' }, session);
    clearTutorialIntent(session);
    expect(signalHelpActivity('job', { session, local })).toBe(false);
    expect(readPendingCompletions(local)).toEqual([]);
  });

  it('never throws when storage is unavailable', () => {
    expect(() => signalHelpActivity('today', { session: null, local: null })).not.toThrow();
    expect(readTutorialIntent(null)).toBeNull();
    expect(takePendingCompletions(null)).toEqual([]);
  });
});

