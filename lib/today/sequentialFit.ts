import type { Task } from '@/lib/taskTypes';

export type SequentialFit = 'in' | 'past' | 'unknown_estimate';
export type SequentialFitEodPolicy = 'allow_start_carry' | 'strict_finish';

export type SequentialFitResult = {
  taskId: string;
  fit: SequentialFit;
};

/**
 * Assign a visible fit cue without changing task order or task state.
 * Missing/non-positive typed estimates are explicitly unknown and do not
 * consume the cut-line.
 *
 * allow_start_carry (the default) lets the plan carry over, but still marks
 * the task that crosses the available-time boundary as "past" so the UI can
 * show "May not fit" on the actual source of the overrun. Its full estimate
 * is deducted, so later tasks remain beyond the cut-line.
 * strict_finish only includes tasks whose full positive estimate fits in the
 * remaining flexible window. A task that does not fit is marked past but does
 * not consume time, allowing a later shorter task to fit. These cues never
 * block starting or completing a task.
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

    if (estimate <= remaining) {
      remaining -= estimate;
      return { taskId: task.id, fit: 'in' };
    }

    // A task that crosses the cut-line is the first task that may not fit.
    // Keep its full estimate in the carry calculation, but make the caution
    // visible on this row rather than waiting for a later task.
    remaining -= estimate;
    return { taskId: task.id, fit: 'past' };
  });
}
