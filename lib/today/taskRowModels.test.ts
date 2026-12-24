import { describe, expect, it } from 'vitest';
import { deriveTodayTaskRowModels } from './taskRowModels';
import type { Task } from '@/lib/taskTypes';
import type { LiveDayPlan } from '@/lib/thinking/v3/liveDay';

function task(id: string, estimate_mins: number, order_index: number): Task {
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
    created_at: '2026-10-01T00:00:00.000Z',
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

function livePlan(): LiveDayPlan {
  return {
    fitsIds: ['short'],
    overflowIds: ['long'],
    byId: {
      long: { id: 'long', durationKnown: true, estimatedRemainingMins: 65, fitLabel: 'Likely later', reason: 'Needs more time', inWindow: false },
      short: { id: 'short', durationKnown: true, estimatedRemainingMins: 20, fitLabel: 'Fits', reason: 'Fits in the free block', inWindow: true },
      unknown: { id: 'unknown', durationKnown: false, fitLabel: 'Not enough evidence', reason: 'No typed estimate', inWindow: false },
    },
  } as unknown as LiveDayPlan;
}

describe('deriveTodayTaskRowModels fit projection', () => {
  it('uses live-day selection instead of a conflicting cumulative cut-line', () => {
    const tasks = [task('long', 90, 0), task('short', 20, 1), task('unknown', 0, 2)];
    const rows = deriveTodayTaskRowModels({
      ordered: tasks,
      visibleTasks: tasks,
      subtasksByTask: {},
      learnedSuggestions: new Map(),
      taskCapacity: 60,
      eodPolicy: 'allow_start_carry',
      remainingForTask: (item) => item.estimate_mins,
      effectiveRemainingForTask: (item) => item.estimate_mins,
      liveDayPlan: livePlan(),
      locatedIndexById: {},
      isRouteStop: () => false,
      jobs: [],
      isDesktop: false,
      openTaskId: null,
      expandedId: null,
    });

    expect(rows.map((row) => [row.task.id, row.sequentialFit, row.overCap])).toEqual([
      ['long', 'past', true],
      ['short', 'in', false],
      ['unknown', 'unknown_estimate', false],
    ]);
    expect(rows[0].fitLabel).toBe('Likely later');
    expect(rows[0].learnedPlanMins).toBe(65);
    expect(rows[1].fitLabel).toBe('Fits');
    expect(rows[1].learnedPlanMins).toBeNull();
    expect(tasks.map((item) => item.id)).toEqual(['long', 'short', 'unknown']);
    expect(tasks.every((item) => item.status === 'pending')).toBe(true);
  });

  it('exposes a learned plan note for any real difference, with no hidden threshold', () => {
    const tasks = [task('oak', 15, 0)];
    const plan = {
      fitsIds: ['oak'],
      overflowIds: [],
      byId: {
        oak: { id: 'oak', durationKnown: true, estimatedRemainingMins: 18, fitLabel: 'Fits', reason: 'Fits', inWindow: true },
      },
    } as unknown as LiveDayPlan;
    const rows = deriveTodayTaskRowModels({
      ordered: tasks,
      visibleTasks: tasks,
      subtasksByTask: {},
      learnedSuggestions: new Map(),
      taskCapacity: 60,
      remainingForTask: (item) => item.estimate_mins,
      effectiveRemainingForTask: (item) => item.estimate_mins,
      liveDayPlan: plan,
      locatedIndexById: {},
      isRouteStop: () => false,
      jobs: [],
      isDesktop: false,
      openTaskId: null,
      expandedId: null,
    });

    expect(rows[0].remainingForThis).toBe(15);
    expect(rows[0].learnedPlanMins).toBe(18);
  });
});

describe('deriveTodayTaskRowModels conditional follow-ups', () => {
  it('keeps contextual follow-ups outside the sequential cut-line and capacity estimate', () => {
    const conditional = {
      ...task('james', 60, 2),
      time_role: 'conditional' as const,
      trigger_condition: 'when I next see James',
    };
    const tasks = [task('long', 90, 0), task('short', 20, 1), conditional];
    const rows = deriveTodayTaskRowModels({
      ordered: tasks,
      visibleTasks: tasks,
      subtasksByTask: {},
      learnedSuggestions: new Map(),
      taskCapacity: 60,
      eodPolicy: 'allow_start_carry',
      remainingForTask: (item) => item.estimate_mins,
      effectiveRemainingForTask: (item) => item.estimate_mins,
      liveDayPlan: livePlan(),
      locatedIndexById: {},
      isRouteStop: () => true,
      jobs: [],
      isDesktop: false,
      openTaskId: null,
      expandedId: null,
    });

    expect(rows[2]).toMatchObject({
      sequentialFit: 'in',
      overCap: false,
      fitLabel: 'Waiting for trigger',
      fitReason: 'Waiting for: when I next see James',
      isLocated: false,
      learnedPlanMins: null,
    });
  });

  it('shows a linked follow-up as Ready once the task it waits on is done', () => {
    const ready = {
      ...task('contract', 30, 1),
      time_role: 'conditional' as const,
      trigger_condition: "If they're happy to proceed",
      depends_on_task_id: 'check-in',
      depends_on_ready: true,
    };
    const waiting = {
      ...task('materials', 45, 2),
      time_role: 'conditional' as const,
      trigger_condition: "If they're happy to proceed",
      depends_on_task_id: 'check-in',
      depends_on_ready: false,
    };
    const tasks = [task('check-in', 10, 0), ready, waiting];
    const rows = deriveTodayTaskRowModels({
      ordered: tasks,
      visibleTasks: tasks,
      subtasksByTask: {},
      learnedSuggestions: new Map(),
      taskCapacity: 60,
      eodPolicy: 'allow_start_carry',
      remainingForTask: (item) => item.estimate_mins,
      effectiveRemainingForTask: (item) => item.estimate_mins,
      liveDayPlan: livePlan(),
      locatedIndexById: {},
      isRouteStop: () => false,
      jobs: [],
      isDesktop: false,
      openTaskId: null,
      expandedId: null,
    });

    expect(rows[1]).toMatchObject({
      fitLabel: 'Ready',
      fitReason: 'Ready: the task it waits on is done.',
      sequentialFit: 'in',
      overCap: false,
    });
    expect(rows[2]).toMatchObject({
      fitLabel: 'Waiting for trigger',
      fitReason: "Waiting for: If they're happy to proceed",
    });
    expect(tasks[1].status).toBe('pending');
  });

  it('treats a legacy dependency without a conditional flag as waiting in Today', () => {
    const blocker = task('blocker-1', 10, 0);
    const dependent = {
      ...task('dependent-1', 10, 1),
      text: 'Order roofing iron',
      time_role: 'act' as const,
      trigger_condition: null,
      depends_on_task_id: 'blocker-1',
    };
    const tasks = [blocker, dependent];
    const rows = deriveTodayTaskRowModels({
      ordered: tasks,
      visibleTasks: tasks,
      subtasksByTask: {},
      learnedSuggestions: new Map(),
      taskCapacity: 60,
      eodPolicy: 'allow_start_carry',
      remainingForTask: (item) => item.estimate_mins,
      effectiveRemainingForTask: (item) => item.estimate_mins,
      liveDayPlan: livePlan(),
      locatedIndexById: {},
      isRouteStop: () => false,
      jobs: [],
      isDesktop: false,
      openTaskId: null,
      expandedId: null,
    });

    expect(rows[1]).toMatchObject({
      fitLabel: 'Waiting for trigger',
      fitReason: 'Waiting for: blocker-1',
      sequentialFit: 'in',
      overCap: false,
    });
  });

  it('counts ready work in the cut-line and keeps waiting work out of it', () => {
    const ready = {
      ...task('contract', 30, 1),
      time_role: 'conditional' as const,
      depends_on_task_id: 'check-in',
      depends_on_ready: true,
    };
    const waiting = {
      ...task('materials', 45, 2),
      time_role: 'conditional' as const,
      depends_on_task_id: 'check-in',
      depends_on_ready: false,
    };
    const tasks = [task('check-in', 10, 0), ready, waiting];
    const rows = deriveTodayTaskRowModels({
      ordered: tasks,
      visibleTasks: tasks,
      subtasksByTask: {},
      learnedSuggestions: new Map(),
      taskCapacity: 20,
      eodPolicy: 'allow_start_carry',
      remainingForTask: (item) => item.estimate_mins,
      effectiveRemainingForTask: (item) => item.estimate_mins,
      liveDayPlan: livePlan(),
      locatedIndexById: {},
      isRouteStop: () => true,
      jobs: [],
      isDesktop: false,
      openTaskId: null,
      expandedId: null,
    });

    expect(rows[1]).toMatchObject({
      fitLabel: 'Ready',
      sequentialFit: 'past',
      overCap: true,
      isLocated: true,
    });
    expect(rows[2]).toMatchObject({
      fitLabel: 'Waiting for trigger',
      sequentialFit: 'in',
      overCap: false,
      isLocated: false,
    });
  });
});
