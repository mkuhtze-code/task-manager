export type NotificationKind = 'task' | 'meeting' | 'incoming' | 'daily_plan';

export type NotificationActionId = 'done' | 'snooze-short' | 'snooze-later';

export interface NotificationSettings {
  notificationStyle: 'default' | 'silent';
  tasks: boolean;
  meetings: boolean;
  incoming: boolean;
  dailyPlan: boolean;
  quietHoursEnabled: boolean;
  /** Local time "HH:MM" (24-hour). Quiet hours include start, exclude end. */
  quietStart: string;
  quietEnd: string;
  dailyPlanTime: string;
  /** Default task reminder time for due-today and overdue tasks with no time. */
  taskReminderTime: string;
  /** Lead time before a meeting starts, in minutes. */
  meetingReminderMins: number;
}

export const DEFAULT_NOTIFICATION_SETTINGS: NotificationSettings = {
  notificationStyle: 'default',
  tasks: true,
  meetings: true,
  incoming: true,
  dailyPlan: true,
  quietHoursEnabled: true,
  quietStart: '21:00',
  quietEnd: '07:00',
  dailyPlanTime: '08:00',
  taskReminderTime: '09:00',
  meetingReminderMins: 15,
};

export interface NotificationTask {
  id: string;
  text: string;
  status: string;
  dueToday: boolean;
  /** "YYYY-MM-DD" or null. */
  dueDate: string | null;
  /** "YYYY-MM-DD" or null. */
  surfaceDate: string | null;
  /** "HH:MM" or null. */
  intendedTime: string | null;
  createdAtMillis: number | null;
  teamOfferId: string | null;
  teamOfferAcknowledged: boolean;
}

export interface NotificationMeeting {
  id: string;
  text: string;
  startAtMillis: number | null;
  durationMins: number;
  kind: string | null;
  status: string | null;
  source: string | null;
}

/**
 * Delivery memory. Keys are the stable dedupe keys produced by the planner.
 * `fired` maps key to shown time, `snoozed` maps key to the new fire time,
 * and `active` holds notifications currently on screen (key to shown time).
 */
export interface NotificationLedger {
  fired: Record<string, number>;
  snoozed: Record<string, number>;
  active: Record<string, number>;
}

export interface AlertAction {
  action: NotificationActionId;
  title: string;
}

export interface PlannedAlert {
  key: string;
  kind: NotificationKind;
  entityId: string | null;
  title: string;
  body: string;
  destination: string;
  actions: AlertAction[];
  /** The (quiet-hour and snooze adjusted) moment this alert belongs to. */
  atMillis: number;
}

export interface PlanResult {
  alerts: PlannedAlert[];
  /** Active keys whose item is done, moved, deleted or switched off. */
  cancelKeys: string[];
}

export function emptyLedger(): NotificationLedger {
  return { fired: {}, snoozed: {}, active: {} };
}
