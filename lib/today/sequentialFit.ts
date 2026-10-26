import type { Task } from '@/lib/taskTypes';

export type SequentialFit = 'in' | 'past' | 'unknown_estimate';
export type SequentialFitEodPolicy = 'allow_start_carry' | 'strict_finish';

export type SequentialFitResult = {
  taskId: string;
  fit: SequentialFit;
};

/**
 * Assign fit without changing task order. Missing/non-positive estimates are
 * explicitly unknown and do not consume the cumulative cut-line.
 *
 * allow_start_carry (the default) preserves Phase 1 behaviour: a task fits if
 * there is any flexible time left to start it, even if its estimate crosses
 * the end of the window. Its full estimate is deducted, so later tasks are
 * past once the remaining window is zero or negative.
 * strict_finish only includes tasks whose full positive estimate fits in the
 * remaining flexible window. A task that does not fit is marked past but does
 * not consume time, allowing a later shorter task to fit.
 */
export function assignSequentialFit(
  tasks: readonly Task[],
  remainingMins: number,
  estimateForTask: (task: Task) => number = (task) => task.estimate_mins,
  eodPolicy: SequentialFitEodPolicy = 'allow_start_carry'
): SequentialFitResult[] {
  let remaining = Math.max(0, remainingMins);

  return tasks.map((task) => {
    if (!Number.isFinite(task.estimate_mins) || task.estimate_mins <= 0) {
      return { taskId: task.id, fit: 'unknown_estimate' };
    }
    const estimate = estimateForTask(task);
    if (!Number.isFinite(estimate) || estimate < 0) {
      return { taskId: task.id, fit: 'unknown_estimate' };
    }

    if (eodPolicy === 'strict_finish') {
      if (estimate <= remaining) {
        remaining -= estimate;
        return { taskId: task.id, fit: 'in' };
      }
      return { taskId: task.id, fit: 'past' };
    }

    if (remaining > 0) {
      remaining -= estimate;
      return { taskId: task.id, fit: 'in' };
    }
    return { taskId: task.id, fit: 'past' };
  });
}
