import { describe, expect, it } from 'vitest';
import {
  buildTeamReadModel,
  countActiveSeats,
  getTeamForUser,
  listTeamsForUser,
  normalizeTeamRole,
  type TeamMemberRow,
  type TeamReadStore,
  type TeamRow,
} from '../readModel';

function team(id: string, name: string, ownerId = 'u-owner'): TeamRow {
  return { id, name, owner_id: ownerId };
}

function member(
  teamId: string,
  userId: string,
  role: string,
  status = 'active',
  joinedAt: string | null = null
): TeamMemberRow {
  return { team_id: teamId, user_id: userId, role, status, joined_at: joinedAt };
}

function makeStore(teams: TeamRow[], members: TeamMemberRow[]): TeamReadStore {
  return {
    async listMembershipsForUser(userId) {
      return members.filter((row) => row.user_id === userId);
    },
    async listTeamsOwnedBy(userId) {
      return teams.filter((row) => row.owner_id === userId);
    },
    async listTeams(teamIds) {
      return teams.filter((row) => teamIds.includes(row.id));
    },
    async listTeamMembers(teamIds) {
      return members.filter((row) => teamIds.includes(row.team_id));
    },
  };
}

describe('team read model — who can read', () => {
  it('shows an active member their team and role', async () => {
    const store = makeStore(
      [team('t1', 'Bramble crew')],
      [
        member('t1', 'u-owner', 'admin'),
        member('t1', 'u-admin', 'admin'),
        member('t1', 'u-member', 'member'),
      ]
    );

    const models = await listTeamsForUser(store, 'u-member');
    expect(models).toHaveLength(1);
    expect(models[0]).toMatchObject({
      id: 't1',
      name: 'Bramble crew',
      ownerId: 'u-owner',
      viewerRole: 'member',
      isOwner: false,
      canInvite: false,
      canManageMembers: false,
      canDeleteTeam: false,
      activeSeats: 3,
    });
  });

  it('does not show a team to an invited person before they join', async () => {
    const store = makeStore(
      [team('t1', 'Bramble crew')],
      [member('t1', 'u-owner', 'admin'), member('t1', 'u-invited', 'member', 'invited')]
    );

    expect(await listTeamsForUser(store, 'u-invited')).toEqual([]);
    expect(await getTeamForUser(store, 'u-invited', 't1')).toBeNull();
  });

  it('does not show a team to a removed person', async () => {
    const store = makeStore(
      [team('t1', 'Bramble crew')],
      [member('t1', 'u-owner', 'admin'), member('t1', 'u-gone', 'member', 'removed')]
    );

    expect(await listTeamsForUser(store, 'u-gone')).toEqual([]);
  });

  it('shows the owner a team even when no membership row exists', async () => {
    const store = makeStore([team('t1', 'Bramble crew')], []);

    const models = await listTeamsForUser(store, 'u-owner');
    expect(models).toHaveLength(1);
    expect(models[0]).toMatchObject({
      viewerRole: 'owner',
      isOwner: true,
      canDeleteTeam: true,
      activeSeats: 1,
    });
    expect(await getTeamForUser(store, 'u-owner', 't1')).not.toBeNull();
  });

  it('never returns a team the person neither owns nor belongs to', async () => {
    const store = makeStore(
      [team('t1', 'Bramble crew'), team('t2', 'Ashworth job', 'u-other')],
      [member('t1', 'u-owner', 'admin'), member('t2', 'u-other', 'admin')]
    );

    const models = await listTeamsForUser(store, 'u-other');
    expect(models.map((model) => model.id)).toEqual(['t2']);
    expect(await getTeamForUser(store, 'u-other', 't1')).toBeNull();
  });
});

