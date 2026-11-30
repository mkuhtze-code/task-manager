import type { Task } from '@/lib/taskTypes';

export const DAY_PERIOD_IDS = ['morning', 'midday', 'afternoon', 'evening'] as const;
export type DayPeriodId = (typeof DAY_PERIOD_IDS)[number];

/**
 * Explicit period placement is a day-ledger facet, not a clock-time guess.
 * A completed or trigger-bound task cannot be dragged into a schedulable period.
 */
export function periodPlacementPatch(
  task: Pick<Task, 'status' | 'time_role'>,
  period: string,
  surfaceDate: string,
): Pick<Task, 'surface_date' | 'day_period' | 'intended_time'> | null {
  if (!DAY_PERIOD_IDS.includes(period as DayPeriodId)) return null;
  if (task.status === 'done' || task.time_role === 'conditional') return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(surfaceDate)) return null;
  return {
    surface_date: surfaceDate,
    day_period: period as DayPeriodId,
    intended_time: null,
  };
}
