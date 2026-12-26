import { supabaseAdmin } from '@/lib/supabaseAdmin';
import webpush, { HIGH_PRIORITY_OPTIONS } from '@/lib/webpush';
import { logError } from '@/lib/logError';
import { deliverFcmToUser } from '@/lib/fcm/deliverToUser';
import type { WebPushMessage } from '@/lib/fcm/send';

export interface WebDeliveryResult {
  attempted: number;
  sent: number;
}

/**
 * Delivers one notification to a user's web push destinations: FCM web
 * tokens first, then legacy VAPID subscriptions as a fallback. Never throws
 * for a single failed subscription; returns how many were delivered.
 */
export async function deliverWebNotification(
  userId: string,
  message: Omit<WebPushMessage, 'token'>
): Promise<WebDeliveryResult> {
  let attempted = 0;
  let sent = 0;

  const fcm = await deliverFcmToUser(userId, message);
  attempted += fcm.attempted;
  sent += fcm.sent;

  if (sent > 0) return { attempted, sent };

  // Skip the legacy VAPID path when its keys are not configured, instead of
  // letting web-push throw for every subscription.
  if (!process.env.VAPID_SUBJECT || !process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || !process.env.VAPID_PRIVATE_KEY) {
    return { attempted, sent };
  }

  const { data: subs } = await supabaseAdmin
    .from('push_subscriptions')
    .select('*')
    .eq('user_id', userId);

  if (!subs || subs.length === 0) return { attempted, sent };

  const payload = JSON.stringify({
    title: message.title,
    body: message.body,
    destination: message.destination ?? null,
    type: message.type ?? null,
    entityId: message.entityId ?? null,
    tag: message.tag ?? null,
    actions: message.actions ?? [],
    actionToken: message.actionToken ?? null,
    silent: !!message.silent,
  });

  const results = await Promise.allSettled(
    subs.map((sub) =>
      webpush
        .sendNotification(
          { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
          payload,
          HIGH_PRIORITY_OPTIONS
        )
        .catch((err) => {
          throw { err, subId: sub.id };
        })
    )
  );

  attempted += results.length;
  const failures = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
  for (const failure of failures) {
    const { err, subId } = (failure.reason || {}) as { err?: { statusCode?: number; body?: string }; subId?: string };
    const statusCode = err?.statusCode;
    if (statusCode === 404 || statusCode === 410) {
      await supabaseAdmin.from('push_subscriptions').delete().eq('id', subId);
    }
    await logError(
      'server',
      'notifications:push',
      err || failure.reason,
      { statusCode, subId },
      userId
    );
  }
  sent += results.length - failures.length;
  return { attempted, sent };
}
