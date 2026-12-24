import { isWaitingForTrigger, type Meeting, type Task } from '@/lib/taskTypes';
import type { Job } from '@/lib/jobTypes';
import {
  buildDayCommitments,
  computeAvailability,
} from '@/lib/calendar/planning';
import { isScheduledForLater, localDateStr, timeStringToMinutes } from '@/lib/timeFormat';
import { projectCommitments } from '@/lib/commitments/project';

export type TodayCalendarEvent = {
  id: string;
  title: string;
  start_at: string;
  end_at: string;
  all_day: boolean;
  location: string | null;
};

type DeriveTodayCapacityInput = {
  tasks: Task[];
  meetings: Meeting[];
  calendarEvents: TodayCalendarEvent[];
  now: Date;
  workDays: number[];
  workStart: string;
  workEnd: string;
  /** Travel blocks attached to events, counted as fixed commitments. */
  extraCommitments?: Array<{ start: Date; end: Date }>;
  /** Flight-shaped trip windows must not count time before arrival as usable. */
  clampToWorkStart?: boolean;
};

type DayDemandTask = Pick<Task, 'status' | 'time_role'> & Partial<Pick<Task, 'due_date' | 'surface_date' | 'depends_on_task_id' | 'depends_on_ready'>>;

/** Future-due reminders remain visible but are not committed demand for this day. */
export function isTaskDemandForDay(task: Pick<DayDemandTask, 'due_date' | 'surface_date'>, day: string): boolean {
  const dueDate = task.due_date?.slice(0, 10) ?? null;
  const surfaceDate = task.surface_date?.slice(0, 10) ?? null;
  return !(dueDate && dueDate > day && !surfaceDate);
}

/**
 * Sum real remaining task demand using the same evidence-aware duration
 * calculation as Today. When a day is supplied, future-due unscheduled
 * reminders remain visible but are excluded from that day's demand.
 */
export function sumRemainingTaskDemand<T extends DayDemandTask>(
  tasks: T[],
  remainingForTask: (task: T) => number,
  day?: string,
): number {
  return tasks
    .filter((task) =>
      task.status !== 'done' &&
      !isWaitingForTrigger(task) &&
      (day === undefined || isTaskDemandForDay(task, day))
    )
    .reduce((total, task) => {
      const minutes = remainingForTask(task);
      return total + (Number.isFinite(minutes) ? Math.max(0, minutes) : 0);
    }, 0);
}

export function deriveTodayCapacity({
  tasks,
  meetings,
  calendarEvents,
  now,
  workDays,
  workStart,
  workEnd,
  extraCommitments = [],
  clampToWorkStart = false,
}: DeriveTodayCapacityInput) {
  const todayStr = localDateStr(now);

  // Future reminders stay outside today's capacity, sorting, and day rail.
  const visibleTasks = tasks.filter((task) => !isScheduledForLater(task, todayStr));
  const scheduledTasks = tasks.filter((task) => isScheduledForLater(task, todayStr));

  const todayMeetings = meetings.filter((meeting) => {
    if (!meeting.start_time) {
      if (meeting.planned_date) return meeting.planned_date.slice(0, 10) === todayStr;
      return true;
    }
    return localDateStr(new Date(meeting.start_time)) === todayStr;
  });
  const todayDow = now.getDay();
  const isWorkDay = workDays.includes(todayDow);

  const nowMinutesOfDay = now.getHours() * 60 + now.getMinutes();
  const workStartMinutes = timeStringToMinutes(workStart);
  const workEndMinutes = timeStringToMinutes(workEnd);
  const capacityClockMins = clampToWorkStart
    ? Math.max(nowMinutesOfDay, workStartMinutes)
    : nowMinutesOfDay;
  const minutesLeftToday = isWorkDay
    ? Math.max(workEndMinutes - capacityClockMins, 0)
    : 0;

  // For a flight-shaped day before arrival, capacity starts at the effective
  // opening time. Passing that clock to interval-aware availability also excludes
  // commitments that occurred before landing, without mutating the real clock.
  const availabilityNow = clampToWorkStart && nowMinutesOfDay < workStartMinutes
    ? new Date(now.getFullYear(), now.getMonth(), now.getDate(), Math.floor(workStartMinutes / 60), workStartMinutes % 60)
    : now;

  // Timed meetings and calendar events share interval-aware capacity logic.
  // Event travel blocks are fixed commitments too, so work is not placed over
  // the drive.
  const dayCommitments = [
    ...buildDayCommitments({
      calendarEvents,
      meetings: todayMeetings,
    }),
    ...extraCommitments.filter((item) =>
      Number.isFinite(item.start.getTime()) && Number.isFinite(item.end.getTime()) && item.end.getTime() > item.start.getTime()
    ),
  ];
  const availability = computeAvailability({
    now: availabilityNow,
    workStartMins: workStartMinutes,
    workEndMins: workEndMinutes,
    isWorkDay,
    commitments: dayCommitments,
  });

  // Untimed manual meetings have no interval and remain flat subtractors.
  const untimedManualMins = todayMeetings
    .filter((meeting) => meeting.source !== 'outlook' && !meeting.start_time && !meeting.planned_date)
    .reduce((sum, meeting) => sum + meeting.duration_mins, 0);
  const taskCapacity = availability.availableMinutes - untimedManualMins;

  return {
    todayStr,
    visibleTasks,
    scheduledTasks,
    todayMeetings,
    todayDow,
    isWorkDay,
    nowMinutesOfDay,
    workStartMinutes,
    workEndMinutes,
    minutesLeftToday,
    dayCommitments,
    availability,
    untimedManualMins,
    taskCapacity,
  };
}


type DeriveActiveCommitmentsInput = {
  calendarEvents: TodayCalendarEvent[];
  todayMeetings: Meeting[];
  jobs: Job[];
  now: Date;
};

/** Build the shared time-ordered commitment projection shown on Today. */
export function deriveActiveCommitments({
  calendarEvents,
  todayMeetings,
  jobs,
  now,
}: DeriveActiveCommitmentsInput) {
  return projectCommitments({ meetings: todayMeetings, calendarEvents })
    .filter((item) =>
      item.status !== 'cancelled' && item.status !== 'completed' && item.status !== 'no_show' &&
      item.startAt !== null && item.endAt !== null && new Date(item.endAt).getTime() > now.getTime()
    )
    .map((item) => ({
      id: item.id,
      recordId: item.origin === 'dokkit' ? item.recordId : undefined,
      title: item.title,
      start_at: item.startAt!,
      end_at: item.endAt!,
      all_day: item.allDay,
      href: item.href ?? undefined,
      kind: item.origin === 'dokkit' ? 'meeting' as const : 'calendar' as const,
      status: item.status,
      detail: item.location,
      jobLabel: item.jobId ? jobs.find((job) => job.id === item.jobId)?.name ?? null : null,
      commitmentType: item.kind,
      scheduled: item.scheduled,
    }));
}
