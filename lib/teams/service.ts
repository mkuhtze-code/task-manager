import {
  canAddTeamMember,
  resolveTeamEntitlements,
} from './entitlements';
import {
  buildTeamReadModel,
  getTeamForUser,
  type TeamMemberRow,
  type TeamReadModel,
  type TeamRole,
} from './readModel';
import type { TeamStore } from './store';

export type TeamServiceResult<T> =
  | { ok: true; value: T }
  | { ok: false; status: number; error: string };

function fail(status: number, error: string): TeamServiceResult<never> {
  return { ok: false, status, error };
}

function validName(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const name = value.trim();
  return name.length > 0 && name.length <= 100 ? name : null;
}

/** Create one team for the caller. The caller is the only owner. */
export async function createTeam(
  store: TeamStore,
  input: { userId: string; name: unknown }
): Promise<TeamServiceResult<TeamReadModel>> {
  const name = validName(input.name);
  if (!name) return fail(400, 'A team name between 1 and 100 characters is required.');

  const [settings, teamsInUse] = await Promise.all([
    store.getSettings(input.userId),
    store.countOwnedTeams(input.userId),
  ]);
  const entitlements = resolveTeamEntitlements({
    accountTier: settings?.account_tier,
    billingStatus: settings?.billing_status,
    teamsInUse,
  });

  if (!entitlements.canCreateTeam) {
    return fail(403, 'Teams require a Dokkit plan.');
  }
  if (entitlements.teamsRemaining < 1) {
    return fail(409, 'This plan allows one team. You already have one.');
  }

  const team = await store.insertTeam({ name, owner_id: input.userId });
  const model = buildTeamReadModel({ team, members: [], viewerId: input.userId });
  if (!model) return fail(500, 'The team was saved, but could not be read back.');
  return { ok: true, value: model };
}

/**
 * Invite one person by email. The caller must be the owner or an admin. The
 * seat check uses the owner's plan and the model's active seat count, so the
 * owner always holds a seat even with no membership row.
 */
export async function inviteTeamMember(
  store: TeamStore,
  input: {
    userId: string;
    teamId: string;
    email: unknown;
    role: unknown;
  }
): Promise<TeamServiceResult<TeamMemberRow>> {
  const role = input.role ?? 'member';
  if (role !== 'admin' && role !== 'member') {
    return fail(400, 'role must be admin or member.');
  }
  if (typeof input.email !== 'string' || !input.email.includes('@')) {
    return fail(400, 'A valid email is required.');
  }

  const model = await getTeamForUser(store, input.userId, input.teamId);
  if (!model) return fail(404, 'Team not found.');
  if (!model.canInvite) {
    return fail(403, 'Only the owner or an admin can invite people.');
  }

  const settings = await store.getSettings(model.ownerId);
  const entitlements = resolveTeamEntitlements({
    accountTier: settings?.account_tier,
    billingStatus: settings?.billing_status,
  });
  const seat = canAddTeamMember({
    entitlements,
    activeSeats: model.activeSeats,
  });
  if (!seat.allowed) {
    return seat.reason === 'no_team_plan'
      ? fail(403, 'Teams require a Dokkit plan.')
      : fail(409, 'This team already has five active seats.');
  }

  const email = input.email.trim().toLowerCase();
  const inviteeId = await store.findUserIdByEmail(email);
  if (!inviteeId) return fail(404, 'No Dokkit account uses that email.');
  if (inviteeId === model.ownerId) {
    return fail(409, 'The owner is already on the team.');
  }

  const existing = await store.getMembership(input.teamId, inviteeId);
  if (existing?.status === 'active') {
    return fail(409, 'This person is already a member.');
  }
  if (existing?.status === 'invited') {
    return fail(409, 'This person is already invited.');
  }

  const invite: {
    team_id: string;
    user_id: string;
    role: TeamRole;
    status: string;
  } = {
    team_id: input.teamId,
    user_id: inviteeId,
    role,
    status: 'invited',
  };

  if (existing) {
    const updated = await store.updateMember(invite);
    if (!updated) return fail(500, 'The invite could not be saved.');
    return { ok: true, value: updated };
  }

  const member = await store.insertMember(invite);
  return { ok: true, value: member };
}
