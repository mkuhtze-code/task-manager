import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  canUseFeature,
  resolveEntitlements,
  tierFromStripeStatus,
} from '../entitlements';
import { arePlanGatesOpen, PLAN_GATES_OPEN_FLAG } from '../planGates';
import { isOwnerAccount } from '../owner';
import {
  BILLING_CURRENCY,
  MONTHLY_TRIAL_DAYS,
  PLAN_PRICING,
  normalizeBillingInterval,
  trialDaysForInterval,
  yearlyDiscountPercent,
} from '../pricing';
import type { ProFeature } from '../types';

const FEATURES: ProFeature[] = ['jobs', 'meetings', 'travel', 'calendar'];

afterEach(() => vi.unstubAllEnvs());

describe('billing gate scenarios', () => {
  it('trial active: trialing keeps full access', () => {
    const mapped = tierFromStripeStatus('trialing');
    const ent = resolveEntitlements(mapped);
    expect(ent.isPro).toBe(true);
    expect(ent.billingStatus).toBe('trialing');
    expect(ent.isLapsed).toBe(false);
    expect(ent.readOnly).toBe(false);
    for (const feature of FEATURES) {
      expect(canUseFeature(ent, feature), feature).toBe(true);
    }
  });

  it('trial ended: Pro is locked and the account is lapsed', () => {
    const mapped = tierFromStripeStatus('incomplete_expired');
    const ent = resolveEntitlements(mapped);
    expect(ent.tier).toBe('free');
    expect(ent.isPro).toBe(false);
    expect(ent.isLapsed).toBe(true);
    expect(ent.readOnly).toBe(true);
    expect(ent.canUseJobs).toBe(false);
    expect(ent.canUseMeetings).toBe(false);
    expect(ent.canUseTravel).toBe(false);
    expect(ent.canUseCalendar).toBe(false);
  });

  it('subscribed: active premium keeps full access', () => {
    const ent = resolveEntitlements(tierFromStripeStatus('active'));
    expect(ent.isPro).toBe(true);
    expect(ent.isLapsed).toBe(false);
    expect(ent.readOnly).toBe(false);
    for (const feature of FEATURES) {
      expect(canUseFeature(ent, feature), feature).toBe(true);
    }
  });

  it('owner bypass: full access forever even when settings say free', () => {
    vi.stubEnv(PLAN_GATES_OPEN_FLAG, '');
    const byFlag = resolveEntitlements({
      accountTier: 'free',
      billingStatus: 'none',
      isOwner: true,
    });
    expect(byFlag.isOwner).toBe(true);
    expect(byFlag.isPro).toBe(true);
    expect(byFlag.tier).toBe('premium');
    expect(byFlag.readOnly).toBe(false);
    for (const feature of FEATURES) {
      expect(canUseFeature(byFlag, feature), feature).toBe(true);
    }
    expect(byFlag.canCreateTeam).toBe(true);

    // Server-only env fallback by user id; no email-based bypass exists.
    vi.stubEnv('DOKKIT_OWNER_USER_ID', 'owner-user-id');
    const byEnv = resolveEntitlements({
      accountTier: 'free',
      billingStatus: 'canceled',
      userId: 'owner-user-id',
    });
    expect(byEnv.isOwner).toBe(true);
    expect(byEnv.isPro).toBe(true);
    expect(byEnv.isLapsed).toBe(false);
    expect(byEnv.canUseJobs).toBe(true);

    const byEmail = resolveEntitlements({
      accountTier: 'free',
      billingStatus: 'canceled',
      // @ts-expect-error email is no longer an accepted input
      email: 'owner@example.com',
    });
    expect(byEmail.isOwner).toBe(false);

    expect(isOwnerAccount({ userId: 'someone-else' })).toBe(false);
    expect(isOwnerAccount({ userId: 'owner-user-id' })).toBe(true);
  });

  it('lapsed read-only: data stays readable but Pro writes are locked', () => {
    const ent = resolveEntitlements({
      accountTier: 'free',
      billingStatus: 'canceled',
    });
    expect(ent.isPro).toBe(false);
    expect(ent.isLapsed).toBe(true);
    expect(ent.readOnly).toBe(true);
    expect(ent.canUseJobs).toBe(false);
    expect(ent.canUseMeetings).toBe(false);
    expect(ent.canUseTravel).toBe(false);
    expect(ent.canUseCalendar).toBe(false);
    expect(ent.canCreateTeam).toBe(false);
  });

  it('gate is on by default', () => {
    delete process.env[PLAN_GATES_OPEN_FLAG];
    expect(arePlanGatesOpen()).toBe(false);
  });
});

describe('Dokkit pricing', () => {
  it('uses NZD with monthly $12 (14 day trial) and yearly $99', () => {
    expect(BILLING_CURRENCY).toBe('NZD');
    expect(PLAN_PRICING.month.amountCents).toBe(1200);
    expect(PLAN_PRICING.month.trialDays).toBe(MONTHLY_TRIAL_DAYS);
    expect(PLAN_PRICING.month.trialDays).toBe(14);
    expect(PLAN_PRICING.month.envKey).toBe('STRIPE_PRICE_MONTHLY');
    expect(PLAN_PRICING.year.amountCents).toBe(9900);
    expect(PLAN_PRICING.year.trialDays).toBe(0);
    expect(PLAN_PRICING.year.envKey).toBe('STRIPE_PRICE_YEARLY');
  });

  it('yearly is about 30% off twelve monthly payments', () => {
    expect(yearlyDiscountPercent()).toBe(31);
  });

  it('gives the trial only on the monthly plan and defaults to monthly', () => {
    expect(trialDaysForInterval('month')).toBe(14);
    expect(trialDaysForInterval('year')).toBe(0);
    expect(normalizeBillingInterval(undefined)).toBe('month');
    expect(normalizeBillingInterval('year')).toBe('year');
    expect(normalizeBillingInterval('nonsense')).toBe('month');
  });
});
