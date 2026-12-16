import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  canUseFeature,
  resolveEntitlements,
  tierFromStripeStatus,
} from '../entitlements';
import { PLAN_GATES_OPEN_FLAG } from '../planGates';

afterEach(() => vi.unstubAllEnvs());

describe('resolveEntitlements', () => {
  it('opens pro surfaces for free accounts while keeping their free billing state', () => {
    vi.stubEnv(PLAN_GATES_OPEN_FLAG, '');
    const e = resolveEntitlements({ accountTier: 'free', billingStatus: 'none' });
    expect(e.tier).toBe('free');
    expect(e.isPro).toBe(false);
    expect(e.canUseJobs).toBe(true);
    expect(e.canUseMeetings).toBe(true);
    expect(e.canUseTravel).toBe(true);
    expect(e.canUseCalendar).toBe(true);
    expect(e.canCreateTeam).toBe(true);
    expect(canUseFeature(e, 'jobs')).toBe(true);
  });

  it('free cannot use pro surfaces when the plan gate switch is closed', () => {
    vi.stubEnv(PLAN_GATES_OPEN_FLAG, 'false');
    const e = resolveEntitlements({ accountTier: 'free', billingStatus: 'none' });
    expect(e.isPro).toBe(false);
    expect(e.canUseJobs).toBe(false);
    expect(e.canUseMeetings).toBe(false);
    expect(e.canUseTravel).toBe(false);
    expect(e.canUseCalendar).toBe(false);
    expect(e.canCreateTeam).toBe(false);
  });

  it('premium can use all pro surfaces', () => {
    const e = resolveEntitlements({ accountTier: 'premium', billingStatus: 'active' });
    expect(e.isPro).toBe(true);
    expect(e.canUseJobs).toBe(true);
    expect(e.canUseMeetings).toBe(true);
    expect(e.canUseTravel).toBe(true);
    expect(e.canUseCalendar).toBe(true);
    expect(e.canCreateTeam).toBe(true);
  });

  it('trusted tester is pro', () => {
    const e = resolveEntitlements({ accountTier: 'trusted_tester' });
    expect(e.isPro).toBe(true);
    expect(canUseFeature(e, 'jobs')).toBe(true);
  });

  it('past_due keeps pro in grace', () => {
    const e = resolveEntitlements({ accountTier: 'premium', billingStatus: 'past_due' });
    expect(e.inBillingGrace).toBe(true);
    expect(e.canUseMeetings).toBe(true);
  });

  it('canceled free loses pro when the plan gate switch is closed', () => {
    vi.stubEnv(PLAN_GATES_OPEN_FLAG, 'false');
    const e = resolveEntitlements({
      accountTier: tierFromStripeStatus('canceled').accountTier,
      billingStatus: tierFromStripeStatus('canceled').billingStatus,
    });
    expect(e.isPro).toBe(false);
    expect(e.canUseJobs).toBe(false);
  });
});

describe('tierFromStripeStatus', () => {
  it('maps active to premium', () => {
    expect(tierFromStripeStatus('active').accountTier).toBe('premium');
  });
  it('maps canceled to free', () => {
    expect(tierFromStripeStatus('canceled').accountTier).toBe('free');
  });
});
