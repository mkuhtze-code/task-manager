import { describe, expect, it } from 'vitest';
import { sortTasks } from './taskSort';
import type { Task } from './taskTypes';

function task(id: string, estimate_mins: number, order_index: number): Task {
  return {
    id,
    text: id,
    estimate_mins,
    order_index,
    due_today: false,
    created_at: '2026-01-01T00:00:00.000Z',
    status: 'pending',
  } as Task;
}

describe('sortTasks capacity_first', () => {
  it('skips an oversized task for fit selection without mutating order or state', () => {
    const tasks = [task('long', 90, 0), task('short', 20, 1), task('medium', 45, 2)];
    const originalIds = tasks.map((item) => item.id);
    const sorted = sortTasks(
      tasks,
      'capacity_first',
      (item) => item.estimate_mins,
      60,
      ['long', 'short', 'medium']
    );

    expect(sorted.map((item) => item.id)).toEqual(['short', 'long', 'medium']);
    expect(tasks.map((item) => item.id)).toEqual(originalIds);
    expect(tasks.every((item) => item.status === 'pending')).toBe(true);
  });

  it('keeps unknown-duration list items out of timed selection', () => {
    const tasks = [task('unknown', 0, 0), task('long', 90, 1), task('short', 15, 2)];
    const sorted = sortTasks(
      tasks,
      'capacity_first',
      (item) => item.estimate_mins,
      30,
      ['long', 'short']
    );

    expect(sorted.map((item) => item.id)).toEqual(['short', 'long', 'unknown']);
  });
});
