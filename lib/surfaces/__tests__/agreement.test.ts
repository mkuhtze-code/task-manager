import { describe, expect, it } from 'vitest';
import {
  isDoneTaskStatus,
  projectOpenWaitsForDay,
  taskSurfaceState,
} from '@/lib/surfaces/agreement';
import { taskWaitStatusByTaskId, type WaitingOnResult } from '@/lib/intelligence/waitingOn';

const baseWait = {
  today: '2026-12-20',
  line: '',
  empty: false,
  timing: [],
  personTiming: [],
  routeTiming: [],
  personRouteTiming: [],
  windowTiming: [],
  personWindowTiming: [],
  askSuggestion: null,
};

describe('one record, one state', () => {
  it('keeps a wait on a pending task and drops a stale wait from a done task', () => {
    const waitingOn = {
      ...baseWait,
      items: [
        {
          id: 'wait-open',
          kind: 'other',
          title: 'Waiting for quote',
          waitingOn: 'James',
          sinceDate: '2026-12-20',
          daysWaiting: 1,
          sourceType: 'task',
          sourceId: 'task-open',
          jobId: null,
        },
        {
          id: 'wait-stale',
          kind: 'other',
          title: 'Waiting for invoice',
          waitingOn: 'Sarah',
          sinceDate: '2026-12-20',
          daysWaiting: 1,
          sourceType: 'task',
          sourceId: 'task-done',
          jobId: null,
        },
      ],
    } as unknown as WaitingOnResult;

    const projected = projectOpenWaitsForDay(waitingOn, [
      { id: 'task-open', status: 'pending' },
      { id: 'task-done', status: 'done' },
    ])!;

    expect(projected.items.map((item) => item.id)).toEqual(['wait-open']);
    expect(taskWaitStatusByTaskId(projected)['task-open']?.open?.id).toBe('wait-open');
    expect(taskWaitStatusByTaskId(projected)['task-done']).toBeUndefined();
  });

  it('never lets a done task read as waiting and never lets a waiting task read as done', () => {
    const waitingTask = taskSurfaceState({
      status: 'pending',
      time_role: 'conditional',
      depends_on_ready: false,
    });
    const doneTask = taskSurfaceState({
      status: 'done',
      time_role: 'conditional',
      depends_on_ready: false,
    });

    expect(waitingTask).toBe('waiting');
    expect(waitingTask).not.toBe('done');
    expect(doneTask).toBe('done');
    expect(doneTask).not.toBe('waiting');
    expect(isDoneTaskStatus('completed')).toBe(true);
  });
});
