import { fmtMins } from '@/lib/timeFormat';

export type TodayCapacityPresentation = {
  state: 'available' | 'over' | 'clear' | 'outside';
  primary: string;
  secondary?: string;
};

export function formatTodayCapacity(input: {
  overloaded: boolean;
  isWorkDay: boolean;
  minutesLeftToday: number;
  remainingWorkMins: number;
}): TodayCapacityPresentation {
  if (input.overloaded) {
    const shortMins = Math.max(input.remainingWorkMins - input.minutesLeftToday, 1);
    return { state: 'over', primary: `About ${fmtMins(shortMins)} short`, secondary: 'Over capacity' };
  }
  if (!input.isWorkDay) return { state: 'outside', primary: 'Outside work hours' };
  if (input.remainingWorkMins <= 0) return { state: 'clear', primary: 'Day clear' };
  return { state: 'available', primary: `About ${fmtMins(Math.max(input.minutesLeftToday, 0))} left` };
}


export type TodayCapacityProgressInput = {
  usableMins: number | null | undefined;
  plannedTaskMins: number | null | undefined;
  fixedMins: number | null | undefined;
  travelMins: number | null | undefined;
  /** Exact day demand when supplied; otherwise preserve the component sum. */
  committedMins?: number | null;
};

export type TodayCapacityProgress = {
  committedMins: number;
  usableMins: number;
  progress01: number;
};

/** Missing/invalid inputs produce an idle dial; overload is clamped to a full arc. */
export function deriveTodayCapacityProgress(input: TodayCapacityProgressInput): TodayCapacityProgress | null {
  const { usableMins, plannedTaskMins, fixedMins, travelMins } = input;
  const committedMins = input.committedMins ?? (plannedTaskMins ?? 0) + (fixedMins ?? 0) + (travelMins ?? 0);
  if (
    usableMins == null || plannedTaskMins == null || fixedMins == null || travelMins == null ||
    !Number.isFinite(usableMins) || !Number.isFinite(plannedTaskMins) ||
    !Number.isFinite(fixedMins) || !Number.isFinite(travelMins) || !Number.isFinite(committedMins) ||
    usableMins <= 0 || plannedTaskMins < 0 || fixedMins < 0 || travelMins < 0 || committedMins < 0
  ) return null;
  return { committedMins, usableMins, progress01: Math.max(0, Math.min(committedMins / usableMins, 1)) };
}
