import type {
  AlertAction,
  NotificationKind,
  NotificationLedger,
  NotificationMeeting,
  NotificationSettings,
  NotificationTask,
  PlanResult,
  PlannedAlert,
} from './types';

export const TASK_CATCH_UP_MS = 4 * 60 * 60 * 1000;
export const DAILY_CATCH_UP_MS = 4 * 60 * 60 * 1000;
export const INCOMING_CATCH_UP_MS = 24 * 60 * 60 * 1000;
export const TASK_KEY_RETENTION_MS = 14 * 24 * 60 * 60 * 1000;

export const SNOOZE_MS: Record<'task' | 'meeting', { short: number; later: number }> = {
  task: { short: 15 * 60 * 1000, later: 60 * 60 * 1000 },
  meeting: { short: 5 * 60 * 1000, later: 15 * 60 * 1000 },
};

const MINUTE_MS = 60 * 1000;
const DAY_MS = 24 * 60 * MINUTE_MS;
const HHMM_RE = /^(\d{1,2}):(\d{2})$/;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const OPEN_MEETING_STATUSES = new Set(['scheduled', 'tentative']);

/** "HH:MM" or "HH:MM:SS" to minutes of day, or null. */
export function parseTimeToMinutes(value: string | null | undefined): number | null {
  if (!value) return null;
  const match = HHMM_RE.exec(value.trim().slice(0, 5));
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (!Number.isInteger(hour) || hour < 0 || hour > 23) return null;
  if (!Number.isInteger(minute) || minute < 0 || minute > 59) return null;
  return hour * 60 + minute;
}

export function minutesToTime(minutes: number): string {
  const clamped = ((Math.round(minutes) % 1440) + 1440) % 1440;
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

interface ZoneParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

const formatterCache = new Map<string, Intl.DateTimeFormat>();

function zoneFormatter(zone: string): Intl.DateTimeFormat {
  let formatter = formatterCache.get(zone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: zone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    });
    formatterCache.set(zone, formatter);
  }
  return formatter;
}

export function zoneParts(ms: number, zone: string): ZoneParts {
  const parts = zoneFormatter(zone).formatToParts(new Date(ms));
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value || 0);
  const hourRaw = get('hour');
  return {
    year: get('year'),
    month: get('month'),
    day: get('day'),
    hour: hourRaw === 24 ? 0 : hourRaw,
    minute: get('minute'),
    second: get('second'),
  };
}

function offsetAt(ms: number, zone: string): number {
  const p = zoneParts(ms, zone);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - ms;
}

/** Converts a local wall-clock time in `zone` to epoch milliseconds. */
export function zonedMoment(
  year: number,
  month: number,
  day: number,
  minutesOfDay: number,
  zone: string
): number {
  const hour = Math.floor(minutesOfDay / 60);
  const minute = minutesOfDay % 60;
  const guess = Date.UTC(year, month - 1, day, hour, minute, 0);
  const first = offsetAt(guess, zone);
  let result = guess - first;
  const second = offsetAt(result, zone);
  if (second !== first) result = guess - second;
  return result;
}

