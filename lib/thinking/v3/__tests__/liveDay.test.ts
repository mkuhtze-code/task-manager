import { describe, expect, it } from 'vitest';
import { buildLiveDayPlan } from '../liveDay';
import type { Task } from '@/lib/taskTypes';
import type { HistoricalTask } from '@/lib/taskIntelligence';
import { buildRuntimeObservations } from '@/lib/thinking/runtimeObservations';

function task(id: string, text: string, estimate: number, dueToday = false): Task {
  return {
    id, text, status: 'pending', source: 'planned',
    estimate_mins: estimate, logged_mins: 0, started_at: null,
    due_today: dueToday, order_index: id === 'carry' ? 0 : 1,
    created_at: '2026-11-01T08:00:00.000Z', due_date: null,
    surface_date: null, intended_time: null, location_text: null,
    lat: null, lng: null, requires_visit: null, drive_mins_to_next: 0,
    route_polyline: null, info: '', job_id: null, original_input: null,
  };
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
    expect(plan.byId['history-defer'].fit).toBe('possible');
    expect(plan.byId['history-defer'].reason).toContain('there is room today');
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
