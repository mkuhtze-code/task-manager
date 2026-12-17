import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const mocks = vi.hoisted(() => ({
  verifyUser: vi.fn(),
  acceptTeamInvite: vi.fn(),
  createStore: vi.fn(),
  checkRateLimit: vi.fn(),
  logError: vi.fn(),
}));

vi.mock('@/lib/verifyUser', () => ({
  verifyUser: (...args: unknown[]) => mocks.verifyUser(...args),
}));
vi.mock('@/lib/teams/service', () => ({
  acceptTeamInvite: (...args: unknown[]) => mocks.acceptTeamInvite(...args),
}));
vi.mock('@/lib/teams/store', () => ({
  createSupabaseTeamStore: (...args: unknown[]) => mocks.createStore(...args),
}));
vi.mock('@/lib/ratelimit', () => ({
  checkRateLimit: (...args: unknown[]) => mocks.checkRateLimit(...args),
}));
vi.mock('@/lib/logError', () => ({
  logError: (...args: unknown[]) => mocks.logError(...args),
}));

import { POST } from './route';

const TEAM = 'aaaaaaaa-0000-4000-8000-000000000001';

function call(teamId = TEAM) {
  return POST(
    new NextRequest(
      `https://dokkit.space/app/api/teams/${teamId}/members/accept`,
      {
        method: 'POST',
        headers: { authorization: 'Bearer test' },
      }
    ),
    { params: Promise.resolve({ teamId }) }
  );
}

describe('POST /api/teams/[teamId]/members/accept', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.verifyUser.mockResolvedValue({ ok: true, userId: 'invitee-1' });
    mocks.createStore.mockReturnValue({});
    mocks.checkRateLimit.mockResolvedValue({ allowed: true, remaining: 19 });
  });

  it('accepts the invite and returns the team', async () => {
    mocks.acceptTeamInvite.mockResolvedValue({
      ok: true,
      value: { id: TEAM, viewerRole: 'member', activeSeats: 2 },
    });

    const response = await call();

    expect(response.status).toBe(200);
    expect((await response.json()).team).toMatchObject({
      id: TEAM,
      viewerRole: 'member',
      activeSeats: 2,
    });
    expect(mocks.acceptTeamInvite).toHaveBeenCalledWith(expect.anything(), {
      userId: 'invitee-1',
      teamId: TEAM,
    });
    expect(mocks.checkRateLimit).toHaveBeenCalledWith(
      'user:invitee-1:team-invite-accept'
    );
  });

  it('returns 429 and accepts nothing when the per-user limit is reached', async () => {
    mocks.checkRateLimit.mockResolvedValue({ allowed: false, remaining: 0 });

    const response = await call();

    expect(response.status).toBe(429);
    expect((await response.json()).error).toBe(
      'Too many invite requests. Try again in a minute.'
    );
    expect(mocks.acceptTeamInvite).not.toHaveBeenCalled();
  });

  it('rejects a malformed team id before the service', async () => {
    const response = await call('team-1');

    expect(response.status).toBe(400);
    expect(mocks.acceptTeamInvite).not.toHaveBeenCalled();
  });

  it('returns the service status for a full team', async () => {
    mocks.acceptTeamInvite.mockResolvedValue({
      ok: false,
      status: 409,
      error: 'This team already has 5 active seats.',
    });

    const response = await call();

    expect(response.status).toBe(409);
    expect((await response.json()).error).toBe(
      'This team already has 5 active seats.'
    );
  });

  it('rejects an unauthenticated caller', async () => {
    mocks.verifyUser.mockResolvedValue({
      ok: false,
      error: 'Missing authorization token',
      status: 401,
    });

    const response = await call();

    expect(response.status).toBe(401);
    expect(mocks.acceptTeamInvite).not.toHaveBeenCalled();
  });

  it('returns 500 when the write fails', async () => {
    mocks.acceptTeamInvite.mockRejectedValue(new Error('db down'));

    const response = await call();

    expect(response.status).toBe(500);
    expect((await response.json()).error).toBe('Could not accept this invite.');
    expect(mocks.logError).toHaveBeenCalledWith(
      'server',
      'teams:invite-accept',
      expect.any(Error),
      expect.objectContaining({ teamId: TEAM }),
      'invitee-1'
    );
  });
});
