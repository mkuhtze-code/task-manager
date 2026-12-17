import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const mocks = vi.hoisted(() => ({
  verifyUser: vi.fn(),
  changeRole: vi.fn(),
  removeMember: vi.fn(),
  createStore: vi.fn(),
  logError: vi.fn(),
}));

vi.mock('@/lib/verifyUser', () => ({
  verifyUser: (...args: unknown[]) => mocks.verifyUser(...args),
}));
vi.mock('@/lib/teams/service', () => ({
  changeTeamMemberRole: (...args: unknown[]) => mocks.changeRole(...args),
  removeTeamMember: (...args: unknown[]) => mocks.removeMember(...args),
}));
vi.mock('@/lib/teams/store', () => ({
  createSupabaseTeamStore: (...args: unknown[]) => mocks.createStore(...args),
}));
vi.mock('@/lib/logError', () => ({
  logError: (...args: unknown[]) => mocks.logError(...args),
}));

import { DELETE, PATCH } from './route';

const TEAM = 'aaaaaaaa-0000-4000-8000-000000000001';
const MEMBER = 'bbbbbbbb-0000-4000-8000-000000000002';
const TEAM_BODY = { id: TEAM, name: 'Crew', members: [], activeSeats: 2 };

function request(method: 'PATCH' | 'DELETE', body?: string) {
  return new NextRequest(
    `https://dokkit.space/app/api/teams/${TEAM}/members/${MEMBER}`,
    {
      method,
      headers: { authorization: 'Bearer test', 'content-type': 'application/json' },
      body,
    }
  );
}

function patch(body: unknown, ids = { teamId: TEAM, memberId: MEMBER }) {
  return PATCH(request('PATCH', JSON.stringify(body)), { params: Promise.resolve(ids) });
}

function remove(ids = { teamId: TEAM, memberId: MEMBER }) {
  return DELETE(request('DELETE'), { params: Promise.resolve(ids) });
}

describe('PATCH/DELETE /api/teams/[teamId]/members/[memberId]', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.verifyUser.mockResolvedValue({ ok: true, userId: 'owner-1' });
    mocks.createStore.mockReturnValue({});
    mocks.changeRole.mockResolvedValue({ ok: true, value: TEAM_BODY });
    mocks.removeMember.mockResolvedValue({ ok: true, value: TEAM_BODY });
  });

  it('changes a role and returns the fresh team', async () => {
    const response = await patch({ role: 'admin' });

    expect(response.status).toBe(200);
    expect((await response.json()).team.name).toBe('Crew');
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(mocks.changeRole).toHaveBeenCalledWith(expect.anything(), {
      actorId: 'owner-1',
      teamId: TEAM,
      memberId: MEMBER,
      role: 'admin',
    });
  });

  it('removes a member and returns the fresh team', async () => {
    const response = await remove();

    expect(response.status).toBe(200);
    expect(mocks.removeMember).toHaveBeenCalledWith(expect.anything(), {
      actorId: 'owner-1',
      teamId: TEAM,
      memberId: MEMBER,
    });
  });

  it('returns the service error for a rank rule', async () => {
    mocks.changeRole.mockResolvedValue({
      ok: false,
      status: 403,
      error: 'Only the owner can manage an admin.',
    });

    const response = await patch({ role: 'member' });

    expect(response.status).toBe(403);
    expect((await response.json()).error).toBe(
      'Only the owner can manage an admin.'
    );
  });

  it('rejects bad ids and a bad body before the service', async () => {
    const badTeam = await patch({ role: 'admin' }, { teamId: 'team-1', memberId: MEMBER });
    expect(badTeam.status).toBe(400);

    const badMember = await remove({ teamId: TEAM, memberId: 'member-1' });
    expect(badMember.status).toBe(400);

    const badBody = await PATCH(request('PATCH', '{'), {
      params: Promise.resolve({ teamId: TEAM, memberId: MEMBER }),
    });
    expect(badBody.status).toBe(400);
    expect(mocks.changeRole).not.toHaveBeenCalled();
  });

  it('rejects an unauthenticated caller', async () => {
    mocks.verifyUser.mockResolvedValue({
      ok: false,
      error: 'Missing authorization token',
      status: 401,
    });

    expect((await patch({ role: 'admin' })).status).toBe(401);
    expect((await remove()).status).toBe(401);
  });

  it('returns 500 when the write fails', async () => {
    mocks.changeRole.mockRejectedValue(new Error('db down'));

    const response = await patch({ role: 'admin' });

    expect(response.status).toBe(500);
    expect((await response.json()).error).toBe('Could not change this role.');
    expect(mocks.logError).toHaveBeenCalledWith(
      'server',
      'teams:member-role',
      expect.any(Error),
      expect.objectContaining({ teamId: TEAM, memberId: MEMBER, role: 'admin' }),
      'owner-1'
    );
  });

  it('logs a failed remove so it shows on the admin Errors page', async () => {
    mocks.removeMember.mockRejectedValue(new Error('db down'));

    const response = await remove();

    expect(response.status).toBe(500);
    expect((await response.json()).error).toBe('Could not remove this member.');
    expect(mocks.logError).toHaveBeenCalledWith(
      'server',
      'teams:member-remove',
      expect.any(Error),
      expect.objectContaining({ teamId: TEAM, memberId: MEMBER }),
      'owner-1'
    );
  });
});
