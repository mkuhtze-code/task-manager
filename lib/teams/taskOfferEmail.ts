import { appBaseUrl } from '@/lib/appUrl';
import { sendEmail, teamTaskOffer } from '@/lib/email';
import type { TaskOfferEmail } from './taskOffers';

/**
 * Best-effort offer email. The task is already in the receiver's Today and the
 * offer row is saved before this runs. A failure throws so the caller can log
 * it; it must not remove the task or the offer.
 */
export async function sendTaskOfferEmail(offer: TaskOfferEmail): Promise<void> {
  const todayUrl = offer.todayUrl.startsWith('http')
    ? offer.todayUrl
    : `${appBaseUrl()}${offer.todayUrl}`;
  const content = teamTaskOffer({
    teamName: offer.teamName,
    title: offer.title,
    fromName: offer.fromName,
    todayUrl,
  });

  const result = await sendEmail({
    to: offer.to,
    subject: content.subject,
    html: content.html,
    text: content.text,
    tags: [{ name: 'type', value: 'team_task_offer' }],
  });

  if (!result.ok) {
    throw new Error(`Task offer email failed: ${result.error}`);
  }
}
