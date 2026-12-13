import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const mocks = vi.hoisted(() => ({
  verifyUser: vi.fn(),
  createTeam: vi.fn(),
  listActiveTeams: vi.fn(),
  createStore: vi.fn(),
  checkRateLimit: vi.fn(),
  logError: vi.fn(),
}));

vi.mock('@/lib/verifyUser', () => ({
  verifyUser: (...args: unknown[]) => mocks.verifyUser(...args),
}));
vi.mock('@/lib/teams/service', () => ({
  createTeam: (...args: unknown[]) => mocks.createTeam(...args),
  listActiveTeams: (...args: unknown[]) => mocks.listActiveTeams(...args),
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

import { GET, POST } from './route';

function rawRequest(body: string) {
  return new NextRequest('https://dokkit.space/app/api/teams', {
    method: 'POST',
    headers: { authorization: 'Bearer test', 'content-type': 'application/json' },
    body,
  });
}

function request(body: unknown) {
  return rawRequest(JSON.stringify(body));
}

function getRequest() {
  return GET(
    new NextRequest('https://dokkit.space/app/api/teams', {
      headers: { authorization: 'Bearer test' },
    })
  );
}

describe('GET /api/teams', () => {
  const TEAMS = [
    { teamId: 'team-1', teamName: 'Crew', role: 'owner' },
    { teamId: 'team-2', teamName: 'Studio', role: 'member' },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.verifyUser.mockResolvedValue({ ok: true, userId: 'owner-1' });
    mocks.createStore.mockReturnValue({});
    mocks.listActiveTeams.mockResolvedValue(TEAMS);
  });

  it('returns the caller active teams and disables caching', async () => {
    const response = await getRequest();

    expect(response.status).toBe(200);
    expect((await response.json()).teams).toEqual(TEAMS);
    expect(mocks.listActiveTeams).toHaveBeenCalledWith(
      expect.anything(),
      'owner-1'
    );
    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  it('rejects an unauthenticated caller', async () => {
    mocks.verifyUser.mockResolvedValue({
      ok: false,
      error: 'Missing authorization token',
      status: 401,
    });

    const response = await getRequest();

    expect(response.status).toBe(401);
    expect(mocks.listActiveTeams).not.toHaveBeenCalled();
  });

  it('returns 500 when the read fails', async () => {
    mocks.listActiveTeams.mockRejectedValue(new Error('db down'));

    const response = await getRequest();

    expect(response.status).toBe(500);
    expect((await response.json()).error).toBe('Could not load teams.');
  });
});

describe('POST /api/teams', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.verifyUser.mockResolvedValue({ ok: true, userId: 'owner-1' });
    mocks.createStore.mockReturnValue({});
    mocks.checkRateLimit.mockResolvedValue({ allowed: true, remaining: 19 });
  });

  it('creates a team for the signed-in owner', async () => {
    mocks.createTeam.mockResolvedValue({
      ok: true,
      value: { id: 'team-1', name: 'Crew', ownerId: 'owner-1', activeSeats: 1 },
    });

    const response = await POST(request({ name: 'Crew' }));

    expect(response.status).toBe(201);
    expect((await response.json()).team).toMatchObject({
      id: 'team-1',
      ownerId: 'owner-1',
    });
    expect(mocks.createTeam).toHaveBeenCalledWith(expect.anything(), {
      userId: 'owner-1',
      name: 'Crew',
    });
    expect(mocks.checkRateLimit).toHaveBeenCalledWith('user:owner-1:teams-create');
  });

  it('returns 429 and creates nothing when the per-user limit is reached', async () => {
    mocks.checkRateLimit.mockResolvedValue({ allowed: false, remaining: 0 });

    const response = await POST(request({ name: 'Crew' }));

    expect(response.status).toBe(429);
    expect((await response.json()).error).toBe(
      'Too many team requests. Try again in a minute.'
    );
    expect(mocks.createTeam).not.toHaveBeenCalled();
  });

  it('returns the service status and message', async () => {
    mocks.createTeam.mockResolvedValue({
      ok: false,
      status: 403,
      error: 'Teams require a Dokkit plan.',
    });

    const response = await POST(request({ name: 'Crew' }));

    expect(response.status).toBe(403);
    expect((await response.json()).error).toBe('Teams require a Dokkit plan.');
  });

  it('rejects a bad body and an unauthenticated caller', async () => {
    const badBody = await POST(
      new NextRequest('https://dokkit.space/app/api/teams', {
        method: 'POST',
        headers: { authorization: 'Bearer test' },
        body: '{',
      })
    );
    expect(badBody.status).toBe(400);
    expect(mocks.createTeam).not.toHaveBeenCalled();

    mocks.verifyUser.mockResolvedValue({
      ok: false,
      error: 'Missing authorization token',
      status: 401,
    });
    const unauthenticated = await POST(request({ name: 'Crew' }));
    expect(unauthenticated.status).toBe(401);
  });

  it('treats a null JSON body as a bad name, not a crash', async () => {
    mocks.createTeam.mockResolvedValue({
      ok: false,
      status: 400,
      error: 'A team name between 1 and 100 characters is required.',
    });

    const response = await POST(rawRequest('null'));

    expect(response.status).toBe(400);
    expect(mocks.createTeam).toHaveBeenCalledWith(expect.anything(), {
      userId: 'owner-1',
      name: undefined,
    });
  });

  it('returns 500 when the write fails', async () => {
    mocks.createTeam.mockRejectedValue(new Error('db down'));

    const response = await POST(request({ name: 'Crew' }));

    expect(response.status).toBe(500);
    expect((await response.json()).error).toBe('Could not create the team.');
    expect(mocks.logError).toHaveBeenCalledWith(
      'server',
      'teams:create',
      expect.any(Error),
      expect.objectContaining({ name: 'Crew' }),
      'owner-1'
    );
  });
});
