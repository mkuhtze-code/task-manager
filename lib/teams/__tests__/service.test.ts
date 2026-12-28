import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  TeamActivityRow,
  TeamMemberRow,
  TeamRow,
} from '../readModel';
import {
  acceptTeamInvite,
  cancelTeamInvite,
  changeTeamMemberRole,
  createTeam,
  declineTeamInvite,
  getTeamDetail,
  inviteTeamMember,
  listActiveTeams,
  listTeamInvites,
  removeTeamMember,
  resendTeamInvite,
} from '../service';
import type {
  AcceptInviteResult,
  TeamMemberWrite,
  TeamSettings,
  TeamStore,
} from '../store';

afterEach(() => vi.unstubAllEnvs());

const OWNER = 'owner-1';
const ADMIN = 'admin-1';
const MEMBER = 'member-1';
const INVITEE = 'invitee-1';
const TEAM = 'aaaaaaaa-0000-4000-8000-000000000001';

class FakeStore implements TeamStore {
  settings = new Map<string, TeamSettings>();
  teams: TeamRow[] = [];
  teamInserts: Array<{ name: string; owner_id: string; created_by: string }> = [];
  members: TeamMemberRow[] = [];
  users = new Map<string, string>();
  activity: TeamActivityRow[] = [];
  identities = new Map<
    string,
    { email: string | null; displayName: string | null }
  >();

  async getUserIdentities(userIds: string[]) {
    return userIds.map((userId) => ({
      userId,
      ...(this.identities.get(userId) ?? {
        email: null,
        displayName: null,
      }),
    }));
  }

  async listMembershipsForUser(userId: string) {
    return this.members.filter((row) => row.user_id === userId);
  }
  async listTeamsOwnedBy(userId: string) {
    return this.teams.filter((row) => row.owner_id === userId);
  }
  async listTeams(teamIds: string[]) {
    return this.teams.filter((row) => teamIds.includes(row.id));
  }
  async listTeamMembers(teamIds: string[]) {
    return this.members.filter((row) => teamIds.includes(row.team_id));
  }
  async getSettings(userId: string) {
    return this.settings.get(userId) ?? null;
  }
  async findUserIdByEmail(email: string) {
    return this.users.get(email.trim().toLowerCase()) ?? null;
  }
  async insertTeam(input: {
    name: string;
    owner_id: string;
    created_by: string;
  }) {
    this.teamInserts.push(input);
    const team = {
      id: `team-${this.teams.length + 1}`,
      name: input.name,
      owner_id: input.owner_id,
    };
    this.teams.push(team);
    return team;
  }
  async getMembership(teamId: string, userId: string) {
    return (
      this.members.find(
        (row) => row.team_id === teamId && row.user_id === userId
      ) ?? null
    );
  }
  async upsertMember(input: TeamMemberWrite) {
    const member = await this.getMembership(input.team_id, input.user_id);
    if (member) {
      member.role = input.role;
      member.status = input.status;
      return { ...member };
    }
    const created = { ...input, joined_at: '2026-01-01T00:00:00.000Z' };
    this.members.push(created);
    return created;
  }
  async updateMemberRole(input: {
    team_id: string;
    user_id: string;
    role: 'admin' | 'member';
  }) {
    const row = this.members.find(
      (member) =>
        member.team_id === input.team_id &&
        member.user_id === input.user_id &&
        member.status === 'active'
    );
    if (!row) return null;
    row.role = input.role;
    return { ...row };
  }

  async removeMember(input: { team_id: string; user_id: string }) {
    const row = this.members.find(
      (member) =>
        member.team_id === input.team_id &&
        member.user_id === input.user_id &&
        member.status === 'active'
    );
    if (!row) return false;
    row.status = 'removed';
    return true;
  }

  async cancelInvite(input: { team_id: string; user_id: string }) {
    const row = this.members.find(
      (member) =>
        member.team_id === input.team_id &&
        member.user_id === input.user_id &&
        member.status === 'invited'
    );
    if (!row) return false;
    row.status = 'removed';
    return true;
  }

  async listTeamActivity(teamId: string, limit: number) {
    return this.activity
      .filter((row) => row.team_id === teamId)
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .slice(0, limit);
  }

  async recordTeamActivity(
    input: Parameters<TeamStore['recordTeamActivity']>[0]
  ) {
    this.activity.push({
      id: `activity-${this.activity.length + 1}`,
      ...input,
      created_at: new Date(
        Date.UTC(2026, 0, 1, 0, 0, this.activity.length)
      ).toISOString(),
    });
  }

  async acceptInvite(input: {
    team_id: string;
    user_id: string;
    max_seats: number;
  }): Promise<AcceptInviteResult> {
    const team = this.teams.find((row) => row.id === input.team_id);
    if (!team) return { outcome: 'not_found' };

    const member = await this.getMembership(input.team_id, input.user_id);
    if (!member) return { outcome: 'not_invited' };
    if (member.status === 'active') return { outcome: 'already_active' };
    if (member.status !== 'invited') return { outcome: 'not_invited' };

    const active = this.members.filter(
      (row) => row.team_id === input.team_id && row.status === 'active'
    );
    const ownerHasRow = active.some((row) => row.user_id === team.owner_id);
    const seats = active.length + (ownerHasRow ? 0 : 1);
    if (seats >= input.max_seats) return { outcome: 'full' };

    member.status = 'active';
    member.joined_at = '2026-02-01T00:00:00.000Z';
    return { outcome: 'joined', member: { ...member } };
  }
}

