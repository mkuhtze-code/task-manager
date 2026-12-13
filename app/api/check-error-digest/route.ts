import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { logError } from '@/lib/logError';
import { appBaseUrl } from '@/lib/billing/stripe';
import {
  contactInbox,
  sendEmail,
  serverErrorDigestAdmin,
} from '@/lib/email';
import {
  DIGEST_SENT_ROUTE,
  groupErrors,
  isCronRequest,
  isDigestAuthorized,
  utcDayStart,
} from '@/lib/admin/errorDigest';

// This endpoint reads the error log and sends mail. Without this declaration
// Next may run GET during static prerendering.
export const dynamic = 'force-dynamic';

/** New rows in this window are reported. Run the cron once a day. */
const WINDOW_HOURS = 24;
const MAX_ROWS = 500;
const MAX_GROUPS_IN_EMAIL = 20;

type ErrorRow = {
  route: string | null;
  message: string;
  created_at: string;
};

/** Admin addresses come from the admins table, so no extra setting is needed. */
async function adminEmails(): Promise<string[]> {
  const { data } = await supabaseAdmin.from('admins').select('user_id');
  const ids = (data ?? [])
    .map((row) => row.user_id)
    .filter((id): id is string => typeof id === 'string' && id.length > 0);

  const emails: string[] = [];
  for (const id of ids) {
    const { data: user } = await supabaseAdmin.auth.admin.getUserById(id);
    const email = user?.user?.email;
    if (email) emails.push(email);
  }
  return [...new Set(emails)];
}

/** True when a digest already went out in this UTC day. */
async function digestSentToday(dayStart: string): Promise<boolean> {
  const { data } = await supabaseAdmin
    .from('error_logs')
    .select('id')
    .eq('route', DIGEST_SENT_ROUTE)
    .gte('created_at', dayStart)
    .limit(1);
  return (data ?? []).length > 0;
}

/**
 * Claim today's send before the mail goes out, so two calls in a minute do
 * not both send. Returns the marker id, or null when another call claimed it.
 */
async function claimDigestSend(
  newErrors: number
): Promise<{ id: string | null; failed: boolean }> {
  const { data, error } = await supabaseAdmin
    .from('error_logs')
    .insert({
      source: 'server',
      route: DIGEST_SENT_ROUTE,
      message: `Error digest sent (${newErrors} new errors)`,
      resolved: true,
      context: { newErrors },
    })
    .select('id')
    .single();

  if (error) return { id: null, failed: true };
  return { id: (data as { id?: string } | null)?.id ?? null, failed: false };
}

async function releaseClaim(id: string) {
  const { error } = await supabaseAdmin
    .from('error_logs')
    .delete()
    .eq('id', id);
  if (error) {
    console.error('Failed to release the error digest marker', error);
  }
}

/**
 * Daily digest of new server errors, so the admin Errors page is not the only
 * way to find out. An empty window sends no mail. A cron call needs no secret:
 * it is capped at one email per UTC day.
 */
export async function GET(req: NextRequest) {
  const trusted = isDigestAuthorized(req);
  if (!trusted && !isCronRequest(req)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const force = trusted && new URL(req.url).searchParams.get('force') === '1';
  const dayStart = utcDayStart();

  if (!force && (await digestSentToday(dayStart))) {
    return NextResponse.json({ ok: true, sent: 0, skipped: 'already-sent-today' });
  }

  const since = new Date(
    Date.now() - WINDOW_HOURS * 60 * 60 * 1000
  ).toISOString();

  const { data, error } = await supabaseAdmin
    .from('error_logs')
    .select('route,message,created_at')
    .eq('source', 'server')
    .eq('resolved', false)
    .gte('created_at', since)
    .order('created_at', { ascending: false })
    .limit(MAX_ROWS);

  if (error) {
    await logError('server', 'check-error-digest:read', error, {
      windowHours: WINDOW_HOURS,
    });
    return NextResponse.json(
      { error: 'Could not read the error log.' },
      { status: 500 }
    );
  }

  const rows = (data ?? []) as ErrorRow[];
  if (rows.length === 0) {
    return NextResponse.json({ ok: true, newErrors: 0, sent: 0 });
  }

  let markerId: string | null = null;
  if (!force) {
    const claim = await claimDigestSend(rows.length);
    if (claim.failed) {
      // A failed marker write must not stop the alert.
      await logError(
        'server',
        'check-error-digest:mark',
        new Error('Could not write the digest sent marker'),
        { newErrors: rows.length }
      );
    } else if (!claim.id) {
      return NextResponse.json({
        ok: true,
        sent: 0,
        skipped: 'already-sent-today',
      });
    } else {
      markerId = claim.id;
    }
  }

  const groups = groupErrors(rows);
  const emails = await adminEmails();
  const recipients = emails.length > 0 ? emails : [contactInbox()];
  const content = serverErrorDigestAdmin({
    total: rows.length,
    groups: groups.slice(0, MAX_GROUPS_IN_EMAIL),
    hidden: Math.max(groups.length - MAX_GROUPS_IN_EMAIL, 0),
    windowHours: WINDOW_HOURS,
    errorsUrl: `${appBaseUrl()}/admin/errors`,
  });

  const result = await sendEmail({
    to: recipients,
    subject: content.subject,
    html: content.html,
    text: content.text,
    tags: [{ name: 'type', value: 'error_digest' }],
  });

  if (!result.ok) {
    if (markerId) await releaseClaim(markerId);
    await logError(
      'server',
      'check-error-digest:send',
      new Error(`Error digest email failed: ${result.error}`),
      { recipients: recipients.length, newErrors: rows.length }
    );
    return NextResponse.json(
      { error: 'Could not send the digest.' },
      { status: 500 }
    );
  }

  return NextResponse.json({
    ok: true,
    newErrors: rows.length,
    groups: groups.length,
    recipients: recipients.length,
    sent: 1,
  });
}
