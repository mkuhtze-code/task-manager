import { describe, it, expect } from 'vitest';
import type { Task } from '@/lib/taskTypes';
import { buildRuntimeObservations } from '@/lib/thinking/runtimeObservations';
import { deriveDayObjectSegments } from '@/lib/today/dayObject';
import {
  buildLiveDayPlan,
  freeWindows,
  freeWindowsMins,
  largestWindowMins,
  packOrderedIntoWindows,
} from './liveDay';

function at(h: number, m = 0): Date {
  const d = new Date();
  d.setHours(h, m, 0, 0);
  d.setMilliseconds(0);
  return d;
}

describe('freeWindows', () => {
  it('returns full remainder when no commitments', () => {
    const now = at(9);
    const windows = freeWindows(now, 17 * 60, []);
    expect(windows.length).toBe(1);
    expect(windows[0].mins).toBe(8 * 60);
    expect(largestWindowMins(windows)).toBe(8 * 60);
  });

  it('splits around a midday meeting and merges overlap', () => {
    const now = at(9);
    const windows = freeWindows(now, 17 * 60, [
      { start: at(11), end: at(12) },
      { start: at(11, 30), end: at(12, 30) }, // overlaps → one busy 11:00–12:30
    ]);
    expect(windows.length).toBe(2);
    expect(windows[0].mins).toBe(2 * 60); // 09:00–11:00
    expect(windows[1].mins).toBe(Math.round(4.5 * 60)); // 12:30–17:00
    expect(largestWindowMins(windows)).toBe(windows[1].mins);
  });

  it('freeWindowsMins matches lengths', () => {
    const now = at(9);
    const lengths = freeWindowsMins(now, 17 * 60, [
      { start: at(11), end: at(12) },
    ]);
    expect(lengths).toEqual([2 * 60, 5 * 60]);
  });
});

describe('packOrderedIntoWindows', () => {
  it('places tasks in order into earliest feasible window', () => {
    const windows = [
      { startMs: 0, endMs: 60 * 60000, mins: 60 },
      { startMs: 120 * 60000, endMs: 300 * 60000, mins: 180 },
    ];
    const pack = packOrderedIntoWindows(
      [
        { id: 'a', costMins: 45 },
        { id: 'b', costMins: 90 },
        { id: 'c', costMins: 30 },
      ],
      windows
    );
    expect(pack.placedIds).toEqual(['a', 'b', 'c']);
    expect(pack.overflowIds).toEqual([]);
    expect(pack.placed[0].windowIndex).toBe(0);
    expect(pack.placed[1].windowIndex).toBe(1);
    expect(pack.placed[2].windowIndex).toBe(1);
  });

  it('packs the largest feasible task first within the same priority group', () => {
    const windows = [
      { startMs: 0, endMs: 40 * 60000, mins: 40 },
      { startMs: 70 * 60000, endMs: 100 * 60000, mins: 30 },
    ];
    const pack = packOrderedIntoWindows(
      [
        { id: 'small-a', costMins: 30 },
        { id: 'small-b', costMins: 30 },
        { id: 'large', costMins: 40 },
      ],
      windows
    );

    expect(pack.placedIds).toEqual(['small-a', 'large']);
    expect(pack.overflowIds).toEqual(['small-b']);
    expect(pack.placed.reduce((total, placement) => total + placement.costMins, 0)).toBe(70);
  });

  it('preserves explicit priority before optimizing task size', () => {
    const windows = [{ startMs: 0, endMs: 40 * 60000, mins: 40 }];
    const pack = packOrderedIntoWindows(
      [
        { id: 'protected-small', costMins: 30, priority: 0 },
        { id: 'flexible-large', costMins: 40, priority: 1 },
      ],
      windows
    );

    expect(pack.placedIds).toEqual(['protected-small']);
    expect(pack.overflowIds).toEqual(['flexible-large']);
  });

  it('overflows when no contiguous block is large enough', () => {
    // Σ free = 90, but max contiguous = 50 → 70m task cannot fit
    const windows = [
      { startMs: 0, endMs: 50 * 60000, mins: 50 },
      { startMs: 100 * 60000, endMs: 140 * 60000, mins: 40 },
    ];
    const pack = packOrderedIntoWindows(
      [
        { id: 'long', costMins: 70 },
        { id: 'short', costMins: 30 },
      ],
      windows
    );
    expect(pack.overflowIds).toContain('long');
    expect(pack.placedIds).toContain('short');
  });

  it('zero-cost items do not consume windows', () => {
    const windows = [{ startMs: 0, endMs: 30 * 60000, mins: 30 }];
    const pack = packOrderedIntoWindows(
      [
        { id: 'list', costMins: 0 },
        { id: 'timed', costMins: 25 },
      ],
      windows
    );
    expect(pack.overflowIds).toEqual([]);
    expect(pack.placedIds).toEqual(['list', 'timed']);
  });

  it('preserves order: earlier small task can block a later large one in a tight window', () => {
    const windows = [{ startMs: 0, endMs: 60 * 60000, mins: 60 }];
    const pack = packOrderedIntoWindows(
      [
        { id: 'first', costMins: 40 },
        { id: 'second', costMins: 40 },
      ],
      windows
    );
    expect(pack.placedIds).toContain('first');
    expect(pack.overflowIds).toContain('second');
  });
});


