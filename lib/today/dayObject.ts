import type { LiveDayPlan } from '@/lib/thinking/v3/liveDay';
import { localDateStr } from '@/lib/timeFormat';
import { isWaitingForTrigger } from '@/lib/taskTypes';

export const DAY_SEGMENTS = [
  { id: 'overnight', label: 'Overnight', range: [0, 360] as const },
  { id: 'morning', label: 'Morning', range: [360, 720] as const },
  { id: 'midday', label: 'Midday', range: [720, 900] as const },
  { id: 'afternoon', label: 'Afternoon', range: [900, 1080] as const },
  { id: 'evening', label: 'Evening', range: [1080, 1440] as const },
];

export type DayObjectRow = {
  task: {
    id: string;
    text?: string;
    original_input?: string | null;
    intended_time: string | null;
    surface_date?: string | null;
    due_date?: string | null;
    location_text?: string | null;
    job_id?: string | null;
    drive_mins_to_next?: number;
    time_role?: string | null;
    trigger_condition?: string | null;
    /** Derived: the linked task is done, so this act is no longer waiting. */
    depends_on_ready?: boolean;
    estimate_mins?: number;
  };
  remainingForThis: number;
  isLocated?: boolean;
  locatedIdx?: number;
};

export type DayObjectCommitment = {
  id: string;
  recordId?: string;
  title: string;
  start_at: string;
  end_at: string;
  all_day: boolean;
  href?: string;
  kind?: 'meeting' | 'calendar' | 'travel';
  commitmentType?: string;
  status?: string | null;
  detail?: string | null;
  jobLabel?: string | null;
  /** A zero-duration fixed-time stop is a timed point, not an unplaced item. */
  scheduled?: boolean;
  /** Trip-local calendar placement, independent of the device timezone. */
  calendarDate?: string;
  localStartMinute?: number;
  localEndMinute?: number;
  timeLabel?: string;
};

export type DayObjectSegment<T extends DayObjectRow = DayObjectRow, C extends DayObjectCommitment = DayObjectCommitment> = {
  id: string;
  label: string;
  range: readonly [number, number];
  rows: T[];
  commitments: C[];
  loadMins: number;
};

/** A long, untimed event is a day anchor, not an unplaced flexible task. */
export function isDayAnchorWorkRow<T extends DayObjectRow>(row: T): boolean {
  return row.task.time_role === 'event' &&
    (row.task.intended_time == null || row.task.intended_time.trim().length === 0) &&
    typeof row.task.estimate_mins === 'number' &&
    row.task.estimate_mins >= 240;
}

export function taskMinute(value: unknown): number | null {
  if (typeof value !== 'string' || !/^[0-9]{1,2}:[0-9]{2}$/.test(value)) return null;
  const [hour, minute] = value.split(':').map(Number);
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
  return hour * 60 + minute;
}

function plannedLoad<T extends DayObjectRow>(items: T[], plan?: LiveDayPlan): number {
  return items.reduce((total, row) => {
    if (isWaitingForTrigger(row.task)) return total;
    const engineMins = plan?.byId[row.task.id]?.estimatedRemainingMins;
    const minutes = typeof engineMins === 'number' ? engineMins : row.remainingForThis;
    return total + (Number.isFinite(minutes) ? Math.max(0, minutes) : 0);
  }, 0);
}

export function commitmentMinute(value: string, localStartMinute?: number): number | null {
  if (typeof localStartMinute === 'number' && Number.isFinite(localStartMinute)) return localStartMinute;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.getHours() * 60 + date.getMinutes();
}

export function commitmentDurationMins(commitment: DayObjectCommitment): number {
  if (commitment.all_day || commitment.status === 'done') return 0;
  const minutes = Math.round((new Date(commitment.end_at).getTime() - new Date(commitment.start_at).getTime()) / 60000);
  return Number.isFinite(minutes) ? Math.max(0, minutes) : 0;
}

function travelLoad<T extends DayObjectRow>(items: T[], driveFromBaseMins: number): number {
  const located = items.filter((row) => row.isLocated && !isWaitingForTrigger(row.task));
  const baseDrive = located.some((row) => row.locatedIdx === 0) && Number.isFinite(driveFromBaseMins)
    ? Math.max(0, driveFromBaseMins)
    : 0;
  return baseDrive + located.reduce((total, row) => {
    const mins = row.task.drive_mins_to_next ?? 0;
    return total + (Number.isFinite(mins) ? Math.max(0, mins) : 0);
  }, 0);
}

