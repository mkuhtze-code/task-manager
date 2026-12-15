import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  TEAM_PLAN,
  canAddTeamMember,
  resolveTeamEntitlements,
} from '../entitlements';
import { PLAN_GATES_OPEN_FLAG } from '@/lib/billing/planGates';

afterEach(() => vi.unstubAllEnvs());

describe('team entitlements', () => {
  it('gives a free account one team with the plan seats by default', () => {
    vi.stubEnv(PLAN_GATES_OPEN_FLAG, '');
    const ent = resolveTeamEntitlements({
      accountTier: 'free',
      billingStatus: 'none',
    });

    expect(ent).toMatchObject({
      canCreateTeam: true,
      maxTeams: TEAM_PLAN.maxTeams,
      maxSeatsPerTeam: TEAM_PLAN.maxSeatsPerTeam,
      teamsRemaining: 1,
    });
    expect(
      canAddTeamMember({ entitlements: ent, activeSeats: 0 })
    ).toEqual({ allowed: true });
    expect(
      canAddTeamMember({ entitlements: ent, activeSeats: TEAM_PLAN.maxSeatsPerTeam })
    ).toEqual({ allowed: false, reason: 'seat_limit_reached' });
  });

  it('gives a free account no team and no seat when the plan gate switch is closed', () => {
    vi.stubEnv(PLAN_GATES_OPEN_FLAG, 'false');
    const ent = resolveTeamEntitlements({
      accountTier: 'free',
      billingStatus: 'none',
    });

    expect(ent).toMatchObject({
      canCreateTeam: false,
      maxTeams: 0,
      maxSeatsPerTeam: 0,
      teamsRemaining: 0,
    });
    expect(
      canAddTeamMember({ entitlements: ent, activeSeats: 0 })
    ).toEqual({ allowed: false, reason: 'no_team_plan' });
  });

  it('gives a paid account one team with the plan seats', () => {
    const ent = resolveTeamEntitlements({
      accountTier: 'premium',
      billingStatus: 'active',
    });

    expect(ent).toMatchObject({
      canCreateTeam: true,
      maxTeams: TEAM_PLAN.maxTeams,
      maxSeatsPerTeam: TEAM_PLAN.maxSeatsPerTeam,
      teamsRemaining: 1,
    });
  });

  it('treats a trusted tester the same as a paid account', () => {
    const ent = resolveTeamEntitlements({ accountTier: 'trusted_tester' });
    expect(ent.canCreateTeam).toBe(true);
    expect(ent.maxSeatsPerTeam).toBe(TEAM_PLAN.maxSeatsPerTeam);
  });

  it('keeps the team during a past-due grace window', () => {
    const ent = resolveTeamEntitlements({
      accountTier: 'premium',
      billingStatus: 'past_due',
    });
    expect(ent.canCreateTeam).toBe(true);
  });

  it('takes the team away when billing is canceled and the switch is closed', () => {
    vi.stubEnv(PLAN_GATES_OPEN_FLAG, 'false');
    const ent = resolveTeamEntitlements({
      accountTier: 'free',
      billingStatus: 'canceled',
    });
    expect(ent.canCreateTeam).toBe(false);
    expect(ent.maxSeatsPerTeam).toBe(0);
  });

  it('counts teams already in use and never reports a negative remainder', () => {
    expect(
      resolveTeamEntitlements({
        accountTier: 'premium',
        billingStatus: 'active',
        teamsInUse: 1,
      }).teamsRemaining
    ).toBe(0);
    expect(
      resolveTeamEntitlements({
        accountTier: 'premium',
        billingStatus: 'active',
        teamsInUse: 3,
      }).teamsRemaining
    ).toBe(0);
  });

  it('allows a seat only while the active count is under the plan limit', () => {
    const ent = resolveTeamEntitlements({
      accountTier: 'premium',
      billingStatus: 'active',
    });

    expect(canAddTeamMember({ entitlements: ent, activeSeats: 4 })).toEqual({
      allowed: true,
    });
    expect(canAddTeamMember({ entitlements: ent, activeSeats: 5 })).toEqual({
      allowed: false,
      reason: 'seat_limit_reached',
    });
  });
});
