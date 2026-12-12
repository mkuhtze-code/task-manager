import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const mocks = vi.hoisted(() => ({
  verifyUser: vi.fn(),
  resend: vi.fn(),
  cancel: vi.fn(),
  createStore: vi.fn(),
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
  return POST(request('POST'), { params: ids });
}

function cancel(ids = { teamId: TEAM, memberId: MEMBER }) {
  return DELETE(request('DELETE'), { params: ids });
}

describe('POST/DELETE /api/teams/[teamId]/invites/[memberId]', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.verifyUser.mockResolvedValue({ ok: true, userId: 'admin-1' });
    mocks.createStore.mockReturnValue({});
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
  });
});
