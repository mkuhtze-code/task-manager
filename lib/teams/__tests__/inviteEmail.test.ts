import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  sendEmail: vi.fn(),
}));

vi.mock('@/lib/email', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/email')>();
  return { ...actual, sendEmail: mocks.sendEmail };
});

import { sendTeamInviteEmail } from '../inviteEmail';

const ORIGINAL_APP_URL = process.env.NEXT_PUBLIC_APP_URL;

beforeEach(() => {
  vi.clearAllMocks();
  process.env.NEXT_PUBLIC_APP_URL = 'https://app.test';
  mocks.sendEmail.mockResolvedValue({ ok: true, id: 'email-1' });
});

afterEach(() => {
  if (ORIGINAL_APP_URL === undefined) delete process.env.NEXT_PUBLIC_APP_URL;
  else process.env.NEXT_PUBLIC_APP_URL = ORIGINAL_APP_URL;
});

describe('sendTeamInviteEmail', () => {
  it('links to Account Teams and identifies the team and role', async () => {
    await sendTeamInviteEmail({
      to: 'invitee@test.local',
      teamName: 'Crew',
      role: 'admin',
    });

    const mail = mocks.sendEmail.mock.calls[0][0];
    expect(mail.to).toBe('invitee@test.local');
    expect(mail.subject).toBe('You are invited to Crew on Dokkit');
    expect(mail.text).toContain('https://app.test/app/account?section=teams');
    expect(mail.text).toContain('an admin');
    expect(mail.tags).toEqual([{ name: 'type', value: 'team_invite' }]);
  });

  it('adds the app base path only once', async () => {
    process.env.NEXT_PUBLIC_APP_URL = 'https://app.test/app/';

    await sendTeamInviteEmail({
      to: 'invitee@test.local',
      teamName: 'Crew',
      role: 'member',
    });

    const mail = mocks.sendEmail.mock.calls[0][0];
    expect(mail.text).toContain('https://app.test/app/account?section=teams');
    expect(mail.text).not.toContain('/app/app/');
  });

  it('escapes the team name in the HTML body', async () => {
    await sendTeamInviteEmail({
      to: 'invitee@test.local',
      teamName: '<script>alert(1)</script>',
      role: 'member',
    });

    const mail = mocks.sendEmail.mock.calls[0][0];
    expect(mail.html).not.toContain('<script>');
    expect(mail.html).toContain('&lt;script&gt;');
  });

  it('throws when the email service rejects the message', async () => {
    mocks.sendEmail.mockResolvedValue({ ok: false, error: 'no key' });

    await expect(
      sendTeamInviteEmail({
        to: 'invitee@test.local',
        teamName: 'Crew',
        role: 'member',
      })
    ).rejects.toThrow('Team invite email failed: no key');
  });
});
