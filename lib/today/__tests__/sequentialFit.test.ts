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
  it('places the cut after tasks that fit in the current list order', () => {
    const result = assignSequentialFit(
      [task('a', 45), task('b', 45), task('c', 60)],
      120
    );

    expect(result).toEqual([
      { taskId: 'a', fit: 'in' },
      { taskId: 'b', fit: 'in' },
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
      { taskId: 'b', fit: 'in' },
      { taskId: 'c', fit: 'past' },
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
