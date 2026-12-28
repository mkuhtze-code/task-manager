import {
  canAddTeamMember,
  resolveTeamEntitlements,
} from './entitlements';
import {
  buildTeamReadModel,
  getTeamForUser,
  listTeamsForUser,
  normalizeTeamRole,
  type ActiveTeam,
  type PendingTeamInvite,
  type TeamActivityAction,
  type TeamActivityEntry,
  type TeamDetail,
  type TeamInviteDetail,
  type TeamMemberDetail,
  type TeamMemberRow,
  type TeamMemberView,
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

/**
 * The invite is a row for one account. The email has no invite token, so a
 * person must be signed in with the address that received the invite.
 */
const WRONG_ACCOUNT_INVITE =
  'This invite is not for this account. Sign in with the email address that received the invite.';

function validName(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const name = value.trim();
  return name.length > 0 && name.length <= 100 ? name : null;
}

function validEmail(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const email = value.trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+$/.test(email) ? email : null;
}

export type TeamInviteNotifier = (invite: {
  to: string;
  teamName: string;
  role: TeamRole;
}) => Promise<void>;

const ACTIVITY_ACTIONS = new Set<string>([
  'team_created',
  'member_invited',
  'invite_accepted',
  'invite_declined',
  'role_changed',
  'member_removed',
  'invite_cancelled',
  'task_offered',
  'task_offer_accepted',
  'task_offer_declined',
  'task_offer_cancelled',
  'work_assigned',
  'work_cancelled',
]);

function isActivityAction(value: string): value is TeamActivityAction {
  return ACTIVITY_ACTIONS.has(value);
}

/**
 * Record one action after its write succeeds. A failed log write is logged and
 * never reverses the action or the response.
 */
async function recordActivity(
  store: TeamStore,
  input: {
    teamId: string;
    actorId: string;
    targetId?: string | null;
    action: TeamActivityAction;
    role?: TeamRole | null;
  }
): Promise<void> {
  try {
    await store.recordTeamActivity({
      team_id: input.teamId,
      actor_id: input.actorId,
      target_user_id: input.targetId ?? null,
      action: input.action,
      role: input.role ?? null,
    });
  } catch (error) {
    console.error('[teams] activity write failed', error);
  }
}

function seatFailure(
  reason: 'no_team_plan' | 'seat_limit_reached',
  maxSeats: number
): TeamServiceResult<never> {
  return reason === 'no_team_plan'
    ? fail(403, 'Teams require a Dokkit plan.')
    : fail(409, `This team already has ${maxSeats} active seats.`);
}

/** Create one team for the caller. The caller is the only owner. */
export async function createTeam(
  store: TeamStore,
  input: { userId: string; name: unknown }
): Promise<TeamServiceResult<TeamReadModel>> {
  const name = validName(input.name);
  if (!name) return fail(400, 'A team name between 1 and 100 characters is required.');

  const [settings, ownedTeams] = await Promise.all([
    store.getSettings(input.userId),
    store.listTeamsOwnedBy(input.userId),
  ]);
  const entitlements = resolveTeamEntitlements({
    accountTier: settings?.account_tier,
    billingStatus: settings?.billing_status,
    teamsInUse: ownedTeams.length,
  });

  if (!entitlements.canCreateTeam) {
    return fail(403, 'Teams require a Dokkit plan.');
  }
  if (entitlements.teamsRemaining < 1) {
    return fail(409, 'You already have the maximum number of teams for this plan.');
  }

  const team = await store.insertTeam({
    name,
    owner_id: input.userId,
    // The live table still has a legacy creator column with a NOT NULL rule.
    created_by: input.userId,
  });
  const model = buildTeamReadModel({ team, members: [], viewerId: input.userId });
  if (!model) return fail(500, 'The team was saved, but could not be read back.');
  await recordActivity(store, {
    teamId: team.id,
    actorId: input.userId,
    action: 'team_created',
    role: 'admin',
  });
  return { ok: true, value: model };
}

/**
 * Invite one person by email. The caller must be the owner or an admin. The
 * seat check uses the owner's plan and the model's active seat count, so the
 * owner always holds a seat even with no membership row.
 *
 * Existing members and invites are checked before the seat count. A full team
 * can still tell an admin that a person is already invited.
 */
const GENERIC_INVITE_SENT = { ok: true as const, value: null };

export async function inviteTeamMember(
  store: TeamStore,
  input: {
    userId: string;
    teamId: string;
    email: unknown;
    role: unknown;
  },
  notify?: TeamInviteNotifier
): Promise<TeamServiceResult<TeamMemberRow | null>> {
  const role = input.role ?? 'member';
  if (role !== 'admin' && role !== 'member') {
    return fail(400, 'Role must be admin or member.');
  }
  const email = validEmail(input.email);
  if (!email) return fail(400, 'A valid email is required.');

  const model = await getTeamForUser(store, input.userId, input.teamId);
  if (!model) return fail(404, 'Team not found.');
  if (!model.canInvite) {
    return fail(403, 'Only the owner or an admin can invite people.');
  }

  const [settings, inviteeId] = await Promise.all([
    store.getSettings(model.ownerId),
    store.findUserIdByEmail(email),
  ]);
  // Never reveal whether an email has an account, is the owner, is already
  // invited or is already a member. All of those return the same neutral
  // success result as a real invite; only the caller can see the generic
  // response. Real team capacity/plan errors stay visible to the manager.
  if (!inviteeId) return GENERIC_INVITE_SENT;
  if (inviteeId === model.ownerId) return GENERIC_INVITE_SENT;

  const existing = await store.getMembership(input.teamId, inviteeId);
  if (existing?.status === 'active') return GENERIC_INVITE_SENT;
  if (existing?.status === 'invited') return GENERIC_INVITE_SENT;

  const entitlements = resolveTeamEntitlements({
    accountTier: settings?.account_tier,
    billingStatus: settings?.billing_status,
  });
  const seat = canAddTeamMember({
    entitlements,
    activeSeats: model.activeSeats,
  });
  if (!seat.allowed) {
    return seatFailure(seat.reason, entitlements.maxSeatsPerTeam);
  }

  const member = await store.upsertMember({
    team_id: input.teamId,
    user_id: inviteeId,
    role,
    status: 'invited',
  });

  await recordActivity(store, {
    teamId: input.teamId,
    actorId: input.userId,
    targetId: inviteeId,
    action: 'member_invited',
    role,
  });

  // The row is saved first. A failed email is logged and never removes it.
  if (notify) {
    try {
      await notify({ to: email, teamName: model.name, role });
    } catch (error) {
      console.error('[teams] invite email failed', error);
    }
  }

  return { ok: true, value: member };
}

/**
 * Pending invites for the caller. Only rows that are still `invited` count: an
 * active person has joined, and a removed person has left. The team name comes
 * from the teams table, so the caller needs no team-id link. A missing team is
 * skipped because its row would have been removed with the team.
 */
export async function listTeamInvites(
  store: TeamStore,
  userId: string
): Promise<PendingTeamInvite[]> {
  const memberships = await store.listMembershipsForUser(userId);
  const invited = memberships.filter((row) => row.status === 'invited');
  if (invited.length === 0) return [];

  const teamIds = [...new Set(invited.map((row) => row.team_id))];
  const teams = await store.listTeams(teamIds);

  const invites: PendingTeamInvite[] = [];
  for (const membership of invited) {
    const team = teams.find((row) => row.id === membership.team_id);
    if (!team) continue;
    invites.push({
      teamId: team.id,
      teamName: team.name,
      role: normalizeTeamRole(membership.role),
    });
  }

  return invites.sort(
    (a, b) =>
      a.teamName.localeCompare(b.teamName) || a.teamId.localeCompare(b.teamId)
  );
}

/**
 * Teams the caller owns or actively belongs to. The read model scopes the
 * list to the caller and reads the owner role from `teams.owner_id`, so an
 * owner sees the team without a membership row. Invited and removed rows are
 * not listed. The Account list uses this after an accept, so a joined team
 * does not disappear.
 */
export async function listActiveTeams(
  store: TeamStore,
  userId: string
): Promise<ActiveTeam[]> {
  const teams = await listTeamsForUser(store, userId);
  return teams
    .map((team) => ({
      teamId: team.id,
      teamName: team.name,
      role: team.viewerRole,
    }))
    .sort(
      (a, b) =>
        a.teamName.localeCompare(b.teamName) ||
        a.teamId.localeCompare(b.teamId)
    );
}

/** Pending invites with the name or email the manager can act on. */
async function readPendingInvites(
  store: TeamStore,
  teamId: string
): Promise<TeamInviteDetail[]> {
  const rows = (await store.listTeamMembers([teamId])).filter(
    (row) => row.status === 'invited'
  );
  if (rows.length === 0) return [];

  const identities = await store.getUserIdentities(
    rows.map((row) => row.user_id)
  );
  const identityById = new Map(identities.map((row) => [row.userId, row]));

  return rows
    .map((row) => ({
      userId: row.user_id,
      role: normalizeTeamRole(row.role),
      email: identityById.get(row.user_id)?.email ?? null,
      displayName: identityById.get(row.user_id)?.displayName ?? null,
    }))
    .sort((a, b) =>
      (a.displayName || a.email || a.userId).localeCompare(
        b.displayName || b.email || b.userId
      )
    );
}

/** The latest activity with the name or email to show for each person. */
async function readActivity(
  store: TeamStore,
  teamId: string
): Promise<TeamActivityEntry[]> {
  let stored;
  try {
    stored = await store.listTeamActivity(teamId, 20);
  } catch (error) {
    // A missing or failed log must not hide the team itself.
    console.error('[teams] activity read failed', error);
    return [];
  }
  const rows = stored.filter((row) => isActivityAction(row.action));
  if (rows.length === 0) return [];

  const ids = [
    ...new Set(
      rows.flatMap((row) =>
        row.target_user_id
          ? [row.actor_id, row.target_user_id]
          : [row.actor_id]
      )
    ),
  ];
  const identities = await store.getUserIdentities(ids);
  const identityById = new Map(identities.map((row) => [row.userId, row]));

  return rows.map((row) => ({
    id: row.id,
    action: row.action as TeamActivityAction,
    role:
      row.role === 'admin' || row.role === 'member' ? row.role : null,
    actorId: row.actor_id,
    actorEmail: identityById.get(row.actor_id)?.email ?? null,
    actorName: identityById.get(row.actor_id)?.displayName ?? null,
    targetId: row.target_user_id,
    targetEmail: row.target_user_id
      ? identityById.get(row.target_user_id)?.email ?? null
      : null,
    targetName: row.target_user_id
      ? identityById.get(row.target_user_id)?.displayName ?? null
      : null,
    createdAt: row.created_at,
  }));
}

/**
 * One team with the names or emails of its active members, for the team
 * screen. The owner is included even when no membership row exists. An
 * outsider gets null, so the route cannot read a team they cannot see.
 * Pending invites are included only for managers.
 */
export async function getTeamDetail(
  store: TeamStore,
  userId: string,
  teamId: string
): Promise<TeamDetail | null> {
  const team = await getTeamForUser(store, userId, teamId);
  if (!team) return null;

  const ids = [
    ...new Set([team.ownerId, ...team.members.map((member) => member.userId)]),
  ];
  const [identities, settings] = await Promise.all([
    store.getUserIdentities(ids),
    store.getSettings(team.ownerId),
  ]);
  const identityById = new Map(identities.map((row) => [row.userId, row]));
  const entitlements = resolveTeamEntitlements({
    accountTier: settings?.account_tier,
    billingStatus: settings?.billing_status,
  });

  const members: TeamMemberDetail[] = team.members.map((member) => ({
    ...member,
    email: identityById.get(member.userId)?.email ?? null,
    displayName: identityById.get(member.userId)?.displayName ?? null,
  }));

  if (!members.some((member) => member.userId === team.ownerId)) {
    members.push({
      userId: team.ownerId,
      role: 'admin',
      isOwner: true,
      isViewer: team.ownerId === userId,
      joinedAt: null,
      email: identityById.get(team.ownerId)?.email ?? null,
      displayName: identityById.get(team.ownerId)?.displayName ?? null,
    });
  }

  const roleOrder: Record<TeamRole, number> = { admin: 0, member: 1 };
  members.sort((a, b) => {
    const owner = Number(b.isOwner) - Number(a.isOwner);
    if (owner !== 0) return owner;
    const role = roleOrder[a.role] - roleOrder[b.role];
    if (role !== 0) return role;
    return (a.displayName || a.email || a.userId).localeCompare(
      b.displayName || b.email || b.userId
    );
  });

  const [pendingInvites, activity] = await Promise.all([
    team.canManageMembers ? readPendingInvites(store, teamId) : [],
    team.canManageMembers ? readActivity(store, teamId) : [],
  ]);

  return {
    ...team,
    members,
    pendingInvites,
    seatLimit: entitlements.maxSeatsPerTeam,
    activity,
  };
}

/**
 * A member action needs an active target, a manager, and a rank rule. The
 * owner can manage anyone but the owner. An admin can manage members only,
 * so two admins cannot demote each other.
 */
async function resolveManageTarget(
  store: TeamStore,
  input: { actorId: string; teamId: string; memberId: string },
  action: 'role' | 'remove'
): Promise<TeamServiceResult<{ model: TeamReadModel; target: TeamMemberView }>> {
  const model = await getTeamForUser(store, input.actorId, input.teamId);
  if (!model) return fail(404, 'Team not found.');
  if (!model.canManageMembers) {
    return fail(403, 'Only the owner or an admin can manage members.');
  }
  if (input.memberId === model.ownerId) {
    return fail(403, 'The owner cannot be changed or removed.');
  }
  if (input.memberId === input.actorId) {
    return fail(
      409,
      action === 'role'
        ? 'You cannot change your own role.'
        : 'You cannot remove yourself.'
    );
  }

  const target = model.members.find((member) => member.userId === input.memberId);
  if (!target) return fail(404, 'This person is not an active member.');
  if (!model.isOwner && target.role === 'admin') {
    return fail(403, 'Only the owner can manage an admin.');
  }
  return { ok: true, value: { model, target } };
}

async function reloadDetail(
  store: TeamStore,
  actorId: string,
  teamId: string
): Promise<TeamServiceResult<TeamDetail>> {
  const detail = await getTeamDetail(store, actorId, teamId);
  if (!detail) return fail(500, 'The team could not be read back.');
  return { ok: true, value: detail };
}

/** Change one active member between admin and member. */
export async function changeTeamMemberRole(
  store: TeamStore,
  input: {
    actorId: string;
    teamId: string;
    memberId: string;
    role: unknown;
  }
): Promise<TeamServiceResult<TeamDetail>> {
  if (input.role !== 'admin' && input.role !== 'member') {
    return fail(400, 'Role must be admin or member.');
  }

  const resolved = await resolveManageTarget(
    store,
    input,
    'role'
  );
  if (!resolved.ok) return resolved;
  if (resolved.value.target.role === input.role) {
    return reloadDetail(store, input.actorId, input.teamId);
  }

  const updated = await store.updateMemberRole({
    team_id: input.teamId,
    user_id: input.memberId,
    role: input.role,
  });
  if (!updated) return fail(409, 'This member changed. Reload the team.');
  await recordActivity(store, {
    teamId: input.teamId,
    actorId: input.actorId,
    targetId: input.memberId,
    action: 'role_changed',
    role: input.role,
  });
  return reloadDetail(store, input.actorId, input.teamId);
}

/**
 * Remove one active member. The row becomes `removed`, so its history stays
 * and the seat is free. The removed person loses access and can be invited
 * again later.
 */
export async function removeTeamMember(
  store: TeamStore,
  input: { actorId: string; teamId: string; memberId: string }
): Promise<TeamServiceResult<TeamDetail>> {
  const resolved = await resolveManageTarget(store, input, 'remove');
  if (!resolved.ok) return resolved;

  const removed = await store.removeMember({
    team_id: input.teamId,
    user_id: input.memberId,
  });
  if (!removed) return fail(409, 'This member changed. Reload the team.');
  await recordActivity(store, {
    teamId: input.teamId,
    actorId: input.actorId,
    targetId: input.memberId,
    action: 'member_removed',
    role: resolved.value.target.role,
  });
  return reloadDetail(store, input.actorId, input.teamId);
}

/**
 * Resend one pending invite. The row does not change. If the email fails, the
 * invite stays and the caller gets `emailSent: false`.
 */
export async function resendTeamInvite(
  store: TeamStore,
  input: { actorId: string; teamId: string; memberId: string },
  notify?: TeamInviteNotifier
): Promise<TeamServiceResult<{ emailSent: boolean }>> {
  const model = await getTeamForUser(store, input.actorId, input.teamId);
  if (!model) return fail(404, 'Team not found.');
  if (!model.canManageMembers) {
    return fail(403, 'Only the owner or an admin can manage invites.');
  }
  if (input.memberId === model.ownerId) {
    return fail(404, 'No pending invite found.');
  }

  const membership = await store.getMembership(input.teamId, input.memberId);
  if (!membership || membership.status !== 'invited') {
    return fail(404, 'No pending invite found.');
  }

  const identity = (
    await store.getUserIdentities([input.memberId])
  )[0];
  if (!identity?.email) {
    return fail(409, 'This invite has no email address.');
  }

  let emailSent = false;
  if (notify) {
    try {
      await notify({
        to: identity.email,
        teamName: model.name,
        role: normalizeTeamRole(membership.role),
      });
      emailSent = true;
    } catch (error) {
      console.error('[teams] invite resend failed', error);
    }
  }

  return { ok: true, value: { emailSent } };
}

/** Cancel one pending invite. The row becomes `removed`, so it cannot join. */
export async function cancelTeamInvite(
  store: TeamStore,
  input: { actorId: string; teamId: string; memberId: string }
): Promise<TeamServiceResult<TeamInviteDetail[]>> {
  const model = await getTeamForUser(store, input.actorId, input.teamId);
  if (!model) return fail(404, 'Team not found.');
  if (!model.canManageMembers) {
    return fail(403, 'Only the owner or an admin can manage invites.');
  }
  if (input.memberId === model.ownerId) {
    return fail(404, 'No pending invite found.');
  }

  const membership = await store.getMembership(input.teamId, input.memberId);
  if (!membership || membership.status !== 'invited') {
    return fail(404, 'No pending invite found.');
  }

  const cancelled = await store.cancelInvite({
    team_id: input.teamId,
    user_id: input.memberId,
  });
  if (!cancelled) return fail(409, 'This invite changed. Reload the team.');

  await recordActivity(store, {
    teamId: input.teamId,
    actorId: input.actorId,
    targetId: input.memberId,
    action: 'invite_cancelled',
    role: normalizeTeamRole(membership.role),
  });

  return { ok: true, value: await readPendingInvites(store, input.teamId) };
}

/**
 * The invited person declines their own invite. The row becomes `removed`, so
 * it cannot join later and it leaves the manager's pending list. The person
 * can be invited again.
 */
export async function declineTeamInvite(
  store: TeamStore,
  input: { userId: string; teamId: string }
): Promise<TeamServiceResult<{ declined: true }>> {
  const membership = await store.getMembership(input.teamId, input.userId);
  // No row for this caller means the invite belongs to another account.
  if (!membership) return fail(404, WRONG_ACCOUNT_INVITE);
  if (membership.status === 'active') {
    return fail(409, 'You are already a member of this team.');
  }
  if (membership.status !== 'invited') {
    return fail(404, 'No invite found for this team.');
  }

  const declined = await store.cancelInvite({
    team_id: input.teamId,
    user_id: input.userId,
  });
  if (!declined) return fail(409, 'This invite changed. Reload the page.');

  await recordActivity(store, {
    teamId: input.teamId,
    actorId: input.userId,
    targetId: input.userId,
    action: 'invite_declined',
    role: normalizeTeamRole(membership.role),
  });

  return { ok: true, value: { declined: true } };
}

/**
 * The invited person accepts their own invite. The database function checks
 * the seat count and activates the row in one transaction under a lock on the
 * team, so two accepts cannot both take the last seat. The owner's plan is
 * read here because pending invites do not hold seats and the plan may have
 * changed since the invite. If the check fails, the row stays invited. The
 * caller can only touch their own row.
 */
export async function acceptTeamInvite(
  store: TeamStore,
  input: { userId: string; teamId: string }
): Promise<TeamServiceResult<TeamReadModel>> {
  const membership = await store.getMembership(input.teamId, input.userId);
  // No row for this caller means the invite belongs to another account.
  if (!membership) return fail(404, WRONG_ACCOUNT_INVITE);
  if (membership.status === 'active') {
    return fail(409, 'You are already a member of this team.');
  }
  if (membership.status !== 'invited') {
    return fail(404, 'No invite found for this team.');
  }

  const teams = await store.listTeams([input.teamId]);
  const team = teams[0];
  if (!team) return fail(404, 'Team not found.');

  const settings = await store.getSettings(team.owner_id);
  const entitlements = resolveTeamEntitlements({
    accountTier: settings?.account_tier,
    billingStatus: settings?.billing_status,
  });
  if (!entitlements.canCreateTeam || entitlements.maxSeatsPerTeam === 0) {
    return seatFailure('no_team_plan', entitlements.maxSeatsPerTeam);
  }

  const accepted = await store.acceptInvite({
    team_id: input.teamId,
    user_id: input.userId,
    max_seats: entitlements.maxSeatsPerTeam,
  });
  if (accepted.outcome === 'full') {
    return seatFailure('seat_limit_reached', entitlements.maxSeatsPerTeam);
  }
  if (accepted.outcome === 'already_active') {
    return fail(409, 'You are already a member of this team.');
  }
  if (accepted.outcome === 'not_invited') {
    return fail(404, 'No invite found for this team.');
  }
  if (accepted.outcome === 'not_found') {
    return fail(404, 'Team not found.');
  }

  await recordActivity(store, {
    teamId: input.teamId,
    actorId: input.userId,
    targetId: input.userId,
    action: 'invite_accepted',
    role: normalizeTeamRole(accepted.member.role),
  });

  const members = await store.listTeamMembers([input.teamId]);
  const model = buildTeamReadModel({
    team,
    members,
    viewerId: input.userId,
  });
  if (!model) return fail(500, 'The team could not be read back.');
  return { ok: true, value: model };
}
