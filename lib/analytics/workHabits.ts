/**
 * Work habits report — a deterministic, evidence-first reading of the owner's
 * own logged behaviour.
 *
 * Every finding is computed from rows Dokkit already stores: task add times,
 * finish times, planned days, estimates, measured minutes, open task age and
 * meetings. No AI call, no network, no new fields. Each finding carries the
 * exact counts behind it, a matching published source, one small thing to try
 * and a confidence level based on how much data it rests on.
 *
 * Findings with too little data are left out and reported as "too little data
 * yet". Nothing here diagnoses mental health or names a disorder: the report
 * describes work patterns and their likely effects.
 */

import { daysBetween, fmtMins, median, zonedParts, type ZonedParts } from '@/lib/patterns/generatePatterns';
import type {
  AnalyticsMeeting,
  AnalyticsPrediction,
  AnalyticsTask,
} from '@/lib/analytics/computeAnalytics';

export type HabitConfidence = 'low' | 'medium' | 'high';

export type HabitCategory =
  | 'capture'
  | 'planning'
  | 'backlog'
  | 'estimating'
  | 'fragmentation'
  | 'load'
  | 'consistency';

export type HabitFinding = {
  id: string;
  category: HabitCategory;
  categoryLabel: string;
  headline: string;
  dataShows: string;
  researchSays: string;
  tryThis: string;
  confidence: HabitConfidence;
  confidenceReason: string;
  sampleSize: number;
};

export type HabitMethod = {
  key: string;
  title: string;
  detail: string;
};

export type WorkHabitReport = {
  rangeDays: number;
  rangeStart: string;
  rangeEnd: string;
  rangeLabel: string;
  coverage: {
    doneTasks: number;
    createdTasks: number;
    openTasks: number;
    meetings: number;
    activeDays: number;
    zeroDays: number;
    daysInRange: number;
  };
  findings: HabitFinding[];
  omitted: Array<{ category: HabitCategory; label: string }>;
  methods: HabitMethod[];
};

export type WorkHabitsInput = {
  doneTasks: AnalyticsTask[];
  openTasks: AnalyticsTask[];
  meetings: AnalyticsMeeting[];
  predictions: AnalyticsPrediction[];
  now: string;
  timeZone?: string | null;
  rangeDays: number;
};

/* ── Methods ────────────────────────────────────────────────────── */

export const HABIT_METHODS: HabitMethod[] = [
  {
    key: 'capture',
    title: 'Capture and completion rhythm',
    detail:
      'Tasks you add are counted from their add time, and tasks you finish from their finish time. They are grouped by weekday and time of day in your Dokkit time zone.',
  },
  {
    key: 'planning',
    title: 'Plan versus done and carry-over',
    detail:
      'A task’s planned day is its saved planned date, or its due date when it has no planned date. It is on time when finished on or before that day. Slip is the number of calendar days after it. Carry-over is the share finished after the planned day. Open tasks past a planned or due day are counted as overdue now. Dokkit keeps only the current planned day, so the number of times a task was moved cannot be counted.',
  },
  {
    key: 'backlog',
    title: 'Open age and backlog trend',
    detail:
      'Open task age is today minus the day you added it. Open tasks are grouped at 30 days or more. Backlog per week counts loaded tasks added on or before that week’s end and not yet finished by then.',
  },
  {
    key: 'estimating',
    title: 'Estimates versus real minutes',
    detail:
      'Real minutes come from a timer or clock time recorded on the task. Minutes guessed from task changes are left out. If fewer than three finished tasks have real minutes, past estimate records are used to compare suggested minutes with actual minutes. Scheduled window compares finish time with the planned start time plus your estimate, only for tasks finished on their planned day with a start time.',
  },
  {
    key: 'fragmentation',
    title: 'Meetings, focus blocks and task switching',
    detail:
      'Meeting blocks use the start time and length on days with meetings, not cancelled. The workday window is 7am–6pm. A free focus block is a gap of 90 minutes or more inside that window; a short gap is a gap under 60 minutes between meetings. Tasks handled per day counts separate tasks added or finished that day. Dokkit does not record every time a task is opened, so total touches per day are not available.',
  },
  {
    key: 'load',
    title: 'Load outside daytime and heavy weeks',
    detail:
      'Task activity is each task added and each task finished. Outside hours means before 7am or after 6pm local time; weekend means Saturday or Sunday. Weekly load is tasks finished plus meetings, counted in full Monday–Sunday weeks inside the range. A spike week is at least 1.5 times the usual week and at least 4 above it.',
  },
  {
    key: 'consistency',
    title: 'Runs, gaps and capture-to-finish lag',
    detail:
      'An active day has at least one task added, task finished or meeting. Longest run and longest gap are consecutive days. Capture-to-finish lag is calendar days from the add time to the finish time. Start time is cleared when a task stops or finishes, so capture-to-start is only visible for tasks running right now.',
  },
  {
    key: 'confidence',
    title: 'How sure each point is',
    detail:
      'Each point says how sure it is based on how many tasks, days or weeks support it. A point with too few examples is left out and listed as too little data yet. The whole report is worked out from your own rows and updates when your data changes.',
  },
];

/* ── Small helpers ──────────────────────────────────────────────── */

const DAY_MS = 24 * 60 * 60 * 1000;
const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const WEEKDAY_PLURAL = ['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays'];
const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAY_START_MIN = 7 * 60;
const DAY_END_MIN = 18 * 60;
const DAY_WINDOW_MIN = DAY_END_MIN - DAY_START_MIN;

const CATEGORY_LABELS: Record<HabitCategory, string> = {
  capture: 'Capture and finish rhythm',
  planning: 'Plan versus done',
  backlog: 'Open task age and backlog',
  estimating: 'Estimating',
  fragmentation: 'Meetings and fragmentation',
  load: 'Load outside daytime',
  consistency: 'Consistency',
};

