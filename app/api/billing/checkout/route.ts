import { NextRequest, NextResponse } from 'next/server';
import { verifyUser } from '@/lib/verifyUser';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import {
  appBaseUrl,
  getStripe,
  getStripePriceForInterval,
  isOwnerAccount,
  isStripeConfigured,
  normalizeBillingInterval,
  resolveEntitlements,
  trialDaysForInterval,
} from '@/lib/billing';

const BLOCKING_STATUSES = [
  'active',
  'trialing',
  'past_due',
  'unpaid',
  'incomplete',
] as const;

/**
 * Create Stripe Checkout for the monthly or yearly Dokkit plan.
 * Monthly includes a 14 day free trial; yearly is billed once a year.
 * Blocks if the account already has a non-terminal subscription (one sub per person)
 * or is the owner / trusted tester.
 */
export async function POST(req: NextRequest) {
  if (!isStripeConfigured()) {
    return NextResponse.json(
      { error: 'Billing is not configured yet.' },
      { status: 503 }
    );
  }

  const auth = await verifyUser(req);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const { data: ownerRow } = await supabaseAdmin
    .from('admins')
    .select('role')
    .eq('user_id', auth.userId)
    .maybeSingle();
  const isOwner = (ownerRow as { role?: unknown } | null)?.role === 'owner' ||
    isOwnerAccount({ userId: auth.userId });
  if (isOwner) {
    return NextResponse.json(
      {
        error: 'This is the Dokkit owner account. It already has full access.',
        code: 'owner_account',
      },
      { status: 409 }
    );
  }

  const body = await req.json().catch(() => ({}));
  const interval = normalizeBillingInterval(
    (body as { interval?: unknown } | null)?.interval
  );

  // Prefer local subscription rows (webhook source of truth)
  const { data: openSubs } = await supabaseAdmin
    .from('billing_subscriptions')
    .select('id, status')
    .eq('user_id', auth.userId)
    .in('status', [...BLOCKING_STATUSES])
    .limit(1);

  if (openSubs && openSubs.length > 0) {
    return NextResponse.json(
      {
        error: 'You already have a Dokkit subscription. Manage it from billing.',
        code: 'already_subscribed',
        usePortal: true,
      },
      { status: 409 }
    );
  }

  // Trusted tester / premium without a sub row — send to portal or account
  const { data: settings } = await supabaseAdmin
    .from('user_settings')
    .select('account_tier, billing_status')
    .eq('user_id', auth.userId)
    .maybeSingle();

  const ent = resolveEntitlements({
    accountTier: settings?.account_tier as string | undefined,
    billingStatus: settings?.billing_status as string | undefined,
    userId: auth.userId,
    isOwner,
  });

  if (ent.isPro) {
    return NextResponse.json(
      {
        error: 'Your account already has Dokkit access. Manage billing from Account.',
        code: 'already_entitled',
        usePortal: true,
      },
      { status: 409 }
    );
  }

  let priceId: string;
  try {
    priceId = getStripePriceForInterval(interval);
  } catch {
    return NextResponse.json(
      {
        error:
          interval === 'year'
            ? 'Yearly billing is not configured yet.'
            : 'Monthly billing is not configured yet.',
      },
      { status: 503 }
    );
  }

  const stripe = getStripe();
  const base = appBaseUrl();
  const trialDays = trialDaysForInterval(interval);

  const { data: existing } = await supabaseAdmin
    .from('billing_customers')
    .select('stripe_customer_id')
    .eq('user_id', auth.userId)
    .maybeSingle();

  let customerId = existing?.stripe_customer_id as string | undefined;

  if (!customerId) {
    const customer = await stripe.customers.create({
      email: auth.email || undefined,
      metadata: { supabase_user_id: auth.userId },
    });
    customerId = customer.id;
    await supabaseAdmin.from('billing_customers').upsert({
      user_id: auth.userId,
      stripe_customer_id: customerId,
      email: auth.email || null,
      updated_at: new Date().toISOString(),
    });
  }

  const session = await stripe.checkout.sessions.create({
    mode: 'subscription',
    customer: customerId,
    client_reference_id: auth.userId,
    metadata: { supabase_user_id: auth.userId, interval },
    subscription_data: {
      metadata: { supabase_user_id: auth.userId, interval },
      ...(trialDays > 0 ? { trial_period_days: trialDays } : {}),
    },
    line_items: [{ price: priceId, quantity: 1 }],
    // App routes are /account/billing (base URL must be the app origin, not marketing /app rewrite).
    success_url: `${base}/account/billing?checkout=success`,
    cancel_url: `${base}/account/billing?checkout=cancel`,
    allow_promotion_codes: true,
    billing_address_collection: 'auto',
    customer_update: { address: 'auto', name: 'auto' },
  });

  return NextResponse.json({ url: session.url, interval });
}
