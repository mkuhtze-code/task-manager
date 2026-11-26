import { describe, expect, it } from 'vitest';
import { buildClusters } from '@/lib/taskIntelligence';
import type { Task } from '@/lib/taskTypes';
import { deriveTodayDayPresentation } from '@/lib/today/dayPresentation';

function task(id: string, estimate_mins: number): Task {
  return { id, text: id, estimate_mins, status: 'pending' } as Task;
}

describe('deriveTodayDayPresentation fit summary', () => {
  it('lists only planner-selected fitting tasks while preserving visible order', () => {
    const ordered = [task('oversized', 90), task('fits-later', 15), task('unknown', 0)];
    const result = deriveTodayDayPresentation({
      ordered,
      history: [],
      clusters: buildClusters([]),
      now: new Date('2026-10-27T09:00:00'),
      isWorkDay: true,
      overloaded: false,
      remainingTaskMins: 105,
      plannedTaskMins: 105,
      liveDayFitsIds: ['fits-later'],
      openVisible: ordered,
      usableMins: 300,
      remainingWorkMins: 165,
      fixedMins: 60,
      minutesLeftToday: 300,
      routeDriveMins: 0,
      travelMins: 0,
      activeCommitments: [],
      workStartMinutes: 540,
      workEndMinutes: 1020,
    });

    expect(result.fitsNow).toEqual(['fits-later']);
    expect(result.dayDepth).toMatchObject({ usableMins: 300, plannedTaskMins: 105, fixedMins: 60, committedMins: 165 });
    expect(ordered.map((item) => item.id)).toEqual(['oversized', 'fits-later', 'unknown']);
  });

  it('keeps the legacy first-three summary when no planner fit set is supplied', () => {
    const ordered = [task('first', 15), task('second', 15), task('third', 15), task('fourth', 15)];
    const result = deriveTodayDayPresentation({
      ordered,
      history: [],
      clusters: buildClusters([]),
      now: new Date('2026-10-27T09:00:00'),
      isWorkDay: true,
      overloaded: false,
      remainingTaskMins: 60,
      openVisible: ordered,
      usableMins: 300,
      remainingWorkMins: 60,
      fixedMins: 0,
      minutesLeftToday: 300,
      routeDriveMins: 0,
      activeCommitments: [],
      workStartMinutes: 540,
      workEndMinutes: 1020,
    });

    expect(result.fitsNow).toEqual(['first', 'second', 'third']);
  });
});
