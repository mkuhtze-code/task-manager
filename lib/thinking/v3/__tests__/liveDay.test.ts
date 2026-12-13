import { describe, expect, it } from 'vitest';
import { buildLiveDayPlan } from '../liveDay';
import type { Task } from '@/lib/taskTypes';
import type { HistoricalTask } from '@/lib/taskIntelligence';
import { buildRuntimeObservations } from '@/lib/thinking/runtimeObservations';

function task(id: string, text: string, estimate: number, dueToday = false, overrides: Partial<Task> = {}): Task {
  return {
    id, text, status: 'pending', source: 'planned',
    estimate_mins: estimate, logged_mins: 0, started_at: null,
    due_today: dueToday, order_index: id === 'carry' ? 0 : 1,
    created_at: '2026-11-01T08:00:00.000Z', due_date: null,
    surface_date: null, intended_time: null, location_text: null,
    lat: null, lng: null, requires_visit: null, drive_mins_to_next: 0,
    route_polyline: null, info: '', job_id: null, original_input: null,
    ...overrides,
  };
}

function lateHistory(text: string, mins: number, startDay: number): HistoricalTask[] {
  return [0, 1, 2].map((offset) => ({
    text,
    actual_mins: mins,
    created_at: new Date(2026, 9, startDay + offset, 9, 0).toISOString(),
    completed_at: new Date(2026, 9, startDay + offset + 1, 9, 0).toISOString(),
  })) as HistoricalTask[];
}

describe('buildLiveDayPlan carry projection', () => {
  it('uses inferred durations to provisionally place untimed work into real free windows', () => {
    const plan = buildLiveDayPlan({
      now: new Date(2026, 10, 5, 9, 0),
      openTasks: [task('inferred', 'Prepare the site notes', 0)],
      history: [],
      remainingWindowMins: 420,
      workEndMins: 17 * 60,
    });

    expect(plan.byId.inferred.durationKnown).toBe(false);
    expect(plan.byId.inferred.estimatedRemainingMins).toBeGreaterThan(0);
    expect(plan.byId.inferred.inWindow).toBe(true);
    expect(plan.byId.inferred.projectedStartMs).toBe(new Date(2026, 10, 5, 9, 0).getTime());
    expect(plan.fitsIds).toContain('inferred');
    expect(plan.pack.placedIds).toContain('inferred');
  });

  it('does not let a learned defer signal hide work when a free block is available', () => {
    const history = [
      { text: 'Prepare site report', actual_mins: 60, created_at: '2026-10-20T09:00:00.000Z', completed_at: '2026-10-21T09:00:00.000Z' },
      { text: 'Prepare site report', actual_mins: 55, created_at: '2026-10-22T09:00:00.000Z', completed_at: '2026-10-23T09:00:00.000Z' },
      { text: 'Prepare site report', actual_mins: 58, created_at: '2026-10-24T09:00:00.000Z', completed_at: '2026-10-25T09:00:00.000Z' },
    ] as HistoricalTask[];
    const plan = buildLiveDayPlan({
      now: new Date(2026, 10, 5, 9, 0),
      openTasks: [task('history-defer', 'Prepare site report', 60)],
      history,
      runtime: buildRuntimeObservations(history),
      remainingWindowMins: 420,
      workEndMins: 17 * 60,
    });

    expect(plan.byId['history-defer'].inWindow).toBe(true);
    expect(plan.fitsIds).toContain('history-defer');
    expect(plan.overflowIds).not.toContain('history-defer');
    expect(['strong', 'possible']).toContain(plan.byId['history-defer'].fit);
  });

  it('does not also place a learned carry candidate into today time windows', () => {
    const history = [
      { text: 'Prepare site report', actual_mins: 60, created_at: '2026-10-20T09:00:00.000Z', completed_at: '2026-10-21T09:00:00.000Z' },
      { text: 'Prepare site report', actual_mins: 55, created_at: '2026-10-22T09:00:00.000Z', completed_at: '2026-10-23T09:00:00.000Z' },
      { text: 'Prepare site report', actual_mins: 58, created_at: '2026-10-24T09:00:00.000Z', completed_at: '2026-10-25T09:00:00.000Z' },
    ] as HistoricalTask[];
    const plan = buildLiveDayPlan({
      now: new Date(2026, 10, 5, 9, 0),
      openTasks: [
        task('carry', 'Prepare site report', 60, false),
        task('anchor', 'Pay supplier', 30),
      ],
      history,
      remainingWindowMins: 60,
    });

    expect(plan.sequence.carryIds).toContain('carry');
    expect(plan.pack.placedIds).not.toContain('carry');
    expect(plan.fitsIds).not.toContain('carry');
    expect(plan.byId.carry.fitLabel).toBe('Can move');
    expect(plan.byId.carry.movable).toBe(true);
    expect(plan.fitsIds).toContain('anchor');
  });
});

