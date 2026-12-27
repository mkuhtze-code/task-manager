import type { Meeting } from '@/lib/taskTypes';

const CLOSED_STATUSES = new Set(['cancelled', 'completed', 'no_show']);

/**
 * Untimed manual commitments that belong on Today without a fixed clock time:
 * - planned for today (day-only),
 * - or with no day at all (undated calls waiting to be made).
 *
 * A commitment moved to another day leaves Today and appears on that day.
 * Outlook rows are external mirrors owned by calendar_events.
 */
export function dayOnlyMeetingsForDay(
  meetings: Meeting[],
  todayStr: string,
): Meeting[] {
  return meetings.filter((meeting) => {
    if (meeting.source === 'outlook') return false;
    if (meeting.start_time) return false;
    if (CLOSED_STATUSES.has(meeting.status ?? '')) return false;
    if (!meeting.planned_date) return true;
    return meeting.planned_date.slice(0, 10) === todayStr;
  });
}
