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
  it('defaults to open when the flag is not set', () => {
    vi.stubEnv(PLAN_GATES_OPEN_FLAG, '');
    expect(arePlanGatesOpen()).toBe(true);
  });

  it('stays open for truthy values', () => {
    for (const value of ['true', '1', 'on', 'yes']) {
      vi.stubEnv(PLAN_GATES_OPEN_FLAG, value);
      expect(arePlanGatesOpen(), value).toBe(true);
    }
  });

  it('closes when the flag is false, 0, off or no', () => {
    for (const value of ['false', '0', 'off', 'no', ' FALSE ']) {
      vi.stubEnv(PLAN_GATES_OPEN_FLAG, value);
      expect(arePlanGatesOpen(), value).toBe(false);
    }
  });

  it('opens every formerly gated surface for a free account by default', () => {
    vi.stubEnv(PLAN_GATES_OPEN_FLAG, '');
    const ent = resolveEntitlements({ accountTier: 'free', billingStatus: 'none' });

    // Billing truth is unchanged.
    expect(ent.tier).toBe('free');
    expect(ent.isPro).toBe(false);

    // Every plan-gated capability is open.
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

  it('opens a canceled free account too while the switch is open', () => {
    vi.stubEnv(PLAN_GATES_OPEN_FLAG, '');
    const canceled = tierFromStripeStatus('canceled');
    const ent = resolveEntitlements(canceled);

    expect(ent.isPro).toBe(false);
    expect(ent.canUseJobs).toBe(true);
    expect(ent.canUseMeetings).toBe(true);
    expect(ent.canUseTravel).toBe(true);
    expect(ent.canUseCalendar).toBe(true);
  });

  it('closes every surface flag for free accounts when the switch is false', () => {
    vi.stubEnv(PLAN_GATES_OPEN_FLAG, 'false');
    const ent = resolveEntitlements({ accountTier: 'free', billingStatus: 'none' });

    expect(ent.isPro).toBe(false);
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

  it('keeps paid, trusted tester and grace access when the switch is false', () => {
    vi.stubEnv(PLAN_GATES_OPEN_FLAG, 'false');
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