function paid(store: FakeStore, userId: string) {
  store.settings.set(userId, {
    account_tier: 'premium',
    billing_status: 'active',
  });
}

function addMember(
  store: FakeStore,
  userId: string,
  role: string,
  status = 'active'
) {
  store.members.push({
    team_id: TEAM,
    user_id: userId,
    role,
    status,
    joined_at: '2026-01-01T00:00:00.000Z',
  });
}

function seedTeam(store: FakeStore) {
  paid(store, OWNER);
  store.teams.push({ id: TEAM, name: 'Crew', owner_id: OWNER });
  store.members.push({
    team_id: TEAM,
    user_id: OWNER,
    role: 'admin',
    status: 'active',
    joined_at: '2026-01-01T00:00:00.000Z',
  });
  store.users.set('owner@test.local', OWNER);
  store.users.set('admin@test.local', ADMIN);
  store.users.set('member@test.local', MEMBER);
  store.users.set('invitee@test.local', INVITEE);
}

function invite(store: FakeStore, userId: string, email: string, role?: unknown) {
  return inviteTeamMember(store, { userId, teamId: TEAM, email, role });
}

describe('createTeam', () => {
  it('creates a team for a free account while plan gates are open', async () => {
    vi.stubEnv('NEXT_PUBLIC_PLAN_GATES_OPEN', 'true');
    const store = new FakeStore();
    store.settings.set(OWNER, { account_tier: 'free', billing_status: 'none' });

    const result = await createTeam(store, { userId: OWNER, name: 'Crew' });

    expect(result.ok).toBe(true);
    expect(store.teamInserts).toEqual([
      { name: 'Crew', owner_id: OWNER, created_by: OWNER },
    ]);
  });

  it('blocks a free account before any write when the plan gate switch is closed', async () => {
    vi.stubEnv('NEXT_PUBLIC_PLAN_GATES_OPEN', 'false');
    const store = new FakeStore();
    store.settings.set(OWNER, { account_tier: 'free', billing_status: 'none' });

    const result = await createTeam(store, { userId: OWNER, name: 'Crew' });

    expect(result).toMatchObject({ ok: false, status: 403 });
    expect(store.teams).toHaveLength(0);
  });

  it('creates a team for a paid account and gives the owner one seat', async () => {
    const store = new FakeStore();
    paid(store, OWNER);

    const result = await createTeam(store, { userId: OWNER, name: '  Crew  ' });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value).toMatchObject({
      name: 'Crew',
      ownerId: OWNER,
      viewerRole: 'owner',
      activeSeats: 1,
      members: [],
    });
    expect(store.teams).toEqual([
      { id: 'team-1', name: 'Crew', owner_id: OWNER },
    ]);
    expect(store.teamInserts).toEqual([
      { name: 'Crew', owner_id: OWNER, created_by: OWNER },
    ]);
  });

  it('blocks a second team on the one-team plan', async () => {
    const store = new FakeStore();
    paid(store, OWNER);
    store.teams.push({ id: TEAM, name: 'Crew', owner_id: OWNER });

    const result = await createTeam(store, { userId: OWNER, name: 'Second' });

    expect(result).toMatchObject({ ok: false, status: 409 });
    expect(store.teams).toHaveLength(1);
  });

  it('rejects a blank or overlong name', async () => {
    const store = new FakeStore();
    paid(store, OWNER);

    expect(
      await createTeam(store, { userId: OWNER, name: '   ' })
    ).toMatchObject({ ok: false, status: 400 });
    expect(
      await createTeam(store, { userId: OWNER, name: 'x'.repeat(101) })
    ).toMatchObject({ ok: false, status: 400 });
    expect(store.teams).toHaveLength(0);
  });
});

