import type { DayObjectCommitment } from '@/lib/today/dayObject';
import { zonedDateTime } from '@/lib/travelContext';

export type TravelDayStop = {
  id: string;
  text?: string | null;
  status?: string | null;
  estimate_mins?: number | null;
  job_id?: string | null;
  fixed_time?: string | null;
  time_type?: string | null;
  presence?: string | null;
  activity_type?: string | null;
  location_text?: string | null;
};

export type TravelDayCommitments = {
  display: DayObjectCommitment[];
  planning: Array<{ start: Date; end: Date }>;
};

function localClockDate(date: string, clock: string, timeZone?: string): Date | null {
  if (timeZone) return zonedDateTime(date, clock, timeZone);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(clock)) return null;
  const [year, month, day] = date.split('-').map(Number);
  const [hour, minute] = clock.split(':').map(Number);
  const value = new Date(year, month - 1, day, hour, minute, 0, 0);
  return Number.isNaN(value.getTime()) ? null : value;
}

/**
 * Project trip activities into the day ledger without changing Travel's source
 * records or presence rules. Only explicitly fixed, estimated stops constrain
 * a precise interval; flexible/unknown stops remain visible in the Travel lane.
 */
export function deriveTravelDayCommitments(
  stops: TravelDayStop[],
  date: string,
  tripId: string,
  options: { includeCompleted?: boolean; timeZone?: string } = {},
): TravelDayCommitments {
  const display: DayObjectCommitment[] = [];
  const planning: Array<{ start: Date; end: Date }> = [];

  for (const stop of stops) {
    if ((stop.status || 'pending') === 'done' && !options.includeCompleted) continue;
    const broadPresence = stop.presence === 'all_day' || stop.presence === 'work_hours';
    const hasFixedTime = Boolean(stop.fixed_time) && !broadPresence && (stop.time_type === 'fixed' || stop.presence === 'fixed');
    const start = hasFixedTime ? localClockDate(date, stop.fixed_time!, options.timeZone) : null;
    const duration = typeof stop.estimate_mins === 'number' && Number.isFinite(stop.estimate_mins)
      ? Math.max(0, Math.round(stop.estimate_mins))
      : 0;
    const end = start && duration > 0 ? new Date(start.getTime() + duration * 60000) : start;
    const visibleAnchor = start ?? localClockDate(date, '12:00', options.timeZone) ?? new Date(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10)), 12);
    const visibleEnd = end ?? visibleAnchor;

    const localStartMinute = hasFixedTime && start
      ? Number(stop.fixed_time!.slice(0, 2)) * 60 + Number(stop.fixed_time!.slice(3, 5))
      : 12 * 60;
    const localEndMinute = hasFixedTime && start ? localStartMinute + duration : localStartMinute;
    const timeLabel = broadPresence ? 'All day' : hasFixedTime ? (start ? stop.fixed_time! : 'Time unresolved') : 'Flexible';

    display.push({
      id: `travel-${stop.id}`,
      title: stop.text?.trim() || 'Travel stop',
      start_at: visibleAnchor.toISOString(),
      end_at: visibleEnd.toISOString(),
      all_day: false,
      href: `/travel/${tripId}`,
      kind: 'travel',
      status: stop.status || 'pending',
      detail: stop.location_text ?? null,
      scheduled: start !== null,
      calendarDate: date,
      localStartMinute,
      localEndMinute,
      timeLabel,
    });

    if (
      stop.status !== 'done' && start && end && end.getTime() > start.getTime() &&
      stop.presence !== 'all_day' && stop.presence !== 'work_hours' &&
      (stop.time_type === 'fixed' || stop.presence === 'fixed')
    ) {
      planning.push({ start, end });
    }
  }

  return { display, planning };
}
