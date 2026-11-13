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
