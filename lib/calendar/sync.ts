/**
 * Calendar sync wiring.
 *
 * The policy lives in `lib/calendar/syncCore` (provider-independent). This
 * module connects it to Supabase storage and the Microsoft adapter, and keeps
 * the batch and connect-time entry points.
 */

import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { logError } from '@/lib/logError';
import { calendarAdapterFor } from '@/lib/calendar/providers';
import {
  computeSyncWindow,
  planAndPersistCalendars,
  resolveAccessToken,
  runCalendarSync,
  safeErrorMessage,
  type CalendarCredentials,
  type CalendarSyncOutcome,
  type CalendarSyncStore,
} from '@/lib/calendar/syncCore';
import {
  deleteConnectionsForUser,
  deleteLegacyOutlookMeetings,
  listCalendarConnections,
  listExternalCalendars,
  replaceCalendarEvents,
  syncExternalCalendars,
  updateConnectionSyncStatus,
  updateConnectionTokens,
  type CalendarConnectionRow,
} from '@/lib/calendar/store';
import { decryptToken } from '@/lib/calendar/tokens';
import type { CalendarProvider, SyncResult } from '@/lib/calendar/types';

export { computeSyncWindow } from '@/lib/calendar/syncCore';

export async function getUserTimeZone(userId: string): Promise<string | null> {
  const { data } = await supabaseAdmin
    .from('user_settings')
    .select('timezone')
    .eq('user_id', userId)
    .maybeSingle();
  return data?.timezone || null;
}

const supabaseCalendarSyncStore: CalendarSyncStore = {
  getUserTimeZone,

  async loadCredentials(
    connection: CalendarConnectionRow
  ): Promise<CalendarCredentials> {
    return {
      accessToken: connection.access_token
        ? decryptToken(connection.access_token)
        : null,
      refreshToken: connection.refresh_token
        ? decryptToken(connection.refresh_token)
        : null,
    };
  },

  async saveTokens(connectionId, accessToken, refreshToken, expiresAt) {
    // updateConnectionTokens encrypts both tokens before the database write.
    await updateConnectionTokens(
      connectionId,
      accessToken,
      refreshToken,
      expiresAt
    );
  },

  listExternalCalendars,
  syncExternalCalendars,
  replaceCalendarEvents,
  updateConnectionSyncStatus,
};

/**
 * Syncs one connection. The outcome is the truth: `synced`, `skipped` by the
 * rate limit, or `failed` with the cached events left in place.
 */
export async function syncConnection(
  connection: CalendarConnectionRow,
  options: { force?: boolean } = {}
): Promise<CalendarSyncOutcome> {
  const adapter = calendarAdapterFor(connection.provider);
  if (!adapter) {
    return {
      status: 'failed',
      error: `Unsupported calendar provider: ${connection.provider}`,
      keptCachedEvents: true,
    };
  }
  const outcome = await runCalendarSync({
    connection,
    adapter,
    store: supabaseCalendarSyncStore,
    force: options.force,
  });
  if (outcome.status === 'synced' && connection.provider === 'google') {
    try {
      const { reconcileLinkedMeetings } = await import('@/lib/calendar/meetingCalendar');
      await reconcileLinkedMeetings(connection);
    } catch (error) {
      await logError('server', 'calendar:reconcile-links', error, {
        connectionId: connection.id,
      }, connection.user_id);
    }
  }
  return outcome;
}

// Discovers and persists the account's calendars without fetching events.
// Used right after OAuth connect so Preferences can show the calendars (with
// the default already selected) before the first cron sync. Best-effort: a
// failure here only delays the calendar list, never the connection.
export async function accessTokenForConnection(
  connection: CalendarConnectionRow
): Promise<string> {
  const adapter = calendarAdapterFor(connection.provider);
  if (!adapter) throw new Error(`Unsupported calendar provider: ${connection.provider}`);
  return resolveAccessToken({
    connection,
    adapter,
    store: supabaseCalendarSyncStore,
  });
}

export async function seedConnectionCalendars(
  connection: CalendarConnectionRow
): Promise<void> {
  const adapter = calendarAdapterFor(connection.provider);
  if (!adapter) {
    throw new Error(`Unsupported calendar provider: ${connection.provider}`);
  }
  const accessToken = await resolveAccessToken({
    connection,
    adapter,
    store: supabaseCalendarSyncStore,
  });
  const discovered = await adapter.listCalendars(accessToken);
  await planAndPersistCalendars({
    connection,
    provider: adapter.provider,
    store: supabaseCalendarSyncStore,
    discovered,
  });
  if (adapter.provider === 'ics' && connection.label) {
    await supabaseAdmin
      .from('external_calendars')
      .update({ name: connection.label })
      .eq('connection_id', connection.id)
      .eq('user_id', connection.user_id);
  }
}

export interface CalendarSyncBatch {
  checked: number;
  synced: number;
  results: SyncResult[];
  errors: Array<{ connectionId: string; message: string }>;
}

export async function syncAllConnections(
  provider?: CalendarProvider
): Promise<CalendarSyncBatch> {
  const connections = await listCalendarConnections(provider);
  const results: SyncResult[] = [];
  const errors: CalendarSyncBatch['errors'] = [];

  for (const connection of connections) {
    const outcome = await syncConnection(connection);
    if (outcome.status === 'failed') {
      errors.push({ connectionId: connection.id, message: outcome.error });
      await logError(
        'server',
        'calendar:sync',
        new Error(outcome.error),
        { connectionId: connection.id, provider: connection.provider },
        connection.user_id
      );
      continue;
    }
    results.push(outcome.result);
  }

  return {
    checked: connections.length,
    synced: results.length,
    results,
    errors,
  };
}

export async function clearConnection(
  userId: string,
  provider: CalendarProvider
) {
  await deleteConnectionsForUser(userId, provider);
  if (provider === 'microsoft') {
    await deleteLegacyOutlookMeetings(userId);
  }
}

export { safeErrorMessage };
