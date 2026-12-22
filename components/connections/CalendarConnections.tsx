'use client';

import { useCallback, useEffect, useState } from 'react';
import { authedFetch, authedGet, apiUrl } from '@/lib/authedFetch';
import AutoSaveStatus from '@/components/AutoSaveStatus';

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
};
type Review = {
  id: string;
  meeting_id: string;
  kind: string;
  state: string;
  local_snapshot: { text: string; start_time: string; location_text: string | null };
  remote_snapshot: { title: string; start: string; end: string; location: string | null; status: string };
};

function providerName(connection: Connection): string {
  if (connection.provider === 'google') return 'Google Calendar';
  if (connection.provider === 'ics') return connection.label || 'Calendar feed';
  if (connection.provider === 'microsoft') return 'Outlook Calendar';
  return connection.provider;
}

function when(value: string | null | undefined): string {
  if (!value) return 'a time that is not recorded';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'a time that is not recorded';
  return date.toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

export default function CalendarConnections() {
  const [connections, setConnections] = useState<Connection[]>([]);
  const [reviews, setReviews] = useState<Review[]>([]);
  const [google, setGoogle] = useState<{ configured: boolean; redirectUri: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [feedLabel, setFeedLabel] = useState('');
  const [feedUrl, setFeedUrl] = useState('');
  const [toggleSaved, setToggleSaved] = useState(false);

  const load = useCallback(async (syncFirst = false) => {
    setLoading(true);
    try {
      let syncError = '';
      if (syncFirst) {
        const syncResult = await authedFetch('/api/calendar/connections', { force: true });
        if (!syncResult?.ok) syncError = syncResult?.error || 'Calendar sync did not complete. Your connection is saved; try again shortly.';
      }
      const result = await authedGet<{ connections?: Connection[]; reviews?: Review[]; google?: { configured: boolean; redirectUri: string }; error?: string }>('/api/calendar/connections');
      if (!result.ok) throw new Error(result.data.error || 'Could not load calendar connections.');
      setConnections(result.data.connections || []);
      setGoogle(result.data.google || null);
      const reviewResult = await authedGet<{ reviews?: Review[] }>('/api/calendar/reviews');
      setReviews(reviewResult.ok ? (reviewResult.data.reviews || []) : []);
      if (syncError) setError(syncError);
      else if (syncFirst) setMessage('Calendars synced. Selected commitments are included in Today.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not load calendar connections.');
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
        connected_sync_error: 'Google Calendar connected, but the first sync did not finish. Use Sync now to try again.',
        denied: 'Google authorisation was cancelled. Nothing was connected.',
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
      throw new Error(payload?.error || 'Could not start Google Calendar connection.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not start Google Calendar connection.');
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
      if (!payload?.ok) throw new Error(payload?.error || 'Could not add that calendar feed.');
      setFeedLabel('');
      setFeedUrl('');
      setMessage(payload.warning || 'Calendar feed added. Its events now block time in Today.');
      await load(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not add that calendar feed.');
    } finally {
      setBusy('');
    }
  }

  async function disconnect(connection: Connection) {
    const name = providerName(connection);
    if (!window.confirm(`Disconnect ${name}? Imported events stop appearing in Today. Dokkit meetings stay, and events already in the calendar stay there.`)) return;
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
      if (!response.ok || !payload?.ok) throw new Error(payload?.error || 'Could not disconnect this calendar.');
      setMessage(payload.warning ? `${payload.message} ${payload.warning}` : payload.message);
      await load(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not disconnect this calendar.');
    } finally {
      setBusy('');
    }
  }

  async function toggleCalendar(calendar: CalendarItem) {
    setBusy(calendar.id);
    setError('');
    setToggleSaved(false);
    try {
      const payload = await authedFetch('/api/calendar/calendars', { calendarId: calendar.id, selected: !calendar.selected });
      if (!payload?.ok) throw new Error(payload?.error || 'Could not update this calendar.');
      if (payload.syncStatus === 'error') setError(payload.syncError || 'Choice saved, but the follow-up sync failed.');
      else setToggleSaved(true);
      await load(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not update this calendar.');
    } finally {
      setBusy('');
    }
  }

  async function reviewAction(review: Review, action: 'use_google' | 'keep_dokkit' | 'undo') {
    const prompt = action === 'use_google'
      ? 'Use the Google change in Dokkit? You can undo it if the meeting is not edited again.'
      : action === 'keep_dokkit'
        ? 'Keep Dokkit and update the Google event to match it?'
        : 'Undo the change applied from Google and restore the earlier Dokkit meeting?';
    if (!window.confirm(prompt)) return;
    setBusy(review.id);
    setError('');
    setMessage('');
    try {
      const payload = await authedFetch('/api/calendar/reviews', { reviewId: review.id, action });
      if (!payload?.ok && !payload?.status) throw new Error(payload?.error || 'Could not resolve this calendar review.');
      setMessage(action === 'use_google' ? 'Google version applied to the Dokkit meeting. Undo is available below.' : action === 'keep_dokkit' ? 'Google updated to match Dokkit.' : 'Earlier Dokkit version restored.');
      await load(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not resolve this calendar review.');
    } finally {
      setBusy('');
    }
  }

  return (
    <section id="calendar" className="incoming-page__mailbox calendar-connections" aria-label="Calendar connections">
      <div className="calendar-connections__head">
        <span>CALENDAR</span>
        <strong>Your day, with your real commitments</strong>
        <small>Imported events block time in Today. Dokkit meetings stay yours to edit. Nothing is pushed to Google unless you choose it.</small>
      </div>

      <p className="settings-help">Calendar switches save as you change them. Read-only feeds save when you choose Add read-only feed.</p>
      <AutoSaveStatus status={toggleSaved ? 'saved' : 'idle'} error="" />
      {loading ? <p className="settings-help">Checking calendars…</p> : null}

      {connections.map((connection) => (
        <div className="calendar-connections__item" key={connection.connection_id}>
          <div className="calendar-connections__row">
            <div>
              <strong>{providerName(connection)}</strong>
              <small>
                {connection.connected_email || (connection.auth_kind === 'feed' ? 'Read-only feed' : 'Connected account')}
                {' · '}{connection.sync.label}
                {connection.sync.detail ? ` — ${connection.sync.detail}` : ''}
              </small>
            </div>
            <button type="button" className="btn btn-danger" disabled={busy === connection.connection_id} onClick={() => void disconnect(connection)}>
              {busy === connection.connection_id ? 'Disconnecting…' : 'Disconnect'}
            </button>
          </div>
          {connection.calendars.length > 0 ? (
            <div className="calendar-connections__calendars" role="group" aria-label={`Calendars for ${providerName(connection)}`}>
              {connection.calendars.map((calendar) => (
                <button
                  key={calendar.id}
                  type="button"
                  className={`calendar-connections__toggle${calendar.selected ? ' is-on' : ''}`}
                  aria-pressed={calendar.selected}
                  disabled={busy === calendar.id}
                  onClick={() => void toggleCalendar(calendar)}
                >
                  <span>{calendar.name}{calendar.is_default ? ' (default)' : ''}</span>
                  <span>{calendar.selected ? 'In Today' : 'Not included'}</span>
                </button>
              ))}
            </div>
          ) : null}
        </div>
      ))}

      <div className="calendar-connections__row calendar-connections__actions">
        <div>
          <strong>Google Calendar</strong>
          <small>Read events into Today. Send chosen Dokkit meetings to Google after a preview.</small>
        </div>
        <button type="button" className="btn btn-steel" disabled={busy === 'google' || !google?.configured} onClick={() => void connectGoogle()}>
          {busy === 'google' ? 'Opening Google…' : google?.configured ? 'Connect Google Calendar' : 'Google Calendar is not configured'}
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
          {busy === 'sync' ? 'Syncing…' : 'Sync now'}
        </button>
      </div>

      {reviews.length > 0 ? (
        <div className="calendar-connections__reviews" aria-label="Calendar changes to review">
          <strong>Changes to review</strong>
          {reviews.map((review) => {
            const remoteWhen = when(review.remote_snapshot.start);
            return (
              <div key={review.id} className="calendar-connections__review">
                <div>
                  <strong>{review.state === 'applied' ? 'Google version applied' : review.kind === 'remote_cancelled' ? 'Google cancelled this event' : 'Google changed this event'}</strong>
                  <small>Dokkit: {review.local_snapshot.text} · {when(review.local_snapshot.start_time)}</small>
                  <small>Google: {review.remote_snapshot.status === 'cancelled' ? 'Cancelled' : review.remote_snapshot.title} · {remoteWhen}</small>
                </div>
                <div className="calendar-connections__review-actions">
                  {review.state === 'pending' ? (
                    <>
                      <button type="button" className="btn btn-steel" disabled={busy === review.id} onClick={() => void reviewAction(review, 'use_google')}>Use Google version</button>
                      <button type="button" className="btn btn-ghost" disabled={busy === review.id} onClick={() => void reviewAction(review, 'keep_dokkit')}>Keep Dokkit</button>
                    </>
                  ) : (
                    <button type="button" className="btn btn-ghost" disabled={busy === review.id} onClick={() => void reviewAction(review, 'undo')}>Undo</button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : null}

      {message ? <p className="incoming-page__notice" role="status">{message}</p> : null}
      {error ? <p className="incoming-page__error" role="alert">{error}</p> : null}
    </section>
  );
}
