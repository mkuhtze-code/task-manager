import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { hasOAuthClientIdClaim } from '@/lib/oauthAccessToken';
import webpush, { HIGH_PRIORITY_OPTIONS } from '@/lib/webpush';
import { logError } from '@/lib/logError';

async function notifyAdminsOnce(userId: string, email: string | null) {
  const { data: claimed, error: claimError } = await supabaseAdmin
    .from('account_status')
    .update({ admin_notified_at: new Date().toISOString() })
    .eq('user_id', userId)
    .is('admin_notified_at', null)
    .select('user_id');

  if (claimError || !claimed?.length) return;

  const { data: admins } = await supabaseAdmin.from('admins').select('user_id');
  const adminIds = (admins || []).map((admin) => admin.user_id);
  if (adminIds.length === 0) return;

  const { data: subscriptions } = await supabaseAdmin
    .from('push_subscriptions')
    .select('id, endpoint, p256dh, auth')
    .in('user_id', adminIds);

  const payload = JSON.stringify({
    title: 'New Dokkit user',
    body: `${email || 'A new user'} has joined Dokkit.`,
    silent: false,
  });

  await Promise.all((subscriptions || []).map(async (subscription) => {
    try {
      await webpush.sendNotification(
        { endpoint: subscription.endpoint, keys: { p256dh: subscription.p256dh, auth: subscription.auth } },
        payload,
        HIGH_PRIORITY_OPTIONS
      );
    } catch (error: any) {
      if (error?.statusCode === 404 || error?.statusCode === 410) {
        await supabaseAdmin.from('push_subscriptions').delete().eq('id', subscription.id);
      }
      await logError('server', 'account-initialize:admin-push', error, { userId, subscriptionId: subscription.id }, userId);
    }
  }));
}

export async function POST(req: NextRequest) {
  const authHeader = req.headers.get('authorization');
  const token = authHeader?.replace(/^Bearer\s+/i, '');
  if (!token) return NextResponse.json({ error: 'Missing authorization token' }, { status: 401 });
  if (hasOAuthClientIdClaim(token)) return NextResponse.json({ error: 'OAuth client tokens are only accepted by the Dokkit MCP endpoint.' }, { status: 403 });

  const { data, error: authError } = await supabaseAdmin.auth.getUser(token);
  if (authError || !data.user) {
    return NextResponse.json({ error: 'Invalid or expired session' }, { status: 401 });
  }

  const userId = data.user.id;
  const email = data.user.email ?? null;

  // A suspended or terminated account must not re-initialise itself. A new
  // user has no status row yet and is allowed to create their active row.
  const { data: existingStatus, error: existingStatusError } = await supabaseAdmin
    .from('account_status')
    .select('status')
    .eq('user_id', userId)
    .maybeSingle();
  if (existingStatusError) {
    return NextResponse.json({ error: 'Could not verify account access' }, { status: 503 });
  }
  if (existingStatus && existingStatus.status !== 'active') {
    return NextResponse.json({ error: 'This account is no longer active' }, { status: 403 });
  }

  // Open signup: every successfully authenticated Supabase user receives
  // an active Dokkit account on first initialization. Admins retain the
  // ability to change account status afterwards.
  const { error: statusError } = await supabaseAdmin
    .from('account_status')
    .upsert({ user_id: userId, status: 'active' }, { onConflict: 'user_id', ignoreDuplicates: true });
  if (statusError) return NextResponse.json({ error: 'Could not initialize account' }, { status: 500 });

  const { error: insertError } = await supabaseAdmin
    .from('user_settings')
    .upsert({ user_id: userId }, { onConflict: 'user_id', ignoreDuplicates: true });
  if (insertError) return NextResponse.json({ error: 'Could not initialize account' }, { status: 500 });

  const { data: settings, error: settingsError } = await supabaseAdmin
    .from('user_settings')
    .select('onboarded')
    .eq('user_id', userId)
    .single();
  if (settingsError || !settings) return NextResponse.json({ error: 'Could not load account settings' }, { status: 500 });

  await notifyAdminsOnce(userId, email);
  return NextResponse.json({ onboarded: settings.onboarded });
}
