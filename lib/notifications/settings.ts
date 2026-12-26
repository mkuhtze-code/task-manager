import {
  DEFAULT_NOTIFICATION_SETTINGS,
  type NotificationSettings,
} from './types';

const MEETING_LEADS = new Set([5, 10, 15, 30, 60]);

/** Normalizes "HH:MM" or "HH:MM:SS" into "HH:MM", or null when invalid. */
export function normalizeTimeString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const match = /^(\d{1,2}):(\d{2})(?::\d{2}(?:\.\d+)?)?$/.exec(value.trim());
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (!Number.isInteger(hour) || hour < 0 || hour > 23) return null;
  if (!Number.isInteger(minute) || minute < 0 || minute > 59) return null;
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

export function normalizeMeetingLead(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(value);
  return MEETING_LEADS.has(n) ? n : DEFAULT_NOTIFICATION_SETTINGS.meetingReminderMins;
}

export const NOTIFICATION_SETTINGS_COLUMNS =
  'notification_style,notify_tasks,notify_meetings,notify_incoming,notify_daily_plan,quiet_hours_enabled,quiet_start,quiet_end,daily_plan_time,task_reminder_time,meeting_reminder_mins';

/**
 * Builds settings from a `user_settings` row. Missing or invalid fields fall
 * back to the defaults, so an older database or partial row still works.
 */
export function settingsFromRow(
  row: Record<string, unknown> | null | undefined
): NotificationSettings {
  if (!row) return { ...DEFAULT_NOTIFICATION_SETTINGS };
  const bool = (value: unknown, fallback: boolean): boolean =>
    typeof value === 'boolean' ? value : fallback;
  return {
    notificationStyle: row.notification_style === 'silent' ? 'silent' : 'default',
    tasks: bool(row.notify_tasks, DEFAULT_NOTIFICATION_SETTINGS.tasks),
    meetings: bool(row.notify_meetings, DEFAULT_NOTIFICATION_SETTINGS.meetings),
    incoming: bool(row.notify_incoming, DEFAULT_NOTIFICATION_SETTINGS.incoming),
    dailyPlan: bool(row.notify_daily_plan, DEFAULT_NOTIFICATION_SETTINGS.dailyPlan),
    quietHoursEnabled: bool(
      row.quiet_hours_enabled,
      DEFAULT_NOTIFICATION_SETTINGS.quietHoursEnabled
    ),
    quietStart:
      normalizeTimeString(row.quiet_start) ?? DEFAULT_NOTIFICATION_SETTINGS.quietStart,
    quietEnd:
      normalizeTimeString(row.quiet_end) ?? DEFAULT_NOTIFICATION_SETTINGS.quietEnd,
    dailyPlanTime:
      normalizeTimeString(row.daily_plan_time) ??
      DEFAULT_NOTIFICATION_SETTINGS.dailyPlanTime,
    taskReminderTime:
      normalizeTimeString(row.task_reminder_time) ??
      DEFAULT_NOTIFICATION_SETTINGS.taskReminderTime,
    meetingReminderMins: normalizeMeetingLead(row.meeting_reminder_mins),
  };
}