function timedTask(id: string, estimate_mins: number, order_index: number): Task {
  return {
    id,
    text: id,
    status: 'pending',
    source: 'planned',
    estimate_mins,
    logged_mins: 0,
    started_at: null,
    due_today: false,
    due_date: null,
    order_index,
    created_at: '2026-01-01T00:00:00.000Z',
    surface_date: null,
    intended_time: null,
    location_text: null,
    lat: null,
    lng: null,
    requires_visit: null,
    drive_mins_to_next: 0,
    route_polyline: null,
    info: '',
    job_id: null,
    original_input: null,
  };
}

describe('buildLiveDayPlan contextual fit selection', () => {
  it('skips a task that cannot fit a contiguous free block and selects later work that fits', () => {
    const now = at(9);
    const tasks = [timedTask('long', 45, 0), timedTask('short', 15, 1)];
    const plan = buildLiveDayPlan({
      now,
      openTasks: tasks,
      orderedIds: ['long', 'short'],
      history: [],
      remainingWindowMins: 50,
      commitments: [{ start: at(9, 30), end: at(10, 30) }],
      workEndMins: 10 * 60 + 50,
      remainingWorkMins: 60,
    });

    expect(plan.pack.overflowIds).toContain('long');
    expect(plan.fitsIds).toContain('short');
    expect(plan.fitsIds).not.toContain('long');
    expect(plan.plannedTaskMins).toBe(15);
    expect(plan.byId.long?.inWindow).toBe(false);
    expect(plan.byId.short?.inWindow).toBe(true);
    expect(tasks.map((task) => task.id)).toEqual(['long', 'short']);
    expect(tasks.every((task) => task.status === 'pending')).toBe(true);
  });

  it('keeps an unknown estimate outside timed placement while retaining its row', () => {
    const now = at(9);
    const tasks = [timedTask('known', 15, 0), timedTask('unknown', 0, 1)];
    const plan = buildLiveDayPlan({
      now,
      openTasks: tasks,
      orderedIds: ['known', 'unknown'],
      history: [],
      remainingWindowMins: 30,
      workEndMins: 9 * 60 + 30,
      remainingWorkMins: 15,
    });

    expect(plan.byId.unknown?.durationKnown).toBe(false);
    expect(plan.byId.unknown?.inWindow).toBe(false);
    expect(plan.fitsIds).not.toContain('unknown');
    expect(plan.overflowIds).not.toContain('unknown');
    expect(plan.plannedTaskMins).toBe(15);
    expect(plan.byId.unknown).toBeDefined();
  });
});

