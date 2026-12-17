'use client';

import { useCallback, useEffect, useState } from 'react';
import { authedFetch, authedGet, apiUrl } from '@/lib/authedFetch';

type CalendarOption = { id: string; name: string; is_default: boolean };
type Link = { provider_event_id?: string; provider_calendar_id: string; link_state: string; last_pushed_hash: string };
type Review = { id: string; state: string; kind: string; remote_snapshot: { title: string; start: string; end: string; status: string } };
type State = { calendars: CalendarOption[]; link: Link | null; pendingReview: Review | null };

function fmt(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

export default function MeetingCalendarPanel({
  meetingId,
  meetingUpdatedAt,
  meeting,
  onChanged,
}: {
  meetingId: string;
  meetingUpdatedAt?: string | null;
  meeting: { text: string; start_time: string | null; duration_mins: number; location_text?: string | null };
  onChanged?: () => void;
}) {
  const [state, setState] = useState<State | null>(null);
  const [calendarId, setCalendarId] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [preview, setPreview] = useState<{ title: string; start: string; end: string; location: string | null; action: 'push' | 'update_google' } | null>(null);

  const load = useCallback(async () => {
    try {
      const result = await authedGet<State & { error?: string }>(`/api/calendar/meetings/${meetingId}`);
      if (!result.ok || !Array.isArray(result.data.calendars)) throw new Error(result.data.error || 'Could not load calendar status.');
      setState(result.data);
      setCalendarId((current) => current || result.data.calendars.find((c) => c.is_default)?.id || result.data.calendars[0]?.id || '');
    } catch (cause) {
      setState(null);
      setError(cause instanceof Error ? cause.message : 'Could not load calendar status.');
    }
  }, [meetingId]);

  useEffect(() => { void load(); }, [load, meetingUpdatedAt]);

  function localPreview(action: 'push' | 'update_google') {
    if (!meeting.start_time) {
      setError('Add a date and start time before sending this meeting to Google.');
      return;
    }
    const start = new Date(meeting.start_time);
    const end = new Date(start.getTime() + meeting.duration_mins * 60_000);
    setPreview({
      title: action === 'push' ? 'Send this meeting to Google' : 'Update the Google event',
      start: start.toLocaleString(),
      end: end.toLocaleString(),
      location: meeting.location_text || null,
      action,
    });
  }

  function showPushPreview() {
    setError('');
    setNotice('');
    const chosen = state?.calendars.find((c) => c.id === calendarId);
    if (!chosen) { setError('Connect Google Calendar in Connections first, then choose a calendar.'); return; }
    localPreview('push');
  }

  function showUpdatePreview() {
    setError('');
    setNotice('');
    localPreview('update_google');
  }

  async function confirmPreview() {
    if (!preview) return;
    setBusy(preview.action);
    setError('');
    setNotice('');
    try {
      const payload = preview.action === 'push'
        ? await authedFetch(`/api/calendar/meetings/${meetingId}`, { action: 'push', calendarId })
        : await authedFetch(`/api/calendar/meetings/${meetingId}`, { action: 'update_google' });
      if (!payload?.ok && !payload?.status) throw new Error(payload?.error || 'The calendar action did not finish.');
      setNotice(payload.message || (payload.status === 'updated' ? 'Google Calendar updated.' : 'Sent to Google Calendar. Later Dokkit edits stay local until you choose Update Google.'));
      setPreview(null);
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The calendar action did not finish.');
      setPreview(null);
      await load();
    } finally {
      setBusy('');
    }
  }

  async function resolve(reviewId: string, action: 'use_google' | 'keep_dokkit' | 'undo') {
    const prompt = action === 'use_google'
      ? 'Apply the Google version to this Dokkit meeting? You can undo it if the meeting is not edited again.'
      : action === 'keep_dokkit'
        ? 'Keep Dokkit and update the Google event to match it?'
        : 'Undo the Google version and restore the earlier Dokkit meeting?';
    if (!window.confirm(prompt)) return;
    setBusy(action);
    setError('');
    setNotice('');
    try {
      const { data: session } = await (await import('@/lib/supabaseClient')).supabase.auth.getSession();
      const response = await fetch(apiUrl('/api/calendar/reviews'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (session.session?.access_token ?? '') },
        body: JSON.stringify({ reviewId, action }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok && !payload?.status) throw new Error(payload?.error || 'Could not resolve this calendar change.');
      setNotice(action === 'use_google' ? 'Google version applied. You can undo it from this panel.' : action === 'keep_dokkit' ? 'Google updated to match Dokkit.' : 'Earlier Dokkit version restored.');
      await load();
      onChanged?.();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not resolve this calendar change.');
    } finally {
      setBusy('');
    }
  }

  const link = state?.link || null;
  const review = state?.pendingReview || null;
  if (!state && !error) return null;

  return (
    <section className="meeting-calendar-panel" aria-label="Calendar">
      <div className="meeting-calendar-panel__head">
        <span>CALENDAR</span>
        <strong>{link ? 'In Google Calendar' : 'Send to Google Calendar'}</strong>
      </div>
      {state ? (
        <>
          {!link ? (
            <>
              <p className="commitment-empty">Send this meeting after a preview. Dokkit remains the place you edit it. Later Google changes need your choice before they touch it.</p>
              {state.calendars.length > 0 ? (
                <div className="meeting-calendar-panel__row">
                  <label htmlFor={`meeting-calendar-${meetingId}`}>Google calendar</label>
                  <select id={`meeting-calendar-${meetingId}`} value={calendarId} onChange={(event) => setCalendarId(event.target.value)}>
                    {state.calendars.map((calendar) => <option key={calendar.id} value={calendar.id}>{calendar.name}{calendar.is_default ? ' (default)' : ''}</option>)}
                  </select>
                  <button type="button" className="commitment-btn commitment-btn--quiet" disabled={!calendarId || Boolean(busy)} onClick={showPushPreview}>Preview and send</button>
                </div>
              ) : (
                <p className="commitment-empty">Connect Google Calendar in Settings → Connections first.</p>
              )}
            </>
          ) : (
            <>
              <p className="commitment-empty">{link.link_state === 'remote_missing' ? 'The Google event was deleted or is no longer visible.' : link.link_state === 'error' ? 'The last Google update did not finish.' : 'Linked to Google. Dokkit edits stay local until you choose Update Google.'}</p>
              <div className="meeting-calendar-panel__row">
                <button type="button" className="commitment-btn commitment-btn--quiet" disabled={Boolean(busy)} onClick={showUpdatePreview}>Preview and update Google</button>
              </div>
            </>
          )}

          {review && review.state === 'pending' ? (
            <div className="meeting-calendar-panel__review" role="group" aria-label="Google change review">
              <strong>{review.kind === 'remote_cancelled' ? 'Google cancelled this event' : 'Google changed this event'}</strong>
              <small>Google: {review.remote_snapshot.status === 'cancelled' ? 'Cancelled' : review.remote_snapshot.title} · {fmt(review.remote_snapshot.start)}</small>
              <div className="meeting-calendar-panel__row">
                <button type="button" className="commitment-btn commitment-btn--danger" disabled={Boolean(busy)} onClick={() => void resolve(review.id, 'use_google')}>Use Google version</button>
                <button type="button" className="commitment-btn commitment-btn--quiet" disabled={Boolean(busy)} onClick={() => void resolve(review.id, 'keep_dokkit')}>Keep Dokkit</button>
              </div>
            </div>
          ) : null}

          {preview ? (
            <div className="meeting-calendar-panel__review" role="group" aria-label="Confirm calendar change">
              <strong>{preview.title}</strong>
              <small>{meeting.text || 'Meeting'} · {preview.start} to {preview.end}{preview.location ? ` · ${preview.location}` : ''}</small>
              <small>Google will receive this title, date, time and place. It will not invite anyone. If Google changed first, nothing is overwritten and you will see a review.</small>
              <div className="meeting-calendar-panel__row">
                <button type="button" className="commitment-btn commitment-btn--quiet" disabled={Boolean(busy)} onClick={() => void confirmPreview()}>{busy === preview.action ? 'Saving…' : 'Confirm'}</button>
                <button type="button" className="commitment-btn commitment-btn--quiet" disabled={Boolean(busy)} onClick={() => setPreview(null)}>Cancel</button>
              </div>
            </div>
          ) : null}
        </>
      ) : null}
      {notice ? <p className="commitment-saved" role="status">{notice}</p> : null}
      {error ? <p className="commitment-error" role="alert">{error}</p> : null}
    </section>
  );
}