function validYmd(value: string | null | undefined): string | null {
  if (!value) return null;
  const text = String(value).trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(text);
  if (!match) return null;
  const ymd = `${match[1]}-${match[2]}-${match[3]}`;
  const ms = Date.parse(`${ymd}T00:00:00.000Z`);
  if (!Number.isFinite(ms)) return null;
  return new Date(ms).toISOString().slice(0, 10) === ymd ? ymd : null;
}

function ymdMs(ymd: string): number {
  return Date.parse(`${ymd}T00:00:00.000Z`);
}

function addDaysYmd(ymd: string, delta: number): string {
  return new Date(ymdMs(ymd) + delta * DAY_MS).toISOString().slice(0, 10);
}

function weekdayOfYmd(ymd: string): number {
  return new Date(ymdMs(ymd)).getUTCDay();
}

function startOfWeekYmd(ymd: string): string {
  const weekday = weekdayOfYmd(ymd);
  return addDaysYmd(ymd, -((weekday + 6) % 7));
}

function shortYmd(ymd: string, nowYear: number): string {
  const year = Number(ymd.slice(0, 4));
  const month = MONTH_SHORT[Number(ymd.slice(5, 7)) - 1];
  const day = Number(ymd.slice(8, 10));
  return year === nowYear ? `${day} ${month}` : `${day} ${month} ${year}`;
}