describe('team read model — owner_id is the only owner truth', () => {
  it('keeps the owner when their own membership row says member', async () => {
    const store = makeStore(
      [team('t1', 'Bramble crew')],
      [member('t1', 'u-owner', 'member'), member('t1', 'u-admin', 'admin')]
    );

    const models = await listTeamsForUser(store, 'u-owner');
    expect(models[0]).toMatchObject({
      viewerRole: 'owner',
      isOwner: true,
      canInvite: true,
      canManageMembers: true,
      canDeleteTeam: true,
    });
  });

  it('never lets an admin become the owner through their row', () => {
    const model = buildTeamReadModel({
      team: team('t1', 'Bramble crew', 'u-owner'),
      members: [member('t1', 'u-owner', 'member'), member('t1', 'u-admin', 'admin')],
      viewerId: 'u-admin',
    });

    expect(model).toMatchObject({
      ownerId: 'u-owner',
      viewerRole: 'admin',
      isOwner: false,
      canInvite: true,
      canManageMembers: true,
      canDeleteTeam: false,
    });
  });

  it('reads a legacy owner role as admin, never as ownership', () => {
    const model = buildTeamReadModel({
      team: team('t1', 'Bramble crew', 'u-owner'),
      members: [member('t1', 'u-legacy', 'owner')],
      viewerId: 'u-legacy',
    });

    expect(model).toMatchObject({
      viewerRole: 'admin',
      isOwner: false,
      canDeleteTeam: false,
    });
    expect(model?.members).toEqual([
      { userId: 'u-legacy', role: 'admin', isOwner: false, isViewer: true, joinedAt: null },
    ]);
  });

  it('marks only the owner in the member list', () => {
    const model = buildTeamReadModel({
      team: team('t1', 'Bramble crew', 'u-owner'),
      members: [
        member('t1', 'u-admin', 'admin'),
        member('t1', 'u-owner', 'member'),
      ],
      viewerId: 'u-admin',
    });

    expect(model?.members).toEqual([
      { userId: 'u-owner', role: 'member', isOwner: true, isViewer: false, joinedAt: null },
      { userId: 'u-admin', role: 'admin', isOwner: false, isViewer: true, joinedAt: null },
    ]);
  });

  it('treats an unknown or malformed role as a plain member', () => {
    expect(normalizeTeamRole('billing')).toBe('member');
    expect(normalizeTeamRole('')).toBe('member');
    expect(normalizeTeamRole('OWNER')).toBe('member');

    const model = buildTeamReadModel({
      team: team('t1', 'Bramble crew'),
      members: [member('t1', 'u-odd', 'billing')],
      viewerId: 'u-odd',
    });
    expect(model).toMatchObject({
      viewerRole: 'member',
      canInvite: false,
      canManageMembers: false,
      canDeleteTeam: false,
    });
  });
});

describe('team read model — seats and members', () => {
  it('counts active memberships and skips invited and removed rows', async () => {
    const store = makeStore(
      [team('t1', 'Bramble crew')],
      [
        member('t1', 'u-owner', 'admin'),
        member('t1', 'u-admin', 'admin'),
        member('t1', 'u-invited', 'member', 'invited'),
        member('t1', 'u-gone', 'member', 'removed'),
      ]
    );

    const models = await listTeamsForUser(store, 'u-owner');
    expect(models[0].activeSeats).toBe(2);
    expect(models[0].members.map((row) => row.userId)).toEqual([
      'u-owner',
      'u-admin',
    ]);
  });

  it('counts the owner as one seat, with or without a membership row', () => {
    const withoutRow = buildTeamReadModel({
      team: team('t1', 'Bramble crew'),
      members: [
        member('t1', 'u-admin', 'admin'),
        member('t1', 'u-two', 'member'),
        member('t1', 'u-three', 'member'),
        member('t1', 'u-four', 'member'),
      ],
      viewerId: 'u-owner',
    });
    expect(withoutRow?.activeSeats).toBe(5);

    const withRow = buildTeamReadModel({
      team: team('t1', 'Bramble crew'),
      members: [
        member('t1', 'u-owner', 'member'),
        member('t1', 'u-two', 'member'),
      ],
      viewerId: 'u-owner',
    });
    expect(withRow?.activeSeats).toBe(2);

    const removedRow = buildTeamReadModel({
      team: team('t1', 'Bramble crew'),
      members: [member('t1', 'u-owner', 'admin', 'removed')],
      viewerId: 'u-owner',
    });
    expect(removedRow?.activeSeats).toBe(1);
  });

  it('counts active seats directly from raw rows', () => {
    const id = team('t1', 'Bramble crew');

    expect(countActiveSeats(id, [])).toBe(1);
    expect(
      countActiveSeats(id, [
        member('t1', 'u-owner', 'admin'),
        member('t1', 'u-invited', 'member', 'invited'),
      ])
    ).toBe(1);
    expect(
      countActiveSeats(id, [
        member('t1', 'u-admin', 'admin'),
        member('t1', 'u-two', 'member'),
        member('t1', 'u-three', 'member'),
        member('t1', 'u-four', 'member'),
      ])
    ).toBe(5);
  });

  it('does not mix members from another team', async () => {
    const store = makeStore(
      [team('t1', 'Bramble crew'), team('t2', 'Ashworth job')],
      [
        member('t1', 'u-owner', 'admin'),
        member('t1', 'u-member', 'member'),
        member('t2', 'u-owner', 'admin'),
        member('t2', 'u-stranger', 'member'),
      ]
    );

    const models = await listTeamsForUser(store, 'u-member');
    expect(models).toHaveLength(1);
    expect(models[0].activeSeats).toBe(2);
    expect(models[0].members.map((row) => row.userId)).toEqual([
      'u-owner',
      'u-member',
    ]);
  });

  it('orders teams by name and skips a membership whose team row is gone', async () => {
    const store = makeStore(
      [team('t1', 'Zebra'), team('t2', 'Alpha')],
      [
        member('t1', 'u-owner', 'admin'),
        member('t2', 'u-owner', 'admin'),
        member('t3', 'u-owner', 'admin'),
      ]
    );

    const models = await listTeamsForUser(store, 'u-owner');
    expect(models.map((model) => model.name)).toEqual(['Alpha', 'Zebra']);
  });
});