describe('buildLiveDayPlan place grouping', () => {
  it('keeps same-place work adjacent before projecting clock times', () => {
    const now = new Date(2026, 10, 5, 8, 0);
    const tasks = [
      task('quote', 'chase up Sierra Street quote', 11, false, { order_index: 0 }),
      task('munstead', 'Check warranty for Munstead', 11, false, { order_index: 1, location_text: 'Munstead Place' }),
      task('dave-call', 'call Dave about the Beach Haven Road job please', 11, false, { order_index: 2, location_text: 'Beach Haven Road' }),
      task('acc', 'Call ACC to see where my knee scooter is', 11, false, { order_index: 3 }),
      task('yen', "remind call Yen's to get back my harness and ropes", 11, false, { order_index: 4 }),
      task('dave-check', 'Check in with Dave for 127 Beach Haven Road', 11, false, { order_index: 5, location_text: '127 Beach Haven Road' }),
    ];
    const plan = buildLiveDayPlan({
      now,
      openTasks: tasks,
      orderedIds: tasks.map((item) => item.id),
      history: [],
      remainingWindowMins: 6 * 60,
      workEndMins: 14 * 60,
    });

    expect(plan.tasks.map((item) => item.id)).toEqual([
      'quote', 'munstead', 'dave-call', 'dave-check', 'acc', 'yen',
    ]);
    const startOf = (id: string) => plan.byId[id].projectedStartMs;
    expect(startOf('dave-call')).not.toBeNull();
    expect(startOf('dave-check')).not.toBeNull();
    expect(startOf('dave-call')!).toBeLessThan(startOf('dave-check')!);
    expect(startOf('dave-check')!).toBeLessThan(startOf('acc')!);
  });
});

describe('buildLiveDayPlan duplicate warnings', () => {
  it('flags the two Dave / Beach Haven Road tasks without removing them', () => {
    const now = new Date(2026, 10, 5, 8, 0);
    const tasks = [
      task('dave-call', 'call Dave about the Beach Haven Road job please', 11, false, { location_text: 'Beach Haven Road' }),
      task('dave-check', 'Check in with Dave for 127 Beach Haven Road', 11, false, { location_text: '127 Beach Haven Road' }),
      task('acc', 'Call ACC to see where my knee scooter is', 11, false, { location_text: 'Beach Haven Road' }),
    ];
    const plan = buildLiveDayPlan({
      now,
      openTasks: tasks,
      orderedIds: tasks.map((item) => item.id),
      history: [],
      remainingWindowMins: 6 * 60,
      workEndMins: 14 * 60,
    });

    expect(plan.duplicateWarnings).toHaveLength(1);
    expect(plan.duplicateWarnings[0].taskIds).toEqual(['dave-call', 'dave-check']);
    expect(plan.byId['dave-call'].duplicateOfIds).toEqual(['dave-check']);
    expect(plan.byId['dave-check'].duplicateOfIds).toEqual(['dave-call']);
    expect(plan.byId.acc.duplicateOfIds).toEqual([]);
    expect(plan.fitsIds).toEqual(expect.arrayContaining(['dave-call', 'dave-check']));
    expect(plan.pack.placedIds).toEqual(expect.arrayContaining(['dave-call', 'dave-check']));
  });

  it('does not flag different work at the same place', () => {
    const now = new Date(2026, 10, 5, 8, 0);
    const tasks = [
      task('timber', 'Pick up the timber order', 20, false, { location_text: 'Beach Haven Road' }),
      task('invoice', 'Send the invoice to the client', 10, false, { location_text: 'Beach Haven Road' }),
    ];
    const plan = buildLiveDayPlan({
      now,
      openTasks: tasks,
      orderedIds: tasks.map((item) => item.id),
      history: [],
      remainingWindowMins: 6 * 60,
      workEndMins: 14 * 60,
    });

    expect(plan.duplicateWarnings).toEqual([]);
    expect(plan.byId.timber.duplicateOfIds).toEqual([]);
  });
});