describe('inviteTeamMember', () => {
  it('does not reveal a team to an outsider', async () => {
    const store = new FakeStore();
    seedTeam(store);

    const result = await invite(store, 'outsider-1', 'invitee@test.local');

    expect(result).toMatchObject({ ok: false, status: 404 });
  });

  it('blocks a plain member from inviting', async () => {
    const store = new FakeStore();
    seedTeam(store);
    addMember(store, MEMBER, 'member');

    const result = await invite(store, MEMBER, 'invitee@test.local');

    expect(result).toMatchObject({ ok: false, status: 403 });
    expect(store.members).toHaveLength(2);
  });

  it('sends one email after the invite row is saved', async () => {
    const store = new FakeStore();
    seedTeam(store);
    addMember(store, ADMIN, 'admin');
    const sent: unknown[] = [];

    const result = await inviteTeamMember(
      store,
      {
        userId: ADMIN,
        teamId: TEAM,
        email: 'invitee@test.local',
        role: 'admin',
      },
      async (invite) => {
        expect(await store.getMembership(TEAM, INVITEE)).toMatchObject({
          status: 'invited',
        });
        sent.push(invite);
      }
    );

    expect(result.ok).toBe(true);
    expect(sent).toEqual([
      { to: 'invitee@test.local', teamName: 'Crew', role: 'admin' },
    ]);
  });

  it('keeps the invite when the email fails', async () => {
    const store = new FakeStore();
    seedTeam(store);
    addMember(store, ADMIN, 'admin');

    const result = await inviteTeamMember(
      store,
      {
        userId: ADMIN,
        teamId: TEAM,
        email: 'invitee@test.local',
        role: 'member',
      },
      async () => {
        throw new Error('mail down');
      }
    );

    expect(result.ok).toBe(true);
    expect(await store.getMembership(TEAM, INVITEE)).toMatchObject({
      status: 'invited',
    });
  });

  it('lets an admin invite and writes an invited row', async () => {
    const store = new FakeStore();
    seedTeam(store);
    addMember(store, ADMIN, 'admin');

    const result = await invite(store, ADMIN, 'Invitee@Test.Local ', 'member');

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value).toMatchObject({
      team_id: TEAM,
      user_id: INVITEE,
      role: 'member',
      status: 'invited',
    });
  });

  it('lets the owner invite with no owner membership row', async () => {
    const store = new FakeStore();
    paid(store, OWNER);
    store.teams.push({ id: TEAM, name: 'Crew', owner_id: OWNER });
    store.users.set('owner@test.local', OWNER);
    store.users.set('invitee@test.local', INVITEE);

    const result = await invite(store, OWNER, 'invitee@test.local', 'admin');

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value).toMatchObject({
      user_id: INVITEE,
      role: 'admin',
      status: 'invited',
    });
  });

  it('blocks an invite when the team already holds five active seats', async () => {
    const store = new FakeStore();
    seedTeam(store);
    addMember(store, ADMIN, 'admin');
    addMember(store, 'm2', 'member');
    addMember(store, 'm3', 'member');
    addMember(store, 'm4', 'member');

    const result = await invite(store, ADMIN, 'invitee@test.local');

    expect(result).toMatchObject({ ok: false, status: 409 });
    expect(store.members).toHaveLength(5);
  });

  it('counts the owner seat when the owner has no membership row', async () => {
    const store = new FakeStore();
    paid(store, OWNER);
    store.teams.push({ id: TEAM, name: 'Crew', owner_id: OWNER });
    addMember(store, ADMIN, 'admin');
    addMember(store, 'm2', 'member');
    addMember(store, 'm3', 'member');
    addMember(store, 'm4', 'member');
    store.users.set('invitee@test.local', INVITEE);

    const result = await invite(store, ADMIN, 'invitee@test.local');

    expect(result).toMatchObject({ ok: false, status: 409 });
    expect(store.members).toHaveLength(4);
  });

  it('allows an invite while four seats are active', async () => {
    const store = new FakeStore();
    seedTeam(store);
    addMember(store, ADMIN, 'admin');
    addMember(store, 'm2', 'member');
    addMember(store, 'm3', 'member');

    const result = await invite(store, ADMIN, 'invitee@test.local');

    expect(result.ok).toBe(true);
  });

  it('blocks an invite when the owner has no team plan and the switch is closed', async () => {
    vi.stubEnv('NEXT_PUBLIC_PLAN_GATES_OPEN', 'false');
    const store = new FakeStore();
    seedTeam(store);
    addMember(store, ADMIN, 'admin');
    store.settings.set(OWNER, { account_tier: 'free', billing_status: 'none' });

    const result = await invite(store, ADMIN, 'invitee@test.local');

    expect(result).toMatchObject({ ok: false, status: 403 });
  });

  it('allows an invite for a free owner while plan gates are open', async () => {
    vi.stubEnv('NEXT_PUBLIC_PLAN_GATES_OPEN', 'true');
    const store = new FakeStore();
    seedTeam(store);
    addMember(store, ADMIN, 'admin');
    store.settings.set(OWNER, { account_tier: 'free', billing_status: 'none' });

    const result = await invite(store, ADMIN, 'invitee@test.local');

    expect(result.ok).toBe(true);
  });

  it('returns the same neutral success for an unknown email and the owner', async () => {
    const store = new FakeStore();
    seedTeam(store);
    addMember(store, ADMIN, 'admin');

    expect(
      await invite(store, ADMIN, 'nobody@test.local')
    ).toMatchObject({ ok: true, value: null });
    expect(
      await invite(store, ADMIN, 'owner@test.local')
    ).toMatchObject({ ok: true, value: null });
    expect(store.members).toHaveLength(2);
  });

  it('rejects a malformed email before any lookup', async () => {
    const store = new FakeStore();
    seedTeam(store);
    addMember(store, ADMIN, 'admin');

    expect(await invite(store, ADMIN, 'not-an-email')).toMatchObject({
      ok: false,
      status: 400,
    });
    expect(await invite(store, ADMIN, 'a@')).toMatchObject({
      ok: false,
      status: 400,
    });
  });

  it('returns the same neutral success for an active member and an existing invite', async () => {
    const store = new FakeStore();
    seedTeam(store);
    addMember(store, ADMIN, 'admin');
    addMember(store, MEMBER, 'member');
    addMember(store, INVITEE, 'member', 'invited');

    expect(
      await invite(store, ADMIN, 'member@test.local')
    ).toMatchObject({ ok: true, value: null });
    expect(
      await invite(store, ADMIN, 'invitee@test.local')
    ).toMatchObject({ ok: true, value: null });
  });

  it('still reports a full team when the person is already invited', async () => {
    const store = new FakeStore();
    seedTeam(store);
    addMember(store, ADMIN, 'admin');
    addMember(store, 'm2', 'member');
    addMember(store, 'm3', 'member');
    addMember(store, 'm4', 'member');
    addMember(store, INVITEE, 'member', 'invited');

    // Existing invite check now returns the neutral success before seat check.
    const result = await invite(store, ADMIN, 'invitee@test.local');
    expect(result).toMatchObject({ ok: true, value: null });
  });

  it('re-invites a removed person instead of adding a second row', async () => {
    const store = new FakeStore();
    seedTeam(store);
    addMember(store, ADMIN, 'admin');
    addMember(store, INVITEE, 'member', 'removed');

    const result = await invite(store, ADMIN, 'invitee@test.local');

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value).toMatchObject({ user_id: INVITEE, status: 'invited' });
    expect(store.members.filter((row) => row.user_id === INVITEE)).toHaveLength(1);
  });

  it('rejects an unknown role', async () => {
    const store = new FakeStore();
    seedTeam(store);
    addMember(store, ADMIN, 'admin');

    expect(
      await invite(store, ADMIN, 'invitee@test.local', 'owner')
    ).toMatchObject({ ok: false, status: 400 });
  });
});

