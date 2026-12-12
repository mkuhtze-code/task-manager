import { describe, expect, it } from 'vitest';
import {
  buildTeamReadModel,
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
    async listTeams(teamIds) {
      return teams.filter((row) => teamIds.includes(row.id));
    },
    async listTeamMembers(teamIds) {
      return members.filter((row) => teamIds.includes(row.team_id));
    },
  };
}

describe('team read model — who can read', () => {
  it('shows an active member their team and role', () => {
    const store = makeStore(
      [team('t1', 'Bramble crew')],
      [
        member('t1', 'u-owner', 'owner'),
        member('t1', 'u-admin', 'admin'),
        member('t1', 'u-member', 'member'),
      ]
    );

    return listTeamsForUser(store, 'u-member').then((models) => {
      expect(models).toHaveLength(1);
      expect(models[0]).toMatchObject({
        id: 't1',
        name: 'Bramble crew',
        viewerRole: 'member',
        isOwner: false,
        canInvite: false,
        canManageMembers: false,
        canDeleteTeam: false,
        activeSeats: 3,
      });
    });
  });

  it('does not show a team to an invited person before they join', async () => {
    const store = makeStore(
      [team('t1', 'Bramble crew')],
      [member('t1', 'u-owner', 'owner'), member('t1', 'u-invited', 'member', 'invited')]
    );

    expect(await listTeamsForUser(store, 'u-invited')).toEqual([]);
    expect(await getTeamForUser(store, 'u-invited', 't1')).toBeNull();
  });

  it('does not show a team to a removed person', async () => {
    const store = makeStore(
      [team('t1', 'Bramble crew')],
      [member('t1', 'u-owner', 'owner'), member('t1', 'u-gone', 'member', 'removed')]
    );

    expect(await listTeamsForUser(store, 'u-gone')).toEqual([]);
  });

  it('never returns a team the person is not in, even when it exists', async () => {
    const store = makeStore(
      [team('t1', 'Bramble crew'), team('t2', 'Ashworth job')],
      [member('t1', 'u-owner', 'owner'), member('t2', 'u-other', 'owner', 'active', null)]
    );

    const models = await listTeamsForUser(store, 'u-other');
    expect(models.map((model) => model.id)).toEqual(['t2']);
    expect(await getTeamForUser(makeStore([team('t1', 'Bramble crew')], [member('t1', 'u-owner', 'owner')]), 'u-other', 't1')).toBeNull();
  });
});

describe('team read model — capabilities', () => {
  it('gives the owner every action, including delete', () => {
    const model = buildTeamReadModel({
      team: team('t1', 'Bramble crew'),
      members: [member('t1', 'u-owner', 'owner')],
      viewerId: 'u-owner',
    });

    expect(model).toMatchObject({
      isOwner: true,
      canInvite: true,
      canManageMembers: true,
      canDeleteTeam: true,
    });
  });

  it('lets an admin invite and manage, but not delete the team', () => {
    const model = buildTeamReadModel({
      team: team('t1', 'Bramble crew'),
      members: [member('t1', 'u-owner', 'owner'), member('t1', 'u-admin', 'admin')],
      viewerId: 'u-admin',
    });

    expect(model).toMatchObject({
      isOwner: false,
      canInvite: true,
      canManageMembers: true,
      canDeleteTeam: false,
    });
  });

  it('treats an unknown or malformed role as a plain member', () => {
    expect(normalizeTeamRole('billing')).toBe('member');
    expect(normalizeTeamRole('')).toBe('member');
    expect(normalizeTeamRole('OWNER')).toBe('member');

    const model = buildTeamReadModel({
      team: team('t1', 'Bramble crew'),
      members: [member('t1', 'u-owner', 'owner'), member('t1', 'u-odd', 'billing')],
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
  it('counts active members only', () => {
    const store = makeStore(
      [team('t1', 'Bramble crew')],
      [
        member('t1', 'u-owner', 'owner'),
        member('t1', 'u-admin', 'admin'),
        member('t1', 'u-invited', 'member', 'invited'),
        member('t1', 'u-gone', 'member', 'removed'),
      ]
    );

    return listTeamsForUser(store, 'u-owner').then((models) => {
      expect(models[0].activeSeats).toBe(2);
      expect(models[0].members.map((row) => row.userId)).toEqual([
        'u-owner',
        'u-admin',
      ]);
    });
  });

  it('lists active members owner first and marks the viewer', () => {
    const model = buildTeamReadModel({
      team: team('t1', 'Bramble crew'),
      members: [
        member('t1', 'u-member', 'member'),
        member('t1', 'u-admin', 'admin'),
        member('t1', 'u-owner', 'owner'),
      ],
      viewerId: 'u-member',
    });

    expect(model?.members).toEqual([
      { userId: 'u-owner', role: 'owner', isViewer: false, joinedAt: null },
      { userId: 'u-admin', role: 'admin', isViewer: false, joinedAt: null },
      { userId: 'u-member', role: 'member', isViewer: true, joinedAt: null },
    ]);
  });

  it('does not mix members from another team', () => {
    const store = makeStore(
      [team('t1', 'Bramble crew'), team('t2', 'Ashworth job')],
      [
        member('t1', 'u-owner', 'owner'),
        member('t1', 'u-member', 'member'),
        member('t2', 'u-owner', 'owner'),
        member('t2', 'u-stranger', 'member'),
      ]
    );

    return listTeamsForUser(store, 'u-member').then((models) => {
      expect(models).toHaveLength(1);
      expect(models[0].activeSeats).toBe(2);
      expect(models[0].members.map((row) => row.userId)).toEqual([
        'u-owner',
        'u-member',
      ]);
    });
  });

  it('orders teams by name and skips a membership whose team row is gone', async () => {
    const store = makeStore(
      [team('t1', 'Zebra'), team('t2', 'Alpha')],
      [
        member('t1', 'u-owner', 'owner'),
        member('t2', 'u-owner', 'owner'),
        member('t3', 'u-owner', 'owner'),
      ]
    );

    const models = await listTeamsForUser(store, 'u-owner');
    expect(models.map((model) => model.name)).toEqual(['Alpha', 'Zebra']);
  });
});