describe('history-backed day brain under stress', () => {
  it('keeps a high same-day class actionable across a tight 24-task afternoon', () => {
    const now = at(15);
    const history = Array.from({ length: 8 }, (_, index) => ({
      text: 'Supplier follow up',
      actual_mins: 35 + index,
      created_at: new Date(now.getFullYear(), now.getMonth(), now.getDate(), 9, index).toISOString(),
      completed_at: new Date(now.getFullYear(), now.getMonth(), now.getDate(), 14, index).toISOString(),
      intended_time: '15:00',
      job_id: null,
      location_text: null,
    }));
    const runtime = buildRuntimeObservations(history);
    const tasks = Array.from({ length: 24 }, (_, index) =>
      timedTask(`supplier-${index}`, 45, index)
    );
    for (const task of tasks) task.text = 'Supplier follow up';

    const plan = buildLiveDayPlan({
      now,
      openTasks: tasks,
      history,
      runtime,
      remainingWindowMins: 120,
      workEndMins: 17 * 60,
      remainingWorkMins: 24 * 45,
    });

    expect(plan.overflowIds.length).toBeGreaterThan(plan.fitsIds.length);
    expect(plan.tasks.every((task) => task.fit !== 'poor')).toBe(true);
    expect(plan.tasks.every((task) => task.fit === 'strong')).toBe(true);
    expect(plan.tasks.filter((task) => !task.inWindow).every((task) =>
      task.behaviourReason?.includes('usually finished same day') &&
      task.geometryReason !== null
    )).toBe(true);
    expect(plan.tasks.every((task) => task.reason.includes('afternoon') || task.inWindow)).toBe(true);

    const segments = deriveDayObjectSegments(
      tasks.map((task) => ({
        task: { ...task, intended_time: null },
        remainingForThis: 45,
      })),
      [],
      0,
      plan,
    );
    expect(segments.find((segment) => segment.id === 'afternoon')?.rows).toHaveLength(24);
    expect(segments.some((segment) => segment.id === 'later' || segment.id === 'unplaced')).toBe(false);
  });
});

describe('buildLiveDayPlan conditional follow-ups', () => {
  it('keeps encounter-triggered work visible without sequencing or allocating it today', () => {
    const now = at(9);
    const conditional = {
      ...timedTask('ask-james', 45, 0),
      time_role: 'conditional' as const,
      trigger_condition: 'when I next see James',
    };
    const ordinary = timedTask('email-sarah', 30, 1);
    const plan = buildLiveDayPlan({
      now,
      openTasks: [conditional, ordinary],
      orderedIds: ['ask-james', 'email-sarah'],
      history: [],
      remainingWindowMins: 120,
      workEndMins: 12 * 60,
      remainingWorkMins: 30,
    });

    expect(plan.sequence.orderedIds).not.toContain('ask-james');
    expect(plan.pack.placedIds).not.toContain('ask-james');
    expect(plan.fitsIds).not.toContain('ask-james');
    expect(plan.uncertainIds).not.toContain('ask-james');
    expect(plan.plannedTaskMins).toBe(30);
    expect(plan.byId['ask-james']).toMatchObject({
      fit: 'unknown',
      durationKnown: false,
      inWindow: false,
      projectedStartMs: null,
      projectedEndMs: null,
      reason: 'Waiting for: when I next see James',
    });
    expect(plan.byId['email-sarah']?.inWindow).toBe(true);
  });

  it('plans a linked follow-up as normal work once the task it waits on is done', () => {
    const now = at(9);
    const ready = {
      ...timedTask('issue-contract', 45, 1),
      time_role: 'conditional' as const,
      trigger_condition: "If they're happy to proceed",
      depends_on_task_id: 'check-in',
      depends_on_ready: true,
    };
    const ordinary = timedTask('email-sarah', 30, 0);
    const plan = buildLiveDayPlan({
      now,
      openTasks: [ordinary, ready],
      orderedIds: ['email-sarah', 'issue-contract'],
      history: [],
      remainingWindowMins: 120,
      workEndMins: 12 * 60,
      remainingWorkMins: 75,
    });

    expect(plan.sequence.orderedIds).toContain('issue-contract');
    expect(plan.pack.placedIds).toContain('issue-contract');
    expect(plan.fitsIds).toContain('issue-contract');
    expect(plan.plannedTaskMins).toBe(75);
    expect(plan.byId['issue-contract']?.inWindow).toBe(true);
    expect(plan.byId['issue-contract']?.projectedStartMs).not.toBeNull();
  });
});