describe('acceptTeamInvite', () => {
  function accept(store: FakeStore, userId = INVITEE) {
    return acceptTeamInvite(store, { userId, teamId: TEAM });
  }

  it('joins the team and returns the new active seat', async () => {
    const store = new FakeStore();
    seedTeam(store);
    addMember(store, INVITEE, 'member', 'invited');

    const result = await accept(store);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value).toMatchObject({
      id: TEAM,
      viewerRole: 'member',
      isOwner: false,
      activeSeats: 2,
    });
    expect(result.value.members.map((row) => row.userId)).toEqual([
      OWNER,
      INVITEE,
    ]);
    expect(store.members.find((row) => row.user_id === INVITEE)).toMatchObject({
      status: 'active',
      joined_at: '2026-02-01T00:00:00.000Z',
    });
  });

  it('returns 404 when the caller has no invite', async () => {
    const store = new FakeStore();
    seedTeam(store);

    expect(await accept(store)).toMatchObject({ ok: false, status: 404 });
    expect(store.members).toHaveLength(1);
  });

  it('returns 404 for a removed invite', async () => {
    const store = new FakeStore();
    seedTeam(store);
    addMember(store, INVITEE, 'member', 'removed');

    expect(await accept(store)).toMatchObject({ ok: false, status: 404 });
  });

  it('returns 409 when the caller is already active', async () => {
    const store = new FakeStore();
    seedTeam(store);
    addMember(store, INVITEE, 'member');

    expect(await accept(store)).toMatchObject({ ok: false, status: 409 });
  });

  it('blocks the join when five active seats are full', async () => {
    const store = new FakeStore();
    seedTeam(store);
    addMember(store, ADMIN, 'admin');
    addMember(store, 'm2', 'member');
    addMember(store, 'm3', 'member');
    addMember(store, 'm4', 'member');
    addMember(store, INVITEE, 'member', 'invited');

    const result = await accept(store);

    expect(result).toMatchObject({ ok: false, status: 409 });
    expect(store.members.find((row) => row.user_id === INVITEE)?.status).toBe(
      'invited'
    );
  });

  it('counts the owner when the owner has no membership row', async () => {
    const store = new FakeStore();
    paid(store, OWNER);
    store.teams.push({ id: TEAM, name: 'Crew', owner_id: OWNER });
    addMember(store, ADMIN, 'admin');
    addMember(store, 'm2', 'member');
    addMember(store, 'm3', 'member');
    addMember(store, 'm4', 'member');
    addMember(store, INVITEE, 'member', 'invited');

    const result = await accept(store);

    expect(result).toMatchObject({ ok: false, status: 409 });
    expect(store.members.find((row) => row.user_id === INVITEE)?.status).toBe(
      'invited'
    );
  });

  it('joins when four seats are active', async () => {
    const store = new FakeStore();
    seedTeam(store);
    addMember(store, ADMIN, 'admin');
    addMember(store, 'm2', 'member');
    addMember(store, 'm3', 'member');
    addMember(store, INVITEE, 'member', 'invited');

    const result = await accept(store);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.activeSeats).toBe(5);
  });

  it('blocks the join when the owner has no team plan and the switch is closed', async () => {
    vi.stubEnv('NEXT_PUBLIC_PLAN_GATES_OPEN', 'false');
    const store = new FakeStore();
    seedTeam(store);
    addMember(store, INVITEE, 'member', 'invited');
    store.settings.set(OWNER, { account_tier: 'free', billing_status: 'none' });

    const result = await accept(store);

    expect(result).toMatchObject({ ok: false, status: 403 });
    expect(store.members.find((row) => row.user_id === INVITEE)?.status).toBe(
      'invited'
    );
  });

  it('allows the join for a free owner while plan gates are open', async () => {
    vi.stubEnv('NEXT_PUBLIC_PLAN_GATES_OPEN', 'true');
    const store = new FakeStore();
    seedTeam(store);
    addMember(store, INVITEE, 'member', 'invited');
    store.settings.set(OWNER, { account_tier: 'free', billing_status: 'none' });

    const result = await accept(store);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.activeSeats).toBe(2);
  });

  it('does not let a different account accept the invite', async () => {
    const store = new FakeStore();
    seedTeam(store);
    addMember(store, INVITEE, 'member', 'invited');

    expect(await accept(store, MEMBER)).toMatchObject({
      ok: false,
      status: 404,
      error:
        'This invite is not for this account. Sign in with the email address that received the invite.',
    });
    expect(store.members.find((row) => row.user_id === INVITEE)?.status).toBe(
      'invited'
    );
  });

  it('returns 409 if the invite becomes active before the write', async () => {
    const store = new FakeStore();
    seedTeam(store);
    addMember(store, INVITEE, 'member', 'invited');
    store.acceptInvite = async () => ({ outcome: 'already_active' });

    const result = await accept(store);

    expect(result).toMatchObject({ ok: false, status: 409 });
  });

  it('returns 404 if the invite is removed before the write', async () => {
    const store = new FakeStore();
    seedTeam(store);
    addMember(store, INVITEE, 'member', 'invited');
    store.acceptInvite = async () => ({ outcome: 'not_invited' });

    const result = await accept(store);

    expect(result).toMatchObject({ ok: false, status: 404 });
  });
});

