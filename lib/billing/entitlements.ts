import type {
  AccountTier,
  BillingStatus,
  Entitlements,
  ProFeature,
} from './types';
import { arePlanGatesOpen } from './planGates';
import { isOwnerAccount } from './owner';

const PRO_TIERS: AccountTier[] = ['premium', 'trusted_tester'];
const ACTIVE_BILLING: BillingStatus[] = ['active', 'trialing'];
const LAPSED_BILLING: BillingStatus[] = [
  'canceled',
  'unpaid',
  'inactive',
  'incomplete',
];

/**
 * Derive what the user may do. Prefer server-maintained account_tier;
 * billing_status refines grace for past_due.
 * Single source of truth for Free vs Dokkit (Pro) surfaces.
 *
 * Owner bypass: the owner account always gets full Pro access, even when the
 * billing gate is on and the account row says free. Ownership is granted by
 * public.admins.role (passed as isOwner) or the server-only env fallback.
 */
export function resolveEntitlements(input: {
  accountTier?: string | null;
  billingStatus?: string | null;
  userId?: string | null;
  isOwner?: boolean;
}): Entitlements {
  const tier = normalizeTier(input.accountTier);
  const billingStatus = normalizeBillingStatus(input.billingStatus);
  const isOwner = input.isOwner === true || isOwnerAccount({ userId: input.userId });

  if (isOwner) {
    return {
      tier: 'premium',
      billingStatus,
      isPro: true,
      isOwner: true,
      isLapsed: false,
      readOnly: false,
      canUseJobs: true,
      canUseMeetings: true,
      canUseTravel: true,
      canUseCalendar: true,
      canCreateTeam: true,
      inBillingGrace: false,
    };
  }

  const inBillingGrace = billingStatus === 'past_due';
  const isPro =
    PRO_TIERS.includes(tier) ||
    ACTIVE_BILLING.includes(billingStatus) ||
    inBillingGrace;

  // The plan gate switch opens each gated capability without changing the
  // account's billing state. `isPro` stays the billing truth so checkout,
  // summaries and the direct subscription page keep working for free users.
  const canUseProSurfaces = isPro || arePlanGatesOpen();
  const isLapsed = !isPro && LAPSED_BILLING.includes(billingStatus);

  return {
    tier,
    billingStatus,
    isPro,
    isOwner: false,
    isLapsed,
    // Data is never deleted. A lapsed or free account can still read and
    // export existing items and capture to Today; only Pro writes are locked.
    readOnly: !isPro,
    canUseJobs: canUseProSurfaces,
    canUseMeetings: canUseProSurfaces,
    canUseTravel: canUseProSurfaces,
    canUseCalendar: canUseProSurfaces,
    canCreateTeam: canUseProSurfaces,
    inBillingGrace,
  };
}

export function canUseFeature(
  ent: Entitlements,
  feature: ProFeature
): boolean {
  switch (feature) {
    case 'jobs':
      return ent.canUseJobs;
    case 'meetings':
      return ent.canUseMeetings;
    case 'travel':
      return ent.canUseTravel;
    case 'calendar':
      return ent.canUseCalendar;
    default:
      return false;
  }
}

function normalizeTier(raw?: string | null): AccountTier {
  if (raw === 'premium' || raw === 'trusted_tester' || raw === 'free') return raw;
  return 'free';
}

function normalizeBillingStatus(raw?: string | null): BillingStatus {
  const allowed: BillingStatus[] = [
    'none',
    'active',
    'trialing',
    'past_due',
    'canceled',
    'unpaid',
    'incomplete',
    'inactive',
  ];
  if (raw && (allowed as string[]).includes(raw)) return raw as BillingStatus;
  return 'none';
}

/** Map Stripe subscription status → account_tier + billing_status fields. */
export function tierFromStripeStatus(status: string): {
  accountTier: AccountTier;
  billingStatus: BillingStatus;
} {
  switch (status) {
    case 'active':
      return { accountTier: 'premium', billingStatus: 'active' };
    case 'trialing':
      return { accountTier: 'premium', billingStatus: 'trialing' };
    case 'past_due':
      return { accountTier: 'premium', billingStatus: 'past_due' };
    case 'canceled':
    case 'unpaid':
    case 'incomplete':
    case 'incomplete_expired':
      return {
        accountTier: 'free',
        billingStatus: status === 'canceled' ? 'canceled' : 'inactive',
      };
    default:
      return { accountTier: 'free', billingStatus: 'none' };
  }
}
