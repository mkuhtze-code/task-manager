'use client';

import InstrumentLoadingState from '@/components/instrument/InstrumentLoadingState';
import { useCallback, useEffect, useState } from 'react';
import { authedFetch, authedGet, apiUrl } from '@/lib/authedFetch';
import { HoldToConfirm, ShimmerText } from '@/lib/ui/motion';
import { requestConfirm } from '@/lib/ui/confirm';

type CalendarItem = {
  id: string;
  provider_calendar_id: string;
  name: string;
  is_default: boolean;
  selected: boolean;
};
type Connection = {
  connection_id: string;
  provider: string;
  auth_kind: string;
  label: string | null;
  connected_email: string | null;
  sync: { state: string; label: string; detail: string | null; canRetry: boolean };
  calendars: CalendarItem[];
  needs_reconnect?: boolean;
  reconnect_reason?: string | null;
};

function providerName(connection: Connection): string {
  if (connection.provider === 'google') return 'Google Calendar';
  if (connection.provider === 'ics') return connection.label || 'Calendar feed';
  if (connection.provider === 'microsoft') return 'Outlook Calendar';
  return 'Calendar connection';
}

/** Keep server, database and provider codes off the screen. */
function plainError(cause: unknown, fallback: string): string {
  const text = cause instanceof Error ? cause.message.trim() : '';
  if (!text || text.length > 140 || /[{}\[\]]|\bError:|PGRST|JWT|SQL|failed to|\b[45]\d\d\b/i.test(text)) return fallback;
  return /[.!?]$/.test(text) ? text : text + '.';
}

/** A provider failure is useful as a next step, not as a status code. */
function plainSyncDetail(detail: string | null): string | null {
  if (!detail) return null;
  if (/reconnect|scope|expired|refused access/i.test(detail)) return 'Reconnect Google Calendar to grant read-only access.';
  if (/[{}\[\]]|\bError:|PGRST|JWT|SQL|\b[45]\d\d\b|failed|unavailable|timeout|error/i.test(detail) || detail.length > 160) {
    return 'Google Calendar could not be reached. Try Sync now.';
  }
  return detail;
}

