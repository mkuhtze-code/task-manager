/**
 * Team read model.
 *
 * `teams.owner_id` is the only owner truth. A stored membership role is
 * `admin` or `member` and can never grant ownership, so the model and the RLS
 * rules read the same single fact.
 *
 * The boundary is an ACTIVE membership or ownership. An invited person has not
 * joined, and a removed person has left: neither can read the team, and
 * neither holds a seat.
 */

/** The stored membership role. Ownership is not a role. */
export type TeamRole = 'admin' | 'member';

/** One recorded team action. */
export type TeamActivityAction =
  | 'team_created'
  | 'member_invited'
  | 'invite_accepted'
  | 'invite_declined'
  | 'role_changed'
  | 'member_removed'
  | 'invite_cancelled'
  | 'task_offered'
  | 'task_offer_accepted'
  | 'task_offer_declined'
  | 'task_offer_cancelled'
  | 'work_assigned'
  | 'work_cancelled';

export interface TeamActivityRow {
  id: string;
  team_id: string;
  actor_id: string;
  target_user_id: string | null;
  action: string;
  role: string | null;
  created_at: string;
}

export interface TeamActivityEntry {
  id: string;
  action: TeamActivityAction;
  role: TeamRole | null;
  actorId: string;
  actorEmail: string | null;
  actorName: string | null;
  targetId: string | null;
  targetEmail: string | null;
  targetName: string | null;
  createdAt: string;
}

/** What the viewer is to this team, once owner_id has been read. */
export type TeamViewerRole = 'owner' | TeamRole;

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
  /** True only for `teams.owner_id`. A role row never sets this. */
  isOwner: boolean;
  isViewer: boolean;
  joinedAt: string | null;
}

/** A pending invite, as the invited person sees it before joining. */
export interface PendingTeamInvite {
  teamId: string;
  teamName: string;
  role: TeamRole;
}

/** A team the person owns or actively belongs to, for the Account list. */
export interface ActiveTeam {
  teamId: string;
  teamName: string;
  role: TeamViewerRole;
}

export interface TeamReadModel {
  id: string;
  name: string;
  ownerId: string;
  /** Derived from `teams.owner_id` first, then the viewer's own row. */
  viewerRole: TeamViewerRole;
  isOwner: boolean;
  canInvite: boolean;
  canManageMembers: boolean;
  canDeleteTeam: boolean;
  /**
   * Active memberships plus the owner, who always holds one seat. Invited and
   * removed rows are not seats.
   */
  activeSeats: number;
  members: TeamMemberView[];
}

/** A member with the name or email the team screen can show. */
export interface TeamMemberDetail extends TeamMemberView {
  email: string | null;
  displayName: string | null;
}

/** A pending invite with the person's name or email, for managers. */
export interface TeamInviteDetail {
  userId: string;
  role: TeamRole;
  email: string | null;
  displayName: string | null;
}

/** The team read model with member identities for the team screen. */
export interface TeamDetail extends Omit<TeamReadModel, 'members'> {
  members: TeamMemberDetail[];
  /** Empty for a plain member: only managers may see pending invites. */
  pendingInvites: TeamInviteDetail[];
  /** The owner's plan seats. 0 means the plan has no team seats. */
  seatLimit: number;
  /** The most recent 20 recorded actions, newest first. */
  activity: TeamActivityEntry[];
}

/** The narrow storage surface the read model needs. */
export interface TeamReadStore {
  listMembershipsForUser(userId: string): Promise<TeamMemberRow[]>;
  listTeamsOwnedBy(userId: string): Promise<TeamRow[]>;
  listTeams(teamIds: string[]): Promise<TeamRow[]>;
  listTeamMembers(teamIds: string[]): Promise<TeamMemberRow[]>;
}

const ROLE_RANK: Record<TeamViewerRole, number> = {
  owner: 0,
  admin: 1,
  member: 2,
};

/**
 * An unknown or malformed role never grants admin power. A legacy `owner` row
 * is read as `admin`: it keeps its powers, but ownership still comes only from
 * `teams.owner_id`.
 */
export function normalizeTeamRole(raw: string): TeamRole {
  if (raw === 'admin' || raw === 'owner') return 'admin';
  return 'member';
}

/**
 * Active seats for a team: every active row, plus the owner when they have no
 * active row. Invited and removed rows are not seats.
 */
export function countActiveSeats(
  team: TeamRow,
  members: TeamMemberRow[]
): number {
  const active = members.filter((member) => member.status === 'active');
  const ownerHoldsActiveRow = active.some(
    (member) => member.user_id === team.owner_id
  );
  return active.length + (ownerHoldsActiveRow ? 0 : 1);
}

export function buildTeamReadModel(input: {
  team: TeamRow;
  members: TeamMemberRow[];
  viewerId: string;
}): TeamReadModel | null {
  const isOwner = input.team.owner_id === input.viewerId;
  const viewer = input.members.find(
    (member) => member.user_id === input.viewerId && member.status === 'active'
  );
  if (!isOwner && !viewer) return null;

  const viewerRole: TeamViewerRole = isOwner
    ? 'owner'
    : normalizeTeamRole(viewer!.role);
  const active = input.members.filter((member) => member.status === 'active');
  const members: TeamMemberView[] = active
    .map((member) => ({
      userId: member.user_id,
      role: normalizeTeamRole(member.role),
      isOwner: member.user_id === input.team.owner_id,
      isViewer: member.user_id === input.viewerId,
      joinedAt: member.joined_at ?? null,
    }))
    .sort(
      (a, b) =>
        Number(b.isOwner) - Number(a.isOwner) ||
        ROLE_RANK[a.role] - ROLE_RANK[b.role] ||
        a.userId.localeCompare(b.userId)
    );

  return {
    id: input.team.id,
    name: input.team.name,
    ownerId: input.team.owner_id,
    viewerRole,
    isOwner,
    canInvite: isOwner || viewerRole === 'admin',
    canManageMembers: isOwner || viewerRole === 'admin',
    canDeleteTeam: isOwner,
    activeSeats: countActiveSeats(input.team, input.members),
    members,
  };
}

/** Every team the person can read: one they own, or one they actively joined. */
export async function listTeamsForUser(
  store: TeamReadStore,
  userId: string
): Promise<TeamReadModel[]> {
  const [owned, joined] = await Promise.all([
    store.listTeamsOwnedBy(userId),
    store.listMembershipsForUser(userId),
  ]);
  const activeMemberships = joined.filter((member) => member.status === 'active');
  if (owned.length === 0 && activeMemberships.length === 0) return [];

  const teamIds = [
    ...new Set([
      ...owned.map((team) => team.id),
      ...activeMemberships.map((member) => member.team_id),
    ]),
  ];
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

/** One team the person owns or actively belongs to, else null. */
export async function getTeamForUser(
  store: TeamReadStore,
  userId: string,
  teamId: string
): Promise<TeamReadModel | null> {
  const [owned, joined] = await Promise.all([
    store.listTeamsOwnedBy(userId),
    store.listMembershipsForUser(userId),
  ]);
  const ownsIt = owned.some((team) => team.id === teamId);
  const activeMember = joined.some(
    (member) => member.team_id === teamId && member.status === 'active'
  );
  if (!ownsIt && !activeMember) return null;

  const [teams, members] = await Promise.all([
    store.listTeams([teamId]),
    store.listTeamMembers([teamId]),
  ]);
  const team = teams.find((row) => row.id === teamId);
  if (!team) return null;
  return buildTeamReadModel({ team, members, viewerId: userId });
}
