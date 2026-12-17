import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const mocks = vi.hoisted(() => ({
  verifyUser: vi.fn(),
  declineTeamInvite: vi.fn(),
  createStore: vi.fn(),
  logError: vi.fn(),
}));

vi.mock('@/lib/verifyUser', () => ({
  verifyUser: (...args: unknown[]) => mocks.verifyUser(...args),
}));
vi.mock('@/lib/teams/service', () => ({
  declineTeamInvite: (...args: unknown[]) => mocks.declineTeamInvite(...args),
}));
vi.mock('@/lib/teams/store', () => ({
  createSupabaseTeamStore: (...args: unknown[]) => mocks.createStore(...args),
}));
vi.mock('@/lib/logError', () => ({
  logError: (...args: unknown[]) => mocks.logError(...args),
}));

import { POST } from './route';

const TEAM = 'aaaaaaaa-0000-4000-8000-000000000001';

function call(teamId = TEAM) {
  return POST(
    new NextRequest(
      `https://dokkit.space/app/api/teams/${teamId}/members/decline`,
      { method: 'POST', headers: { authorization: 'Bearer test' } }
    ),
    { params: Promise.resolve({ teamId }) }
  );
}

describe('POST /api/teams/[teamId]/members/decline', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.verifyUser.mockResolvedValue({ ok: true, userId: 'invitee-1' });
    mocks.createStore.mockReturnValue({});
    mocks.declineTeamInvite.mockResolvedValue({
      ok: true,
      value: { declined: true },
    });
  });

  it('declines the caller invite', async () => {
    const response = await call();

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ declined: true });
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(mocks.declineTeamInvite).toHaveBeenCalledWith(expect.anything(), {
      userId: 'invitee-1',
      teamId: TEAM,
    });
  });

  it('rejects a malformed team id before the service', async () => {
    const response = await call('team-1');

    expect(response.status).toBe(400);
    expect(mocks.declineTeamInvite).not.toHaveBeenCalled();
  });

  it('returns the service error for a missing invite', async () => {
    mocks.declineTeamInvite.mockResolvedValue({
      ok: false,
      status: 404,
      error: 'No invite found for this team.',
    });

    const response = await call();

    expect(response.status).toBe(404);
    expect((await response.json()).error).toBe(
      'No invite found for this team.'
    );
  });

  it('rejects an unauthenticated caller', async () => {
    mocks.verifyUser.mockResolvedValue({
      ok: false,
      error: 'Missing authorization token',
      status: 401,
    });

    expect((await call()).status).toBe(401);
    expect(mocks.declineTeamInvite).not.toHaveBeenCalled();
  });

  it('returns 500 when the write fails', async () => {
    mocks.declineTeamInvite.mockRejectedValue(new Error('db down'));

    const response = await call();

    expect(response.status).toBe(500);
    expect((await response.json()).error).toBe('Could not decline this invite.');
    expect(mocks.logError).toHaveBeenCalledWith(
      'server',
      'teams:invite-decline',
      expect.any(Error),
      expect.objectContaining({ teamId: TEAM }),
      'invitee-1'
    );
  });
});