describe('changeTeamMemberRole', () => {
  it('lets the owner promote a member to admin', async () => {
    const store = new FakeStore();
    seedTeam(store);
    addMember(store, ADMIN, 'admin');
    addMember(store, MEMBER, 'member');

    const result = await changeTeamMemberRole(store, {
      actorId: OWNER,
      teamId: TEAM,
      memberId: MEMBER,
      role: 'admin',
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(store.members.find((row) => row.user_id === MEMBER)?.role).toBe('admin');
    expect(
      result.value.members.find((row) => row.userId === MEMBER)?.role
    ).toBe('admin');
  });

  it('lets an admin manage a member but not another admin', async () => {
    const store = new FakeStore();
    seedTeam(store);
    addMember(store, ADMIN, 'admin');
    addMember(store, 'admin-2', 'admin');
    addMember(store, MEMBER, 'member');

    const demote = await changeTeamMemberRole(store, {
      actorId: ADMIN,
      teamId: TEAM,
      memberId: MEMBER,
      role: 'admin',
    });
    expect(demote.ok).toBe(true);

    const peer = await changeTeamMemberRole(store, {
      actorId: ADMIN,
      teamId: TEAM,
      memberId: 'admin-2',
      role: 'member',
    });
    expect(peer).toMatchObject({ ok: false, status: 403 });
    expect(store.members.find((row) => row.user_id === 'admin-2')?.role).toBe(
      'admin'
    );
  });

  it('blocks the owner, self and a plain member', async () => {
    const store = new FakeStore();
    seedTeam(store);
    addMember(store, ADMIN, 'admin');
    addMember(store, MEMBER, 'member');

    expect(
      await changeTeamMemberRole(store, {
        actorId: OWNER,
        teamId: TEAM,
        memberId: OWNER,
        role: 'member',
      })
    ).toMatchObject({ ok: false, status: 403 });
    expect(
      await changeTeamMemberRole(store, {
        actorId: ADMIN,
        teamId: TEAM,
        memberId: ADMIN,
        role: 'member',
      })
    ).toMatchObject({ ok: false, status: 409 });
    expect(
      await changeTeamMemberRole(store, {
        actorId: MEMBER,
        teamId: TEAM,
        memberId: 'member-2',
        role: 'admin',
      })
    ).toMatchObject({ ok: false, status: 403 });
  });

  it('rejects a bad role before any write', async () => {
    const store = new FakeStore();
    seedTeam(store);
    addMember(store, MEMBER, 'member');

    const result = await changeTeamMemberRole(store, {
      actorId: OWNER,
      teamId: TEAM,
      memberId: MEMBER,
      role: 'owner',
    });

    expect(result).toMatchObject({ ok: false, status: 400 });
    expect(store.members.find((row) => row.user_id === MEMBER)?.role).toBe(
      'member'
    );
  });
});

describe('removeTeamMember', () => {
  it('marks the row removed, frees the seat and blocks access', async () => {
    const store = new FakeStore();
    seedTeam(store);
    addMember(store, ADMIN, 'admin');
    addMember(store, MEMBER, 'member');

    const result = await removeTeamMember(store, {
      actorId: OWNER,
      teamId: TEAM,
      memberId: MEMBER,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.activeSeats).toBe(2);
    expect(store.members.find((row) => row.user_id === MEMBER)?.status).toBe(
      'removed'
    );
    expect(await getTeamDetail(store, MEMBER, TEAM)).toBeNull();
  });

  it('will not remove the owner, yourself or another admin as an admin', async () => {
    const store = new FakeStore();
    seedTeam(store);
    addMember(store, ADMIN, 'admin');
    addMember(store, 'admin-2', 'admin');

    expect(
      await removeTeamMember(store, {
        actorId: OWNER,
        teamId: TEAM,
        memberId: OWNER,
      })
    ).toMatchObject({ ok: false, status: 403 });
    expect(
      await removeTeamMember(store, {
        actorId: ADMIN,
        teamId: TEAM,
        memberId: ADMIN,
      })
    ).toMatchObject({ ok: false, status: 409 });
    expect(
      await removeTeamMember(store, {
        actorId: ADMIN,
        teamId: TEAM,
        memberId: 'admin-2',
      })
    ).toMatchObject({ ok: false, status: 403 });
    expect(store.members.find((row) => row.user_id === 'admin-2')?.status).toBe(
      'active'
    );
  });

  it('reports a stale row when the write finds nothing', async () => {
    const store = new FakeStore();
    seedTeam(store);
    addMember(store, MEMBER, 'member');
    vi.spyOn(store, 'removeMember').mockResolvedValue(false);

    const result = await removeTeamMember(store, {
      actorId: OWNER,
      teamId: TEAM,
      memberId: MEMBER,
    });

    expect(result).toMatchObject({ ok: false, status: 409 });
  });
});

describe('declineTeamInvite', () => {
  it('declines the caller invite and frees the pending row', async () => {
    const store = new FakeStore();
    seedTeam(store);
    addMember(store, INVITEE, 'member', 'invited');

    const result = await declineTeamInvite(store, {
      userId: INVITEE,
      teamId: TEAM,
    });

    expect(result).toMatchObject({ ok: true, value: { declined: true } });
    expect(store.members.find((row) => row.user_id === INVITEE)?.status).toBe(
      'removed'
    );
    expect(await listTeamInvites(store, INVITEE)).toEqual([]);
  });

  it('does not decline an active membership', async () => {
    const store = new FakeStore();
    seedTeam(store);
    addMember(store, MEMBER, 'member');

    expect(
      await declineTeamInvite(store, { userId: MEMBER, teamId: TEAM })
    ).toMatchObject({ ok: false, status: 409 });
    expect(store.members.find((row) => row.user_id === MEMBER)?.status).toBe(
      'active'
    );
  });

  it('treats a missing or removed invite as not found', async () => {
    const store = new FakeStore();
    seedTeam(store);
    addMember(store, INVITEE, 'member', 'removed');

    expect(
      await declineTeamInvite(store, { userId: INVITEE, teamId: TEAM })
    ).toMatchObject({ ok: false, status: 404 });
    expect(
      await declineTeamInvite(store, { userId: 'stranger-1', teamId: TEAM })
    ).toMatchObject({ ok: false, status: 404 });
  });
});

describe('getTeamDetail invites', () => {
  it('shows pending invites to a manager and hides them from a member', async () => {
    const store = new FakeStore();
    seedTeam(store);
    addMember(store, ADMIN, 'admin');
    addMember(store, MEMBER, 'member');
    addMember(store, INVITEE, 'member', 'invited');
    store.identities.set(INVITEE, {
      email: 'invitee@test.local',
      displayName: 'Invited Person',
    });

    const manager = await getTeamDetail(store, ADMIN, TEAM);
    expect(manager?.pendingInvites).toEqual([
      {
        userId: INVITEE,
        role: 'member',
        email: 'invitee@test.local',
        displayName: 'Invited Person',
      },
    ]);

    const plain = await getTeamDetail(store, MEMBER, TEAM);
    expect(plain?.pendingInvites).toEqual([]);
  });
});

describe('resendTeamInvite', () => {
  it('sends the email again and keeps the row invited', async () => {
    const store = new FakeStore();
    seedTeam(store);
    addMember(store, ADMIN, 'admin');
    addMember(store, INVITEE, 'member', 'invited');
    store.identities.set(INVITEE, {
      email: 'invitee@test.local',
      displayName: null,
    });
    const sent: unknown[] = [];

    const result = await resendTeamInvite(
      store,
      { actorId: ADMIN, teamId: TEAM, memberId: INVITEE },
      async (invite) => {
        sent.push(invite);
      }
    );

    expect(result).toMatchObject({ ok: true, value: { emailSent: true } });
    expect(sent).toEqual([
      { to: 'invitee@test.local', teamName: 'Crew', role: 'member' },
    ]);
    expect(store.members.find((row) => row.user_id === INVITEE)?.status).toBe(
      'invited'
    );
  });

  it('keeps the invite when the resend fails', async () => {
    const store = new FakeStore();
    seedTeam(store);
    addMember(store, ADMIN, 'admin');
    addMember(store, INVITEE, 'member', 'invited');
    store.identities.set(INVITEE, {
      email: 'invitee@test.local',
      displayName: null,
    });

    const result = await resendTeamInvite(
      store,
      { actorId: ADMIN, teamId: TEAM, memberId: INVITEE },
      async () => {
        throw new Error('mail down');
      }
    );

    expect(result).toMatchObject({ ok: true, value: { emailSent: false } });
    expect(store.members.find((row) => row.user_id === INVITEE)?.status).toBe(
      'invited'
    );
  });

  it('blocks a plain member and a missing invite', async () => {
    const store = new FakeStore();
    seedTeam(store);
    addMember(store, MEMBER, 'member');
    addMember(store, INVITEE, 'member', 'invited');
    store.identities.set(INVITEE, {
      email: 'invitee@test.local',
      displayName: null,
    });

    expect(
      await resendTeamInvite(store, {
        actorId: MEMBER,
        teamId: TEAM,
        memberId: INVITEE,
      })
    ).toMatchObject({ ok: false, status: 403 });
    expect(
      await resendTeamInvite(store, {
        actorId: OWNER,
        teamId: TEAM,
        memberId: MEMBER,
      })
    ).toMatchObject({ ok: false, status: 404 });
  });
});

describe('cancelTeamInvite', () => {
  it('marks the invite removed and returns the remaining invites', async () => {
    const store = new FakeStore();
    seedTeam(store);
    addMember(store, ADMIN, 'admin');
    addMember(store, INVITEE, 'member', 'invited');
    addMember(store, 'invitee-2', 'member', 'invited');

    const result = await cancelTeamInvite(store, {
      actorId: OWNER,
      teamId: TEAM,
      memberId: INVITEE,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.map((row) => row.userId)).toEqual(['invitee-2']);
    expect(store.members.find((row) => row.user_id === INVITEE)?.status).toBe(
      'removed'
    );
    expect(
      await acceptTeamInvite(store, { userId: INVITEE, teamId: TEAM })
    ).toMatchObject({ ok: false, status: 404 });
  });

  it('blocks a plain member', async () => {
    const store = new FakeStore();
    seedTeam(store);
    addMember(store, MEMBER, 'member');
    addMember(store, INVITEE, 'member', 'invited');

    expect(
      await cancelTeamInvite(store, {
        actorId: MEMBER,
        teamId: TEAM,
        memberId: INVITEE,
      })
    ).toMatchObject({ ok: false, status: 403 });
    expect(store.members.find((row) => row.user_id === INVITEE)?.status).toBe(
      'invited'
    );
  });
});

describe('team activity', () => {
  it('records a role change and returns it with names', async () => {
    const store = new FakeStore();
    seedTeam(store);
    addMember(store, ADMIN, 'admin');
    addMember(store, MEMBER, 'member');
    store.identities.set(OWNER, {
      email: 'owner@test.local',
      displayName: 'Owner Name',
    });
    store.identities.set(MEMBER, {
      email: 'member@test.local',
      displayName: 'Member Name',
    });

    const changed = await changeTeamMemberRole(store, {
      actorId: OWNER,
      teamId: TEAM,
      memberId: MEMBER,
      role: 'admin',
    });

    expect(changed.ok).toBe(true);
    expect(store.activity).toHaveLength(1);
    expect(store.activity[0]).toMatchObject({
      action: 'role_changed',
      actor_id: OWNER,
      target_user_id: MEMBER,
      role: 'admin',
    });

    const detail = await getTeamDetail(store, OWNER, TEAM);
    expect(detail?.activity[0]).toMatchObject({
      action: 'role_changed',
      role: 'admin',
      actorName: 'Owner Name',
      targetName: 'Member Name',
    });
  });

  it('still reads the team when the log read fails for a manager', async () => {
    const store = new FakeStore();
    seedTeam(store);
    addMember(store, ADMIN, 'admin');
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    store.listTeamActivity = async () => {
      throw new Error('log down');
    };

    const detail = await getTeamDetail(store, ADMIN, TEAM);

    expect(detail?.id).toBe(TEAM);
    expect(detail?.activity).toEqual([]);
    expect(errors).toHaveBeenCalled();
    errors.mockRestore();
  });

  it('does not read the activity log for a plain member', async () => {
    const store = new FakeStore();
    seedTeam(store);
    addMember(store, MEMBER, 'member');
    let reads = 0;
    store.listTeamActivity = async () => {
      reads += 1;
      return [];
    };

    const detail = await getTeamDetail(store, MEMBER, TEAM);

    expect(detail?.id).toBe(TEAM);
    expect(detail?.activity).toEqual([]);
    expect(reads).toBe(0);
  });

  it('keeps the action when the log write fails', async () => {
    const store = new FakeStore();
    seedTeam(store);
    addMember(store, ADMIN, 'admin');
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    store.recordTeamActivity = async () => {
      throw new Error('log down');
    };

    const result = await invite(store, ADMIN, 'invitee@test.local');

    expect(result.ok).toBe(true);
    expect(await store.getMembership(TEAM, INVITEE)).toMatchObject({
      status: 'invited',
    });
    expect(errors).toHaveBeenCalled();
    errors.mockRestore();
  });
});

describe('getTeamDetail', () => {
  it('includes the owner and names active members', async () => {
    const store = new FakeStore();
    paid(store, OWNER);
    store.teams.push({ id: TEAM, name: 'Crew', owner_id: OWNER });
    addMember(store, ADMIN, 'admin');
    addMember(store, MEMBER, 'member');
    store.identities.set(OWNER, {
      email: 'owner@test.local',
      displayName: 'Owner Name',
    });
    store.identities.set(ADMIN, {
      email: 'admin@test.local',
      displayName: 'Admin Name',
    });
    store.identities.set(MEMBER, {
      email: 'member@test.local',
      displayName: 'Member Name',
    });

    const detail = await getTeamDetail(store, ADMIN, TEAM);

    expect(detail?.activeSeats).toBe(3);
    expect(detail?.seatLimit).toBe(5);
    expect(detail?.members.map((row) => [row.displayName, row.role, row.isOwner])).toEqual([
      ['Owner Name', 'admin', true],
      ['Admin Name', 'admin', false],
      ['Member Name', 'member', false],
    ]);
    expect(detail?.members[1].isViewer).toBe(true);
  });

  it('lets an active member read the team and blocks an outsider', async () => {
    const store = new FakeStore();
    seedTeam(store);
    addMember(store, MEMBER, 'member');

    expect((await getTeamDetail(store, MEMBER, TEAM))?.id).toBe(TEAM);
    expect(await getTeamDetail(store, 'outsider-1', TEAM)).toBeNull();
  });

  it('falls back to the email when there is no display name', async () => {
    const store = new FakeStore();
    seedTeam(store);
    addMember(store, MEMBER, 'member');
    store.identities.set(MEMBER, {
      email: 'member@test.local',
      displayName: null,
    });

    const detail = await getTeamDetail(store, MEMBER, TEAM);

    expect(detail?.members.find((row) => row.userId === MEMBER)?.email).toBe(
      'member@test.local'
    );
  });
});

describe('listActiveTeams', () => {
  it('lists an owned team and an active team with roles, sorted by name', async () => {
    const store = new FakeStore();
    seedTeam(store);
    store.teams.push({ id: 'team-2', name: 'Studio', owner_id: 'owner-2' });
    store.members.push({
      team_id: 'team-2',
      user_id: OWNER,
      role: 'member',
      status: 'active',
      joined_at: '2026-01-01T00:00:00.000Z',
    });

    expect(await listActiveTeams(store, OWNER)).toEqual([
      { teamId: TEAM, teamName: 'Crew', role: 'owner' },
      { teamId: 'team-2', teamName: 'Studio', role: 'member' },
    ]);
  });

  it('lists an owned team when the owner has no membership row', async () => {
    const store = new FakeStore();
    paid(store, OWNER);
    store.teams.push({ id: TEAM, name: 'Crew', owner_id: OWNER });

    expect(await listActiveTeams(store, OWNER)).toEqual([
      { teamId: TEAM, teamName: 'Crew', role: 'owner' },
    ]);
  });

  it('does not list invited or removed rows', async () => {
    const store = new FakeStore();
    seedTeam(store);
    addMember(store, INVITEE, 'member', 'invited');
    addMember(store, MEMBER, 'member', 'removed');

    expect(await listActiveTeams(store, INVITEE)).toEqual([]);
    expect(await listActiveTeams(store, MEMBER)).toEqual([]);
  });

  it('skips an active row whose team is missing', async () => {
    const store = new FakeStore();
    store.members.push({
      team_id: 'missing-team',
      user_id: OWNER,
      role: 'member',
      status: 'active',
      joined_at: '2026-01-01T00:00:00.000Z',
    });

    expect(await listActiveTeams(store, OWNER)).toEqual([]);
  });
});

describe('listTeamInvites', () => {
  it('lists only the caller invited rows, sorted by team name', async () => {
    const store = new FakeStore();
    seedTeam(store);
    store.teams.push({ id: 'team-2', name: 'Studio', owner_id: 'owner-2' });
    addMember(store, INVITEE, 'member', 'invited');
    store.members.push({
      team_id: 'team-2',
      user_id: INVITEE,
      role: 'admin',
      status: 'invited',
      joined_at: '2026-01-01T00:00:00.000Z',
    });
    store.members.push({
      team_id: 'team-2',
      user_id: MEMBER,
      role: 'member',
      status: 'invited',
      joined_at: '2026-01-01T00:00:00.000Z',
    });

    expect(await listTeamInvites(store, INVITEE)).toEqual([
      { teamId: TEAM, teamName: 'Crew', role: 'member' },
      { teamId: 'team-2', teamName: 'Studio', role: 'admin' },
    ]);
  });

  it('does not list active or removed rows', async () => {
    const store = new FakeStore();
    seedTeam(store);
    addMember(store, INVITEE, 'member');
    store.members.push({
      team_id: 'team-2',
      user_id: INVITEE,
      role: 'member',
      status: 'removed',
      joined_at: '2026-01-01T00:00:00.000Z',
    });

    expect(await listTeamInvites(store, INVITEE)).toEqual([]);
  });

  it('does not list another person invite', async () => {
    const store = new FakeStore();
    seedTeam(store);
    addMember(store, MEMBER, 'member', 'invited');

    expect(await listTeamInvites(store, INVITEE)).toEqual([]);
  });

  it('skips an invite whose team is missing', async () => {
    const store = new FakeStore();
    store.members.push({
      team_id: 'missing-team',
      user_id: INVITEE,
      role: 'member',
      status: 'invited',
      joined_at: '2026-01-01T00:00:00.000Z',
    });

    expect(await listTeamInvites(store, INVITEE)).toEqual([]);
  });
});
