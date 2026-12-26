import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { logError } from '@/lib/logError';
import {
  markCancelled,
  markShown,
  planNotifications,
} from '@/lib/notifications/planner';
import {
  NOTIFICATION_SETTINGS_COLUMNS,
  settingsFromRow,
} from '@/lib/notifications/settings';
import { getActionSecret, signNotificationActionToken } from '@/lib/notifications/actionToken';
import { deliverWebNotification } from '@/lib/notifications/deliver';
import type {
  NotificationLedger,
  NotificationMeeting,
  NotificationTask,
} from '@/lib/notifications/types';

const LEDGER_RETENTION_MS = 14 * 24 * 60 * 60 * 1000;

function safeZone(value: unknown): string {
  if (typeof value !== 'string' || !value.trim()) return 'UTC';
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    return value;
  } catch {
    return 'UTC';
  }
}

function millis(value: unknown): number | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  const t = new Date(value).getTime();
  return Number.isFinite(t) ? t : null;
}

function text(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed && trimmed !== 'null' ? trimmed : null;
}

export interface NotificationTickResult {
  users: number;
  sent: number;
  cancelled: number;
  skipped?: string;
}

/**
 * One pass of the web notification planner: finds every user with a web push
 * destination, plans their due alerts with the shared pure rules, cancels
 * stale ones, delivers the rest, and records what fired in the ledger.
 *
 * Runs from the existing cron endpoint (check-task-timers), so no new cron
 * job or environment variable is needed. If the notification columns are not
 * migrated yet, the tick reports `skipped` and leaves everything else alone.
 */