function projectedMinute<T extends DayObjectRow>(row: T, plan?: LiveDayPlan): number | null {
  if (isWaitingForTrigger(row.task) || !plan) return null;
  const taskPlan = plan.byId[row.task.id];
  // A carried task belongs in the carry lane, not a learned time period.
  if (plan.sequence.carryIds.includes(row.task.id)) return null;
  // A stable learned period is a placement hint, not a fabricated clock time.
  // It remains useful when today's remaining geometry cannot pack the task.
  if (!plan.fitsIds.includes(row.task.id)) {
    const learned = taskPlan?.preferredDayPart;
    if (learned === 'morning') return 540;
    if (learned === 'midday') return 750;
    if (learned === 'afternoon') return 900;
    if (learned === 'evening') return 1080;
    return null;
  }
  const ms = taskPlan?.projectedStartMs;
  if (ms == null || !Number.isFinite(ms)) return null;
  const date = new Date(ms);
  return Number.isNaN(date.getTime()) ? null : date.getHours() * 60 + date.getMinutes();
}
export function inferredDayPartMinute<T extends DayObjectRow>(row: T): number | null {
  // A task still waiting for its trigger stays waiting, even when its wording
  // mentions a day-part. A ready linked task is ordinary work.
  if (isWaitingForTrigger(row.task)) return null;
  const source = [row.task.text, row.task.original_input].filter(Boolean).join(' ').toLocaleLowerCase();
  if (!source) return null;
  if (/\b(?:this\s+)?morning\b|\bbefore\s+lunch\b/.test(source)) return 540;
  if (/\b(?:at\s+)?lunchtime\b|\bmidday\b|\baround\s+lunch\b/.test(source)) return 750;
  if (/\b(?:this\s+)?afternoon\b/.test(source)) return 900;
  if (/\b(?:this\s+)?evening\b|\btonight\b/.test(source)) return 1080;
  return null;
}

function rowMinute<T extends DayObjectRow>(row: T, plan: LiveDayPlan | undefined, viewedDate: string): number | null {
  if (isWaitingForTrigger(row.task)) return null;
  const surfaceDate = row.task.surface_date?.slice(0, 10) ?? null;
  const priorDayTime = surfaceDate !== null && surfaceDate < viewedDate;
  return (priorDayTime ? null : taskMinute(row.task.intended_time)) ??
    projectedMinute(row, plan) ??
    inferredDayPartMinute(row);
}
function disposition<T extends DayObjectRow, C extends DayObjectCommitment>(
  id: string, label: string, rows: T[], commitments: C[], drive: number, plan?: LiveDayPlan,
): DayObjectSegment<T, C> | null {
  return rows.length || commitments.length
    ? { id, label, range: [0, 0], rows, commitments, loadMins: plannedLoad(rows, plan) + travelLoad(rows, drive) + commitments.reduce((total, c) => total + commitmentDurationMins(c), 0) }
    : null;
}

function isValidCommitmentRange(commitment: DayObjectCommitment): boolean {
  const start = new Date(commitment.start_at).getTime();
  const end = new Date(commitment.end_at).getTime();
  return (commitment.kind === 'travel' && commitment.calendarDate != null && typeof commitment.localStartMinute === 'number') || (Number.isFinite(start) && Number.isFinite(end) && (end > start || (end === start && commitment.kind === 'travel' && commitment.scheduled === true)));
}

function commitmentOverlapOnDate(commitment: DayObjectCommitment, viewedDate: string): { minute: number; minutes: number } | null {
  if (commitment.kind === 'travel' && commitment.calendarDate && typeof commitment.localStartMinute === 'number') {
    if (commitment.calendarDate !== viewedDate) return null;
    return {
      minute: commitment.localStartMinute,
      minutes: Math.max(0, (commitment.localEndMinute ?? commitment.localStartMinute) - commitment.localStartMinute),
    };
  }
  const start = new Date(commitment.start_at).getTime();
  const end = new Date(commitment.end_at).getTime();
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return null;
  if (end === start) {
    if (commitment.kind !== 'travel' || commitment.scheduled !== true) return null;
    const point = new Date(start);
    const [year, month, day] = viewedDate.split('-').map(Number);
    const dayStart = new Date(year, month - 1, day).getTime();
    const dayEnd = new Date(year, month - 1, day + 1).getTime();
    if (start < dayStart || start >= dayEnd) return null;
    return { minute: point.getHours() * 60 + point.getMinutes(), minutes: 0 };
  }
  const [year, month, day] = viewedDate.split('-').map(Number);
  const dayStart = new Date(year, month - 1, day).getTime();
  const dayEnd = new Date(year, month - 1, day + 1).getTime();
  const clippedStart = Math.max(start, dayStart);
  const clippedEnd = Math.min(end, dayEnd);
  if (clippedEnd <= clippedStart) return null;
  const startDate = new Date(clippedStart);
  return {
    minute: startDate.getHours() * 60 + startDate.getMinutes(),
    minutes: Math.round((clippedEnd - clippedStart) / 60000),
  };
}

export function deriveDayObjectSegments<
  T extends DayObjectRow,
  C extends DayObjectCommitment = DayObjectCommitment,
