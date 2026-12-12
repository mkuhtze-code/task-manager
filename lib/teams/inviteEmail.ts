import { appBaseUrl } from '@/lib/billing/stripe';
import { sendEmail, teamInviteUser } from '@/lib/email';
import type { TeamRole } from './readModel';

export type TeamInviteEmail = {
  to: string;
  teamName: string;
  role: TeamRole;
};

/**
 * Best-effort invite email. The invite row is already saved before this runs.
 * A failure throws so the caller can log it; it must not remove the invite.
 */
export async function sendTeamInviteEmail(
  invite: TeamInviteEmail
): Promise<void> {
  const accountUrl = `${appBaseUrl()}/account?section=teams`;
  const content = teamInviteUser({
    teamName: invite.teamName,
    role: invite.role,
    accountUrl,
  });

  const result = await sendEmail({
    to: invite.to,
    subject: content.subject,
    html: content.html,
    text: content.text,
    tags: [{ name: 'type', value: 'team_invite' }],
  });

  if (!result.ok) {
    throw new Error(`Team invite email failed: ${result.error}`);
  }
}