function pct(part: number, whole: number): number {
  if (whole <= 0) return 0;
  return Math.round((part / whole) * 100);
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function fmtDur(mins: number | null | undefined): string {
  if (mins == null || !Number.isFinite(mins) || mins <= 0) return '0m';
  return fmtMins(mins);
}

function fmtDays(days: number): string {
  const rounded = Math.abs(days - Math.round(days)) < 0.05 ? Math.round(days) : round1(days);
  return `${rounded} ${rounded === 1 ? 'day' : 'days'}`;
}

function taskWord(count: number): string {
  return `${count} ${count === 1 ? 'task' : 'tasks'}`;
}

function dayWord(count: number): string {
  return `${count} ${count === 1 ? 'day' : 'days'}`;
}

function weekWord(count: number): string {
  return `${count} ${count === 1 ? 'week' : 'weeks'}`;
}

function shorten(text: string, max = 44): string {
  const clean = text.trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, max - 1).trimEnd()}…`;
}

function positive(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null;
}

function actualMinsFor(task: AnalyticsTask): number | null {
  if (
    typeof task.actual_mins === 'number' &&
    Number.isFinite(task.actual_mins) &&
    task.actual_mins >= 1 &&
    task.actual_source !== 'lifecycle'
  ) {
    return task.actual_mins;
  }
  if (typeof task.logged_mins === 'number' && Number.isFinite(task.logged_mins) && task.logged_mins >= 1) {
    return task.logged_mins;
  }
  return null;
}

function isOffHours(minutesOfDay: number): boolean {
  return minutesOfDay < DAY_START_MIN || minutesOfDay >= DAY_END_MIN;
}

function isWeekend(weekday: number): boolean {
  return weekday === 0 || weekday === 6;
}

function clockMinutes(value: string | null | undefined): number | null {
  if (!value) return null;
  const match = /^(\d{1,2}):(\d{2})/.exec(String(value).trim());
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
  return hour * 60 + minute;
}

function normalizeClock(text: string | null | undefined): string {
  const raw = (text ?? '').trim();
  const match = /^(\d{1,2}):(\d{2})/.exec(raw);
  if (!match) return '12:00';
  const hour = Math.min(23, Math.max(0, Number(match[1])));
  const minute = Math.min(59, Math.max(0, Number(match[2])));
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

function meetingParts(meeting: AnalyticsMeeting, timeZone?: string | null): ZonedParts | null {
  const start = (meeting.start_time ?? '').trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(start)) {
    const parsed = zonedParts(start, timeZone);
    if (parsed) return parsed;
    const ymd = validYmd(start);
    if (ymd) return zonedParts(`${ymd}T12:00:00`, timeZone);
  }
  const clock = normalizeClock(start);
  const planned = validYmd(meeting.planned_date);
  if (planned) {
    const parsed = zonedParts(`${planned}T${clock}:00`, timeZone);
    if (parsed) return parsed;
    return zonedParts(`${planned}T12:00:00`, timeZone);
  }
  if (meeting.created_at) {
    const created = zonedParts(meeting.created_at, timeZone);
    if (created) {
      const parsed = zonedParts(`${created.date}T${clock}:00`, timeZone);
      if (parsed) return parsed;
      return created;
    }
  }
  return null;
}

function confidenceFor(
  sampleSize: number,
  high: number,
  medium: number,
  pluralNoun: string,
  rangeDays: number
): { confidence: HabitConfidence; reason: string } {
  const confidence: HabitConfidence =
    sampleSize >= high ? 'high' : sampleSize >= medium ? 'medium' : 'low';
  if (confidence === 'low') {
    return {
      confidence,
      reason: `Only ${sampleSize} ${pluralNoun} over ${rangeDays} days so far, so take this one lightly.`,
    };
  }
  return {
    confidence,
    reason: `We have seen this on ${sampleSize} ${pluralNoun} over ${rangeDays} days, so it is a ${
      confidence === 'high' ? 'solid' : 'fair'
    } read.`,
  };
}

/* ── Main calculation ───────────────────────────────────────────── */

export function computeWorkHabitReport(input: WorkHabitsInput): WorkHabitReport {
  const { doneTasks, openTasks, meetings, predictions, now, timeZone = null, rangeDays } = input;

  const nowParts = zonedParts(now, timeZone);
  const nowYmd = nowParts?.date ?? now.slice(0, 10);
  const nowYear = nowParts?.year ?? (Number(nowYmd.slice(0, 4)) || new Date().getUTCFullYear());
  const rangeEnd = nowYmd;
  const rangeStart = addDaysYmd(nowYmd, -(rangeDays - 1));
  const rangeLabel = `${shortYmd(rangeStart, nowYear)} – ${shortYmd(rangeEnd, nowYear)}`;
  const inRange = (ymd: string) => ymd >= rangeStart && ymd <= rangeEnd;

  const daysInRange: string[] = [];
  for (let i = 0; i < rangeDays; i += 1) daysInRange.push(addDaysYmd(rangeStart, i));

  /* — All tasks, deduped — */

  const allById = new Map<string, AnalyticsTask>();
  for (const task of doneTasks) if (!allById.has(task.id)) allById.set(task.id, task);
  for (const task of openTasks) if (!allById.has(task.id)) allById.set(task.id, task);
  const allTasks = [...allById.values()];

  const completedYmdById = new Map<string, string>();
  for (const task of allTasks) {
    if (task.status !== 'done' || !task.completed_at) continue;
    const parts = zonedParts(task.completed_at, timeZone);
    if (parts) completedYmdById.set(task.id, parts.date);
  }

  const createdYmdById = new Map<string, string>();
  for (const task of allTasks) {
    if (!task.created_at) continue;
    const parts = zonedParts(task.created_at, timeZone);
    if (parts) createdYmdById.set(task.id, parts.date);
  }

  /* — Captures in range — */

  type TaskEvent = { taskId: string; ymd: string; weekday: number; minutesOfDay: number; offHours: boolean; weekend: boolean };
  const captureEvents: TaskEvent[] = [];
  for (const task of allTasks) {
    if (!task.created_at) continue;
    const parts = zonedParts(task.created_at, timeZone);
    if (!parts || !inRange(parts.date)) continue;
    captureEvents.push({
      taskId: task.id,
      ymd: parts.date,
      weekday: parts.weekday,
      minutesOfDay: parts.minutesOfDay,
      offHours: isOffHours(parts.minutesOfDay),
      weekend: isWeekend(parts.weekday),
    });
  }

  /* — Finished tasks in range — */

  type DoneRow = {
    task: AnalyticsTask;
    completedYmd: string;
    completedMinutes: number;
    completedWeekday: number;
    plannedYmd: string | null;
    slipDays: number | null;
    estimate: number | null;
    actual: number | null;
    createdYmd: string | null;
    lagDays: number | null;
  };
  const doneRows: DoneRow[] = [];
  for (const task of doneTasks) {
    if (task.status !== 'done' || !task.completed_at) continue;
    const parts = zonedParts(task.completed_at, timeZone);
    if (!parts || !inRange(parts.date)) continue;
    const plannedYmd = validYmd(task.surface_date) ?? validYmd(task.due_date);
    const slip = plannedYmd ? daysBetween(parts.date, plannedYmd) : null;
    const created = task.created_at ? zonedParts(task.created_at, timeZone) : null;
    const createdYmd = created?.date ?? null;
    const lag = createdYmd ? Math.max(0, daysBetween(parts.date, createdYmd) ?? 0) : null;
    doneRows.push({
      task,
      completedYmd: parts.date,
      completedMinutes: parts.minutesOfDay,
      completedWeekday: parts.weekday,
      plannedYmd,
      slipDays: slip,
      estimate: positive(task.estimate_mins),
      actual: actualMinsFor(task),
      createdYmd,
      lagDays: lag,
    });
  }

  const completionEvents: TaskEvent[] = doneRows.map((row) => ({
    taskId: row.task.id,
    ymd: row.completedYmd,
    weekday: row.completedWeekday,
    minutesOfDay: row.completedMinutes,
    offHours: isOffHours(row.completedMinutes),
    weekend: isWeekend(row.completedWeekday),
  }));

  /* — Meetings in range — */

  type MeetingRow = { id: string; ymd: string; startMin: number; mins: number };
  const meetingRows: MeetingRow[] = [];
  for (const meeting of meetings) {
    if (meeting.status === 'cancelled' || meeting.status === 'no_show' || meeting.status === 'no-show') continue;
    const parts = meetingParts(meeting, timeZone);
    if (!parts || !inRange(parts.date)) continue;
    meetingRows.push({
      id: meeting.id,
      ymd: parts.date,
      startMin: parts.minutesOfDay,
      mins: positive(meeting.duration_mins) ?? 0,
    });
  }

  /* — Daily activity — */

  type DayActivity = { captures: number; completions: number; meetings: number; taskIds: Set<string> };
  const activity = new Map<string, DayActivity>();
  for (const ymd of daysInRange) {
    activity.set(ymd, { captures: 0, completions: 0, meetings: 0, taskIds: new Set() });
  }
  for (const event of captureEvents) {
    const day = activity.get(event.ymd);
    if (!day) continue;
    day.captures += 1;
    day.taskIds.add(event.taskId);
  }
  for (const event of completionEvents) {
    const day = activity.get(event.ymd);
    if (!day) continue;
    day.completions += 1;
    day.taskIds.add(event.taskId);
  }
  for (const meeting of meetingRows) {
    const day = activity.get(meeting.ymd);
    if (!day) continue;
    day.meetings += 1;
  }
  const entryCount = (day: DayActivity) => day.captures + day.completions + day.meetings;

  const activeDayList = daysInRange.filter((ymd) => entryCount(activity.get(ymd) as DayActivity) > 0);
  const zeroDayList = daysInRange.filter((ymd) => entryCount(activity.get(ymd) as DayActivity) === 0);
  const activeDays = activeDayList.length;

  let maxActiveStreak = 0;
  let currentStreak = 0;
  let longestGap = 0;
  let currentGap = 0;
  for (const ymd of daysInRange) {
    if (entryCount(activity.get(ymd) as DayActivity) > 0) {
      currentStreak += 1;
      currentGap = 0;
      if (currentStreak > maxActiveStreak) maxActiveStreak = currentStreak;
    } else {
      currentGap += 1;
      currentStreak = 0;
      if (currentGap > longestGap) longestGap = currentGap;
    }
  }

  const findings: HabitFinding[] = [];
  const omitted: Array<{ category: HabitCategory; label: string }> = [];
  const categoryCovered: Record<HabitCategory, boolean> = {
    capture: false,
    planning: false,
    backlog: false,
    estimating: false,
    fragmentation: false,
    load: false,
    consistency: false,
  };

  const addFinding = (finding: HabitFinding) => {
    findings.push(finding);
    categoryCovered[finding.category] = true;
  };

  /* — 1. Capture and finish rhythm — */

  if (captureEvents.length >= 4 && completionEvents.length >= 4) {
    const captureDayCounts = new Array<number>(7).fill(0);
    const completionDayCounts = new Array<number>(7).fill(0);
    for (const event of captureEvents) captureDayCounts[event.weekday] += 1;
    for (const event of completionEvents) completionDayCounts[event.weekday] += 1;
    const busiestDay = (counts: number[]): number => {
      let best = 0;
      for (let i = 1; i < 7; i += 1) if (counts[i] > counts[best]) best = i;
      return best;
    };
    const capDay = busiestDay(captureDayCounts);
    const doneDay = busiestDay(completionDayCounts);
    const capturePeriods = { morning: 0, afternoon: 0, evening: 0, night: 0 };
    for (const event of captureEvents) {
      if (event.minutesOfDay >= 5 * 60 && event.minutesOfDay < 12 * 60) capturePeriods.morning += 1;
      else if (event.minutesOfDay >= 12 * 60 && event.minutesOfDay < 17 * 60) capturePeriods.afternoon += 1;
      else if (event.minutesOfDay >= 17 * 60 && event.minutesOfDay < 21 * 60) capturePeriods.evening += 1;
      else capturePeriods.night += 1;
    }
    const eveningNight = capturePeriods.evening + capturePeriods.night;
    const conf = confidenceFor(
      captureEvents.length + completionEvents.length,
      30,
      12,
      'task adds and finishes',
      rangeDays
    );
    addFinding({
      id: 'rhythm',
      category: 'capture',
      categoryLabel: CATEGORY_LABELS.capture,
      headline: `Most of your new tasks arrive on ${WEEKDAY_PLURAL[capDay]}, and most get finished on ${WEEKDAY_PLURAL[doneDay]}`,
      dataShows: `You added ${captureEvents.length} tasks and finished ${doneRows.length} in this time. Most were added on ${WEEKDAY_NAMES[capDay]} (${captureDayCounts[capDay]}) and most were finished on ${WEEKDAY_NAMES[doneDay]} (${completionDayCounts[doneDay]}). By time of day, you added ${capturePeriods.morning} in the morning, ${capturePeriods.afternoon} in the afternoon, ${capturePeriods.evening} in the evening and ${capturePeriods.night} at night — ${pct(eveningNight, captureEvents.length)}% came after 5pm.`,
      researchSays:
        'You are more likely to do something when it is tied to a time and a place you already know. Your own add and finish rhythm gives a task a natural cue.',
      tryThis: `When you add a task, also pick the ${WEEKDAY_NAMES[doneDay]} or ${WEEKDAY_NAMES[capDay]} time you usually get that kind of work done.`,
      confidence: conf.confidence,
      confidenceReason: conf.reason,
      sampleSize: captureEvents.length + completionEvents.length,
    });
  }

  /* — 2. Plan versus done — */

  const plannedRows = doneRows.filter((row) => row.plannedYmd != null && row.slipDays != null);
  const onTimeRows = plannedRows.filter((row) => (row.slipDays as number) <= 0);
  const slippedRows = plannedRows.filter((row) => (row.slipDays as number) > 0);
  const openRows = openTasks.filter((task) => task.status !== 'done');
  const openPastPlanned = openRows.filter((task) => {
    const planned = validYmd(task.surface_date) ?? validYmd(task.due_date);
    return planned != null && planned < nowYmd;
  }).length;
  const cameUpCount = doneRows.filter((row) => row.task.source === 'came_up').length;

  if (plannedRows.length >= 3) {
    const slipDiffs = slippedRows.map((row) => row.slipDays as number);
    const slippedPct = pct(slippedRows.length, plannedRows.length);
    const conf = confidenceFor(
      plannedRows.length,
      rangeDays >= 21 ? 15 : 20,
      7,
      'planned tasks',
      rangeDays
    );
    if (slippedRows.length > 0) {
      const medSlip = median(slipDiffs);
      const worstSlip = Math.max(...slipDiffs);
      addFinding({
        id: 'plan-slip',
        category: 'planning',
        categoryLabel: CATEGORY_LABELS.planning,
        headline:
          slippedPct >= 50
            ? `${slippedPct}% of your planned work slips past its day`
            : `About ${slippedRows.length} of ${plannedRows.length} planned tasks slip past their day`,
        dataShows: `You finished ${slippedRows.length} of ${plannedRows.length} planned tasks after their planned day (${slippedPct}%). The typical slip was ${fmtDays(medSlip)}, and the worst was ${fmtDays(worstSlip)}. ${onTimeRows.length} finished on the planned day or earlier.${
          openPastPlanned > 0 ? ` Right now ${openPastPlanned} open ${openPastPlanned === 1 ? 'task is' : 'tasks are'} past a planned or due day.` : ''
        }`,
        researchSays:
          'It is easy to plan for a fuller day than a day really holds. A plan with a set time and place is much easier to keep than a plan that only names a day.',
        tryThis: 'Give tomorrow’s most important task a start time and a place, not only a day.',
        confidence: conf.confidence,
        confidenceReason: conf.reason,
        sampleSize: plannedRows.length,
      });
    } else {
      addFinding({
        id: 'plan-hold',
        category: 'planning',
        categoryLabel: CATEGORY_LABELS.planning,
        headline: 'Every planned task you finished landed on its day',
        dataShows: `All ${plannedRows.length} planned tasks finished on or before their planned day (100%). ${
          doneRows.length - plannedRows.length
        } finished ${doneRows.length - plannedRows.length === 1 ? 'task had' : 'tasks had'} no planned day.${
          openPastPlanned > 0 ? ` Right now ${openPastPlanned} open ${openPastPlanned === 1 ? 'task is' : 'tasks are'} past a planned or due day.` : ''
        }`,
        researchSays:
          'Naming a time and a place makes a plan easier to keep, and ticking off real progress helps you want to keep going.',
        tryThis: 'Keep giving each day’s work a planned day, and take a look at the open tasks already past theirs.',
        confidence: conf.confidence,
        confidenceReason: conf.reason,
        sampleSize: plannedRows.length,
      });
    }
  }

  /* — 3. Estimating — */

  type EstimateSample = { estimate: number; actual: number; source: 'tasks' | 'predictions' };
  let estimateSamples: EstimateSample[] = doneRows
    .filter((row) => row.estimate != null && row.actual != null)
    .map((row) => ({ estimate: row.estimate as number, actual: row.actual as number, source: 'tasks' as const }));
  let estimateSource: 'tasks' | 'predictions' = 'tasks';
  if (estimateSamples.length < 3) {
    const predictionSamples: EstimateSample[] = [];
    for (const row of predictions) {
      if (row.actual_source === 'lifecycle') continue;
      const actual = positive(row.actual_mins);
      const estimate = positive(row.suggested_mins) ?? positive(row.estimated_mins);
      const when = row.completed_at ?? row.logged_at ?? null;
      if (actual == null || estimate == null || !when) continue;
      const parts = zonedParts(when, timeZone);
      if (!parts || !inRange(parts.date)) continue;
      predictionSamples.push({ estimate, actual, source: 'predictions' });
    }
    if (predictionSamples.length >= 3) {
      estimateSamples = predictionSamples;
      estimateSource = 'predictions';
    }
  }

  if (estimateSamples.length >= 3) {
    const medEstimate = median(estimateSamples.map((sample) => sample.estimate));
    const medActual = median(estimateSamples.map((sample) => sample.actual));
    const medianRatio = medActual / Math.max(medEstimate, 1);
    const overrun = estimateSamples.filter(
      (sample) => sample.actual >= sample.estimate * 1.25 && sample.actual - sample.estimate >= 10
    ).length;
    const sourceLabel = estimateSource === 'predictions' ? 'predictions from your history' : 'finished tasks with real minutes';
    const conf = confidenceFor(estimateSamples.length, 10, 5, 'timed tasks', rangeDays);
    if (medianRatio >= 1.25 && overrun / estimateSamples.length >= 0.5) {
      addFinding({
        id: 'estimate-over',
        category: 'estimating',
        categoryLabel: CATEGORY_LABELS.estimating,
        headline: `Tasks take you about ${round1(medianRatio)} times as long as you plan`,
        dataShows: `From ${estimateSamples.length} ${sourceLabel}, you planned around ${fmtDur(medEstimate)} and they took around ${fmtDur(medActual)} (${round1(medianRatio)}x). ${overrun} took at least 25% longer and 10 minutes more than you planned.`,
        researchSays:
          'People tend to be too hopeful about how long work will take, even when they know last time took longer.',
        tryThis: 'Next time you plan a similar task, look at the real minutes of your last three and start from the slowest one.',
        confidence: conf.confidence,
        confidenceReason: conf.reason,
        sampleSize: estimateSamples.length,
      });
    }
  }

  const scheduledOffsets: number[] = [];
  for (const row of doneRows) {
    if (row.plannedYmd == null || row.plannedYmd !== row.completedYmd) continue;
    if (row.estimate == null) continue;
    const intended = clockMinutes(row.task.intended_time);
    if (intended == null) continue;
    scheduledOffsets.push(row.completedMinutes - (intended + row.estimate));
  }
  if (scheduledOffsets.length >= 4) {
    const medOffset = median(scheduledOffsets);
    const lateCount = scheduledOffsets.filter((offset) => offset > 15).length;
    if (medOffset >= 30) {
      const conf = confidenceFor(scheduledOffsets.length, 10, 6, 'timed tasks', rangeDays);
      addFinding({
        id: 'estimate-window',
        category: 'estimating',
        categoryLabel: CATEGORY_LABELS.estimating,
        headline: `When you give a task a start time, it often finishes about ${fmtDur(medOffset)} after the window`,
        dataShows: `You finished ${scheduledOffsets.length} tasks on their planned day with a start time. The usual finish was ${fmtDur(medOffset)} after the planned start plus your estimate. ${lateCount} of ${scheduledOffsets.length} finished more than 15 minutes after the window.`,
        researchSays:
          'Work tends to stretch to fill the time it is given. A clear time and a place helps you start when you meant to.',
        tryThis: 'Set the next timed task’s window to the length it really takes, and start it at the minute you chose.',
        confidence: conf.confidence,
        confidenceReason: conf.reason,
        sampleSize: scheduledOffsets.length,
      });
    }
  }

  /* — 4. Open task age and backlog — */

  const openAges = openRows
    .map((task) => {
      if (!task.created_at) return null;
      const parts = zonedParts(task.created_at, timeZone);
      if (!parts) return null;
      return { task, ageDays: Math.max(0, daysBetween(nowYmd, parts.date) ?? 0) };
    })
    .filter((item): item is { task: AnalyticsTask; ageDays: number } => item != null)
    .sort((a, b) => b.ageDays - a.ageDays);
  const openAgeValues = openAges.map((item) => item.ageDays);
  const medianOpenAge = openAgeValues.length > 0 ? median(openAgeValues) : null;
  const open30 = openAges.filter((item) => item.ageDays >= 30).length;

  if (openRows.length >= 3) {
    const oldest = openAges[0] ?? null;
    if (oldest && (open30 > 0 || (medianOpenAge != null && medianOpenAge >= 14))) {
      const conf = confidenceFor(openRows.length, 10, 5, 'open tasks', rangeDays);
      addFinding({
        id: 'backlog-stale',
        category: 'backlog',
        categoryLabel: CATEGORY_LABELS.backlog,
        headline: `You have ${taskWord(openRows.length)} open, and the oldest has waited ${oldest.ageDays} ${oldest.ageDays === 1 ? 'day' : 'days'}`,
        dataShows: `A typical open task is ${medianOpenAge != null ? fmtDays(medianOpenAge) : 'unknown'} old. ${open30} have been open 30 days or more, and ${openPastPlanned} are past a planned or due day. The oldest is “${shorten(oldest.task.text)}” at ${oldest.ageDays} days.`,
        researchSays:
          'An open task tends to sit in the back of your mind. Many people find it helps to give it a real plan, or to let it go.',
        tryThis: `Pick “${shorten(oldest.task.text)}” and either do it today, give it a real date, or delete it.`,
        confidence: conf.confidence,
        confidenceReason: conf.reason,
        sampleSize: openRows.length,
      });
    }
  }

  const backlogSeries: Array<{ weekStart: string; weekEnd: string; open: number }> = [];
  let weekCursor = startOfWeekYmd(rangeStart);
  while (weekCursor <= rangeEnd) {
    const weekEnd = addDaysYmd(weekCursor, 6);
    const effectiveEnd = weekEnd > rangeEnd ? rangeEnd : weekEnd;
    let openAtEnd = 0;
    for (const task of allTasks) {
      const created = createdYmdById.get(task.id);
      if (!created || created > effectiveEnd) continue;
      const completed = completedYmdById.get(task.id);
      if (!completed || completed > effectiveEnd) openAtEnd += 1;
    }
    backlogSeries.push({ weekStart: weekCursor, weekEnd: effectiveEnd, open: openAtEnd });
    weekCursor = addDaysYmd(weekCursor, 7);
  }
  if (backlogSeries.length >= 4) {
    const first = backlogSeries[0];
    const last = backlogSeries[backlogSeries.length - 1];
    const delta = last.open - first.open;
    if (openRows.length >= 5 && delta >= Math.max(3, Math.floor(first.open * 0.25))) {
      const conf = confidenceFor(backlogSeries.length, 8, 5, 'weeks', rangeDays);
      addFinding({
        id: 'backlog-growth',
        category: 'backlog',
        categoryLabel: CATEGORY_LABELS.backlog,
        headline: 'Your open list is building up week by week',
        dataShows: `At the end of ${shortYmd(first.weekEnd, nowYear)} you had ${first.open} open tasks. By ${shortYmd(last.weekEnd, nowYear)} that was ${last.open}, across ${backlogSeries.length} weeks.`,
        researchSays:
          'A long open list takes up room in your head. When work keeps piling up with too little time to clear it, it starts to wear you down.',
        tryThis: 'Close or delete one open task for every new task you add this week.',
        confidence: conf.confidence,
        confidenceReason: conf.reason,
        sampleSize: backlogSeries.length,
      });
    }
  }

  /* — 5. Meetings and fragmentation — */

  const meetingDayMap = new Map<string, Array<{ start: number; end: number }>>();
  const meetingDayMinutes = new Map<string, number>();
  for (const meeting of meetingRows) {
    const total = meetingDayMinutes.get(meeting.ymd) ?? 0;
    meetingDayMinutes.set(meeting.ymd, total + meeting.mins);
    if (meeting.mins <= 0) continue;
    const list = meetingDayMap.get(meeting.ymd) ?? [];
    list.push({ start: meeting.startMin, end: meeting.startMin + meeting.mins });
    meetingDayMap.set(meeting.ymd, list);
  }
  const meetingDaysWithBlocks = [...meetingDayMap.keys()].sort();
  let fragmentedDays = 0;
  let shortGapCount = 0;
  let totalFocusBlocks = 0;
  for (const ymd of meetingDaysWithBlocks) {
    const blocks = (meetingDayMap.get(ymd) as Array<{ start: number; end: number }>)
      .slice()
      .sort((a, b) => a.start - b.start);
    const merged: Array<{ start: number; end: number }> = [];
    for (const block of blocks) {
      const clippedStart = Math.max(block.start, DAY_START_MIN);
      const clippedEnd = Math.min(block.end, DAY_END_MIN);
      if (clippedEnd <= clippedStart) continue;
      const last = merged[merged.length - 1];
      if (last && clippedStart <= last.end) {
        if (clippedEnd > last.end) last.end = clippedEnd;
      } else {
        merged.push({ start: clippedStart, end: clippedEnd });
      }
    }
    if (merged.length === 0) continue;
    const gaps: number[] = [];
    const interiorGaps: number[] = [];
    let cursor = DAY_START_MIN;
    for (let i = 0; i < merged.length; i += 1) {
      const block = merged[i];
      if (block.start > cursor) {
        const gap = block.start - cursor;
        gaps.push(gap);
        if (i > 0) interiorGaps.push(gap);
      }
      cursor = Math.max(cursor, block.end);
    }
    if (DAY_END_MIN > cursor) gaps.push(DAY_END_MIN - cursor);
    const focusBlocks = gaps.filter((gap) => gap >= 90).length;
    totalFocusBlocks += focusBlocks;
    shortGapCount += interiorGaps.filter((gap) => gap > 0 && gap < 60).length;
    if (focusBlocks === 0) fragmentedDays += 1;
  }
  const meetingDayCount = meetingDayMinutes.size;
  const totalMeetingMins = [...meetingDayMinutes.values()].reduce((sum, mins) => sum + mins, 0);
  const avgMeetingMins = meetingDayCount > 0 ? Math.round(totalMeetingMins / meetingDayCount) : 0;
  const meetingSharePct = meetingDayCount > 0 ? pct(totalMeetingMins, meetingDayCount * DAY_WINDOW_MIN) : 0;

  if (meetingDayCount >= 3) {
    const fragmentedShare = pct(fragmentedDays, meetingDaysWithBlocks.length || meetingDayCount);
    if (fragmentedShare >= 40 || avgMeetingMins >= 180) {
      const conf = confidenceFor(meetingDayCount, 10, 5, 'meeting days', rangeDays);
      addFinding({
        id: 'fragment-meetings',
        category: 'fragmentation',
        categoryLabel: CATEGORY_LABELS.fragmentation,
        headline:
          fragmentedShare >= 50
            ? `Meetings split ${fragmentedDays} of your ${meetingDaysWithBlocks.length} meeting days into short gaps`
            : `Meeting days hold ${fmtDur(avgMeetingMins)} of meetings on average`,
        dataShows: `Across ${meetingDayCount} days with meetings, you spent ${fmtDur(avgMeetingMins)} in meetings on an average meeting day — ${meetingSharePct}% of a 7am–6pm day. ${fragmentedDays} of ${meetingDaysWithBlocks.length} meeting days had no clear 90-minute block, and ${shortGapCount} gaps between meetings were under an hour.`,
        researchSays:
          'When you jump between things, part of your attention stays on the last one. A day cut into short gaps makes that happen again and again.',
        tryThis: 'On your next meeting day, keep one 90-minute block free of meetings and new tasks.',
        confidence: conf.confidence,
        confidenceReason: conf.reason,
        sampleSize: meetingDayCount,
      });
    } else {
      categoryCovered.fragmentation = true;
    }
  }

  const taskIdsByDay = activeDayList.map((ymd) => (activity.get(ymd) as DayActivity).taskIds.size);
  const totalDistinctTaskDays = taskIdsByDay.reduce((sum, value) => sum + value, 0);
  const avgDistinctPerActiveDay = activeDays > 0 ? totalDistinctTaskDays / activeDays : 0;
  const avgCompletionsPerActiveDay =
    activeDays > 0
      ? activeDayList.reduce((sum, ymd) => sum + (activity.get(ymd) as DayActivity).completions, 0) / activeDays
      : 0;

  if (activeDays >= 4 && avgDistinctPerActiveDay >= 4) {
    const conf = confidenceFor(activeDays, 14, 7, 'active days', rangeDays);
    addFinding({
      id: 'switch-tasks',
      category: 'fragmentation',
      categoryLabel: CATEGORY_LABELS.fragmentation,
      headline: `On a day you use Dokkit, you handle about ${round1(avgDistinctPerActiveDay)} different tasks`,
      dataShows: `You had ${activeDays} active days. Across them you added or finished ${totalDistinctTaskDays} separate tasks — about ${round1(avgDistinctPerActiveDay)} a day. On an average day you finished ${round1(avgCompletionsPerActiveDay)}.`,
      researchSays:
        'Holding several tasks at once makes it harder to think clearly, and each switch leaves a little attention behind on the task you left.',
      tryThis: 'Pick the one task to finish before you open or add another.',
      confidence: conf.confidence,
      confidenceReason: conf.reason,
      sampleSize: activeDays,
    });
  }

  /* — 6. Load: off-hours, weekends, heavy weeks — */

  const taskEvents = [...captureEvents, ...completionEvents];
  const offHoursEvents = taskEvents.filter((event) => event.offHours).length;
  const weekendEvents = taskEvents.filter((event) => event.weekend).length;
  const spillEvents = taskEvents.filter((event) => event.offHours || event.weekend).length;
  const spillShare = pct(spillEvents, taskEvents.length);

  if (taskEvents.length >= 8 && spillEvents >= 3 && spillShare >= 20) {
    const conf = confidenceFor(taskEvents.length, 30, 12, 'task adds and finishes', rangeDays);
    addFinding({
      id: 'load-spill',
      category: 'load',
      categoryLabel: CATEGORY_LABELS.load,
      headline:
        spillShare >= 40
          ? `${spillShare}% of your task work falls outside 7am–6pm on weekdays`
          : 'Work spills into your evenings and weekends',
      dataShows: `You added or finished ${taskEvents.length} tasks in this time. ${spillEvents} of them (${spillShare}%) were before 7am, after 6pm, or on Saturday or Sunday: ${offHoursEvents} outside 7am–6pm, ${weekendEvents} on the weekend.`,
      researchSays:
        'Your mind needs time away from work to recover. When work keeps asking for attention with little let-up, you start to feel worn down.',
      tryThis: 'Keep one evening or weekend day free of task adds and finishes this week.',
      confidence: conf.confidence,
      confidenceReason: conf.reason,
      sampleSize: taskEvents.length,
    });
  }

  const fullWeeks: Array<{ weekStart: string; weekEnd: string; load: number; completions: number; meetings: number }> = [];
  let fullCursor = startOfWeekYmd(rangeStart);
  while (addDaysYmd(fullCursor, 6) <= rangeEnd) {
    const weekStart = fullCursor;
    const weekEnd = addDaysYmd(fullCursor, 6);
    if (weekStart >= rangeStart) {
      const completions = doneRows.filter((row) => row.completedYmd >= weekStart && row.completedYmd <= weekEnd).length;
      const weekMeetings = meetingRows.filter((row) => row.ymd >= weekStart && row.ymd <= weekEnd).length;
      fullWeeks.push({ weekStart, weekEnd, load: completions + weekMeetings, completions, meetings: weekMeetings });
    }
    fullCursor = addDaysYmd(fullCursor, 7);
  }
  if (fullWeeks.length >= 3) {
    const medianLoad = median(fullWeeks.map((week) => week.load));
    const spikeWeeks = fullWeeks
      .filter((week) => week.load >= medianLoad * 1.5 && week.load - medianLoad >= 4 && week.load >= 5)
      .sort((a, b) => b.load - a.load);
    if (spikeWeeks.length > 0 && medianLoad > 0) {
      const top = spikeWeeks[0];
      const conf = confidenceFor(fullWeeks.length, 8, 5, 'full weeks', rangeDays);
      const list = spikeWeeks
        .slice(0, 3)
        .map((week) => `week of ${shortYmd(week.weekStart, nowYear)} (${week.load})`)
        .join(', ');
      addFinding({
        id: 'load-spike',
        category: 'load',
        categoryLabel: CATEGORY_LABELS.load,
        headline: `Your busiest week had ${top.load} finishes and meetings, ${round1(top.load / medianLoad)}x your usual week`,
        dataShows: `Across ${fullWeeks.length} full weeks, a usual week held ${medianLoad} finishes and meetings. ${weekWord(spikeWeeks.length)} ${spikeWeeks.length === 1 ? 'was' : 'were'} at least 1.5 times that and 4 more: ${list}.`,
        researchSays:
          'When work rises well above what you normally handle, it gets harder to keep up without feeling tired and stretched. Rest matters more after a heavy stretch.',
        tryThis: 'Before the next heavy week, move one low-value task out of it.',
        confidence: conf.confidence,
        confidenceReason: conf.reason,
        sampleSize: fullWeeks.length,
      });
    }
  }

  if (maxActiveStreak >= 6 && activeDays >= 6) {
    const conf = confidenceFor(activeDays, 20, 10, 'active days', rangeDays);
    addFinding({
      id: 'run-streak',
      category: 'load',
      categoryLabel: CATEGORY_LABELS.load,
      headline: `${maxActiveStreak} days in a row had something in your log`,
      dataShows: `You had entries on ${activeDays} of the ${daysInRange.length} days. Your longest run was ${maxActiveStreak} days, and the longest quiet gap was ${longestGap} days.`,
      researchSays:
        'Time away from work helps you recover. A long run with no quiet day leaves fewer chances to switch off.',
      tryThis: 'Pick one day in the next two weeks with no task entries, and see how the next day feels.',
      confidence: conf.confidence,
      confidenceReason: conf.reason,
      sampleSize: activeDays,
    });
  }

  /* — 7. Consistency: capture-to-finish lag and gaps — */

  const lagRows = doneRows.filter((row) => row.lagDays != null);
  if (lagRows.length >= 4) {
    const lags = lagRows.map((row) => row.lagDays as number);
    const medLag = median(lags);
    const sameDay = lags.filter((lag) => lag === 0).length;
    const sameDayShare = pct(sameDay, lagRows.length);
    const over3 = lags.filter((lag) => lag >= 3).length;
    if (medLag >= 1 || sameDayShare < 50) {
      const conf = confidenceFor(lagRows.length, 15, 7, 'finished tasks', rangeDays);
      addFinding({
        id: 'lag-capture',
        category: 'consistency',
        categoryLabel: CATEGORY_LABELS.consistency,
        headline:
          medLag >= 1
            ? `A task you add often waits about ${fmtDays(medLag)} before you finish it`
            : 'Many tasks you add wait a while before you finish them',
        dataShows: `Of ${lagRows.length} finished tasks with an add date, the middle wait was ${fmtDays(medLag)}. ${sameDay} (${sameDayShare}%) were finished the same day, and ${over3} waited 3 days or more.`,
        researchSays:
          'A task you have not done yet can keep tugging at your mind. Giving it a clear plan, or letting it go, helps it stop taking up space.',
        tryThis: 'Each morning this week, give one waiting task a time today, or delete it.',
        confidence: conf.confidence,
        confidenceReason: conf.reason,
        sampleSize: lagRows.length,
      });
    }
  }

  const hasBurstFinding = findings.some((finding) => finding.id === 'run-streak');
  if (rangeDays >= 14 && activeDays >= 4 && longestGap >= 4 && !hasBurstFinding) {
    const conf = confidenceFor(activeDays, 15, 8, 'active days', rangeDays);
    addFinding({
      id: 'burst-gaps',
      category: 'consistency',
      categoryLabel: CATEGORY_LABELS.consistency,
      headline: `You use Dokkit in bursts, with gaps of up to ${longestGap} days`,
      dataShows: `You had entries on ${activeDays} of the ${daysInRange.length} days. Your longest run was ${maxActiveStreak} days, and the longest gap was ${longestGap} days.`,
      researchSays:
        'You are more likely to keep something going when you tie it to a set day and time rather than just a wish to keep at it.',
      tryThis: 'Choose one fixed day each week for a short planning check.',
      confidence: conf.confidence,
      confidenceReason: conf.reason,
      sampleSize: activeDays,
    });
  }

  /* — Omitted categories: too little data yet — */

  if (!categoryCovered.capture && captureEvents.length < 4) {
    omitted.push({ category: 'capture', label: CATEGORY_LABELS.capture });
  }
  if (plannedRows.length < 3) {
    omitted.push({ category: 'planning', label: CATEGORY_LABELS.planning });
  }
  if (estimateSamples.length < 3 && scheduledOffsets.length < 4) {
    omitted.push({ category: 'estimating', label: CATEGORY_LABELS.estimating });
  }
  if (openRows.length < 3 && !(allTasks.length >= 4 && backlogSeries.length >= 4)) {
    omitted.push({ category: 'backlog', label: CATEGORY_LABELS.backlog });
  }
  if (meetingDayCount < 3 && !(activeDays >= 4 && avgDistinctPerActiveDay >= 4)) {
    omitted.push({ category: 'fragmentation', label: CATEGORY_LABELS.fragmentation });
  }
  if (taskEvents.length < 8 && !(fullWeeks.length >= 3 && (meetingRows.length > 0 || doneRows.length > 0))) {
    omitted.push({ category: 'load', label: CATEGORY_LABELS.load });
  }
  if (lagRows.length < 4 && activeDays < 4) {
    omitted.push({ category: 'consistency', label: CATEGORY_LABELS.consistency });
  }

  /* — Order: uncomfortable, high-signal findings first — */

  const PRIORITY = [
    'load-spill',
    'load-spike',
    'plan-slip',
    'backlog-stale',
    'estimate-over',
    'fragment-meetings',
    'lag-capture',
    'rhythm',
    'estimate-window',
    'backlog-growth',
    'switch-tasks',
    'run-streak',
    'burst-gaps',
    'plan-hold',
  ];
  const ranked = findings.slice().sort((a, b) => {
    const pa = PRIORITY.indexOf(a.id);
    const pb = PRIORITY.indexOf(b.id);
    return (pa === -1 ? 99 : pa) - (pb === -1 ? 99 : pb);
  });
  const shown = ranked.slice(0, 10);

  return {
    rangeDays,
    rangeStart,
    rangeEnd,
    rangeLabel,
    coverage: {
      doneTasks: doneRows.length,
      createdTasks: captureEvents.length,
      openTasks: openRows.length,
      meetings: meetingRows.length,
      activeDays,
      zeroDays: zeroDayList.length,
      daysInRange: daysInRange.length,
    },
    findings: shown,
    omitted,
    methods: HABIT_METHODS,
  };
}