>(
  rows: T[], commitments: C[] = [], driveFromBaseMins = 0, plan?: LiveDayPlan, viewedDate = localDateStr(new Date()),
): DayObjectSegment<T, C>[] {
  // Future surface dates belong to their own day. Future-due reminders
  // remain visible, but are not today's work or capacity demand.
  const futureDueRows = rows.filter((row) => {
    const dueDate = row.task.due_date?.slice(0, 10);
    return !row.task.surface_date && Boolean(dueDate && dueDate > viewedDate);
  });
  const futureDueIds = new Set(futureDueRows.map((row) => row.task.id));
  const dateRows = rows.filter((row) => {
    const date = row.task.surface_date?.slice(0, 10);
    return !futureDueIds.has(row.task.id) &&
      !isDayAnchorWorkRow(row) &&
      (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date) || date <= viewedDate);
  });
  const segments: DayObjectSegment<T, C>[] = DAY_SEGMENTS.map((segment) => {
    const items = dateRows.filter((row) => {
      const minute = rowMinute(row, plan, viewedDate);
      return minute !== null && minute >= segment.range[0] && minute < segment.range[1];
    });
    const fixedItems = commitments.filter((commitment) => {
      if (commitment.all_day) return false;
      const overlap = commitmentOverlapOnDate(commitment, viewedDate);
      return overlap !== null && overlap.minute >= segment.range[0] && overlap.minute < segment.range[1];
    });
    return { ...segment, rows: items, commitments: fixedItems, loadMins: plannedLoad(items, plan) + travelLoad(items, driveFromBaseMins) + fixedItems.reduce((total, c) => total + (c.status === 'done' ? 0 : commitmentOverlapOnDate(c, viewedDate)?.minutes ?? 0), 0) };
  });
  // Only a task still waiting for its trigger skips the day. A ready linked
  // task needs a place in the day like any other unscheduled task.
  const unplaced = dateRows.filter((row) => rowMinute(row, plan, viewedDate) === null);
  const waiting = unplaced.filter((row) => isWaitingForTrigger(row.task));
  const waitingIds = new Set(waiting.map((row) => row.task.id));
  const schedulableUnplaced = unplaced.filter((row) => !waitingIds.has(row.task.id));
  // A job or place link is context, not a placement decision. If the engine
  // cannot place the task, it must remain an explicit exception with a reason.
  const unresolved = schedulableUnplaced;
  // Strong learned defer is admitted to Likely later before the broader
  // sequence carry set; otherwise the sequence can swallow the stronger signal.
  const later = unresolved.filter((row) => plan?.byId[row.task.id]?.fit === 'poor');
  const laterIds = new Set(later.map((row) => row.task.id));
  const notLater = unresolved.filter((row) => !laterIds.has(row.task.id));
  // The pack-owned carry list is the only carry source. A learned carry_safe
  // fit alone is not enough: inferred work is never auto-carried.
  const carry = notLater.filter((row) => plan?.sequence.carryIds.includes(row.task.id));
  const carryIds = new Set(carry.map((row) => row.task.id));
  const rest = notLater.filter((row) => !carryIds.has(row.task.id));
  const restAfterLater = rest;
  const blocked = restAfterLater.filter((row) => plan?.byId[row.task.id]?.fit === 'blocked');
  const blockedIds = new Set(blocked.map((row) => row.task.id));
  const restAfterFit = restAfterLater.filter((row) => !blockedIds.has(row.task.id));
  const needsPlacement = restAfterFit;
  const invalidCommitments = commitments.filter((commitment) => {
    if (commitment.all_day || isValidCommitmentRange(commitment)) return false;
    const start = new Date(commitment.start_at);
    return Number.isNaN(start.getTime()) || localDateStr(start) === viewedDate;
  });
  const travelStops = invalidCommitments.filter((commitment) => commitment.kind === 'travel');
  const untimedCommitments = invalidCommitments.filter((commitment) => commitment.kind !== 'travel' && commitment.scheduled === false);
  const otherInvalidCommitments = invalidCommitments.filter((commitment) => commitment.kind !== 'travel' && commitment.scheduled !== false);
  const futureDueSegment: DayObjectSegment<T, C> | null = futureDueRows.length
    ? { id: 'future_due', label: 'Due later', range: [0, 0], rows: futureDueRows, commitments: [], loadMins: 0 }
    : null;
  const extra = [
    futureDueSegment,
    disposition<T, C>('travel', 'Travel stops', [], travelStops, driveFromBaseMins, plan),
    disposition<T, C>('untimed', 'Untimed commitments', [], untimedCommitments, driveFromBaseMins, plan),
    disposition<T, C>('carry', 'Can move to another day', carry, [], driveFromBaseMins, plan),
    disposition<T, C>('later', 'Likely later', later, [], driveFromBaseMins, plan),
    disposition<T, C>('blocked', 'Blocked by today plan', blocked, [], driveFromBaseMins, plan),
    disposition<T, C>('waiting', 'Waiting for a trigger', waiting, [], driveFromBaseMins, plan),
    disposition<T, C>('unplaced', 'Placement exceptions', needsPlacement, otherInvalidCommitments, driveFromBaseMins, plan),
  ].filter((item): item is DayObjectSegment<T, C> => item !== null);
  return [...segments, ...extra];
}
