import { NextRequest, NextResponse } from 'next/server';
import { verifyUser } from '@/lib/verifyUser';
import { assertCanUseFeature } from '@/lib/billing/serverEntitlements';
import { checkRateLimit } from '@/lib/ratelimit';
import { logError } from '@/lib/logError';
import { upsertFeedConnection } from '@/lib/calendar/store';
import { fetchIcsText, validateFeedUrl } from '@/lib/calendar/ics/ics';
import { seedConnectionCalendars, syncConnection } from '@/lib/calendar/sync';

export async function POST(req: NextRequest) {
  const auth = await verifyUser(req);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const gate = await assertCanUseFeature(auth.userId, 'calendar');
  if (!gate.ok) return NextResponse.json({ error: gate.error }, { status: gate.status });
  const { allowed } = await checkRateLimit(`user:${auth.userId}:calendar-feed`);
  if (!allowed) return NextResponse.json({ error: 'Too many requests. Try again shortly.' }, { status: 429 });

  let body: { label?: unknown; url?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }
  const label = typeof body.label === 'string' ? body.label.trim().slice(0, 80) : '';
  const rawUrl = typeof body.url === 'string' ? body.url.trim() : '';
  if (!label) return NextResponse.json({ error: 'Give this calendar a name.' }, { status: 400 });
  if (!rawUrl || rawUrl.length > 2000) return NextResponse.json({ error: 'Paste the calendar feed address.' }, { status: 400 });

  try {
    const url = validateFeedUrl(rawUrl);
    await fetchIcsText(url.toString());
    const connection = await upsertFeedConnection({ userId: auth.userId, label, feedUrl: url.toString() });
    let syncError: string | null = null;
    try {
      await seedConnectionCalendars(connection);
      const outcome = await syncConnection(connection, { force: true });
      if (outcome.status === 'failed') syncError = outcome.error;
    } catch (error) {
      syncError = error instanceof Error ? error.message.slice(0, 300) : 'The first feed sync failed.';
    }
    return NextResponse.json({
      ok: true,
      connectionId: connection.id,
      syncStatus: syncError ? 'error' : 'ok',
      warning: syncError ? 'Feed saved, but its first sync did not finish. Use Sync now to try again.' : null,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not add that calendar feed.';
    await logError('server', 'calendar:feeds', new Error(message.slice(0, 200)), { stage: 'add-feed' }, auth.userId);
    // Keep provider status codes and raw errors in the log, not on screen.
    const plain = /[{}\[\]]|\bError:|PGRST|JWT|SQL|returned an error|\b[45]\d\d\b|failed/i.test(message)
      ? 'The calendar feed could not be loaded. Check the address and sharing settings, then try again.'
      : message;
    return NextResponse.json({ error: plain }, { status: 400 });
  }
}
