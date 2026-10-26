import type { Task } from '@/lib/taskTypes';

export type SequentialFit = 'in' | 'past' | 'unknown_estimate';

export type SequentialFitResult = {
  taskId: string;
  fit: SequentialFit;
};

/**
 * Assign fit without changing task order. Missing/non-positive estimates are
 * explicitly unknown and do not consume the cumulative cut-line.
 */
export function assignSequentialFit(
  tasks: readonly Task[],
  remainingMins: number,
  estimateForTask: (task: Task) => number = (task) => task.estimate_mins
): SequentialFitResult[] {
  let cumulativeMins = 0;
  const capacity = Math.max(0, remainingMins);

  return tasks.map((task) => {
    if (!Number.isFinite(task.estimate_mins) || task.estimate_mins <= 0) {
      return { taskId: task.id, fit: 'unknown_estimate' };
    }
    const estimate = estimateForTask(task);
    if (!Number.isFinite(estimate) || estimate <= 0) {
      return { taskId: task.id, fit: 'unknown_estimate' };
    }

    cumulativeMins += estimate;
    return {
      taskId: task.id,
      fit: cumulativeMins <= capacity ? 'in' : 'past',
    };
  });
}
