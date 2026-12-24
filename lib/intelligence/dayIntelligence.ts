/**
 * Shared what-next and reschedule suggestions.
 *
 * One deterministic path for Today, the Claude/MCP day read and the read-only
 * MCP tools. It builds on the shared next-task ranking and the shared NZ date
 * parser. It never invents a date or a clock, never blocks capture and never
 * writes. The owner makes every change.
 */

import type { Task } from '@/lib/taskTypes';
import { getTaskReadiness, isDoneTaskStatus, taskReadinessMap } from '@/lib/taskReadiness';
import {
  buildNextWorkProjection,
  isFixedTaskOutsideWorkWindow,
  type NextTaskRulePreference,
} from '@/lib/nextTaskRules';
import { findNzDateTimes, nzDateTimeHelpers } from '@/lib/capture/nzDateTime';
import { localDateStr } from '@/lib/timeFormat';

export type BusyInterval = {
  start: Date;
  end: Date;
  title?: string | null;
  kind?: 'meeting' | 'calendar' | 'travel' | 'job' | 'block';
  allDay?: boolean;
};

export type WhatNextTask = Pick<Task, 'id' | 'text' | 'status' | 'surface_date' | 'intended_time' | 'order_index'> & {
  due_date?: string | null;
  due_today?: boolean;
  time_role?: Task['time_role'];
  trigger_condition?: string | null;
  depends_on_task_id?: string | null;
  depends_on_ready?: boolean | null;
  estimate_mins?: number | null;
  logged_mins?: number | null;
  requires_visit?: boolean | null;
  location_text?: string | null;
  drive_mins_to_next?: number | null;
  job_id?: string | null;
};

export type NextTaskSkip = {
  taskId: string;
  title: string;
  /** One short plain reason this task is not next. */
  reason: string;
};

export type WhatNextSuggestion = {
  hasSuggestion: boolean;
  taskId: string | null;
  title: string | null;
  /** One short plain line for the screen. */
  message: string;
  /** Short reason for the pick. No guilt and no invented effort. */
  whyLine: string;
  windowLabel: string | null;
  tier: string | null;
  jobName: string | null;
  confident: boolean;
  /** True when the suggestion is shown but the fit is unknown. */
  uncertain: boolean;
  /** Short reason for each open task that was skipped. */
  skipReasons: NextTaskSkip[];
};

export type BuildWhatNextInput = {
  tasks: WhatNextTask[];
  commitments?: Array<{ start: Date; end: Date; title?: string | null }>;
  rules?: NextTaskRulePreference[];
  now: Date;
  workStartMins?: number | null;
  workEndMins?: number | null;
  workDays?: number[];
  jobNameById?: Record<string, string | null | undefined>;
  /** Extra effort already blocked by travel, when the caller knows it. */
  travelBlockedMins?: number | null;
  /** Tasks blocked by an open waiting-on record (for example an outstanding quote input). */
  blockedTaskIds?: string[];
  /** Optional short reason per blocked task id, such as "Waiting on James". */
  blockedReasons?: Record<string, string>;
};

const DEFAULT_WORK_START = 8 * 60;
const DEFAULT_WORK_END = 16 * 60;

