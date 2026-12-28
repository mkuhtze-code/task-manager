import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const mocks = vi.hoisted(() => ({
  verifyUser: vi.fn(),
  resend: vi.fn(),
  cancel: vi.fn(),
  createStore: vi.fn(),
  checkRateLimit: vi.fn(),
  logError: vi.fn(),
}));

vi.mock('@/lib/verifyUser', () => ({
  verifyUser: (...args: unknown[]) => mocks.verifyUser(...args),
}));
vi.mock('@/lib/teams/service', () => ({
  resendTeamInvite: (...args: unknown[]) => mocks.resend(...args),
  cancelTeamInvite: (...args: unknown[]) => mocks.cancel(...args),
}));
vi.mock('@/lib/teams/store', () => ({
  createSupabaseTeamStore: (...args: unknown[]) => mocks.createStore(...args),
}));
vi.mock('@/lib/teams/inviteEmail', () => ({
  sendTeamInviteEmail: vi.fn(),
}));
vi.mock('@/lib/ratelimit', () => ({
  checkRateLimit: (...args: unknown[]) => mocks.checkRateLimit(...args),
}));
vi.mock('@/lib/logError', () => ({
  logError: (...args: unknown[]) => mocks.logError(...args),
}));

import { DELETE, POST } from './route';

const TEAM = 'aaaaaaaa-0000-4000-8000-000000000001';
const MEMBER = 'bbbbbbbb-0000-4000-8000-000000000002';
const INVITE = {
  userId: MEMBER,
  role: 'member',
  email: 'invitee@test.local',
  displayName: null,
};

function request(method: 'POST' | 'DELETE') {
  return new NextRequest(
    `https://dokkit.space/app/api/teams/${TEAM}/invites/${MEMBER}`,
    {
      method,
      headers: { authorization: 'Bearer test' },
    }
  );
}

function resend(ids = { teamId: TEAM, memberId: MEMBER }) {
  return POST(request('POST'), { params: Promise.resolve(ids) });
}

function cancel(ids = { teamId: TEAM, memberId: MEMBER }) {
  return DELETE(request('DELETE'), { params: Promise.resolve(ids) });
}

describe('POST/DELETE /api/teams/[teamId]/invites/[memberId]', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.verifyUser.mockResolvedValue({ ok: true, userId: 'admin-1' });
    mocks.createStore.mockReturnValue({});
    mocks.checkRateLimit.mockResolvedValue({ allowed: true, remaining: 4 });
    mocks.resend.mockResolvedValue({ ok: true, value: { emailSent: true } });
    mocks.cancel.mockResolvedValue({ ok: true, value: [] });
  });

  it('resends an invite and reports the send', async () => {
    const response = await resend();

    expect(response.status).toBe(200);
    expect((await response.json()).emailSent).toBe(true);
    expect(mocks.resend).toHaveBeenCalledWith(
      expect.anything(),
      { actorId: 'admin-1', teamId: TEAM, memberId: MEMBER },
      expect.any(Function)
    );
    expect(mocks.checkRateLimit).toHaveBeenCalledWith(
      'user:admin-1:team-invite-resend',
      'strict'
    );
  });

  it('returns 429 and resends nothing when the limit is reached', async () => {
    mocks.checkRateLimit.mockResolvedValue({ allowed: false, remaining: 0 });

    const response = await resend();

    expect(response.status).toBe(429);
    expect((await response.json()).error).toBe(
      'Too many invite resends. Try again in a minute.'
    );
    expect(mocks.resend).not.toHaveBeenCalled();
  });

  it('rate limits a cancel', async () => {
    const response = await cancel();

    expect(response.status).toBe(200);
    expect(mocks.checkRateLimit).toHaveBeenCalledWith(
      'user:admin-1:team-invite-cancel'
    );
  });

  it('returns 429 and cancels nothing when the cancel limit is reached', async () => {
    mocks.checkRateLimit.mockResolvedValue({ allowed: false, remaining: 0 });

    const response = await cancel();

    expect(response.status).toBe(429);
    expect(mocks.cancel).not.toHaveBeenCalled();
  });

  it('cancels an invite and returns the remaining invites', async () => {
    mocks.cancel.mockResolvedValue({ ok: true, value: [INVITE] });

    const response = await cancel();

    expect(response.status).toBe(200);
    expect((await response.json()).invites).toEqual([INVITE]);
    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  it('returns the service error for a missing invite', async () => {
    mocks.resend.mockResolvedValue({
      ok: false,
      status: 404,
      error: 'No pending invite found.',
    });

    const response = await resend();

    expect(response.status).toBe(404);
    expect((await response.json()).error).toBe('No pending invite found.');
  });

  it('rejects bad ids before the service', async () => {
    const badTeam = await resend({ teamId: 'team-1', memberId: MEMBER });
    expect(badTeam.status).toBe(400);

    const badMember = await cancel({ teamId: TEAM, memberId: 'member-1' });
    expect(badMember.status).toBe(400);
    expect(mocks.resend).not.toHaveBeenCalled();
  });

  it('rejects an unauthenticated caller', async () => {
    mocks.verifyUser.mockResolvedValue({
      ok: false,
      error: 'Missing authorization token',
      status: 401,
    });

    expect((await resend()).status).toBe(401);
    expect((await cancel()).status).toBe(401);
  });

  it('returns 500 when the write fails', async () => {
    mocks.cancel.mockRejectedValue(new Error('db down'));

    const response = await cancel();

    expect(response.status).toBe(500);
    expect((await response.json()).error).toBe('Could not cancel this invite.');
    expect(mocks.logError).toHaveBeenCalledWith(
      'server',
      'teams:invite-cancel',
      expect.any(Error),
      expect.objectContaining({ teamId: TEAM, memberId: MEMBER }),
      'admin-1'
    );
  });

  it('logs a failed resend', async () => {
    mocks.resend.mockRejectedValue(new Error('db down'));

    const response = await resend();

    expect(response.status).toBe(500);
    expect((await response.json()).error).toBe(
      'Could not resend this invite.'
    );
    expect(mocks.logError).toHaveBeenCalledWith(
      'server',
      'teams:invite-resend',
      expect.any(Error),
      expect.objectContaining({ teamId: TEAM, memberId: MEMBER }),
      'admin-1'
    );
  });
});