export default function CalendarConnections() {
  const [connections, setConnections] = useState<Connection[]>([]);
  const [google, setGoogle] = useState<{ configured: boolean; redirectUri: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [feedLabel, setFeedLabel] = useState('');
  const [feedUrl, setFeedUrl] = useState('');

  const load = useCallback(async (syncFirst = false) => {
    setLoading(true);
    try {
      let syncError = '';
      if (syncFirst) {
        const syncResult = await authedFetch('/api/calendar/connections', { force: true });
        if (!syncResult?.ok) syncError = syncResult?.error || 'Calendar sync did not complete. Your connection is saved; try again shortly.';
      }
      const result = await authedGet<{ connections?: Connection[]; google?: { configured: boolean; redirectUri: string }; error?: string }>('/api/calendar/connections');
      if (!result.ok) throw new Error(plainError(new Error(result.data.error || ''), 'Could not load calendar connections. Refresh and try again.'));
      setConnections(result.data.connections || []);
      setGoogle(result.data.google || null);
      if (syncError) setError(syncError);
      else if (syncFirst) setMessage('Synced. Selected commitments are included in Today.');
    } catch (cause) {
      setError(plainError(cause, 'Could not load calendar connections. Refresh and try again.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const result = params.get('calendar');
    if (result) {
      const messages: Record<string, string> = {
        connected: 'Google Calendar connected and synced. Events now block time in Today.',
        connected_sync_error: 'Google Calendar connected, but the first sync did not finish. Tap Sync now to try again.',
        denied: 'Google sign-in was cancelled. Nothing was connected.',
        invalid_state: 'That connection link expired or was invalid. Try again.',
        plan_required: 'Calendar connections are available on the Dokkit plan.',
        error: 'Google Calendar could not be connected. Try again.',
      };
      setMessage(messages[result] || 'Calendar connection returned an unknown result.');
      window.history.replaceState({}, '', window.location.pathname);
    }
    // Ask for a rate-limited refresh first, then read the state. A slow or
    // failed refresh still shows the saved state and its error below.
    void authedFetch('/api/calendar/connections', { force: false }).catch(() => {}).finally(() => { void load(false); });
  }, [load]);

  async function connectGoogle() {
    setBusy('google');
    setError('');
    setMessage('');
    try {
      const payload = await authedFetch('/api/auth/google-calendar/connect', {});
      if (payload?.url) {
        window.location.assign(payload.url);
        return;
      }
      throw new Error(plainError(new Error(payload?.error || ''), 'Could not start Google Calendar connection. Try again.'));
    } catch (cause) {
      setError(plainError(cause, 'Could not start Google Calendar connection. Try again.'));
      setBusy('');
    }
  }

  async function addFeed() {
    if (!feedLabel.trim() || !feedUrl.trim()) {
      setError('Give the feed a name and paste its HTTPS address.');
      return;
    }
    setBusy('feed');
    setError('');
    setMessage('');
    try {
      const payload = await authedFetch('/api/calendar/feeds', { label: feedLabel.trim(), url: feedUrl.trim() });
      if (!payload?.ok) throw new Error(plainError(new Error(payload?.error || ''), 'Could not add that calendar feed. Check the address and sharing settings, then try again.'));
      setFeedLabel('');
      setFeedUrl('');
      setMessage(payload.warning ? 'Saved, but the first sync did not finish. Tap Sync now to try again.' : 'Saved');
      await load(false);
    } catch (cause) {
      setError(plainError(cause, 'Could not add that calendar feed. Check the address and sharing settings, then try again.'));
    } finally {
      setBusy('');
    }
  }

  async function disconnect(connection: Connection, confirmed = false) {
    const name = providerName(connection);
    if (!confirmed && !(await requestConfirm({ message: `Disconnect ${name}? Imported events stop appearing in Today. Dokkit meetings stay, and events already in the calendar stay there.`, title: 'Disconnect calendar', confirmLabel: 'Disconnect', cancelLabel: 'Keep connected' }))) return;
    setBusy(connection.connection_id);
    setError('');
    setMessage('');
    try {
      const { data: session } = await (await import('@/lib/supabaseClient')).supabase.auth.getSession();
      const response = await fetch(apiUrl(`/api/calendar/connections?id=${encodeURIComponent(connection.connection_id)}`), {
        method: 'DELETE',
        headers: { Authorization: 'Bearer ' + (session.session?.access_token ?? '') },
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || !payload?.ok) throw new Error(plainError(new Error(payload?.error || ''), 'Could not disconnect this calendar. Try again.'));
      setMessage(payload.warning ? 'Calendar disconnected. Dokkit meetings and events already in the calendar were kept. ' + payload.warning : 'Calendar disconnected. Dokkit meetings and events already in the calendar were kept.');
      await load(false);
    } catch (cause) {
      setError(plainError(cause, 'Could not disconnect this calendar. Try again.'));
    } finally {
      setBusy('');
    }
  }

  async function toggleCalendar(calendar: CalendarItem) {
    setBusy(calendar.id);
    setError('');
    setMessage('');
    try {
      const payload = await authedFetch('/api/calendar/calendars', { calendarId: calendar.id, selected: !calendar.selected });
      if (!payload?.ok) throw new Error(plainError(new Error(payload?.error || ''), 'Could not update this calendar. Try again.'));
      if (payload.syncStatus === 'error') setError('Saved, but sync failed. Try again shortly.');
      else setMessage('Saved');
      await load(false);
    } catch (cause) {
      setError(plainError(cause, 'Could not update this calendar. Try again.'));
    } finally {
      setBusy('');
    }
  }

  const googleNeedsReconnect = connections.some((connection) => connection.provider === 'google' && connection.needs_reconnect === true);

  return (
    <section id="calendar" className="incoming-page__mailbox calendar-connections" aria-label="Calendar connections">
      <div className="calendar-connections__head">
        <span>CALENDAR</span>
        <strong>Your day, with your real commitments</strong>
        <small>Imported events block time in Today. Dokkit meetings stay yours to edit. Google Calendar is read-only; Dokkit never changes your Google events.</small>
      </div>

      <p className="settings-help">Calendar switches save as you change them. Read-only feeds save when you choose Add read-only feed.</p>
      <div className="calendar-connections__list" style={{ minHeight: 64 }} aria-busy={loading}>
      {loading && connections.length === 0 ? <InstrumentLoadingState label="Checking calendars" variant="panel" rows={2} /> : null}
      {!loading && connections.length === 0 ? (
        <p className="settings-help">No calendars connected yet. Connect Google Calendar or add a read-only .ics feed below.</p>
      ) : null}

      {connections.map((connection) => (
        <div className="calendar-connections__item" key={connection.connection_id}>
          <div className="calendar-connections__row">
            <div>
              <strong>{providerName(connection)}</strong>
              <small>
                {connection.connected_email || (connection.auth_kind === 'feed' ? 'Read-only feed' : 'Connected account')}
                {' · '}{connection.sync.label}
                {plainSyncDetail(connection.sync.detail) ? ` — ${plainSyncDetail(connection.sync.detail)}` : ''}
              </small>
            </div>
            <HoldToConfirm className="btn btn-danger" hint="Hold" disabled={busy === connection.connection_id} onClickFallback={() => void disconnect(connection)} onConfirm={() => void disconnect(connection, true)}>
              {busy === connection.connection_id ? 'Disconnecting…' : 'Disconnect'}
            </HoldToConfirm>
          </div>
          {connection.provider === 'google' && connection.needs_reconnect ? (
            <p className="settings-help calendar-connections__reconnect" role="status">Reconnect needed to grant read-only Google Calendar access.</p>
          ) : null}
          {connection.calendars.length > 0 ? (
            <div className="calendar-connections__calendars" role="group" aria-label={`Calendars for ${providerName(connection)}`}>
              {connection.calendars.map((calendar) => (
                <button
                  key={calendar.id}
                  type="button"
                  className={`calendar-connections__toggle${calendar.selected ? ' is-on' : ''}`}
                  aria-pressed={calendar.selected}
                  aria-label={`${calendar.name}${calendar.is_default ? ' (default)' : ''}: ${calendar.selected ? 'shown in Today' : 'hidden from Today'}`}
                  disabled={busy === calendar.id}
                  onClick={() => void toggleCalendar(calendar)}
                >
                  <span>{calendar.name}{calendar.is_default ? ' (default)' : ''}</span>
                  <span>{busy === calendar.id ? <ShimmerText>Saving…</ShimmerText> : calendar.selected ? 'Shown in Today' : 'Hidden from Today'}</span>
                </button>
              ))}
            </div>
          ) : null}
        </div>
      ))}
      </div>

      <div className="calendar-connections__row calendar-connections__actions">
        <div>
          <strong>Google Calendar</strong>
          <small>{googleNeedsReconnect ? 'Reconnect Google Calendar to grant read-only access. Dokkit never changes your Google events.' : 'Read events into Today. Google Calendar stays read-only.'}</small>
        </div>
        <button type="button" className="btn btn-steel" data-walkthrough="calendar-connect" disabled={busy === 'google' || !google?.configured} onClick={() => void connectGoogle()}>
          {busy === 'google' ? 'Opening Google…' : !google?.configured ? 'Google Calendar is not configured' : googleNeedsReconnect ? 'Reconnect Google Calendar' : 'Connect Google Calendar'}
        </button>
      </div>
      {google?.configured && google.redirectUri ? (
        <p className="settings-hint calendar-connections__redirect">Google return address: <code>{google.redirectUri}</code></p>
      ) : null}

      <div className="calendar-connections__feed">
        <strong>Other calendars (.ics)</strong>
        <small>Paste the private read-only feed address from Apple, iCloud or another calendar. Dokkit reads it and never writes to it. This form does not save on its own.</small>
        <div className="calendar-connections__feed-grid">
          <label htmlFor="calendar-feed-label">Feed name</label>
          <input id="calendar-feed-label" value={feedLabel} maxLength={80} placeholder="e.g. iCloud family" onChange={(event) => setFeedLabel(event.target.value)} />
          <label htmlFor="calendar-feed-url">Feed address (HTTPS)</label>
          <input id="calendar-feed-url" value={feedUrl} type="url" inputMode="url" autoComplete="off" placeholder="https://…" onChange={(event) => setFeedUrl(event.target.value)} />
        </div>
        <button type="button" className="btn btn-steel" disabled={busy === 'feed' || !feedLabel.trim() || !feedUrl.trim()} onClick={() => void addFeed()}>
          {busy === 'feed' ? 'Checking feed…' : 'Add read-only feed'}
        </button>
      </div>

      <div className="calendar-connections__row calendar-connections__actions">
        <div>
          <strong>Sync now</strong>
          <small>Also refreshes when Today or Connections opens if the last sync is over five minutes old.</small>
        </div>
        <button type="button" className="btn btn-ghost" disabled={busy === 'sync' || connections.length === 0} onClick={() => { setBusy('sync'); setError(''); setMessage(''); void load(true).finally(() => { setBusy(''); }); }}>
          {busy === 'sync' ? <ShimmerText>Syncing…</ShimmerText> : 'Sync now'}
        </button>
      </div>

      {message ? <p className="incoming-page__notice" role="status">{message}</p> : null}
      {error ? <p className="incoming-page__error" role="alert">{error}</p> : null}
    </section>
  );
}
