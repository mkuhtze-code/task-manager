import { NextRequest, NextResponse } from 'next/server';
import { verifyUser } from '@/lib/verifyUser';
import { assertCanUseFeature } from '@/lib/billing/serverEntitlements';
import { checkRateLimit } from '@/lib/ratelimit';
import { logError } from '@/lib/logError';
import { decryptToken } from '@/lib/calendar/tokens';
import { revokeGoogleToken, googleCalendarRedirectUri, hasGoogleCalendarReadOnlyScopes } from '@/lib/calendar/google/oauth';
import {
  deleteCalendarConnectionForUser,
  getCalendarConnectionForUser,
  listUserCalendarConnections,
  listUserExternalCalendars,
} from '@/lib/calendar/store';
import { describeCalendarSync } from '@/lib/calendar/recovery';
import { syncConnection } from '@/lib/calendar/sync';

export async function GET(req: NextRequest) {
  const auth = await verifyUser(req);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const gate = await assertCanUseFeature(auth.userId, 'calendar');
  if (!gate.ok) return NextResponse.json({ error: gate.error }, { status: gate.status });

  try {
    const connections = await listUserCalendarConnections(auth.userId);
    const calendars = await listUserExternalCalendars(auth.userId);
    const byConnection = new Map<string, typeof calendars>();
    for (const calendar of calendars) {
      const group = byConnection.get(calendar.connection_id) ?? [];
      group.push(calendar);
      byConnection.set(calendar.connection_id, group);
    }
    return NextResponse.json({
      connections: connections.map((conn) => {
        const summary = describeCalendarSync({
          syncStatus: conn.sync_status,
          syncError: conn.sync_error,
          lastSyncAt: conn.last_sync_at,
        });
        const isGoogleOAuth = conn.provider === 'google' && (conn.auth_kind || 'oauth') === 'oauth';
        const needsReconnect = isGoogleOAuth && !hasGoogleCalendarReadOnlyScopes(conn.scopes);
        return {
          connection_id: conn.id,
          provider: conn.provider,
          auth_kind: conn.auth_kind || 'oauth',
          label: conn.label || null,
          connected_email: conn.connected_email,
          sync_status: conn.sync_status,
          sync_error: conn.sync_error,
          last_sync_at: conn.last_sync_at,
          last_attempt_at: conn.last_attempt_at || null,
          needs_reconnect: needsReconnect,
          reconnect_reason: needsReconnect ? 'missing_readonly_scope' : null,
          sync: summary,
          calendars: (byConnection.get(conn.id) ?? []).map((row) => ({
            id: row.id,
            provider_calendar_id: row.provider_calendar_id,
            name: row.name,
            is_default: row.is_default,
            selected: row.selected,
          })),
        };
      }),
      google: {
        configured: Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET && process.env.CALENDAR_TOKEN_ENCRYPTION_KEY),
        redirectUri: googleCalendarRedirectUri(req.nextUrl.origin),
      },
    });
  } catch (error) {
    await logError('server', 'calendar:connections', error, { stage: 'list' }, auth.userId);
    return NextResponse.json({ error: 'Could not load calendar connections. Try again.' }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  const auth = await verifyUser(req);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const gate = await assertCanUseFeature(auth.userId, 'calendar');
  if (!gate.ok) return NextResponse.json({ error: gate.error }, { status: gate.status });
  const { allowed } = await checkRateLimit(`user:${auth.userId}:calendar-disconnect`);
  if (!allowed) return NextResponse.json({ error: 'Too many requests. Try again shortly.' }, { status: 429 });

  const id = req.nextUrl.searchParams.get('id');
  if (!id) return NextResponse.json({ error: 'Connection id is required.' }, { status: 400 });

  try {
    const connection = await getCalendarConnectionForUser(id, auth.userId);
    if (!connection) return NextResponse.json({ error: 'Calendar connection not found.' }, { status: 404 });

    let revokeWarning: string | null = null;
    if (connection.provider === 'google' && connection.refresh_token) {
      try {
        await revokeGoogleToken(decryptToken(connection.refresh_token));
      } catch {
        revokeWarning = 'Google access could not be revoked automatically. Remove Dokkit from your Google account permissions.';
      }
    }
    const deleted = await deleteCalendarConnectionForUser(id, auth.userId);
    if (!deleted) return NextResponse.json({ error: 'Calendar connection not found.' }, { status: 404 });
    return NextResponse.json({
      ok: true,
      message: 'Calendar disconnected. Dokkit meetings and events already in your calendar were kept.',
      warning: revokeWarning,
    });
  } catch (error) {
    await logError('server', 'calendar:connections', error, { stage: 'disconnect', connectionId: id }, auth.userId);
    return NextResponse.json({ error: 'Could not disconnect the calendar. Try again.' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  // Sync now for every connected calendar. Kept here so Connections needs one route.
  const auth = await verifyUser(req);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const gate = await assertCanUseFeature(auth.userId, 'calendar');
  if (!gate.ok) return NextResponse.json({ error: gate.error }, { status: gate.status });
  const { allowed } = await checkRateLimit(`user:${auth.userId}:calendar-sync-now`);
  if (!allowed) return NextResponse.json({ error: 'Too many sync requests. Try again shortly.' }, { status: 429 });

  let force = false;
  try {
    const body = await req.json();
    force = body?.force === true;
  } catch {
    force = false;
  }
  const connections = await listUserCalendarConnections(auth.userId);
  if (connections.length === 0) {
    return NextResponse.json({ ok: false, error: 'No calendar is connected.' }, { status: 404 });
  }
  let failed = false;
  for (const connection of connections) {
    // Opening the app uses force=false, so the five-minute rate limit applies.
    // The explicit Sync now button sends force=true.
    const outcome = await syncConnection(connection, { force });
    if (outcome.status === 'failed') failed = true;
  }
  if (failed) {
    return NextResponse.json(
      { ok: false, syncStatus: 'error', error: 'Calendar sync did not complete. Your connection is saved; try again shortly.' },
      { status: 502 }
    );
  }
  return NextResponse.json({ ok: true, syncStatus: 'ok', synced: connections.length });
}