export function localDateString(ms: number, zone: string): string {
  const p = zoneParts(ms, zone);
  return `${String(p.year).padStart(4, '0')}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}

export function localMinutes(ms: number, zone: string): number {
  const p = zoneParts(ms, zone);
  return p.hour * 60 + p.minute;
}

export function addDaysToDate(dateStr: string, days: number): string {
  const match = DATE_RE.exec(dateStr);
  if (!match) return dateStr;
  const d = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  d.setUTCDate(d.getUTCDate() + days);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}

/** A local date ("YYYY-MM-DD") at a local time ("HH:MM" or minutes). */
export function dateAtLocalTime(
  dateStr: string,
  time: string | number,
  zone: string
): number {
  const match = DATE_RE.exec(dateStr);
  if (!match) return NaN;
  const minutes = typeof time === 'number' ? time : parseTimeToMinutes(time);
  if (minutes == null) return NaN;
  return zonedMoment(Number(match[1]), Number(match[2]), Number(match[3]), minutes, zone);
}

/** Matches the app's compact clock style: 9a, 2:30p, 12p. */
export function clockLabel(minutesOfDay: number): string {
  const clamped = ((Math.round(minutesOfDay) % 1440) + 1440) % 1440;
  const hour = Math.floor(clamped / 60);
  const minute = clamped % 60;
  const suffix = hour >= 12 ? 'p' : 'a';
  const hour12 = hour % 12 === 0 ? 12 : hour % 12;
  return minute === 0
    ? `${hour12}${suffix}`
    : `${hour12}:${String(minute).padStart(2, '0')}${suffix}`;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Short date label for a date-only string, e.g. "Tue 22 Dec". */
export function shortDateLabel(dateStr: string): string {
  const match = DATE_RE.exec(dateStr);
  if (!match) return dateStr;
  const d = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return `${WEEKDAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}

export function kindLabel(kind: string | null | undefined): string {
  switch ((kind || '').toLowerCase()) {
    case 'call':
      return 'Call';
    case 'appointment':
      return 'Appointment';
    case 'booking':
      return 'Booking';
    case 'inspection':
      return 'Inspection';
    case 'event':
      return 'Event';
    default:
      return 'Meeting';
  }
}

export function durationLabel(minutes: number): string {
  const value = Math.max(0, Math.round(minutes));
  if (value < 60) return `${value}m`;
  const h = Math.floor(value / 60);
  const m = value % 60;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

/** True while `ms` sits inside the configured local quiet window. */
export function isQuietAt(
  ms: number,
  zone: string,
  settings: NotificationSettings
): boolean {
  if (!settings.quietHoursEnabled) return false;
  const start = parseTimeToMinutes(settings.quietStart);
  const end = parseTimeToMinutes(settings.quietEnd);
  if (start == null || end == null || start === end) return false;
  const t = localMinutes(ms, zone);
  return start < end ? t >= start && t < end : t >= start || t < end;
}

/**
 * If `ms` falls in quiet hours, moves it forward to the first non-quiet
 * moment (the quiet end). Otherwise returns `ms` unchanged.
 */
export function quietAdjusted(
  ms: number,
  zone: string,
  settings: NotificationSettings
): number {
  if (!settings.quietHoursEnabled) return ms;
  const start = parseTimeToMinutes(settings.quietStart);
  const end = parseTimeToMinutes(settings.quietEnd);
  if (start == null || end == null || start === end) return ms;
  const t = localMinutes(ms, zone);
  const inQuiet = start < end ? t >= start && t < end : t >= start || t < end;
  if (!inQuiet) return ms;
  const today = localDateString(ms, zone);
  const endDate = start > end && t >= start ? addDaysToDate(today, 1) : today;
  return dateAtLocalTime(endDate, end, zone);
}

function normalizeDateOnly(value: string | null | undefined): string | null {
  if (!value) return null;
  const head = value.trim().slice(0, 10);
  return DATE_RE.test(head) ? head : null;
}

function isVisibleToday(task: NotificationTask, today: string): boolean {
  const surface = normalizeDateOnly(task.surfaceDate);
  if (!surface) return true;
  return surface <= today;
}

function isOpenMeeting(meeting: NotificationMeeting): boolean {
  if (meeting.source === 'outlook') return false;
  return meeting.status == null || OPEN_MEETING_STATUSES.has(meeting.status);
}

function hasFiredTaskToday(
  ledger: NotificationLedger,
  taskId: string,
  today: string,
  zone: string
): boolean {
  const prefix = `task:${taskId}:`;
  for (const [key, at] of Object.entries(ledger.fired)) {
    if (!key.startsWith(prefix)) continue;
    if (localDateString(at, zone) === today) return true;
  }
  return false;
}

interface Candidate {
  key: string;
  kind: NotificationKind;
  entityId: string | null;
  title: string;
  body: string;
  destination: string;
  actions: AlertAction[];
  /** Earliest allowed fire moment after quiet hours and snooze adjustments. */
  fireAt: number;
  /** Last moment the alert is still useful (exclusive). */
  expiresAt: number;
  taskId?: string;
}

function taskActions(task: NotificationTask): AlertAction[] {
  return [
    { action: 'done', title: 'Done' },
    { action: 'snooze-short', title: 'Snooze 15m' },
    { action: 'snooze-later', title: 'Snooze 1h' },
  ];
}

function meetingActions(_meeting: NotificationMeeting): AlertAction[] {
  return [
    { action: 'done', title: 'Done' },
    { action: 'snooze-short', title: 'Snooze 5m' },
    { action: 'snooze-later', title: 'Snooze 15m' },
  ];
}

function taskDestination(taskId: string): string {
  return `/app?task=${encodeURIComponent(taskId)}&open=1`;
}

/**
 * Pure planning rules shared by the web push tick and the Android app.
 *
 * For each open task/meeting/offer it builds at most one alert for the
 * current local day, skips anything already fired (including same-day
 * repeats), respects snoozes and quiet hours, and reports active keys that
 * should be cancelled because the item is done, moved, deleted or switched
 * off.
 */
export function planNotifications(
  nowMillis: number,
  zone: string,
  settings: NotificationSettings,
  tasks: NotificationTask[],
  meetings: NotificationMeeting[],
  ledger: NotificationLedger
): PlanResult {
  const today = localDateString(nowMillis, zone);
  const candidates: Candidate[] = [];

  if (settings.dailyPlan) {
    const visibleTasks = tasks.filter(
      (t) => t.status !== 'done' && isVisibleToday(t, today)
    );
    const meetingsToday = meetings.filter((m) => {
      if (!isOpenMeeting(m) || m.startAtMillis == null) return false;
      if (localDateString(m.startAtMillis, zone) !== today) return false;
      const end = m.startAtMillis + Math.max(1, m.durationMins || 0) * MINUTE_MS;
      return end > nowMillis;
    });
    if (visibleTasks.length > 0 || meetingsToday.length > 0) {
      const raw = dateAtLocalTime(today, settings.dailyPlanTime, zone);
      const fireAt = quietAdjusted(raw, zone, settings);
      // Quiet hours run to the next morning; a plan whose time lands deep in
      // the night is skipped quietly (tomorrow's plan covers the new day).
      if (localDateString(fireAt, zone) === today) {
        const taskPart =
          visibleTasks.length > 0
            ? `${visibleTasks.length} open task${visibleTasks.length === 1 ? '' : 's'} on today's list`
            : '';
        let meetingPart = '';
        if (meetingsToday.length > 0) {
          const next = meetingsToday
            .filter((m) => (m.startAtMillis as number) > nowMillis)
            .sort((a, b) => (a.startAtMillis as number) - (b.startAtMillis as number))[0];
          if (next) {
            const startLabel = clockLabel(localMinutes(next.startAtMillis as number, zone));
            meetingPart = `Next: ${kindLabel(next.kind)} at ${startLabel}`;
          } else {
            meetingPart = `${meetingsToday.length} meeting${meetingsToday.length === 1 ? '' : 's'} today`;
          }
        }
        const body = `${[taskPart, meetingPart].filter(Boolean).join(' · ')}.`;
        candidates.push({
          key: `daily:${today}`,
          kind: 'daily_plan',
          entityId: null,
          title: 'Your day, in short',
          body,
          destination: '/app',
          actions: [],
          fireAt,
          expiresAt: fireAt + DAILY_CATCH_UP_MS,
        });
      }
    }
  }

  if (settings.tasks) {
    for (const task of tasks) {
      if (task.status === 'done') continue;
      if (!isVisibleToday(task, today)) continue;
      const dueDate = normalizeDateOnly(task.dueDate);
      const overdue = dueDate != null && dueDate < today;
      const due = task.dueToday || dueDate === today;
      const intended = parseTimeToMinutes(task.intendedTime);
      const defaultTime = parseTimeToMinutes(settings.taskReminderTime) ?? 9 * 60;

      let raw: number;
      let body: string;
      if (overdue) {
        raw = dateAtLocalTime(today, defaultTime, zone);
        body = `Still open — was due ${shortDateLabel(dueDate as string)}.`;
      } else if (due) {
        const minutes = intended ?? defaultTime;
        raw = dateAtLocalTime(today, minutes, zone);
        body =
          intended != null
            ? `Due today · planned for ${clockLabel(intended)}.`
            : 'Due today.';
      } else if (intended != null && dueDate == null) {
        raw = dateAtLocalTime(today, intended, zone);
        body = `Planned for ${clockLabel(intended)}.`;
      } else {
        continue;
      }

      const fireAt = quietAdjusted(raw, zone, settings);
      // An evening alert that quiet hours push past midnight is not queued as
      // a dawn catch-up: the quiet night stays quiet, and the next morning's
      // task reminder covers the task if it is still open (overdue by then).
      if (localDateString(fireAt, zone) !== today) continue;
      candidates.push({
        key: `task:${task.id}:${today}`,
        kind: 'task',
        entityId: task.id,
        taskId: task.id,
        title: task.text || 'Task',
        body,
        destination: taskDestination(task.id),
        actions: taskActions(task),
        fireAt,
        expiresAt: fireAt + TASK_CATCH_UP_MS,
      });
    }
  }

  if (settings.meetings) {
    for (const meeting of meetings) {
      if (!isOpenMeeting(meeting) || meeting.startAtMillis == null) continue;
      const start = meeting.startAtMillis;
      const end = start + Math.max(1, meeting.durationMins || 0) * MINUTE_MS;
      // Keep the key alive while the meeting is still relevant so an active
      // reminder is cancelled once it is past, not when it merely started.
      if (end <= nowMillis - DAY_MS) continue;
      const lead = (settings.meetingReminderMins || 15) * MINUTE_MS;
      const raw = start - lead;
      let fireAt = quietAdjusted(raw, zone, settings);
      if (fireAt >= start) continue;
      const key = `meeting:${meeting.id}:${start}`;
      const snoozeUntil = ledger.snoozed[key];
      if (snoozeUntil != null) {
        fireAt = quietAdjusted(snoozeUntil, zone, settings);
        if (fireAt >= start) continue;
      }
      const minutesUntil = Math.ceil((start - nowMillis) / MINUTE_MS);
      const startsIn =
        minutesUntil <= 1
          ? 'starts now'
          : `starts in ${durationLabel(minutesUntil)}`;
      const startLabel = clockLabel(localMinutes(start, zone));
      candidates.push({
        key,
        kind: 'meeting',
        entityId: meeting.id,
        title: meeting.text || 'Meeting',
        body: `${kindLabel(meeting.kind)} · ${startLabel} · ${startsIn}`,
        destination: `/meetings/${meeting.id}`,
        actions: meetingActions(meeting),
        fireAt,
        expiresAt: start,
      });
    }
  }

  if (settings.incoming) {
    for (const task of tasks) {
      if (task.status === 'done') continue;
      if (!task.teamOfferId || task.teamOfferAcknowledged) continue;
      const created = task.createdAtMillis;
      const base = created ?? nowMillis;
      const fireAt = quietAdjusted(base, zone, settings);
      candidates.push({
        key: `incoming:${task.id}`,
        kind: 'incoming',
        entityId: task.id,
        title: task.text || 'New work',
        body: 'Shared with you — tap to review.',
        destination: taskDestination(task.id),
        actions: [],
        fireAt,
        expiresAt: fireAt + INCOMING_CATCH_UP_MS,
      });
    }
  }

  const candidateKeys = new Set(candidates.map((c) => c.key));
  const cancelKeys = Object.keys(ledger.active).filter((key) => !candidateKeys.has(key));

  const alerts: PlannedAlert[] = [];
  for (const candidate of candidates) {
    if (ledger.active[candidate.key] != null) continue;
    const snoozeUntil = ledger.snoozed[candidate.key];
    // A pending snooze re-arms an alert that already fired once, so the
    // fired checks only apply when there is no snooze waiting.
    if (snoozeUntil == null) {
      if (ledger.fired[candidate.key] != null) continue;
      if (
        candidate.kind === 'task' &&
        candidate.taskId &&
        hasFiredTaskToday(ledger, candidate.taskId, today, zone)
      ) {
        continue;
      }
    }
    let fireAt = candidate.fireAt;
    let expiresAt = candidate.expiresAt;
    if (snoozeUntil != null && candidate.kind !== 'meeting' && candidate.kind !== 'incoming') {
      fireAt = quietAdjusted(snoozeUntil, zone, settings);
      if (localDateString(fireAt, zone) !== today) continue;
      const window =
        candidate.kind === 'daily_plan' ? DAILY_CATCH_UP_MS : TASK_CATCH_UP_MS;
      expiresAt = fireAt + window;
    }
    if (nowMillis < fireAt) continue;
    if (nowMillis >= expiresAt) continue;
    alerts.push({
      key: candidate.key,
      kind: candidate.kind,
      entityId: candidate.entityId,
      title: candidate.title,
      body: candidate.body,
      destination: candidate.destination,
      actions: candidate.actions,
      atMillis: fireAt,
    });
  }

  alerts.sort((a, b) => {
    if (a.atMillis !== b.atMillis) return a.atMillis - b.atMillis;
    return a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
  });

  return { alerts, cancelKeys };
}

/** Records that an alert is on screen now. Clears a consumed snooze. */
export function markShown(
  ledger: NotificationLedger,
  nowMillis: number,
  alert: PlannedAlert
): NotificationLedger {
  const next: NotificationLedger = {
    fired: { ...ledger.fired, [alert.key]: nowMillis },
    snoozed: { ...ledger.snoozed },
    active: { ...ledger.active, [alert.key]: nowMillis },
  };
  delete next.snoozed[alert.key];
  return next;
}

/** Removes cancelled keys from the active set. */
export function markCancelled(
  ledger: NotificationLedger,
  keys: string[]
): NotificationLedger {
  if (keys.length === 0) return ledger;
  const active = { ...ledger.active };
  for (const key of keys) delete active[key];
  return { ...ledger, active };
}

/**
 * The user already has the app open; the alert is considered handled so it is
 * not fired later as a catch-up.
 */
export function markSeenInApp(
  ledger: NotificationLedger,
  nowMillis: number,
  alerts: PlannedAlert[]
): NotificationLedger {
  if (alerts.length === 0) return ledger;
  const next: NotificationLedger = {
    fired: { ...ledger.fired },
    snoozed: { ...ledger.snoozed },
    active: { ...ledger.active },
  };
  for (const alert of alerts) {
    next.fired[alert.key] = nowMillis;
    delete next.snoozed[alert.key];
  }
  return next;
}

/** Postpones one alert and removes it from the active set. */
export function snoozeKey(
  ledger: NotificationLedger,
  key: string,
  untilMillis: number
): NotificationLedger {
  const active = { ...ledger.active };
  delete active[key];
  return {
    fired: { ...ledger.fired },
    snoozed: { ...ledger.snoozed, [key]: untilMillis },
    active,
  };
}

/** Drops fired entries older than the retention window and stale snoozes. */
export function pruneLedger(
  ledger: NotificationLedger,
  nowMillis: number
): NotificationLedger {
  const fired: Record<string, number> = {};
  for (const [key, at] of Object.entries(ledger.fired)) {
    if (nowMillis - at <= TASK_KEY_RETENTION_MS) fired[key] = at;
  }
  const snoozed: Record<string, number> = {};
  for (const [key, until] of Object.entries(ledger.snoozed)) {
    if (until > nowMillis - 2 * DAY_MS) snoozed[key] = until;
  }
  return { fired, snoozed, active: { ...ledger.active } };
}

/** Keys of active reminders for one entity (used when marking it done). */
export function activeKeysForEntity(
  ledger: NotificationLedger,
  kind: NotificationKind,
  entityId: string
): string[] {
  const prefix = `${kind}:${entityId}:`;
  return Object.keys(ledger.active).filter(
    (key) => key === `${kind}:${entityId}` || key.startsWith(prefix)
  );
}
