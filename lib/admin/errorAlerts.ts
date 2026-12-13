import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { appBaseUrl } from '@/lib/billing/stripe';
import { adminEmails } from './adminEmails';
import { ALERT_MARKER_PREFIX } from './errorMarkers';

/**
 * The digest runs once a day, which is too slow for an outage. When one route
 * fails many times in a short window, send one email at once.
 *
 * The alert is claimed with a resolved marker row before the send, so two
 * requests cannot both alert for the same route in the same window. The marker
 * also stops a repeat alert for one route until the window passes.
 */
export const ALERT_THRESHOLD = 5;
export const ALERT_WINDOW_MINUTES = 60;

/** Sends nothing for the email route itself, so a mail failure cannot loop. */
function canAlert(route: string): boolean {
  return Boolean(route) && !route.startsWith('email:');
}

export async function alertOnRepeatedFailures(
  route: string,
  now: Date = new Date()
): Promise<void> {
  if (!canAlert(route)) return;

  const since = new Date(
    now.getTime() - ALERT_WINDOW_MINUTES * 60 * 1000
  ).toISOString();

  const { count } = await supabaseAdmin
    .from('error_logs')
    .select('id', { count: 'exact', head: true })
    .eq('source', 'server')
    .eq('resolved', false)
    .eq('route', route)
    .gte('created_at', since);

  if ((count ?? 0) < ALERT_THRESHOLD) return;

  const markerRoute = `${ALERT_MARKER_PREFIX}${route}`;
  const { data: existing } = await supabaseAdmin
    .from('error_logs')
    .select('id')
    .eq('route', markerRoute)
    .gte('created_at', since)
    .limit(1);

  if ((existing ?? []).length > 0) return;

  const { data: claimed, error: claimError } = await supabaseAdmin
    .from('error_logs')
    .insert({
      source: 'server',
      route: markerRoute,
      message: `${count} failures on ${route} in ${ALERT_WINDOW_MINUTES} minutes`,
      resolved: true,
      context: { route, count, windowMinutes: ALERT_WINDOW_MINUTES },
    })
    .select('id')
    .single();

  if (claimError) {
    // A failed claim must not block the alert itself.
    console.error('Failed to claim the error alert marker', claimError);
  }

  const markerId = (claimed as { id?: string } | null)?.id ?? null;

  // Imported at call time: the email module imports logError, which imports
  // this file. A static import would make that cycle.
  const { contactInbox, sendEmail, serverErrorAlertAdmin } = await import(
    '@/lib/email'
  );

  const emails = await adminEmails();
  const recipients = emails.length > 0 ? emails : [contactInbox()];
  const content = serverErrorAlertAdmin({
    route,
    count: count ?? ALERT_THRESHOLD,
    windowMinutes: ALERT_WINDOW_MINUTES,
    errorsUrl: `${appBaseUrl()}/admin/errors`,
  });

  const result = await sendEmail({
    to: recipients,
    subject: content.subject,
    html: content.html,
    text: content.text,
    tags: [{ name: 'type', value: 'error_alert' }],
  });

  if (!result.ok) {
    if (markerId) {
      const { error } = await supabaseAdmin
        .from('error_logs')
        .delete()
        .eq('id', markerId);
      if (error) {
        console.error('Failed to release the error alert marker', error);
      }
    }
    console.error(`Error alert email failed: ${result.error}`);
  }
}
