/**
 * Calendar as a time lens.
 *
 * One day of commitments from two authorities — Dokkit meetings and synced
 * provider events. The list and the numbers come from the same policy Today
 * uses: `buildTaggedDayCommitments` owns which blocks exist, and
 * `blockedMinutesInWindow` owns how much work time they consume. Nothing is
 * counted twice and nothing is counted by a second rule.
 */

import {
  blockedMinutesInWindow,
  buildTaggedDayCommitments,
  overlapMinutes,
  type DayCommitment,
} from '@/lib/calendar/planning';
import type { CalendarLayer } from '@/lib/calendar/layers';
import type { NextTaskEvidence } from '@/lib/nextTaskRules';
import { getTaskReadiness } from '@/lib/taskReadiness';

export type CalendarLensEvent = {
  id: string;
  title: string;
  start_at: string;
  end_at: string;
  all_day: boolean;
  location: string | null;
  description?: string | null;
  status?: string | null;
  trip_id?: string | null;
  source_url?: string | null;
};

export type CalendarLensMeeting = {
  id: string;
  text: string;
  start_time: string | null;
  duration_mins: number;
  source?: string | null;
  location_text?: string | null;
  notes?: string | null;
  status?: string | null;
  trip_id?: string | null;
  kind?: string | null;
  job_id?: string | null;
  people?: string[];
  /** Version stamp the revision endpoint checks before it saves. */
  updated_at?: string | null;
};

/** An open task, placed on the day it first surfaces. A task is a marker. */
export type CalendarLensTask = {
  id: string;
  text: string;
  surface_date: string | null;
  due_date?: string | null;
  intended_time: string | null;
  estimate_mins?: number | null;
  status?: string | null;
  time_role?: string | null;
  trigger_condition?: string | null;
  depends_on_task_id?: string | null;
  depends_on_ready?: boolean | null;
  job_id?: string | null;
  location_text?: string | null;
  order_index?: number | null;
  logged_mins?: number | null;
  due_today?: boolean | null;
  requires_visit?: boolean | null;
  drive_mins_to_next?: number | null;
};

/** A job is a dated container. It reads as a band, not a block of hours. */
export type CalendarLensJob = {
  id: string;
  name: string;
  client?: string | null;
  location_text?: string | null;
  scheduled_date?: string | null;
};

export type CalendarLensItem = {
  key: string;
  recordId: string;
  origin: 'calendar' | 'dokkit';
  layer: CalendarLayer;
  /** A block holds time. A marker is a task. A band is a dated job. */
  kind: 'block' | 'marker' | 'band';
  title: string;
  startAt: Date;
  endAt: Date;
  allDay: boolean;
  readOnly: boolean;
  href: string | null;
  location: string | null;
  /** Linked Trip id when the owner added this event to a trip. */
  tripId?: string | null;
  /** Stored provider link for an external event. */
  externalUrl?: string | null;
  /** People on a Dokkit meeting. */
  people?: string[];
  /** Linked Job id when one is set. */
  jobId?: string | null;
  /** Dokkit meeting kind, e.g. meeting, call, event. */
  meetingKind?: string | null;
  status: 'confirmed' | 'tentative';
  /** Provider description or meeting notes, when there is one. */
  description: string | null;
  /** Minutes of this block inside the work window. Zero means not counted. */
  minutes: number;
  /** The whole block length, including time outside the work window. */
  durationMins: number;
  /** A task's expected effort. It does not reserve calendar time. */
  estimateMins: number | null;
  /** Shared next-work evidence for task markers. No invented clock time. */
  nextWork?: {
    rank: number;
    isNext: boolean;
    why: string[];
    windowLabel: string;
  } | null;
};

export type CalendarDayLens = {
  date: string;
  items: CalendarLensItem[];
  outsideItems: CalendarLensItem[];
  blockedMins: number;
  availableMins: number;
  windowMins: number;
  providerCount: number;
  meetingCount: number;
  /** Legacy Outlook meeting rows skipped because the provider owns the event. */
  excludedMirrorCount: number;
};

export type CalendarDayLoad = {
  date: string;
  blockedMins: number;
  itemCount: number;
};

const DAY_MINUTES = 24 * 60;

function dayBounds(date: string): { start: Date; end: Date } {
  const [year, month, day] = date.split('-').map(Number);
  return {
    start: new Date(year, month - 1, day),
    end: new Date(year, month - 1, day + 1),
  };
}

