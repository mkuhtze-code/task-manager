import { describe, expect, it } from 'vitest';
import type { Task } from '@/lib/taskTypes';
import { assignSequentialFit } from '@/lib/today/sequentialFit';

function task(id: string, estimate_mins: number): Task {
  return {
    id,
    text: id,
    estimate_mins,
    status: 'pending',
  } as Task;
}

describe('assignSequentialFit', () => {
  it('marks the task that crosses the cut-line under the carry policy', () => {
    const result = assignSequentialFit(
      [task('a', 45), task('b', 45), task('c', 60)],
      120
    );

    expect(result).toEqual([
      { taskId: 'a', fit: 'in' },
      { taskId: 'b', fit: 'past' },
      { taskId: 'c', fit: 'past' },
    ]);
  });

  it('does not let a missing estimate consume the cut-line', () => {
    const result = assignSequentialFit(
      [task('a', 45), task('unknown', 0), task('b', 45), task('c', 60)],
      120
    );

    expect(result).toEqual([
      { taskId: 'a', fit: 'in' },
      { taskId: 'unknown', fit: 'unknown_estimate' },
      { taskId: 'b', fit: 'past' },
      { taskId: 'c', fit: 'past' },
    ]);
  });

  it('marks the crossing task and carries its estimate forward by default', () => {
    const tasks = [task('a', 45), task('b', 90), task('c', 10)];

    expect(assignSequentialFit(tasks, 60)).toEqual([
      { taskId: 'a', fit: 'in' },
      { taskId: 'b', fit: 'in' },
      { taskId: 'c', fit: 'past' },
    ]);
    expect(assignSequentialFit(tasks, 60, (item) => item.estimate_mins, 'allow_start_carry')).toEqual([
      { taskId: 'a', fit: 'in' },
      { taskId: 'b', fit: 'in' },
      { taskId: 'c', fit: 'past' },
    ]);
  });


  it('marks a single oversized task May not fit even when some time remains', () => {
    expect(assignSequentialFit([task('oversized', 180)], 60)).toEqual([
      { taskId: 'oversized', fit: 'past' },
    ]);
  });

  it('strict_finish skips estimates that cannot finish and can fit a later shorter task', () => {
    const result = assignSequentialFit(
      [task('a', 45), task('b', 90), task('c', 10)],
      60,
      (item) => item.estimate_mins,
      'strict_finish'
    );

    expect(result).toEqual([
      { taskId: 'a', fit: 'in' },
      { taskId: 'b', fit: 'past' },
      { taskId: 'c', fit: 'in' },
    ]);
  });

  it('does not mutate or reorder the canonical task array', () => {
    const tasks = [task('second', 60), task('first', 30)];
    const before = [...tasks];

    assignSequentialFit(tasks, 30);

    expect(tasks).toEqual(before);
    expect(tasks.map((item) => item.id)).toEqual(['second', 'first']);
  });
});