export async function runNotificationTick(
  options: { now?: Date } = {}
): Promise<NotificationTickResult> {
  const now = options.now ?? new Date();
  const nowMs = now.getTime();
  const admin = supabaseAdmin;

  const [{ data: fcmRows, error: fcmError }, { data: vapidRows, error: vapidError }] =
    await Promise.all([
      admin.from('fcm_web_tokens').select('user_id').eq('revoked', false),
      admin.from('push_subscriptions').select('user_id'),
    ]);

  if (fcmError) await logError('server', 'notifications:tick:tokens', fcmError);
  if (vapidError) await logError('server', 'notifications:tick:vapid', vapidError);

  const userIds = Array.from(
    new Set(
      [...(fcmRows || []), ...(vapidRows || [])]
        .map((row) => (row as { user_id?: string }).user_id)
        .filter((id): id is string => typeof id === 'string' && id.length > 0)
    )
  );

  const result: NotificationTickResult = { users: userIds.length, sent: 0, cancelled: 0 };
  const secret = getActionSecret();

  for (const userId of userIds) {
    try {
      const { data: settingsRow, error: settingsError } = await admin
        .from('user_settings')
        .select(`timezone,${NOTIFICATION_SETTINGS_COLUMNS}`)
        .eq('user_id', userId)
        .maybeSingle();

      if (settingsError) {
        // Migration not applied yet on this deployment: leave reminders off
        // until the database has the notification columns.
        if (settingsError.code === '42703' || settingsError.code === 'PGRST204') {
          result.skipped = 'notification settings columns are not migrated';
          return result;
        }
        await logError('server', 'notifications:tick:settings', settingsError, {}, userId);
        continue;
      }

      const settings = settingsFromRow(settingsRow as Record<string, unknown> | null);
      const zone = safeZone((settingsRow as { timezone?: unknown } | null)?.timezone);

      const [
        { data: taskRows, error: taskError },
        { data: meetingRows, error: meetingError },
        { data: ledgerRows, error: ledgerError },
      ] = await Promise.all([
          admin
            .from('tasks')
            .select(
              'id,text,status,due_today,due_date,surface_date,intended_time,created_at,team_offer_id,team_offer_acknowledged_at'
            )
            .eq('user_id', userId)
            .neq('status', 'done')
            .limit(500),
          admin
            .from('meetings')
            .select('id,text,start_time,duration_mins,kind,status,source')
            .eq('user_id', userId)
            .in('status', ['scheduled', 'tentative'])
            .neq('source', 'outlook')
            .gte('start_time', new Date(nowMs - 36 * 60 * 60 * 1000).toISOString())
            .limit(200),
          admin
            .from('notification_ledger')
            .select('dedupe_key,kind,entity_id,fired_at,snoozed_until,active')
            .eq('user_id', userId),
        ]);

      if (ledgerError) {
        if (ledgerError.code === '42P01' || ledgerError.code === 'PGRST205') {
          result.skipped = 'notification ledger table is not migrated';
          return result;
        }
        await logError('server', 'notifications:tick:ledger-read', ledgerError, {}, userId);
        continue;
      }
      if (taskError) await logError('server', 'notifications:tick:tasks', taskError, {}, userId);
      if (meetingError) await logError('server', 'notifications:tick:meetings', meetingError, {}, userId);

      const tasks: NotificationTask[] = (taskRows || []).map((row) => {
        const r = row as Record<string, unknown>;
        return {
          id: String(r.id),
          text: String(r.text || 'Task'),
          status: String(r.status || 'pending'),
          dueToday: r.due_today === true,
          dueDate: text(r.due_date),
          surfaceDate: text(r.surface_date),
          intendedTime: text(r.intended_time),
          createdAtMillis: millis(r.created_at),
          teamOfferId: text(r.team_offer_id),
          teamOfferAcknowledged: !!r.team_offer_acknowledged_at,
        };
      });

      const meetings: NotificationMeeting[] = (meetingRows || []).map((row) => {
        const r = row as Record<string, unknown>;
        return {
          id: String(r.id),
          text: String(r.text || 'Meeting'),
          startAtMillis: millis(r.start_time),
          durationMins: Number(r.duration_mins) || 0,
          kind: text(r.kind),
          status: text(r.status),
          source: text(r.source),
        };
      });

      const ledger: NotificationLedger = { fired: {}, snoozed: {}, active: {} };
      for (const row of ledgerRows || []) {
        const r = row as Record<string, unknown>;
        const key = String(r.dedupe_key || '');
        if (!key) continue;
        const firedAt = millis(r.fired_at);
        const snoozedUntil = millis(r.snoozed_until);
        if (firedAt != null) ledger.fired[key] = firedAt;
        if (snoozedUntil != null) ledger.snoozed[key] = snoozedUntil;
        if (r.active === true) ledger.active[key] = firedAt ?? nowMs;
      }

      const plan = planNotifications(nowMs, zone, settings, tasks, meetings, ledger);

      for (const key of plan.cancelKeys) {
        await deliverWebNotification(userId, {
          title: '',
          body: '',
          type: 'cancel',
          tag: key,
          silent: true,
        });
        await admin
          .from('notification_ledger')
          .delete()
          .eq('user_id', userId)
          .eq('dedupe_key', key);
        result.cancelled += 1;
      }

      let nextLedger = markCancelled(ledger, plan.cancelKeys);

      for (const alert of plan.alerts) {
        const canAct = alert.actions.length > 0 && !!alert.entityId && !!secret;
        const actions = canAct ? alert.actions : [];
        const actionToken =
          canAct && secret && alert.entityId
            ? signNotificationActionToken(
                {
                  u: userId,
                  k: alert.key,
                  kind: alert.kind,
                  eid: alert.entityId,
                },
                secret,
                Math.floor(nowMs / 1000)
              )
            : undefined;

        const delivered = await deliverWebNotification(userId, {
          title: alert.title,
          body: alert.body,
          destination: alert.destination,
          type: alert.kind,
          entityId: alert.entityId ?? undefined,
          tag: alert.key,
          actions,
          actionToken,
          silent: settings.notificationStyle === 'silent',
        });

        if (delivered.sent <= 0) continue;

        nextLedger = markShown(nextLedger, nowMs, alert);
        const { error: upsertError } = await admin
          .from('notification_ledger')
          .upsert(
            {
              user_id: userId,
              dedupe_key: alert.key,
              kind: alert.kind,
              entity_id: alert.entityId,
              fired_at: new Date(nowMs).toISOString(),
              snoozed_until: null,
              active: true,
              updated_at: new Date(nowMs).toISOString(),
            },
            { onConflict: 'user_id,dedupe_key' }
          );
        if (upsertError) {
          await logError('server', 'notifications:tick:ledger', upsertError, { key: alert.key }, userId);
        }
        result.sent += 1;
      }

      await admin
        .from('notification_ledger')
        .delete()
        .eq('user_id', userId)
        .eq('active', false)
        .is('snoozed_until', null)
        .lt('fired_at', new Date(nowMs - LEDGER_RETENTION_MS).toISOString());
    } catch (error) {
      await logError('server', 'notifications:tick', error, {}, userId);
    }
  }

  return result;
}
