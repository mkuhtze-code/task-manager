import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  PLAN_GATES_OPEN_FLAG,
  arePlanGatesOpen,
  hasProAccess,
} from '../planGates';
import {
  canUseFeature,
  resolveEntitlements,
  tierFromStripeStatus,
} from '../entitlements';
import type { ProFeature } from '../types';

const FEATURES: ProFeature[] = ['jobs', 'meetings', 'travel', 'calendar'];

afterEach(() => vi.unstubAllEnvs());

describe('plan gate switch', () => {
  it('defaults to closed (billing gate on) when the flag is not set', () => {
    vi.stubEnv(PLAN_GATES_OPEN_FLAG, '');
    expect(arePlanGatesOpen()).toBe(false);
    vi.unstubAllEnvs();
    delete process.env[PLAN_GATES_OPEN_FLAG];
    expect(arePlanGatesOpen()).toBe(false);
  });

  it('opens only for truthy values', () => {
    for (const value of ['true', '1', 'on', 'yes']) {
      vi.stubEnv(PLAN_GATES_OPEN_FLAG, value);
      expect(arePlanGatesOpen(), value).toBe(true);
    }
  });

  it('stays closed for false, 0, off or no', () => {
    for (const value of ['false', '0', 'off', 'no', ' FALSE ']) {
      vi.stubEnv(PLAN_GATES_OPEN_FLAG, value);
      expect(arePlanGatesOpen(), value).toBe(false);
    }
  });

  it('closes every surface for a free account by default', () => {
    vi.stubEnv(PLAN_GATES_OPEN_FLAG, '');
    const ent = resolveEntitlements({ accountTier: 'free', billingStatus: 'none' });

    expect(ent.tier).toBe('free');
    expect(ent.isPro).toBe(false);
    expect(ent.isOwner).toBe(false);

    expect(ent.canUseJobs).toBe(false);
    expect(ent.canUseMeetings).toBe(false);
    expect(ent.canUseTravel).toBe(false);
    expect(ent.canUseCalendar).toBe(false);
    expect(ent.canCreateTeam).toBe(false);
    for (const feature of FEATURES) {
      expect(canUseFeature(ent, feature), feature).toBe(false);
    }
    expect(hasProAccess(ent)).toBe(false);
  });

  it('opens every gated surface when the switch is true', () => {
    vi.stubEnv(PLAN_GATES_OPEN_FLAG, 'true');
    const ent = resolveEntitlements({ accountTier: 'free', billingStatus: 'none' });

    // Billing truth is unchanged.
    expect(ent.tier).toBe('free');
    expect(ent.isPro).toBe(false);

    expect(ent.canUseJobs).toBe(true);
    expect(ent.canUseMeetings).toBe(true);
    expect(ent.canUseTravel).toBe(true);
    expect(ent.canUseCalendar).toBe(true);
    expect(ent.canCreateTeam).toBe(true);
    for (const feature of FEATURES) {
      expect(canUseFeature(ent, feature), feature).toBe(true);
    }
    expect(hasProAccess(ent)).toBe(true);
  });

  it('locks a canceled free account while the switch is closed', () => {
    const canceled = tierFromStripeStatus('canceled');
    const ent = resolveEntitlements(canceled);

    expect(ent.isPro).toBe(false);
    expect(ent.isLapsed).toBe(true);
    expect(ent.readOnly).toBe(true);
    expect(ent.canUseJobs).toBe(false);
    expect(ent.canUseMeetings).toBe(false);
    expect(ent.canUseTravel).toBe(false);
    expect(ent.canUseCalendar).toBe(false);
  });

  it('keeps paid, trusted tester and grace access when the switch is closed', () => {
    for (const input of [
      { accountTier: 'premium', billingStatus: 'active' },
      { accountTier: 'trusted_tester', billingStatus: 'none' },
      { accountTier: 'premium', billingStatus: 'past_due' },
    ]) {
      const ent = resolveEntitlements(input);
      expect(ent.isPro, JSON.stringify(input)).toBe(true);
      expect(ent.canUseJobs, JSON.stringify(input)).toBe(true);
      expect(ent.canUseMeetings, JSON.stringify(input)).toBe(true);
      expect(ent.canUseTravel, JSON.stringify(input)).toBe(true);
      expect(ent.canUseCalendar, JSON.stringify(input)).toBe(true);
      expect(ent.canCreateTeam, JSON.stringify(input)).toBe(true);
      expect(hasProAccess(ent), JSON.stringify(input)).toBe(true);
    }
  });
});
