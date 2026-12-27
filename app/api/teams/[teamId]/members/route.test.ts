import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const mocks = vi.hoisted(() => ({
  verifyUser: vi.fn(),
  inviteTeamMember: vi.fn(),
  createStore: vi.fn(),
  checkRateLimit: vi.fn(),
  from: vi.fn(),
  logError: vi.fn(),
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
vi.mock('@/lib/ratelimit', () => ({
  checkRateLimit: (...args: unknown[]) => mocks.checkRateLimit(...args),
}));
vi.mock('@/lib/supabaseAdmin', () => ({
  supabaseAdmin: { from: (...args: unknown[]) => mocks.from(...args) },
}));
vi.mock('@/lib/logError', () => ({
  logError: (...args: unknown[]) => mocks.logError(...args),
}));

import { POST } from './route';

function inviteCount(count: number | null, error: unknown = null) {
  const builder: any = { calls: [] as unknown[][] };
  for (const method of ['select', 'eq', 'gte']) {
    builder[method] = vi.fn((...args: unknown[]) => {
      builder.calls.push([method, ...args]);
      return builder;
    });
  }
  builder.then = (
    resolve: (value: unknown) => unknown,
    reject: (reason: unknown) => unknown
  ) => Promise.resolve({ count, error }).then(resolve, reject);
  return builder;
}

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
  return POST(request(body), { params: Promise.resolve({ teamId }) });
}

describe('POST /api/teams/[teamId]/members', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.verifyUser.mockResolvedValue({ ok: true, userId: 'admin-1' });
    mocks.createStore.mockReturnValue({});
    mocks.checkRateLimit.mockResolvedValue({ allowed: true, remaining: 4 });
    mocks.from.mockReturnValue(inviteCount(0));
  });

  it('invites a person and returns the same generic response', async () => {
    mocks.inviteTeamMember.mockResolvedValue({
      ok: true,
      value: { user_id: 'invitee-1', role: 'member', status: 'invited' },
    });

    const response = await call({ email: 'invitee@test.local' });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      ok: true,
      message: 'If that address has an account, the invite was created.',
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
    expect(mocks.checkRateLimit).toHaveBeenCalledWith(
      'user:admin-1:team-invite',
      'strict'
    );
  });

  it('returns 429 and invites nobody when the stricter limit is reached', async () => {
    mocks.checkRateLimit.mockResolvedValue({ allowed: false, remaining: 0 });

    const response = await call({ email: 'invitee@test.local' });

    expect(response.status).toBe(429);
    expect((await response.json()).error).toBe(
      'Too many invites. Try again in a minute.'
    );
    expect(mocks.inviteTeamMember).not.toHaveBeenCalled();
  });

  it('returns 429 when the team already used its invites for this hour', async () => {
    const capQuery = inviteCount(20);
    mocks.from.mockReturnValue(capQuery);

    const response = await call({ email: 'invitee@test.local' });

    expect(response.status).toBe(429);
    expect((await response.json()).error).toBe(
      'This team has reached its invite limit for now.'
    );
    expect(mocks.inviteTeamMember).not.toHaveBeenCalled();
    // Count invite events, not pending rows: a cancel-and-re-invite writes a
    // second event under the same row, so the cap still sees it.
    expect(mocks.from).toHaveBeenCalledWith('team_activity');
    expect(capQuery.calls).toContainEqual(['eq', 'team_id', TEAM]);
    expect(capQuery.calls).toContainEqual(['eq', 'action', 'member_invited']);
    expect(capQuery.calls).toContainEqual(['gte', 'created_at', expect.any(String)]);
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
      params: Promise.resolve({ teamId: TEAM }),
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

  it('logs a failed invite so it shows on the admin Errors page', async () => {
    mocks.inviteTeamMember.mockRejectedValue(new Error('db down'));

    const response = await call({ email: 'invitee@test.local', role: 'admin' });

    expect(response.status).toBe(500);
    expect((await response.json()).error).toBe('Could not invite this person.');
    expect(mocks.logError).toHaveBeenCalledWith(
      'server',
      'teams:invite',
      expect.any(Error),
      expect.objectContaining({
        teamId: TEAM,
        email: 'i***@test.local',
        role: 'admin',
      }),
      'admin-1'
    );
  });

  it('rejects a bad body and an unauthenticated caller', async () => {
    const badBody = await POST(
      new NextRequest(`https://dokkit.space/app/api/teams/${TEAM}/members`, {
        method: 'POST',
        headers: { authorization: 'Bearer test' },
        body: '{',
      }),
      { params: Promise.resolve({ teamId: TEAM }) }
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
