/**
 * Team read model.
 *
 * Pure rules over stored team and membership rows. A store is injected, so the
 * model can be tested without a database and the same rules serve any reader.
 *
 * The boundary is an ACTIVE membership. An invited person has not joined, and a
 * removed person has left: neither can read the team, and neither holds a seat.
 */

export const TEAM_ROLES = ['owner', 'admin', 'member'] as const;
export type TeamRole = (typeof TEAM_ROLES)[number];

export interface TeamRow {
  id: string;
  name: string;
  owner_id: string;
}

export interface TeamMemberRow {
  team_id: string;
  user_id: string;
  role: string;
  status: string;
  joined_at?: string | null;
}

export interface TeamMemberView {
  userId: string;
  role: TeamRole;
  isViewer: boolean;
  joinedAt: string | null;
}

export interface TeamReadModel {
  id: string;
  name: string;
  ownerId: string;
  /** The viewer's own role. Unknown stored roles fall back to `member`. */
  viewerRole: TeamRole;
  isOwner: boolean;
  canInvite: boolean;
  canManageMembers: boolean;
  canDeleteTeam: boolean;
  /** Active members only. Invited and removed rows are not seats. */
  activeSeats: number;
  members: TeamMemberView[];
}

/** The narrow storage surface the read model needs. */
export interface TeamReadStore {
  listMembershipsForUser(userId: string): Promise<TeamMemberRow[]>;
  listTeams(teamIds: string[]): Promise<TeamRow[]>;
  listTeamMembers(teamIds: string[]): Promise<TeamMemberRow[]>;
}

const ROLE_RANK: Record<TeamRole, number> = { owner: 0, admin: 1, member: 2 };

/** An unknown or malformed role never grants admin power. */
export function normalizeTeamRole(raw: string): TeamRole {
  return raw === 'owner' || raw === 'admin' ? raw : 'member';
}

export function buildTeamReadModel(input: {
  team: TeamRow;
  members: TeamMemberRow[];
  viewerId: string;
}): TeamReadModel | null {
  const viewer = input.members.find(
    (member) => member.user_id === input.viewerId && member.status === 'active'
  );
  if (!viewer) return null;

  const viewerRole = normalizeTeamRole(viewer.role);
  const active = input.members.filter((member) => member.status === 'active');
  const members: TeamMemberView[] = active
    .map((member) => ({
      userId: member.user_id,
      role: normalizeTeamRole(member.role),
      isViewer: member.user_id === input.viewerId,
      joinedAt: member.joined_at ?? null,
    }))
    .sort(
      (a, b) =>
        ROLE_RANK[a.role] - ROLE_RANK[b.role] ||
        a.userId.localeCompare(b.userId)
    );

  return {
    id: input.team.id,
    name: input.team.name,
    ownerId: input.team.owner_id,
    viewerRole,
    isOwner: viewerRole === 'owner',
    canInvite: viewerRole === 'owner' || viewerRole === 'admin',
    canManageMembers: viewerRole === 'owner' || viewerRole === 'admin',
    canDeleteTeam: viewerRole === 'owner',
    activeSeats: members.length,
    members,
  };
}

/** Every team the person can read, ordered by name. */
export async function listTeamsForUser(
  store: TeamReadStore,
  userId: string
): Promise<TeamReadModel[]> {
  const memberships = (await store.listMembershipsForUser(userId)).filter(
    (member) => member.status === 'active'
  );
  if (memberships.length === 0) return [];

  const teamIds = [...new Set(memberships.map((member) => member.team_id))];
  const [teams, members] = await Promise.all([
    store.listTeams(teamIds),
    store.listTeamMembers(teamIds),
  ]);

  const models: TeamReadModel[] = [];
  for (const teamId of teamIds) {
    const team = teams.find((row) => row.id === teamId);
    if (!team) continue;
    const model = buildTeamReadModel({
      team,
      members: members.filter((row) => row.team_id === teamId),
      viewerId: userId,
    });
    if (model) models.push(model);
  }
  return models.sort((a, b) => a.name.localeCompare(b.name));
}

/** One team the person can read, or null when they are not an active member. */
export async function getTeamForUser(
  store: TeamReadStore,
  userId: string,
  teamId: string
): Promise<TeamReadModel | null> {
  const memberships = (await store.listMembershipsForUser(userId)).filter(
    (member) => member.status === 'active' && member.team_id === teamId
  );
  if (memberships.length === 0) return null;

  const [teams, members] = await Promise.all([
    store.listTeams([teamId]),
    store.listTeamMembers([teamId]),
  ]);
  const team = teams.find((row) => row.id === teamId);
  if (!team) return null;
  return buildTeamReadModel({ team, members, viewerId: userId });
}
