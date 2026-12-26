import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { logError } from '@/lib/logError';
import {
  getActionSecret,
  verifyNotificationActionToken,
} from '@/lib/notifications/actionToken';
import { SNOOZE_MS } from '@/lib/notifications/planner';

export const dynamic = 'force-dynamic';

type ActionBody = {
  token?: unknown;
  action?: unknown;
};

/**
 * Handles Done and Snooze button taps from a web push notification, without
 * needing an open app session. The request carries a short-lived HMAC token
 * that was placed in the notification by the server tick; the token names
 * the user, item and dedupe key, and is verified before anything is written.
 */
export async function POST(req: NextRequest) {
  const secret = getActionSecret();
  if (!secret) {
    return NextResponse.json(
      { ok: false, error: 'Notification actions are not configured.' },
      { status: 503 }
    );
  }

  let body: ActionBody;
  try {
    body = (await req.json()) as ActionBody;
  } catch {
    return NextResponse.json({ ok: false, error: 'Bad request' }, { status: 400 });
  }

  const token = typeof body.token === 'string' ? body.token : '';
  const action = typeof body.action === 'string' ? body.action : '';
  if (!token || !action) {
    return NextResponse.json({ ok: false, error: 'Bad request' }, { status: 400 });
  }

  const payload = verifyNotificationActionToken(token, secret);
  if (!payload) {
    return NextResponse.json({ ok: false, error: 'Link expired' }, { status: 401 });
  }

  const now = new Date();
  const nowIso = now.toISOString();

  if (action === 'done') {
    if (payload.kind === 'task' || payload.kind === 'incoming') {
      const { error } = await supabaseAdmin
        .from('tasks')
        .update({ status: 'done', started_at: null, completed_at: nowIso })
        .eq('id', payload.eid)
        .eq('user_id', payload.u);
      if (error) {
        await logError('server', 'notifications:action:done', error, { key: payload.k }, payload.u);
        return NextResponse.json({ ok: false, error: 'Could not update the task.' }, { status: 500 });
      }
    } else if (payload.kind === 'meeting') {
      const { error } = await supabaseAdmin
        .from('meetings')
        .update({ status: 'completed' })
        .eq('id', payload.eid)
        .eq('user_id', payload.u);
      if (error) {
        await logError('server', 'notifications:action:done', error, { key: payload.k }, payload.u);
        return NextResponse.json({ ok: false, error: 'Could not update the meeting.' }, { status: 500 });
      }
    } else {
      return NextResponse.json({ ok: false, error: 'This alert has no Done action.' }, { status: 400 });
    }

    await supabaseAdmin
      .from('notification_ledger')
      .delete()
      .eq('user_id', payload.u)
      .eq('dedupe_key', payload.k);

    return NextResponse.json({ ok: true, action: 'done' });
  }

  if (action === 'snooze-short' || action === 'snooze-later') {
    if (payload.kind !== 'task' && payload.kind !== 'meeting') {
      return NextResponse.json({ ok: false, error: 'This alert cannot be snoozed.' }, { status: 400 });
    }
    const delay =
      action === 'snooze-short' ? SNOOZE_MS[payload.kind].short : SNOOZE_MS[payload.kind].later;
    const until = new Date(now.getTime() + delay);
    const { error } = await supabaseAdmin
      .from('notification_ledger')
      .upsert(
        {
          user_id: payload.u,
          dedupe_key: payload.k,
          kind: payload.kind,
          entity_id: payload.eid,
          snoozed_until: until.toISOString(),
          active: false,
          updated_at: nowIso,
        },
        { onConflict: 'user_id,dedupe_key' }
      );
    if (error) {
      await logError('server', 'notifications:action:snooze', error, { key: payload.k }, payload.u);
      return NextResponse.json({ ok: false, error: 'Could not snooze this alert.' }, { status: 500 });
    }
    return NextResponse.json({ ok: true, action, until: until.toISOString() });
  }

  return NextResponse.json({ ok: false, error: 'Unknown action' }, { status: 400 });
}
