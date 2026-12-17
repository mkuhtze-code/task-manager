import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const mocks = vi.hoisted(() => ({
  verifyUser: vi.fn(),
  getTeamDetail: vi.fn(),
  createStore: vi.fn(),
}));

vi.mock('@/lib/verifyUser', () => ({
  verifyUser: (...args: unknown[]) => mocks.verifyUser(...args),
}));
vi.mock('@/lib/teams/service', () => ({
  getTeamDetail: (...args: unknown[]) => mocks.getTeamDetail(...args),
}));
vi.mock('@/lib/teams/store', () => ({
  createSupabaseTeamStore: (...args: unknown[]) => mocks.createStore(...args),
}));

import { GET } from './route';

const TEAM = 'aaaaaaaa-0000-4000-8000-000000000001';

function call(teamId = TEAM) {
  return GET(
    new NextRequest(`https://dokkit.space/app/api/teams/${teamId}`, {
      headers: { authorization: 'Bearer test' },
    }),
    { params: Promise.resolve({ teamId }) }
  );
}

describe('GET /api/teams/[teamId]', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.verifyUser.mockResolvedValue({ ok: true, userId: 'member-1' });
    mocks.createStore.mockReturnValue({});
    mocks.getTeamDetail.mockResolvedValue({
      id: TEAM,
      name: 'Crew',
      members: [],
      activeSeats: 1,
    });
  });

  it('returns the team for a member and disables caching', async () => {
    const response = await call();

    expect(response.status).toBe(200);
    expect((await response.json()).team.name).toBe('Crew');
    expect(mocks.getTeamDetail).toHaveBeenCalledWith(
      expect.anything(),
      'member-1',
      TEAM
    );
    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  it('returns 404 when the caller cannot see the team', async () => {
    mocks.getTeamDetail.mockResolvedValue(null);

    const response = await call();

    expect(response.status).toBe(404);
    expect((await response.json()).error).toBe('Team not found.');
  });

  it('rejects a bad id and an unauthenticated caller', async () => {
    const badId = await call('team-1');
    expect(badId.status).toBe(400);
    expect(mocks.getTeamDetail).not.toHaveBeenCalled();

    mocks.verifyUser.mockResolvedValue({
      ok: false,
      error: 'Missing authorization token',
      status: 401,
    });
    const unauthenticated = await call();
    expect(unauthenticated.status).toBe(401);
  });

  it('returns 500 when the read fails', async () => {
    mocks.getTeamDetail.mockRejectedValue(new Error('db down'));

    const response = await call();

    expect(response.status).toBe(500);
    expect((await response.json()).error).toBe('Could not load this team.');
  });
});