function clockMins(value: string | null | undefined): number | null {
  if (!value) return null;
  const match = /^(\d{1,2}):(\d{2})/.exec(value.trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const mins = Number(match[2]);
  if (hours > 23 || mins > 59) return null;
  return hours * 60 + mins;
}

function localMinutes(date: Date): number {
  return date.getHours() * 60 + date.getMinutes();
}

/** Plain short date: "Tue 20 Dec". Built from the ISO date only. */
export function shortDateLabel(iso: string): string {
  const [year, month, day] = iso.split('-').map(Number);
  if (!year || !month || !day) return iso;
  const text = new Intl.DateTimeFormat('en-GB', {
    weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC',
  }).format(new Date(Date.UTC(year, month - 1, day)));
  return text.replace(',', '');
}

function clockLabel(minutes: number): string {
  const safe = Math.max(0, Math.min(1439, Math.round(minutes)));
  return `${String(Math.floor(safe / 60)).padStart(2, '0')}:${String(safe % 60).padStart(2, '0')}`;
}

function dateAtMinutes(dayIso: string, minutes: number, base: Date): Date {
  const [year, month, day] = dayIso.split('-').map(Number);
  // Keep the same local wall clock as the supplied `now`, so local getters
  // agree with the caller's workspace-local view of the day.
  return new Date(year, month - 1, day, Math.floor(minutes / 60), minutes % 60, 0, 0);
}

function asTask(task: WhatNextTask, index: number): Task {
  return {
    id: task.id,
    text: task.text,
    status: task.status,
    source: 'planned',
    estimate_mins: Number(task.estimate_mins ?? 0),
    logged_mins: Number(task.logged_mins ?? 0),
    started_at: null,
    due_today: Boolean(task.due_today),
    order_index: Number.isInteger(task.order_index) ? task.order_index : index,
    created_at: new Date(0).toISOString(),
    due_date: task.due_date ?? null,
    surface_date: task.surface_date ?? null,
    intended_time: task.intended_time ?? null,
    location_text: task.location_text ?? null,
    lat: null,
    lng: null,
    requires_visit: task.requires_visit ?? null,
    drive_mins_to_next: Number(task.drive_mins_to_next ?? 0),
    route_polyline: null,
    info: '',
    job_id: task.job_id ?? null,
    original_input: null,
    time_role: task.time_role ?? null,
    trigger_condition: task.trigger_condition ?? null,
    depends_on_task_id: task.depends_on_task_id ?? null,
    depends_on_ready: task.depends_on_ready ?? undefined,
  };
}

function cleanReason(reason: string, dueDate: string | null): string {
  if (reason === 'Overdue') {
    return dueDate ? `Was due ${shortDateLabel(dueDate)}` : 'Was due earlier';
  }
  if (reason === 'Due today') return 'Due today';
  if (reason === 'Running now') return 'In progress';
  if (reason === 'Carried work') return 'From earlier';
  if (reason.startsWith('Stored estimate')) return 'Stored estimate';
  if (reason.startsWith('Fixed ')) return reason;
  if (reason.startsWith('Fits ') || reason === 'No free window today') return reason;
  return reason;
}

function whyLineFor(params: {
  why: string[];
  dueDate: string | null;
  jobName: string | null;
  surfaceDate: string | null;
  carried: boolean;
}): string {
  const { why, dueDate, jobName, surfaceDate, carried } = params;
  const lead: string[] = [];
  if (!surfaceDate && !dueDate) lead.push('No date set');
  else if (why.includes('Running now')) lead.push('In progress');
  else if (why.some((item) => item.startsWith('Fixed '))) {
    const fixed = why.find((item) => item.startsWith('Fixed '));
    if (fixed) lead.push(fixed);
  } else if (why.some((item) => item.startsWith('Fits ')) || why.includes('No free window today')) {
    const fit = why.find((item) => item.startsWith('Fits ') || item === 'No free window today');
    if (fit) lead.push(fit);
  } else if (why.includes('Overdue')) {
    lead.push(cleanReason('Overdue', dueDate));
  } else if (why.includes('Due today')) {
    lead.push('Due today');
  } else if (carried) {
    lead.push('From earlier');
  }
  if (jobName) lead.push(`Job: ${jobName}`);
  if (lead.length === 0) {
    if (surfaceDate && dueDate && surfaceDate !== dueDate) lead.push(`Due ${shortDateLabel(dueDate)}`);
    else if (surfaceDate) lead.push(`Set for ${shortDateLabel(surfaceDate)}`);
    else lead.push('Open task');
  }
  const plain = lead.slice(0, 2).join(' · ').replace(
    /\b(\d{1,2})(?::(\d{2}))?([ap])\b/g,
    (_match, hourText: string, minuteText: string | undefined, meridiem: string) => {
      const hour = (Number(hourText) % 12) + (meridiem === 'p' ? 12 : 0);
      return `${String(hour).padStart(2, '0')}:${minuteText ?? '00'}`;
    },
  );
  return plain;
}

/**
 * Pick the next item from real day state. Returns a plain line either way.
 * No model call and no write.
 */
export function buildWhatNext(input: BuildWhatNextInput): WhatNextSuggestion {
  const now = input.now;
  const today = localDateStr(now);
  const workStart = input.workStartMins ?? DEFAULT_WORK_START;
  const workEnd = input.workEndMins ?? DEFAULT_WORK_END;
  const workDays = input.workDays ?? [1, 2, 3, 4, 5];
  const nowMins = localMinutes(now);
  const skipById = new Map<string, NextTaskSkip>();
  const setSkip = (task: WhatNextTask, reason: string) => {
    if (skipById.has(task.id)) return;
    skipById.set(task.id, {
      taskId: task.id,
      title: task.text?.trim() || 'Task',
      reason,
    });
  };
  const skipReasons = () => Array.from(skipById.values());
  const empty = (message: string, whyLine = ''): WhatNextSuggestion => ({
    hasSuggestion: false,
    taskId: null,
    title: null,
    message,
    whyLine,
    windowLabel: null,
    tier: null,
    jobName: null,
    confident: true,
    uncertain: false,
    skipReasons: skipReasons(),
  });

  const readinessById = taskReadinessMap(input.tasks);
  const waitBlockedReasons = input.blockedReasons ?? {};
  const blockedIds = new Set([
    ...(input.blockedTaskIds ?? []),
    ...Object.keys(waitBlockedReasons),
  ]);

  // Record one short reason for every open task that is not next work.
  for (const task of input.tasks) {
    if (isDoneTaskStatus(task.status)) continue;
    const readiness = getTaskReadiness(task, { tasksById: readinessById });
    if (!readiness.ready) {
      const waitedOn = readiness.blockedBy.filter(Boolean).join(', ');
      setSkip(task, waitedOn ? `Waiting for ${waitedOn}` : 'Waiting');
      continue;
    }
    if (blockedIds.has(task.id)) {
      setSkip(task, waitBlockedReasons[task.id] || 'Waiting on someone or something');
      continue;
    }
    if (isFixedTaskOutsideWorkWindow(task, now, workStart, workEnd)) {
      setSkip(task, 'Outside working hours');
      continue;
    }
    const surface = task.surface_date ? task.surface_date.slice(0, 10) : null;
    const due = task.due_date ? task.due_date.slice(0, 10) : null;
    if (surface && surface > today) {
      setSkip(task, 'Scheduled for later');
      continue;
    }
    if (!surface && due && due > today) {
      setSkip(task, 'Due later');
      continue;
    }
    if (task.time_role === 'deadline' && due && due < today && task.status !== 'active') {
      setSkip(task, 'Deadline has passed');
      continue;
    }
  }

  const open = input.tasks.filter((task) =>
    getTaskReadiness(task, { tasksById: readinessById }).ready &&
    !blockedIds.has(task.id) &&
    !isFixedTaskOutsideWorkWindow(task, now, workStart, workEnd)
  );
  const active = open.find((task) => task.status === 'active');
  if (open.length === 0) return empty('Nothing open right now.');

  const todayCandidates = open.filter((task) => {
    const surface = task.surface_date ? task.surface_date.slice(0, 10) : null;
    const due = task.due_date ? task.due_date.slice(0, 10) : null;
    if (surface && surface > today) return false;
    if (!surface && due && due > today) return false;
    if (task.time_role === 'deadline' && due && due < today) return task.status === 'active';
    return true;
  });
  if (todayCandidates.length === 0) return empty('Nothing is due today.');

  const onWorkDay = workDays.includes(now.getDay());
  const outsideHours = nowMins >= workEnd || nowMins < workStart - 60 || !onWorkDay;
  if (outsideHours && !active) {
    for (const task of todayCandidates) {
      setSkip(task, onWorkDay ? 'Outside working hours' : 'Not a work day');
    }
    // Open work still exists today. Never say "nothing else planned" while a
    // task for today is still open elsewhere on the day read.
    if (!onWorkDay) return empty('Today is not a work day.');
    if (nowMins >= workEnd) return empty('Work time is over for today.');
    return empty('Work time has not started yet.');
  }

  const projection = buildNextWorkProjection({
    tasks: todayCandidates.map(asTask),
    commitments: (input.commitments ?? []).map((item) => ({
      start: item.start,
      end: item.end,
      title: item.title ?? null,
    })),
    rules: input.rules ?? [],
    now,
    workStartMins: workStart,
    workEndMins: workEnd,
    blockedTaskIds: Array.from(blockedIds),
  });

  const nextId = projection.nextTaskId;
  if (!nextId) {
    for (const task of todayCandidates) setSkip(task, 'No free window today');
    return empty('Nothing is due today.');
  }
  const nextTask = todayCandidates.find((task) => task.id === nextId);
  const evidence = projection.evidenceById[nextId];
  if (!nextTask || !evidence) return empty('Nothing is due today.');
  const nextTitle = nextTask.text?.trim() || 'Task';
  for (const task of todayCandidates) {
    if (task.id === nextId) continue;
    const candidateEvidence = projection.evidenceById[task.id];
    setSkip(
      task,
      !candidateEvidence
        ? 'Not in today’s order'
        : candidateEvidence.tier === 'later'
          ? 'No free window today'
          : `After "${nextTitle}"`
    );
  }

  const dueDate = nextTask.due_date ? nextTask.due_date.slice(0, 10) : null;
  const surfaceDate = nextTask.surface_date ? nextTask.surface_date.slice(0, 10) : null;
  const carried = Boolean(surfaceDate && surfaceDate < today);
  const jobName = nextTask.job_id ? (input.jobNameById?.[nextTask.job_id] ?? null) : null;
  const whyLine = whyLineFor({
    why: evidence.why,
    dueDate,
    jobName,
    surfaceDate,
    carried,
  });

  // A task that only does not fit today should stay quiet. Due, fixed,
  // active and in-progress items still surface, with the real limit shown.
  if (evidence.tier === 'later' && !evidence.why.includes('Due today') && !evidence.why.includes('Overdue')) {
    return empty('No free time left today.');
  }

  const title = nextTitle;
  const remainingFreeMins = (() => {
    const endMs = dateAtMinutes(today, workEnd, now).getTime();
    if (endMs <= now.getTime()) return 0;
    const busy = (input.commitments ?? [])
      .map((item) => ({
        start: Math.max(item.start.getTime(), now.getTime()),
        end: Math.min(item.end.getTime(), endMs),
      }))
      .filter((item) => item.end > item.start)
      .sort((a, b) => a.start - b.start);
    let cursor = now.getTime();
    let free = 0;
    for (const block of busy) {
      if (block.start > cursor) free += block.start - cursor;
      cursor = Math.max(cursor, block.end);
    }
    if (endMs > cursor) free += endMs - cursor;
    return Math.round(free / 60000);
  })();
  const noFreeTime = remainingFreeMins <= 0;
  const uncertain =
    evidence.unknownEstimate ||
    evidence.unknownTravel ||
    evidence.tier === 'fit_unknown' ||
    noFreeTime;

  if (evidence.tier === 'later' || evidence.windowLabel === 'No free window' || noFreeTime) {
    return {
      hasSuggestion: true,
      taskId: nextTask.id,
      title,
      message: `Next: ${title} — ${whyLine}. No free window today.`,
      whyLine,
      windowLabel: evidence.windowLabel,
      tier: evidence.tier,
      jobName,
      confident: false,
      uncertain: true,
      skipReasons: skipReasons(),
    };
  }
  if (uncertain) {
    const detail = evidence.unknownTravel
      ? 'Travel time is unknown.'
      : evidence.unknownEstimate
        ? 'No estimate, so I cannot check the fit.'
        : 'The fit is not certain.';
    return {
      hasSuggestion: true,
      taskId: nextTask.id,
      title,
      message: `Possible next: ${title} — ${whyLine}. ${detail}`,
      whyLine,
      windowLabel: evidence.windowLabel,
      tier: evidence.tier,
      jobName,
      confident: false,
      uncertain: true,
      skipReasons: skipReasons(),
    };
  }

  return {
    hasSuggestion: true,
    taskId: nextTask.id,
    title,
    message: `Next: ${title} — ${whyLine}.`,
    whyLine,
    windowLabel: evidence.windowLabel,
    tier: evidence.tier,
    jobName,
    confident: true,
    uncertain: false,
    skipReasons: skipReasons(),
  };
}

// ── Reschedule suggestion ──────────────────────────────────────────────────

export type RescheduleTargetKind = 'date' | 'next_week' | 'after_job' | 'before_deadline' | 'vague' | 'none';

export type RescheduleWindow = {
  /** Inclusive local start minute. */
  startMins: number;
  /** Inclusive local end minute. */
  endMins: number;
  label: 'morning' | 'midday' | 'afternoon' | 'evening' | 'exact';
};

export type RescheduleTarget = {
  kind: RescheduleTargetKind;
  raw: string | null;
  /** Resolved target date from the shared parser. Null when vague or unknown. */
  date: string | null;
  /** True when the phrase is a deadline that the new slot must sit before. */
  before: boolean;
  confidence: 'high' | 'medium' | 'low';
  /** Requested part of day or exact clock, when the phrase names one. */
  preferredWindow: RescheduleWindow | null;
  /** Exact requested HH:mm clock, when the phrase names one. */
  preferredTime: string | null;
};

const WINDOW_BOUNDS: Record<Exclude<RescheduleWindow['label'], 'exact'>, { startMins: number; endMins: number }> = {
  morning: { startMins: 6 * 60, endMins: 12 * 60 },
  midday: { startMins: 12 * 60, endMins: 14 * 60 },
  afternoon: { startMins: 12 * 60, endMins: 17 * 60 },
  evening: { startMins: 17 * 60, endMins: 21 * 60 },
};

function parsePreferredWindow(text: string): { preferredWindow: RescheduleWindow | null; preferredTime: string | null } {
  const clock12 = /\b(?:at\s+)?(\d{1,2})(?::([0-5]\d))?\s*(am|pm)\b/i.exec(text);
  if (clock12) {
    let hours = Number(clock12[1]);
    const mins = clock12[2] ? Number(clock12[2]) : 0;
    const meridiem = clock12[3].toLowerCase();
    if (hours >= 1 && hours <= 12) {
      if (meridiem === 'am') hours = hours === 12 ? 0 : hours;
      else hours = hours === 12 ? 12 : hours + 12;
      const time = `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
      return {
        preferredWindow: { startMins: hours * 60 + mins, endMins: hours * 60 + mins, label: 'exact' },
        preferredTime: time,
      };
    }
  }
  const clock24 = /\b(?:at\s+)?([01]?\d|2[0-3]):([0-5]\d)\b/.exec(text);
  if (clock24) {
    const hours = Number(clock24[1]);
    const mins = Number(clock24[2]);
    const time = `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
    return {
      preferredWindow: { startMins: hours * 60 + mins, endMins: hours * 60 + mins, label: 'exact' },
      preferredTime: time,
    };
  }
  const part = /\b(morning|midday|noon|afternoon|arvo|evening|night)\b/i.exec(text)?.[1]?.toLowerCase();
  if (!part) return { preferredWindow: null, preferredTime: null };
  const label: Exclude<RescheduleWindow['label'], 'exact'> =
    part === 'morning' ? 'morning'
      : part === 'midday' || part === 'noon' ? 'midday'
        : part === 'afternoon' || part === 'arvo' ? 'afternoon'
          : 'evening';
  return { preferredWindow: { ...WINDOW_BOUNDS[label], label }, preferredTime: null };
}

const MOVE_CUE = /\b(?:move|push|shift|put|reschedule|bring|carry|take)\b/i;

/**
 * Read a reschedule phrase with the shared NZ date parser.
 * "push to tomorrow", "move to next week", "after this job", "before the 20th".
 */
export function parseRescheduleTarget(text: string, todayIso: string): RescheduleTarget {
  const trimmed = text.trim();
  const preferred = parsePreferredWindow(trimmed);
  if (!trimmed) return { kind: 'none', raw: null, date: null, before: false, confidence: 'low', ...preferred };

  const afterJob = /\bafter\s+(?:this\s+|the\s+)?(?:job|visit|site)\b/i.exec(trimmed);
  if (afterJob) {
    return { kind: 'after_job', raw: afterJob[0], date: null, before: false, confidence: 'medium', ...preferred };
  }

  const mentions = findNzDateTimes(trimmed, todayIso);
  const mention = mentions.find((item) => item.kind === 'vague') ??
    mentions.find((item) => item.date || item.kind === 'deadline' || item.kind === 'relative_week') ??
    mentions[0];
  if (!mention) {
    if (!MOVE_CUE.test(trimmed)) {
      return { kind: 'none', raw: null, date: null, before: false, confidence: 'low', ...preferred };
    }
    return { kind: 'vague', raw: trimmed, date: null, before: false, confidence: 'low', ...preferred };
  }
  if (mention.kind === 'vague' || !mention.date) {
    return {
      kind: 'vague', raw: mention.raw, date: null, before: false, confidence: 'low', ...preferred,
    };
  }
  const before = mention.relation === 'before' || mention.relation === 'by' ||
    (mention.kind === 'deadline' && /\bbefore\b/i.test(mention.raw));
  if (before) {
    return { kind: 'before_deadline', raw: mention.raw, date: mention.date, before: true, confidence: mention.confidence, ...preferred };
  }
  if (mention.kind === 'relative_week' || /\bnext\s+week\b/i.test(mention.raw)) {
    return { kind: 'next_week', raw: mention.raw, date: mention.date, before: false, confidence: mention.confidence, ...preferred };
  }
  return { kind: 'date', raw: mention.raw, date: mention.date, before: false, confidence: mention.confidence, ...preferred };
}

export type RescheduleTask = Pick<Task, 'id' | 'text'> & {
  surface_date?: string | null;
  due_date?: string | null;
  intended_time?: string | null;
  time_role?: Task['time_role'];
  estimate_mins?: number | null;
  logged_mins?: number | null;
  requires_visit?: boolean | null;
  location_text?: string | null;
  drive_mins_to_next?: number | null;
  job_id?: string | null;
};

export type RescheduleJob = {
  id?: string | null;
  name?: string | null;
  /** Known end of the job's block. Null when Dokkit has no end time. */
  endsAt?: Date | null;
  /** Day-only job date. Used only to pick the next working day, not a clock. */
  date?: string | null;
};

export type SuggestRescheduleInput = {
  task: RescheduleTask;
  phrase: string;
  now: Date;
  commitments?: BusyInterval[];
  workStartMins?: number | null;
  workEndMins?: number | null;
  workDays?: number[];
  job?: RescheduleJob | null;
};

export type RescheduleSuggestion = {
  ok: boolean;
  understood: boolean;
  taskId: string;
  targetKind: RescheduleTargetKind;
  targetPhrase: string | null;
  proposedDate: string | null;
  proposedTime: string | null;
  clash: boolean;
  clashWith: string[];
  message: string;
  /** Plain warning when the proposed date is after the task's deadline. */
  warning?: string | null;
  confident: boolean;
  /** Always true: this is a suggestion only. */
  ownerConfirms: true;
};

const MAX_SEARCH_DAYS = 14;

type FreeSlot = { date: string; startMins: number; endMins: number };

function dayBoundsFor(dayIso: string, base: Date): { start: Date; end: Date } {
  return {
    start: dateAtMinutes(dayIso, 0, base),
    end: dateAtMinutes(dayIso, 24 * 60, base),
  };
}

function mergedBusy(intervals: BusyInterval[], dayIso: string, base: Date): Array<{ start: number; end: number; title: string | null }> {
  const bounds = dayBoundsFor(dayIso, base);
  const dayStart = bounds.start.getTime();
  const dayEnd = bounds.end.getTime();
  const rows = intervals
    .filter((item) => item.end.getTime() > dayStart && item.start.getTime() < dayEnd)
    .map((item) => ({
      start: Math.max(dayStart, item.start.getTime()) - dayStart,
      end: Math.min(dayEnd, item.end.getTime()) - dayStart,
      title: item.title?.trim() || null,
    }))
    .filter((item) => item.end > item.start)
    .map((item) => ({ start: item.start, end: item.end, title: item.title }))
    .sort((a, b) => a.start - b.start);
  const out: Array<{ start: number; end: number; title: string | null }> = [];
  for (const row of rows) {
    const last = out[out.length - 1];
    if (last && row.start <= last.end) {
      // Keep the first named blocker for a plain clash line.
      last.end = Math.max(last.end, row.end);
      if (!last.title && row.title) last.title = row.title;
    } else out.push({ ...row });
  }
  return out;
}

function freeGapsOnDay(
  intervals: BusyInterval[],
  dayIso: string,
  base: Date,
  workStart: number,
  workEnd: number,
  earliestMins: number,
): Array<{ start: number; end: number; nextTitle: string | null; nextStart: number | null }> {
  const busy = mergedBusy(intervals, dayIso, base).map((item) => ({
    start: Math.round(item.start / 60000),
    end: Math.round(item.end / 60000),
    title: item.title,
  }));
  const startLimit = Math.max(workStart, earliestMins);
  if (startLimit >= workEnd) return [];
  const gaps: Array<{ start: number; end: number; nextTitle: string | null; nextStart: number | null }> = [];
  let cursor = startLimit;
  for (const block of busy) {
    if (block.end <= cursor) continue;
    if (block.start >= workEnd) break;
    if (block.start > cursor) {
      gaps.push({ start: cursor, end: Math.min(block.start, workEnd), nextTitle: block.title, nextStart: block.start });
    }
    cursor = Math.max(cursor, block.end);
  }
  if (cursor < workEnd) gaps.push({ start: cursor, end: workEnd, nextTitle: null, nextStart: null });
  return gaps;
}

function isWorkDay(dayIso: string, workDays: number[]): boolean {
  const [year, month, day] = dayIso.split('-').map(Number);
  return workDays.includes(new Date(Date.UTC(year, month - 1, day)).getUTCDay());
}

function nextWorkDay(dayIso: string, workDays: number[], includeToday: boolean): string | null {
  let cursor = includeToday ? dayIso : nzDateTimeHelpers.addDays(dayIso, 1);
  for (let i = 0; i < 31; i += 1) {
    if (isWorkDay(cursor, workDays)) return cursor;
    cursor = nzDateTimeHelpers.addDays(cursor, 1);
  }
  return null;
}

function busyLabel(items: BusyInterval[], dayIso: string, base: Date): string[] {
  const bounds = dayBoundsFor(dayIso, base);
  return items
    .filter((item) => item.end.getTime() > bounds.start.getTime() && item.start.getTime() < bounds.end.getTime())
    .map((item) => item.title?.trim() || 'Commitment');
}

function overlapsDaySlot(
  intervals: BusyInterval[],
  dayIso: string,
  base: Date,
  startMins: number,
  endMins: number,
): BusyInterval[] {
  const bounds = dayBoundsFor(dayIso, base);
  const startMs = dateAtMinutes(dayIso, startMins, base).getTime();
  const endMs = dateAtMinutes(dayIso, endMins, base).getTime();
  return intervals.filter((item) =>
    item.start.getTime() < endMs && item.end.getTime() > startMs &&
    item.end.getTime() > bounds.start.getTime() && item.start.getTime() < bounds.end.getTime()
  );
}

/**
 * Suggest a new date/time for one task. It respects working hours, work days,
 * existing meetings and blocks, travel intervals and the shared NZ parser.
 * It never writes and never moves work into a clash without naming it.
 */
export function suggestReschedule(input: SuggestRescheduleInput): RescheduleSuggestion {
  const result = suggestRescheduleCore(input);
  const dueDate = input.task.due_date ? input.task.due_date.slice(0, 10) : null;
  if (result.proposedDate && dueDate && result.proposedDate > dueDate) {
    const warning = `This is after the deadline ${shortDateLabel(dueDate)}. Moving the task will not move its deadline unless you change it.`;
    return { ...result, warning, message: `${result.message} ${warning}` };
  }
  return { ...result, warning: null };
}

function suggestRescheduleCore(input: SuggestRescheduleInput): RescheduleSuggestion {
  const now = input.now;
  const today = localDateStr(now);
  const workStart = input.workStartMins ?? DEFAULT_WORK_START;
  const workEnd = input.workEndMins ?? DEFAULT_WORK_END;
  const workDays = input.workDays ?? [1, 2, 3, 4, 5];
  const targets = [...(input.commitments ?? [])];
  if (input.job?.id || input.job?.name) {
    const jobBusy = targets.filter((item) => item.kind === 'job');
    if (jobBusy.length === 0 && input.job?.endsAt) {
      const jobEnd = input.job.endsAt;
      targets.push({
        start: new Date(jobEnd.getTime() - 60 * 60000),
        end: jobEnd,
        title: input.job.name ?? 'Job',
        kind: 'job',
      });
    }
  }
  const target = parseRescheduleTarget(input.phrase, today);
  const base = {
    taskId: input.task.id,
    targetKind: target.kind,
    targetPhrase: target.raw,
    proposedDate: null,
    proposedTime: null,
    clash: false,
    clashWith: [] as string[],
    confident: target.confidence !== 'low',
    ownerConfirms: true as const,
  };
  const title = input.task.text?.trim() || 'Task';
  const no = (message: string, extra: Partial<RescheduleSuggestion> = {}): RescheduleSuggestion => ({
    ...base, ok: false, understood: target.kind !== 'none' && target.kind !== 'vague', message, ...extra,
  });

  if (target.kind === 'none') return no('No move words found.');
  if (target.kind === 'vague' || !target.date && target.kind !== 'after_job') {
    return no('No date picked. Say the day to move it.', { understood: false, confident: false });
  }

  const durationRaw = Number(input.task.estimate_mins ?? 0) - Number(input.task.logged_mins ?? 0);
  const durationMins = Number.isFinite(durationRaw) && durationRaw > 0 ? Math.round(durationRaw) : null;
  const drive = Number(input.task.drive_mins_to_next ?? 0);
  const travelMins = input.task.requires_visit && input.task.location_text && Number.isFinite(drive) && drive > 0
    ? Math.round(drive)
    : 0;
  const neededMins = durationMins == null ? null : durationMins + travelMins;
  const existingClock = input.task.intended_time && input.task.time_role !== 'deadline'
    ? clockMins(input.task.intended_time)
    : null;
  const clashMessage = (date: string, withTitles: string[], custom?: string) => {
    const names = withTitles.length ? withTitles.join(', ') : 'another block';
    return custom ?? `Clash on ${shortDateLabel(date)}: ${names}. Pick another time.`;
  };

  // Search window for date / next week / before deadline / after job.
  let searchStart = today;
  let searchEnd = today;
  let fixedDayOnly: string | null = null;
  let afterJobEarliest: { date: string; mins: number } | null = null;

  if (target.kind === 'after_job') {
    const jobBusy = targets.filter((item) => item.kind === 'job')
      .sort((a, b) => b.end.getTime() - a.end.getTime());
    const jobEnd = input.job?.endsAt ?? jobBusy.find((item) => item.end.getTime() > now.getTime())?.end ?? jobBusy[0]?.end ?? null;
    if (jobEnd) {
      const jobDay = localDateStr(jobEnd);
      const endMins = localMinutes(jobEnd);
      if (endMins < workEnd && isWorkDay(jobDay, workDays)) {
        afterJobEarliest = { date: jobDay, mins: Math.max(workStart, endMins) };
      } else {
        const nextDay = nextWorkDay(jobDay, workDays, false);
        if (!nextDay) return no('No working day found after this job.');
        afterJobEarliest = { date: nextDay, mins: workStart };
      }
      searchStart = afterJobEarliest.date;
      searchEnd = nzDateTimeHelpers.addDays(searchStart, MAX_SEARCH_DAYS);
    } else if (input.job?.date) {
      const nextDay = nextWorkDay(input.job.date, workDays, false);
      if (!nextDay) return no('No working day found after this job.');
      afterJobEarliest = { date: nextDay, mins: workStart };
      searchStart = nextDay;
      searchEnd = nzDateTimeHelpers.addDays(nextDay, MAX_SEARCH_DAYS);
    } else {
      return no('This job has no finish time in Dokkit.');
    }
  } else if (target.kind === 'before_deadline' && target.date) {
    if (target.date <= today) return no(`No day before ${shortDateLabel(target.date)} is still open.`);
    searchStart = today;
    searchEnd = nzDateTimeHelpers.addDays(target.date, -1);
    if (searchStart > searchEnd) return no(`No day before ${shortDateLabel(target.date)} is still open.`);
  } else if (target.date) {
    searchStart = target.date;
    searchEnd = target.date;
    fixedDayOnly = target.date;
  }

  // An explicit requested clock is checked on its own day.
  const exactDay = fixedDayOnly ?? (target.preferredTime ? searchStart : null);
  if (exactDay && target.preferredTime && isWorkDay(exactDay, workDays)) {
    const exactMins = clockMins(target.preferredTime);
    if (exactMins != null) {
      const endMins = exactMins + (durationMins ?? 0);
      if (exactMins < workStart || exactMins >= workEnd || (durationMins != null && endMins > workEnd)) {
        return {
          ...base, ok: false, understood: true,
          clash: true,
          clashWith: busyLabel(targets, exactDay, now),
          message: `Clash on ${shortDateLabel(exactDay)}: ${title} at ${clockLabel(exactMins)} is outside working hours.`,
        };
      }
      const hits = durationMins == null
        ? overlapsDaySlot(targets, exactDay, now, exactMins, exactMins + 1)
        : overlapsDaySlot(targets, exactDay, now, exactMins, endMins);
      if (hits.length > 0) {
        const names = hits.map((item) => item.title?.trim() || 'Commitment');
        return {
          ...base, ok: false, understood: true,
          proposedDate: exactDay,
          proposedTime: target.preferredTime,
          clash: true,
          clashWith: names,
          message: clashMessage(exactDay, names, `Clash on ${shortDateLabel(exactDay)}: ${title} needs ${clockLabel(exactMins)}, and ${names.join(', ')} is booked.`),
          confident: false,
        };
      }
      return {
        ...base, ok: true, understood: true,
        proposedDate: exactDay,
        proposedTime: target.preferredTime,
        message: `Move to ${shortDateLabel(exactDay)} at ${clockLabel(exactMins)}. No clash.`,
      };
    }
  }

  // Fixed-time tasks keep their clock unless a deadline or "after job" says
  // to place them anew, or the owner names a new part of the day or clock.
  // Check that exact slot and show a clash if it hits.
  if (fixedDayOnly && existingClock != null && !target.preferredWindow) {
    const endMins = existingClock + (durationMins ?? 0);
    if (existingClock < workStart || existingClock >= workEnd || (durationMins != null && endMins > workEnd)) {
      return {
        ...base, ok: false, understood: true,
        clash: true,
        clashWith: busyLabel(targets, fixedDayOnly, now),
        message: `Clash on ${shortDateLabel(fixedDayOnly)}: ${title} at ${clockLabel(existingClock)} is outside working hours.`,
      };
    }
    const hits = durationMins == null
      ? overlapsDaySlot(targets, fixedDayOnly, now, existingClock, existingClock + 1)
      : overlapsDaySlot(targets, fixedDayOnly, now, existingClock, endMins);
    if (hits.length > 0) {
      const names = hits.map((item) => item.title?.trim() || 'Commitment');
      return {
        ...base, ok: false, understood: true,
        proposedDate: fixedDayOnly,
        proposedTime: `${String(Math.floor(existingClock / 60)).padStart(2, '0')}:${String(existingClock % 60).padStart(2, '0')}`,
        clash: true,
        clashWith: names,
        message: clashMessage(fixedDayOnly, names, `Clash on ${shortDateLabel(fixedDayOnly)}: ${title} needs ${clockLabel(existingClock)}, and ${names.join(', ')} is booked.`),
        confident: false,
      };
    }
    return {
      ...base, ok: true, understood: true,
      proposedDate: fixedDayOnly,
      proposedTime: `${String(Math.floor(existingClock / 60)).padStart(2, '0')}:${String(existingClock % 60).padStart(2, '0')}`,
      message: `Move to ${shortDateLabel(fixedDayOnly)} at ${clockLabel(existingClock)}. No clash.`,
    };
  }

  // No estimate: never invent a duration or a clock. Give the date only.
  if (neededMins == null) {
    let date = searchStart;
    if (target.kind === 'after_job' && afterJobEarliest) date = afterJobEarliest.date;
    else if (target.kind === 'before_deadline' || target.date) {
      while (date <= searchEnd && !isWorkDay(date, workDays)) date = nzDateTimeHelpers.addDays(date, 1);
      if (date > searchEnd) return no(`No working day before ${shortDateLabel(searchEnd)}.`);
    }
    if (date < today) date = today;
    return {
      ...base, ok: true, understood: true, confident: false,
      proposedDate: date,
      proposedTime: null,
      message: `Move to ${shortDateLabel(date)}. No estimate, so I cannot pick a time or check the fit.`,
    };
  }

  // A requested part of the day narrows the same free-gap search.
  let dayWorkStart = workStart;
  let dayWorkEnd = workEnd;
  if (target.preferredWindow && target.preferredWindow.label !== 'exact') {
    const overlapStart = Math.max(workStart, target.preferredWindow.startMins);
    const overlapEnd = Math.min(workEnd, target.preferredWindow.endMins);
    if (overlapStart < overlapEnd) {
      dayWorkStart = overlapStart;
      dayWorkEnd = overlapEnd;
    } else {
      // The owner asked for a period outside normal work hours (for example
      // evening). Honour the named period rather than silently dropping it.
      dayWorkStart = target.preferredWindow.startMins;
      dayWorkEnd = target.preferredWindow.endMins;
    }
  }

  const searchLimit = nzDateTimeHelpers.addDays(searchEnd, 0);
  let cursor = searchStart;
  let sawWorkDay = false;
  for (let steps = 0; steps <= MAX_SEARCH_DAYS * 2 && cursor <= searchLimit; steps += 1) {
    if (isWorkDay(cursor, workDays)) {
      sawWorkDay = true;
      const earliest = cursor === today ? Math.max(dayWorkStart, localMinutes(now)) : dayWorkStart;
      const gaps = freeGapsOnDay(targets, cursor, now, dayWorkStart, dayWorkEnd, earliest);
      if (afterJobEarliest && cursor === afterJobEarliest.date) {
        const laterGaps = gaps.filter((gap) => gap.end >= afterJobEarliest!.mins);
        for (const gap of laterGaps) {
          const startMins = Math.max(gap.start, afterJobEarliest.mins) + travelMins;
          const endMins = startMins + (durationMins ?? 0);
          if (endMins <= gap.end) {
            return {
              ...base, ok: true, understood: true,
              proposedDate: cursor,
              proposedTime: `${String(Math.floor(startMins / 60)).padStart(2, '0')}:${String(startMins % 60).padStart(2, '0')}`,
              message: `Move to ${shortDateLabel(cursor)} at ${clockLabel(startMins)}, after this job.`,
            };
          }
        }
      } else {
        const gap = gaps.find((candidate) => candidate.end - candidate.start >= neededMins);
        if (gap) {
          const startMins = gap.start + travelMins;
          const endMins = startMins + (neededMins - travelMins);
          const fit = gap.nextTitle
            ? ` Fits before ${gap.nextTitle}${gap.nextStart != null ? ` ${clockLabel(gap.nextStart)}` : ''}.`
            : '';
          return {
            ...base, ok: true, understood: true,
            proposedDate: cursor,
            proposedTime: `${String(Math.floor(startMins / 60)).padStart(2, '0')}:${String(startMins % 60).padStart(2, '0')}`,
            message: `Move to ${shortDateLabel(cursor)} at ${clockLabel(startMins)}.${fit}`,
          };
        }
      }
    }
    if (fixedDayOnly) break;
    cursor = nzDateTimeHelpers.addDays(cursor, 1);
  }

  // No free slot. Say why plainly, and name the blocks if there are any.
  const reportDate = fixedDayOnly ?? searchStart;
  const blockers = busyLabel(targets, reportDate, now);
  if (fixedDayOnly) {
    return {
      ...base, ok: false, understood: true,
      proposedDate: fixedDayOnly,
      clash: blockers.length > 0,
      clashWith: blockers,
      confident: false,
      message: blockers.length > 0
        ? clashMessage(fixedDayOnly, blockers, `No free time on ${shortDateLabel(fixedDayOnly)}: ${blockers.join(', ')}.`)
        : `No free working time on ${shortDateLabel(fixedDayOnly)}.`,
    };
  }
  if (!sawWorkDay) return no('No working day in that range.');
  if (target.kind === 'before_deadline' && target.date) {
    return {
      ...base, ok: false, understood: true, confident: false,
      clashWith: blockers,
      message: `No free slot before ${shortDateLabel(target.date)}. Move the deadline or shorten the work.`,
    };
  }
  return {
    ...base, ok: false, understood: true, confident: false,
    clashWith: blockers,
    message: blockers.length > 0
      ? `No free time found: ${blockers.join(', ')} fill the open slots.`
      : 'No free time found in the next two weeks.',
  };
}
