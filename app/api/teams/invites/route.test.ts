import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const mocks = vi.hoisted(() => ({
  verifyUser: vi.fn(),
  listTeamInvites: vi.fn(),
  createStore: vi.fn(),
}));

vi.mock('@/lib/verifyUser', () => ({
  verifyUser: (...args: unknown[]) => mocks.verifyUser(...args),
}));
vi.mock('@/lib/teams/service', () => ({
  listTeamInvites: (...args: unknown[]) => mocks.listTeamInvites(...args),
}));
vi.mock('@/lib/teams/store', () => ({
  createSupabaseTeamStore: (...args: unknown[]) => mocks.createStore(...args),
}));

import { GET } from './route';

const INVITES = [
  { teamId: 'team-1', teamName: 'Crew', role: 'member' },
  { teamId: 'team-2', teamName: 'Studio', role: 'admin' },
];

function call() {
  return GET(
    new NextRequest('https://dokkit.space/app/api/teams/invites', {
      headers: { authorization: 'Bearer test' },
    })
  );
}

describe('GET /api/teams/invites', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.verifyUser.mockResolvedValue({ ok: true, userId: 'invitee-1' });
    mocks.createStore.mockReturnValue({});
    mocks.listTeamInvites.mockResolvedValue(INVITES);
  });

  it('returns the caller pending invites', async () => {
    const response = await call();

    expect(response.status).toBe(200);
    expect((await response.json()).invites).toEqual(INVITES);
    expect(mocks.listTeamInvites).toHaveBeenCalledWith(expect.anything(), 'invitee-1');
  });

  it('rejects an unauthenticated caller', async () => {
    mocks.verifyUser.mockResolvedValue({
      ok: false,
      error: 'Missing authorization token',
      status: 401,
    });

    const response = await call();

    expect(response.status).toBe(401);
    expect(mocks.listTeamInvites).not.toHaveBeenCalled();
  });

  it('returns 500 when the read fails', async () => {
    mocks.listTeamInvites.mockRejectedValue(new Error('db down'));

    const response = await call();

    expect(response.status).toBe(500);
    expect((await response.json()).error).toBe('Could not load team invites.');
  });
});
