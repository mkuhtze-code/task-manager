import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const mocks = vi.hoisted(() => ({
  verifyUser: vi.fn(),
  inviteTeamMember: vi.fn(),
  createStore: vi.fn(),
}));

vi.mock('@/lib/verifyUser', () => ({
  verifyUser: (...args: unknown[]) => mocks.verifyUser(...args),
}));
vi.mock('@/lib/teams/service', () => ({
  inviteTeamMember: (...args: unknown[]) => mocks.inviteTeamMember(...args),
}));
vi.mock('@/lib/teams/store', () => ({
  createSupabaseTeamStore: (...args: unknown[]) => mocks.createStore(...args),
}));

import { POST } from './route';

const TEAM = 'aaaaaaaa-0000-4000-8000-000000000001';

function rawRequest(body: string) {
  return new NextRequest(`https://dokkit.space/app/api/teams/${TEAM}/members`, {
    method: 'POST',
    headers: { authorization: 'Bearer test', 'content-type': 'application/json' },
    body,
  });
}

function request(body: unknown) {
  return rawRequest(JSON.stringify(body));
}

function call(body: unknown, teamId = TEAM) {
  return POST(request(body), { params: { teamId } });
}

describe('POST /api/teams/[teamId]/members', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.verifyUser.mockResolvedValue({ ok: true, userId: 'admin-1' });
    mocks.createStore.mockReturnValue({});
  });

  it('invites a person and returns the invited row', async () => {
    mocks.inviteTeamMember.mockResolvedValue({
      ok: true,
      value: { user_id: 'invitee-1', role: 'member', status: 'invited' },
    });

    const response = await call({ email: 'invitee@test.local' });

    expect(response.status).toBe(201);
    expect((await response.json()).member).toEqual({
      userId: 'invitee-1',
      role: 'member',
      status: 'invited',
    });
    expect(mocks.inviteTeamMember).toHaveBeenCalledWith(
      expect.anything(),
      {
        userId: 'admin-1',
        teamId: TEAM,
        email: 'invitee@test.local',
        role: undefined,
      },
      expect.any(Function)
    );
  });

  it('rejects a malformed team id before the service', async () => {
    const response = await call({ email: 'invitee@test.local' }, 'team-1');

    expect(response.status).toBe(400);
    expect(mocks.inviteTeamMember).not.toHaveBeenCalled();
  });

  it('returns the service status for a full team', async () => {
    mocks.inviteTeamMember.mockResolvedValue({
      ok: false,
      status: 409,
      error: 'This team already has 5 active seats.',
    });

    const response = await call({ email: 'invitee@test.local' });

    expect(response.status).toBe(409);
    expect((await response.json()).error).toBe(
      'This team already has 5 active seats.'
    );
  });

  it('treats a null JSON body as a bad email, not a crash', async () => {
    mocks.inviteTeamMember.mockResolvedValue({
      ok: false,
      status: 400,
      error: 'A valid email is required.',
    });

    const response = await POST(rawRequest('null'), {
      params: { teamId: TEAM },
    });

    expect(response.status).toBe(400);
    expect(mocks.inviteTeamMember).toHaveBeenCalledWith(
      expect.anything(),
      {
        userId: 'admin-1',
        teamId: TEAM,
        email: undefined,
        role: undefined,
      },
      expect.any(Function)
    );
  });

  it('rejects a bad body and an unauthenticated caller', async () => {
    const badBody = await POST(
      new NextRequest(`https://dokkit.space/app/api/teams/${TEAM}/members`, {
        method: 'POST',
        headers: { authorization: 'Bearer test' },
        body: '{',
      }),
      { params: { teamId: TEAM } }
    );
    expect(badBody.status).toBe(400);

    mocks.verifyUser.mockResolvedValue({
      ok: false,
      error: 'Missing authorization token',
      status: 401,
    });
    const unauthenticated = await call({ email: 'invitee@test.local' });
    expect(unauthenticated.status).toBe(401);
  });
});