describe('buildLiveDayPlan grouped carry', () => {
  it('carries the last task in grouped order, not a task the grouping would place', () => {
    const now = new Date(2026, 10, 5, 9, 0);
    // Three late completions make similar work flexible enough to carry.
    const history = [
      { text: 'Prepare site report', actual_mins: 30, created_at: '2026-10-20T09:00:00.000Z', completed_at: '2026-10-21T09:00:00.000Z' },
      { text: 'Prepare site report', actual_mins: 30, created_at: '2026-10-22T09:00:00.000Z', completed_at: '2026-10-23T09:00:00.000Z' },
      { text: 'Prepare site report', actual_mins: 30, created_at: '2026-10-24T09:00:00.000Z', completed_at: '2026-10-25T09:00:00.000Z' },
    ] as HistoricalTask[];
    // Capture order: first, second (another place), third (first place).
    // Grouped order: first, third, second. The tight 60m window can place only
    // two 30m tasks, so the last grouped task (second) must carry.
    const tasks = [
      task('first', 'Prepare site report', 30, false, { order_index: 0, location_text: 'Beach Haven Road' }),
      task('second', 'Prepare site report', 30, false, { order_index: 1, location_text: 'Munstead Place' }),
      task('third', 'Prepare site report', 30, false, { order_index: 2, location_text: '127 Beach Haven Road' }),
    ];
    const plan = buildLiveDayPlan({
      now,
      openTasks: tasks,
      orderedIds: tasks.map((item) => item.id),
      history,
      remainingWindowMins: 60,
      workEndMins: 10 * 60,
    });

    expect(plan.sequence.carryIds).toEqual(['second']);
    expect(plan.pack.placedIds).toEqual(['first', 'third']);
    expect(plan.fitsIds).toEqual(['first', 'third']);
    expect(plan.byId.second.projectedStartMs).toBeNull();
    expect(plan.byId.first.projectedStartMs).not.toBeNull();
    expect(plan.byId.third.projectedStartMs).not.toBeNull();
    for (const id of plan.sequence.carryIds) {
      expect(plan.byId[id].projectedStartMs).toBeNull();
    }
  });
});

