import { describe, expect, it } from 'vitest';
import { buildDayLens } from '@/lib/calendar/lens';
import { buildNextWorkProjection } from '@/lib/nextTaskRules';
import type { Task } from '@/lib/taskTypes';

const DAY = '2026-03-02';
const NOW = new Date(2026, 2, 2, 8, 0);

function task(id: string, overrides: Partial<Task> = {}): Task {
  return {
    id,
    text: id,
    status: 'pending',
    estimate_mins: 30,
    logged_mins: 0,
    order_index: 0,
    due_today: false,
    due_date: null,
    surface_date: DAY,
    intended_time: null,
    time_role: null,
    requires_visit: null,
    location_text: null,
    drive_mins_to_next: 0,
    ...overrides,
  } as Task;
}

describe('Calendar lens next-work agreement', () => {
  it('orders untimed tasks on the same day by the shared next-work rank and carries NEXT evidence', () => {
    const tasks = [
      task('alpha', { order_index: 0 }),
      task('beta', { order_index: 1, due_today: true }),
      task('gamma', { order_index: 2 }),
    ];
    const ranking = buildNextWorkProjection({
      tasks,
      now: NOW,
      workStartMins: 8 * 60,
      workEndMins: 16 * 60,
    });
    const lens = buildDayLens({
      date: DAY,
      events: [],
      tasks: tasks.map((item) => ({
        id: item.id,
        text: item.text,
        surface_date: item.surface_date,
        due_date: item.due_date,
        intended_time: item.intended_time,
        estimate_mins: item.estimate_mins,
        status: item.status,
        time_role: item.time_role,
      })),
      workStartMins: 8 * 60,
      workEndMins: 16 * 60,
      taskRankById: ranking.rankById,
      nextTaskId: ranking.nextTaskId,
      taskEvidenceById: ranking.evidenceById,
    });

    expect(lens.items.map((item) => item.recordId)).toEqual(['beta', 'alpha', 'gamma']);
    expect(lens.items[0].nextWork?.isNext).toBe(true);
    expect(lens.items[0].nextWork?.windowLabel).toBe('8a–8:30a');
    expect(lens.items[1].nextWork?.isNext).toBe(false);
    expect(lens.items[2].nextWork?.rank).toBe(3);
    expect(lens.items[0].nextWork?.why.length).toBeGreaterThan(0);
  });

  it('keeps the Calendar count of task markers unchanged when ranking is attached', () => {
    const tasks = [task('alpha'), task('beta')];
    const base = buildDayLens({
      date: DAY,
      events: [],
      tasks: tasks.map((item) => ({
        id: item.id,
        text: item.text,
        surface_date: DAY,
        due_date: null,
        intended_time: null,
        estimate_mins: 30,
        status: 'pending',
        time_role: null,
      })),
      workStartMins: 8 * 60,
      workEndMins: 16 * 60,
    });
    const ranking = buildNextWorkProjection({
      tasks,
      now: NOW,
      workStartMins: 8 * 60,
      workEndMins: 16 * 60,
    });
    const ranked = buildDayLens({
      date: DAY,
      events: [],
      tasks: tasks.map((item) => ({
        id: item.id,
        text: item.text,
        surface_date: DAY,
        due_date: null,
        intended_time: null,
        estimate_mins: 30,
        status: 'pending',
        time_role: null,
      })),
      workStartMins: 8 * 60,
      workEndMins: 16 * 60,
      taskRankById: ranking.rankById,
      nextTaskId: ranking.nextTaskId,
      taskEvidenceById: ranking.evidenceById,
    });

    expect(ranked.items).toHaveLength(base.items.length);
    expect(ranked.blockedMins).toBe(base.blockedMins);
    expect(ranked.availableMins).toBe(base.availableMins);
  });
});
