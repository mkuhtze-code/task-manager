import type { Meeting, Task } from '@/lib/taskTypes';

type CalendarBlock = { start_at: string; end_at: string; all_day?: boolean };
type CapacityInput = {
  date: string;
  timezone: string;
  now: Date;
  workDays: number[];
  workStart: string;
  workEnd: string;
  tasks: Array<Pick<Task, 'status' | 'estimate_mins' | 'logged_mins' | 'time_role' | 'surface_date'>>;
  meetings: Array<Pick<Meeting, 'start_time' | 'duration_mins' | 'source'>>;
  calendarEvents: CalendarBlock[];
};

function partsAt(value: Date, timezone: string) {
  const parts = new Intl.DateTimeFormat('en-NZ', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    weekday: 'short',
    hourCycle: 'h23',
  }).formatToParts(value);
  const read = (type: string) => parts.find((part) => part.type === type)?.value ?? '';
  const weekdays: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  return {
    date: read('year') + '-' + read('month') + '-' + read('day'),
    hour: Number(read('hour')),
    minute: Number(read('minute')),
    weekday: weekdays[read('weekday')] ?? 0,
  };
}

function clockMinutes(value: string): number {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value);
  return match ? Number(match[1]) * 60 + Number(match[2]) : 0;
}

function intervalForDate(startValue: string, endValue: string, date: string, timezone: string): [number, number] | null {
  const start = new Date(startValue);
  const end = new Date(endValue);
  if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || end <= start) return null;
  const a = partsAt(start, timezone);
  const b = partsAt(end, timezone);
  if (a.date > date || b.date < date) return null;
  const startMinute = a.date < date ? 0 : a.hour * 60 + a.minute;
  const endMinute = b.date > date ? 1440 : b.hour * 60 + b.minute;
  return endMinute > startMinute ? [startMinute, endMinute] : null;
}

function unionMinutes(intervals: Array<[number, number]>): number {
  const sorted = intervals.filter(([start, end]) => end > start).sort((a, b) => a[0] - b[0]);
  let total = 0;
  let start = -1;
  let end = -1;
  for (const [nextStart, nextEnd] of sorted) {
    if (start < 0) {
      start = nextStart;
      end = nextEnd;
    } else if (nextStart <= end) {
      end = Math.max(end, nextEnd);
    } else {
      total += end - start;
      start = nextStart;
      end = nextEnd;
    }
  }
  return total + (start < 0 ? 0 : end - start);
}

/**
 * A transparent snapshot of persisted estimates and actual fixed commitments.
 * It deliberately does not apply learned estimates or claim a fit decision.
 */
export function buildClaudeCapacitySnapshot(input: CapacityInput) {
  const start = clockMinutes(input.workStart);
  const end = clockMinutes(input.workEnd);
  const nowParts = partsAt(input.now, input.timezone);
  const weekday = new Date(input.date + 'T12:00:00.000Z').getUTCDay();
  const isWorkDay = input.workDays.includes(weekday);
  const fullWindow = Math.max(0, end - start);
  const remainingWindow = !isWorkDay || input.date < nowParts.date
    ? 0
    : input.date > nowParts.date
      ? fullWindow
      : Math.max(0, end - Math.max(start, nowParts.hour * 60 + nowParts.minute));

  const horizonStart = input.date === nowParts.date ? Math.max(start, nowParts.hour * 60 + nowParts.minute) : start;
  const intervals: Array<[number, number]> = [];
  for (const event of input.calendarEvents) {
    const interval = intervalForDate(event.start_at, event.end_at, input.date, input.timezone);
    if (interval) intervals.push([Math.max(horizonStart, interval[0]), Math.min(end, interval[1])]);
  }
  for (const meeting of input.meetings) {
    if (meeting.source === 'outlook' || !meeting.start_time || meeting.duration_mins <= 0) continue;
    const meetingStart = new Date(meeting.start_time);
    if (!Number.isFinite(meetingStart.getTime())) continue;
    const meetingEnd = new Date(meetingStart.getTime() + meeting.duration_mins * 60000);
    const interval = intervalForDate(meetingStart.toISOString(), meetingEnd.toISOString(), input.date, input.timezone);
    if (interval) intervals.push([Math.max(start, interval[0]), Math.min(end, interval[1])]);
  }
  const blockedCommitmentMinutes = unionMinutes(intervals);
  const untimedMeetingMinutes = input.meetings
    .filter((meeting) => meeting.source !== 'outlook' && !meeting.start_time)
    .reduce((sum, meeting) => sum + Math.max(0, meeting.duration_mins || 0), 0);
  const availableMinutes = Math.max(0, remainingWindow - blockedCommitmentMinutes - untimedMeetingMinutes);

  const visibleTasks = input.tasks.filter((task) =>
    task.status !== 'done' &&
    task.time_role !== 'conditional' &&
    (!task.surface_date || task.surface_date.slice(0, 10) <= input.date)
  );
  const knownEstimateTasks = visibleTasks.filter((task) => task.estimate_mins > 0);
  const estimatedRemainingTaskMinutes = knownEstimateTasks.reduce((sum, task) =>
    sum + Math.max(0, task.estimate_mins - Math.max(0, task.logged_mins || 0)), 0);

  return {
    date: input.date,
    timezone: input.timezone,
    isWorkDay,
    workStart: input.workStart,
    workEnd: input.workEnd,
    fullWorkWindowMinutes: fullWindow,
    remainingWorkWindowMinutes: remainingWindow,
    blockedCommitmentMinutes,
    untimedMeetingMinutes,
    availableMinutes,
    estimatedRemainingTaskMinutes,
    knownEstimateTaskCount: knownEstimateTasks.length,
    unknownEstimateTaskCount: visibleTasks.length - knownEstimateTasks.length,
    overloadedByRecordedEstimates: estimatedRemainingTaskMinutes > availableMinutes,
    estimateBasis: 'persisted estimate_mins minus logged_mins; no learned estimate applied',
  };
}

/** Convert a local calendar date boundary into its real UTC instant (DST-safe). */
export function zonedDayBounds(date: string, timezone: string): { start: string; end: string } {
  const [year, month, day] = date.split('-').map(Number);
  const boundary = (dayOffset: number) => {
    const target = Date.UTC(year, month - 1, day + dayOffset, 0, 0, 0);
    let guess = target;
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const parts = partsAt(new Date(guess), timezone);
      const represented = Date.UTC(
        Number(parts.date.slice(0, 4)),
        Number(parts.date.slice(5, 7)) - 1,
        Number(parts.date.slice(8, 10)),
        parts.hour,
        parts.minute,
      );
      const delta = target - represented;
      if (delta === 0) break;
      guess += delta;
    }
    return new Date(guess).toISOString();
  };
  return { start: boundary(0), end: boundary(1) };
}