describe('buildLiveDayPlan grouped carry from the actual pack', () => {
  it('carries the later grouped task on a mixed-duration tight day and keeps protected work', () => {
    const now = new Date(2026, 10, 5, 9, 0);
    const history = [
      ...lateHistory('Prepare site report', 40, 20),
      ...lateHistory('Pay supplier invoice', 30, 23),
      ...lateHistory('Review roof plans', 40, 26),
      ...lateHistory('Gate check', 10, 17),
    ] as HistoricalTask[];
    // Capture order: first, third, second, protected.
    // Grouped order: first, second, third, protected.
    // 90m window: protected 10m + first 40m + second 30m = 80m.
    // Third (40m) cannot fit, so it is the actual carried task.
    const tasks = [
      task('first', 'Prepare site report', 40, false, { order_index: 0, location_text: 'Beach Haven Road' }),
      task('third', 'Review roof plans', 40, false, { order_index: 1, location_text: 'Munstead Place' }),
      task('second', 'Pay supplier invoice', 30, false, { order_index: 2, location_text: '127 Beach Haven Road' }),
      task('protected', 'Gate check', 10, false, { order_index: 3, location_text: 'Office', intended_time: '09:00' }),
    ];
    const plan = buildLiveDayPlan({
      now,
      openTasks: tasks,
      orderedIds: tasks.map((item) => item.id),
      history,
      remainingWindowMins: 90,
      workEndMins: 10 * 60 + 30,
    });

    expect(plan.sequence.carryIds).toEqual(['third']);
    expect(plan.sequence.orderedIds).toEqual(['protected', 'first', 'second', 'third']);
    expect(plan.sequence.fitsIds).toEqual(['first', 'second', 'protected']);
    expect(plan.pack.placedIds).toEqual(['first', 'second', 'protected']);
    expect(plan.byId.third.projectedStartMs).toBeNull();
    expect(plan.byId.protected.projectedStartMs).not.toBeNull();
    expect(plan.byId.protected.inWindow).toBe(true);
    expect(plan.sequence.carryIds).not.toContain('protected');
  });
});

describe('buildLiveDayPlan protected work and carry', () => {
  it('keeps protected work when flexible work competes for a tight window', () => {
    const now = new Date(2026, 10, 5, 9, 0);
    const history = [
      ...lateHistory('Site induction', 30, 17),
      ...lateHistory('Prepare site report', 40, 20),
    ];
    const tasks = [
      task('flex', 'Prepare site report', 40, false, { order_index: 0 }),
      task('protected', 'Site induction', 30, false, { order_index: 1, intended_time: '09:00' }),
    ];
    const plan = buildLiveDayPlan({
      now,
      openTasks: tasks,
      orderedIds: tasks.map((item) => item.id),
      history,
      remainingWindowMins: 50,
      workEndMins: 9 * 60 + 50,
    });

    expect(plan.sequence.carryIds).toEqual(['flex']);
    expect(plan.sequence.orderedIds).toEqual(['protected', 'flex']);
    expect(plan.sequence.carryIds).not.toContain('protected');
    expect(plan.byId.protected.inWindow).toBe(true);
    expect(plan.byId.protected.projectedStartMs).not.toBeNull();
    expect(plan.byId.flex.inWindow).toBe(false);
    expect(plan.byId.flex.projectedStartMs).toBeNull();
  });

  it('never carries a protected task that cannot fit', () => {
    const now = new Date(2026, 10, 5, 9, 0);
    const history = [
      ...lateHistory('Site induction', 30, 17),
      ...lateHistory('Prepare site report', 10, 20),
    ];
    const tasks = [
      task('protected', 'Site induction', 30, false, { order_index: 0, intended_time: '09:00' }),
      task('flex', 'Prepare site report', 10, false, { order_index: 1 }),
    ];
    const plan = buildLiveDayPlan({
      now,
      openTasks: tasks,
      orderedIds: tasks.map((item) => item.id),
      history,
      remainingWindowMins: 20,
      workEndMins: 9 * 60 + 20,
    });

    expect(plan.sequence.carryIds).toEqual([]);
    expect(plan.sequence.reasons).toContain('day over capacity; nothing safe to auto-carry');
    expect(plan.sequence.orderedIds).toEqual(['flex', 'protected']);
    expect(plan.pack.overflowIds).toEqual(['protected']);
    expect(plan.byId.protected.protected).toBe(true);
    expect(plan.byId.protected.inWindow).toBe(false);
    expect(plan.byId.flex.inWindow).toBe(true);
  });
});
