import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { verifyUser } from '@/lib/verifyUser';
import { checkRateLimit } from '@/lib/ratelimit';
import { getStripe, isStripeConfigured } from '@/lib/billing';
import { logError } from '@/lib/logError';

// Every private bucket that stores objects under a `<userId>/` prefix.
const USER_STORAGE_BUCKETS = ['dokkit-media', 'inbound-email-attachments', 'travel-docs'] as const;

/**
 * Cancel all non-terminal Stripe subscriptions for a customer immediately.
 * Deleting an account must not leave the customer charged.
 */
async function cancelStripeSubscriptionsForUser(userId: string): Promise<{
  canceled: number;
  errors: string[];
}> {
  const errors: string[] = [];
  let canceled = 0;

  if (!isStripeConfigured()) {
    return { canceled: 0, errors: [] };
  }

  const { data: customer } = await supabaseAdmin
    .from('billing_customers')
    .select('stripe_customer_id')
    .eq('user_id', userId)
    .maybeSingle();

  const customerId = customer?.stripe_customer_id as string | undefined;
  if (!customerId) {
    return { canceled: 0, errors: [] };
  }

  try {
    const stripe = getStripe();
    const subs = await stripe.subscriptions.list({
      customer: customerId,
      status: 'all',
      limit: 100,
    });

    for (const sub of subs.data) {
      if (sub.status === 'canceled' || sub.status === 'incomplete_expired') {
        continue;
      }
      try {
        await stripe.subscriptions.cancel(sub.id, {
          invoice_now: false,
          prorate: true,
        });
        canceled += 1;
      } catch (e) {
        const msg = e instanceof Error ? e.message : 'cancel failed';
        errors.push(`${sub.id}: ${msg}`);
        await logError('server', 'account-delete-stripe-cancel', e, {
          subscriptionId: sub.id,
        });
      }
    }

    await supabaseAdmin
      .from('billing_subscriptions')
      .update({
        status: 'canceled',
        cancel_at_period_end: false,
        updated_at: new Date().toISOString(),
      })
      .eq('user_id', userId)
      .neq('status', 'canceled');
  } catch (e) {
    await logError('server', 'account-delete-stripe', e, { userId });
    errors.push(e instanceof Error ? e.message : 'stripe list failed');
  }

  return { canceled, errors };
}

/** Recursively remove every object under one user's prefix in a private bucket. */
async function removeBucketPrefix(bucket: string, userId: string): Promise<number> {
  let removed = 0;

  async function walk(prefix: string, depth: number): Promise<void> {
    if (depth > 6) return;
    const { data: entries, error } = await supabaseAdmin.storage
      .from(bucket)
      .list(prefix, { limit: 1000 });
    if (error) throw error;
    if (!entries?.length) return;

    const files: string[] = [];
    for (const entry of entries) {
      const path = `${prefix}/${entry.name}`;
      // Folder placeholders have no id; files have an id.
      if (!entry.id) {
        await walk(path, depth + 1);
      } else {
        files.push(path);
      }
    }
    for (let i = 0; i < files.length; i += 100) {
      const batch = files.slice(i, i + 100);
      const { error: removeError } = await supabaseAdmin.storage.from(bucket).remove(batch);
      if (removeError) throw removeError;
      removed += batch.length;
    }
  }

  try {
    await walk(userId, 0);
  } catch (e) {
    await logError('server', 'account-delete-storage', e, { userId, bucket });
  }
  return removed;
}

/** Best-effort remove of every user-owned storage prefix before auth delete. */
async function removeUserStorage(userId: string): Promise<void> {
  for (const bucket of USER_STORAGE_BUCKETS) {
    await removeBucketPrefix(bucket, userId);
  }
}

export async function POST(req: NextRequest) {
  const auth = await verifyUser(req);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const { allowed } = await checkRateLimit(`user:${auth.userId}:delete-account`);
  if (!allowed) {
    return NextResponse.json(
      { error: 'Too many requests, try again shortly.' },
      { status: 429 }
    );
  }

  // 1) Stop billing first — never delete auth while still subscribed.
  const stripeResult = await cancelStripeSubscriptionsForUser(auth.userId);
  if (stripeResult.errors.length > 0 && stripeResult.canceled === 0) {
    const { data: open } = await supabaseAdmin
      .from('billing_subscriptions')
      .select('id')
      .eq('user_id', auth.userId)
      .in('status', ['active', 'trialing', 'past_due', 'unpaid'])
      .limit(1);
    if (open && open.length > 0) {
      return NextResponse.json(
        {
          error:
            'Could not cancel your subscription. Please use Manage billing, then try again — or contact support@dokkit.space.',
        },
        { status: 502 }
      );
    }
  }

  // 2) Best-effort storage cleanup for every user bucket (cascade does not remove Storage objects).
  await removeUserStorage(auth.userId);

  // 3) Delete auth user — ON DELETE CASCADE clears owned rows.
  const { error } = await supabaseAdmin.auth.admin.deleteUser(auth.userId);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({
    ok: true,
    subscriptionsCanceled: stripeResult.canceled,
  });
}