function atMinutes(dayStart: Date, minutes: number): Date {
  const clamped = Math.min(DAY_MINUTES, Math.max(0, Math.round(minutes)));
  // Wall clock, not elapsed milliseconds: on a DST change 08:00 stays 08:00.
  return new Date(
    dayStart.getFullYear(),
    dayStart.getMonth(),
    dayStart.getDate(),
    0,
    clamped
  );
}

function toLensItem(
  commitment: DayCommitment,
  windowStart: Date,
  windowEnd: Date,
  date: string,
  dayStart: Date,
  dayEnd: Date
): CalendarLensItem {
  // The block may run over midnight or across days. This copy belongs to one
  // day, so its length is the part that falls on this day.
  const clippedStart = Math.max(commitment.start.getTime(), dayStart.getTime());
  const clippedEnd = Math.min(commitment.end.getTime(), dayEnd.getTime());
  const dayMins = commitment.allDay
    ? Math.max(0, Math.round((dayEnd.getTime() - dayStart.getTime()) / 60000))
    : Math.max(0, Math.round((clippedEnd - clippedStart) / 60000));
  return {
    // A multi-day block appears on more than one day. The day is part of the
    // key, so opening the Wednesday copy describes Wednesday, not Monday.
    key: `${date}:${commitment.key}`,
    recordId: commitment.recordId,
    origin: commitment.origin,
    layer: commitment.origin === 'calendar' ? 'external' : 'meetings',
    kind: 'block',
    title: commitment.title,
    startAt: commitment.start,
    endAt: commitment.end,
    allDay: commitment.allDay,
    readOnly: commitment.readOnly,
    href: commitment.href,
    location: commitment.location,
    tripId: commitment.tripId ?? null,
    externalUrl: commitment.externalUrl ?? null,
    people: commitment.people ?? [],
    jobId: commitment.jobId ?? null,
    meetingKind: commitment.meetingKind ?? null,
    status: commitment.status,
    description: commitment.description,
    minutes: overlapMinutes(commitment.start, commitment.end, windowStart, windowEnd),
    durationMins: dayMins,
    estimateMins: null,
  };
}

