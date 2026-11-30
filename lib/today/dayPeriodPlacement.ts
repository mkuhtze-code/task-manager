import type { Task } from '@/lib/taskTypes';
import { DAY_SEGMENTS } from '@/lib/today/dayObject';

export type DayPeriodId = 'morning' | 'midday' | 'afternoon' | 'evening';

const PERIOD_START: Record<DayPeriodId, string> = {
  morning: '09:00',
  midday: '12:00',
  afternoon: '15:00',
  evening: '18:00',
};

/** A drop is a real task placement, not a presentation-only reorder. */
export function taskPeriodPatch(
  task: Pick<Task, 'id' | 'status' | 'time_role'> | null | undefined,
  period: DayPeriodId | string,
  day: string,
): Pick<Task, 'surface_date' | 'intended_time' | 'time_role' | 'trigger_condition'> | null {
  if (!task || !task.id || task.status === 'done') return null;
  if (!DAY_SEGMENTS.some((segment) => segment.id === period) || !Object.prototype.hasOwnProperty.call(PERIOD_START, period)) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const parsedDay = new Date(day + 'T00:00:00Z');
  if (Number.isNaN(parsedDay.getTime()) || parsedDay.toISOString().slice(0, 10) !== day) return null;
  return {
    surface_date: day,
    intended_time: PERIOD_START[period as DayPeriodId],
    ...(task.time_role === 'conditional' ? { time_role: 'act' as const, trigger_condition: null } : {}),
  };
}
