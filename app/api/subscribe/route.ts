import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { verifyUser } from '@/lib/verifyUser';
import { checkRateLimit } from '@/lib/ratelimit';

export async function POST(req: NextRequest) {
  const auth = await verifyUser(req);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const { allowed } = await checkRateLimit(`user:${auth.userId}:subscribe`);
  if (!allowed) {
    return NextResponse.json({ error: 'Too many requests, try again shortly.' }, { status: 429 });
  }

  const body = await req.json().catch(() => null);
  const subscription = body?.subscription;
  const endpoint =
    typeof subscription?.endpoint === 'string' ? subscription.endpoint.trim() : '';
  const p256dh =
    typeof subscription?.keys?.p256dh === 'string' ? subscription.keys.p256dh.trim() : '';
  const authKey =
    typeof subscription?.keys?.auth === 'string' ? subscription.keys.auth.trim() : '';

  if (!endpoint || !p256dh || !authKey) {
    return NextResponse.json({ error: 'Missing subscription details' }, { status: 400 });
  }

  // Do not allow one account to take over another account's endpoint.
  const { data: existing, error: existingError } = await supabaseAdmin
    .from('push_subscriptions')
    .select('user_id')
    .eq('endpoint', endpoint)
    .maybeSingle();
  if (existingError) {
    return NextResponse.json({ error: 'Could not save this subscription.' }, { status: 500 });
  }
  if (existing && existing.user_id !== auth.userId) {
    return NextResponse.json({ error: 'This device subscription cannot be claimed.' }, { status: 409 });
  }

  const { error } = await supabaseAdmin.from('push_subscriptions').upsert(
    {
      user_id: auth.userId,
      endpoint,
      p256dh,
      auth: authKey,
    },
    { onConflict: 'endpoint' }
  );

  if (error) {
    return NextResponse.json({ error: 'Could not save this subscription.' }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}

export async function DELETE(req: NextRequest) {
  const auth = await verifyUser(req);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const { allowed } = await checkRateLimit(`user:${auth.userId}:unsubscribe`);
  if (!allowed) {
    return NextResponse.json({ error: 'Too many requests, try again shortly.' }, { status: 429 });
  }

  let body: { endpoint?: unknown } | null = null;
  try {
    body = await req.json();
  } catch {
    body = null;
  }
  const endpoint = typeof body?.endpoint === 'string' ? body.endpoint.trim() : '';
  if (!endpoint) {
    return NextResponse.json({ error: 'Missing subscription endpoint' }, { status: 400 });
  }

  const { error } = await supabaseAdmin
    .from('push_subscriptions')
    .delete()
    .eq('user_id', auth.userId)
    .eq('endpoint', endpoint);

  if (error) {
    return NextResponse.json({ error: 'Could not remove this subscription.' }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}