/** Clock text from a task's intended time. Null means the task has no time. */
function clockMinutes(value: string | null | undefined): number | null {
  if (!value) return null;
  const match = /^(\d{1,2}):(\d{2})/.exec(value.trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const mins = Number(match[2]);
  if (hours > 23 || mins > 59) return null;
  return hours * 60 + mins;
}

/**
 * A task belongs to the day it first surfaces. Its intended time places the
 * marker. With no time it joins the all-day row, because a guessed time would
 * invent a commitment the person never made.
 */
function taskItem(
  task: CalendarLensTask,
  dayStart: Date,
  date: string,
  ranking?: {
    rankById?: Record<string, number>;
    nextTaskId?: string | null;
    taskEvidenceById?: Record<string, NextTaskEvidence>;
  }
): CalendarLensItem | null {
  if (task.status === 'done') return null;
  // A conditional act or an unmet dependency cannot be placed as work yet.
  if (!getTaskReadiness(task).ready) return null;
  if ((task.surface_date ?? task.due_date ?? null) !== date) return null;

  const minutes = clockMinutes(task.intended_time);
  const startAt = minutes === null ? dayStart : atMinutes(dayStart, minutes);
  return {
    key: `${date}:task-${task.id}`,
    recordId: task.id,
    origin: 'dokkit',
    layer: 'tasks',
    kind: 'marker',
    title: task.text?.trim() || 'Task',
    startAt,
    endAt: startAt,
    allDay: minutes === null,
    readOnly: false,
    href: '/today',
    location: task.location_text ?? null,
    jobId: task.job_id ?? null,
    status: 'confirmed',
    description: null,
    minutes: 0,
    durationMins: 0,
    estimateMins: Math.max(0, task.estimate_mins ?? 0) || null,
    nextWork: ranking?.rankById?.[task.id] != null
      ? {
          rank: ranking.rankById[task.id],
          isNext: ranking.nextTaskId === task.id,
          why: ranking.taskEvidenceById?.[task.id]?.why ?? [],
          windowLabel: ranking.taskEvidenceById?.[task.id]?.windowLabel ?? '',
        }
      : null,
  };
}

/** A job is a date band. It adds a commitment, never a number of hours. */
function jobItem(job: CalendarLensJob, dayStart: Date, date: string): CalendarLensItem | null {
  if (job.scheduled_date !== date) return null;
  return {
    key: `${date}:job-${job.id}`,
    recordId: job.id,
    origin: 'dokkit',
    layer: 'jobs',
    kind: 'band',
    title: job.name?.trim() || 'Job',
    startAt: dayStart,
    endAt: dayStart,
    allDay: true,
    readOnly: false,
    href: `/jobs/${job.id}`,
    location: job.location_text ?? null,
    status: 'confirmed',
    description: job.client?.trim() ? `Client · ${job.client.trim()}` : null,
    minutes: 0,
    durationMins: 0,
    estimateMins: null,
  };
}

const byStart = (a: CalendarLensItem, b: CalendarLensItem) => {
  const startDiff = a.startAt.getTime() - b.startAt.getTime();
  if (startDiff !== 0) return startDiff;
  if (a.kind === 'marker' && b.kind === 'marker') {
    const rankA = a.nextWork?.rank ?? Number.MAX_SAFE_INTEGER;
    const rankB = b.nextWork?.rank ?? Number.MAX_SAFE_INTEGER;
    if (rankA !== rankB) return rankA - rankB;
  }
  return a.title.localeCompare(b.title);
};

export function buildDayLens(input: {
  date: string;
  events?: CalendarLensEvent[];
  meetings?: CalendarLensMeeting[];
  tasks?: CalendarLensTask[];
  jobs?: CalendarLensJob[];
  workStartMins: number;
  workEndMins: number;
  /** Shared next-work projection for task markers on this day. */
  taskRankById?: Record<string, number>;
  nextTaskId?: string | null;
  taskEvidenceById?: Record<string, NextTaskEvidence>;
}): CalendarDayLens {
  const { start: dayStart, end: dayEnd } = dayBounds(input.date);
  const windowStart = atMinutes(dayStart, input.workStartMins);
  const windowEnd = atMinutes(dayStart, input.workEndMins);
  const windowMins = Math.max(0, Math.round(input.workEndMins - input.workStartMins));

  // The day is the read; the work window is the capacity. A commitment outside
  // the window still belongs to the day, so it is listed but not counted.
  const set = buildTaggedDayCommitments({
    calendarEvents: input.events,
    meetings: input.meetings,
    dayStart,
    windowStart: dayStart,
    windowEnd: dayEnd,
  });

  const items: CalendarLensItem[] = [];
  const outsideItems: CalendarLensItem[] = [];
  for (const commitment of set.commitments) {
    const item = toLensItem(commitment, windowStart, windowEnd, input.date, dayStart, dayEnd);
    (item.minutes > 0 ? items : outsideItems).push(item);
  }
  // Markers and bands are commitments without counted hours. They belong in
  // the day read even when their time sits outside the work window.
  for (const task of input.tasks ?? []) {
    const item = taskItem(task, dayStart, input.date, {
      rankById: input.taskRankById,
      nextTaskId: input.nextTaskId,
      taskEvidenceById: input.taskEvidenceById,
    });
    if (item) items.push(item);
  }
  for (const job of input.jobs ?? []) {
    const item = jobItem(job, dayStart, input.date);
    if (item) items.push(item);
  }
  items.sort(byStart);
  outsideItems.sort(byStart);

  const blockedMins = blockedMinutesInWindow(set.commitments, windowStart, windowEnd);

  return {
    date: input.date,
    items,
    outsideItems,
    blockedMins,
    availableMins: Math.max(0, windowMins - blockedMins),
    windowMins,
    providerCount: items.filter((item) => item.layer === 'external').length,
    meetingCount: items.filter((item) => item.layer === 'meetings').length,
    excludedMirrorCount: set.excludedMirrorCount,
  };
}

/** The week rail reads the same policy, so its numbers match the day below it. */
export function buildWeekLoads(input: {
  dates: string[];
  events?: CalendarLensEvent[];
  meetings?: CalendarLensMeeting[];
  tasks?: CalendarLensTask[];
  jobs?: CalendarLensJob[];
  workStartMins: number;
  workEndMins: number;
}): CalendarDayLoad[] {
  return input.dates.map((date) => {
    const lens = buildDayLens({ ...input, date });
    return { date, blockedMins: lens.blockedMins, itemCount: lens.items.length };
  });
}
