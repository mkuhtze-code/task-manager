import { appBaseUrl } from '@/lib/billing/stripe';
import { sendEmail, teamWorkAssigned } from '@/lib/email';
import type { WorkAssignedEmail } from './workAssignments';

/**
 * Best-effort email for a job or meeting given to a teammate. The copy and
 * the assignment row are already saved before this runs. A failure throws so
 * the caller can log it; it must not remove the work.
 */
export async function sendWorkAssignedEmail(
  work: WorkAssignedEmail
): Promise<void> {
  const teamUrl = work.teamUrl.startsWith('http')
    ? work.teamUrl
    : `${appBaseUrl()}${work.teamUrl}`;
  const content = teamWorkAssigned({
    teamName: work.teamName,
    title: work.title,
    kind: work.kind,
    fromName: work.fromName,
    teamUrl,
  });

  const result = await sendEmail({
    to: work.to,
    subject: content.subject,
    html: content.html,
    text: content.text,
    tags: [{ name: 'type', value: 'team_work_assigned' }],
  });

  if (!result.ok) {
    throw new Error(`Team work email failed: ${result.error}`);
  }
}
