/**
 * Team entitlements.
 *
 * One plan for now: a paid account may hold one team with five active seats.
 * Seats are a counted entitlement, not a billing object — no Stripe path is
 * involved. PR 16 can change the numbers in one place.
 *
 * Both values are provisional and live here so the read model and any later UI
 * ask the same source.
 */

import { resolveEntitlements } from '@/lib/billing/entitlements';

export const TEAM_PLAN = {
  maxTeams: 1,
  maxSeatsPerTeam: 5,
} as const;

export interface TeamEntitlements {
  canCreateTeam: boolean;
  maxTeams: number;
  maxSeatsPerTeam: number;
  /** How many more teams this person may create now. Never negative. */
  teamsRemaining: number;
}

export function resolveTeamEntitlements(input: {
  accountTier?: string | null;
  billingStatus?: string | null;
  teamsInUse?: number;
}): TeamEntitlements {
  const base = resolveEntitlements({
    accountTier: input.accountTier,
    billingStatus: input.billingStatus,
  });
  const teamsInUse = Math.max(0, Math.floor(input.teamsInUse ?? 0));
  const maxTeams = base.canCreateTeam ? TEAM_PLAN.maxTeams : 0;
  return {
    canCreateTeam: base.canCreateTeam,
    maxTeams,
    maxSeatsPerTeam: base.canCreateTeam ? TEAM_PLAN.maxSeatsPerTeam : 0,
    teamsRemaining: Math.max(0, maxTeams - teamsInUse),
  };
}

export type SeatDecision =
  | { allowed: true }
  | { allowed: false; reason: 'no_team_plan' | 'seat_limit_reached' };

/** Counts active seats only. An invite that nobody accepted is not a seat. */
export function canAddTeamMember(input: {
  entitlements: TeamEntitlements;
  activeSeats: number;
}): SeatDecision {
  if (!input.entitlements.canCreateTeam || input.entitlements.maxSeatsPerTeam === 0) {
    return { allowed: false, reason: 'no_team_plan' };
  }
  if (input.activeSeats >= input.entitlements.maxSeatsPerTeam) {
    return { allowed: false, reason: 'seat_limit_reached' };
  }
  return { allowed: true };
}
