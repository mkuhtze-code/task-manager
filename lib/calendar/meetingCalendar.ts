import { supabaseAdmin } from '@/lib/supabaseAdmin';
import {
  googleEventIdForMeeting,
  localContentHash,
  meetingMatchesRemote,
  meetingSnapshot,
  remoteContentHash,
  remoteToLocalFields,
  reviewKindForRemote,
  type LocalMeetingSnapshot,
  type PushableMeeting,
  type RemoteEventSnapshot,
} from '@/lib/calendar/meetingLogic';
import { accessTokenForConnection } from '@/lib/calendar/sync';
import type { CalendarConnectionRow, ExternalCalendarRow } from '@/lib/calendar/store';

export interface MeetingLinkRow {
  id: string;
  user_id: string;
  meeting_id: string;
  connection_id: string;
  external_calendar_id: string | null;
  provider: string;
  provider_calendar_id: string;
  provider_event_id: string;
  remote_etag: string | null;
  remote_updated_at: string | null;
  last_pushed_hash: string;
  link_state: 'linked' | 'remote_missing' | 'error';
  last_error: string | null;
  created_at: string;
  updated_at: string;
}

export interface ReviewRow {
  id: string;
  user_id: string;
  meeting_id: string;
  link_id: string;
  kind: 'remote_changed' | 'remote_cancelled';
  local_snapshot: LocalMeetingSnapshot;
  remote_snapshot: RemoteEventSnapshot;
  state: 'pending' | 'applied' | 'kept_dokkit' | 'dismissed' | 'undone';
  resolved_at: string | null;
  undone_at: string | null;
  created_at: string;
}

type GoogleEventResource = {
  id?: string;
  etag?: string;
  updated?: string;
  status?: string;
  summary?: string;
  location?: string;
  description?: string;
  start?: { dateTime?: string; date?: string };
  end?: { dateTime?: string; date?: string };
};

function eventBody(meeting: PushableMeeting) {
  const snapshot = meetingSnapshot(meeting);
  if (!snapshot) throw new Error('Add a date, start time and length before sending this meeting to Google.');
  const end = new Date(Date.parse(snapshot.start_time) + snapshot.duration_mins * 60_000).toISOString();
  return {
    summary: snapshot.text,
    location: snapshot.location_text || undefined,
    description: 'Managed by Dokkit.',
    status: 'confirmed',
    start: { dateTime: snapshot.start_time },
    end: { dateTime: end },
  };
}

function remoteFromGoogle(event: GoogleEventResource): RemoteEventSnapshot {
  const start = event.start?.dateTime || event.start?.date;
  const end = event.end?.dateTime || event.end?.date;
  if (!start || !end) throw new Error('Google returned an event without times.');
  return {
    title: (event.summary || '(Untitled event)').trim(),
    start: new Date(start).toISOString(),
    end: new Date(end).toISOString(),
    location: event.location?.trim() || null,
    status: event.status === 'cancelled' ? 'cancelled' : event.status === 'tentative' ? 'tentative' : 'confirmed',
    etag: event.etag || null,
    updated: event.updated || null,
  };
}

async function googleRequest(
  accessToken: string,
  url: string,
  init: RequestInit = {}
): Promise<{ status: number; event: GoogleEventResource | null }> {
  const response = await fetch(url, {
    ...init,
    headers: {
      authorization: 'Bearer ' + accessToken,
      'content-type': 'application/json',
      ...(init.headers || {}),
    },
    signal: AbortSignal.timeout(15_000),
    cache: 'no-store',
  });
  if (response.status === 401 || response.status === 403) {
    throw new Error('Google Calendar refused access. Reconnect Google Calendar.');
  }
  if (response.status === 404) return { status: 404, event: null };
  const body = await response.json().catch(() => null);
  if (!response.ok) return { status: response.status, event: null };
  return { status: response.status, event: (body || {}) as GoogleEventResource };
}

function eventsUrl(providerCalendarId: string, eventId?: string): string {
  const base = `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(providerCalendarId)}/events`;
  return eventId ? `${base}/${encodeURIComponent(eventId)}` : base;
}

async function loadMeeting(userId: string, meetingId: string): Promise<PushableMeeting | null> {
  const { data, error } = await supabaseAdmin
    .from('meetings')
    .select('id,user_id,text,duration_mins,start_time,location_text,status,updated_at')
    .eq('id', meetingId)
    .eq('user_id', userId)
    .maybeSingle();
  if (error) throw new Error('Could not load this meeting.');
  return (data as PushableMeeting | null) ?? null;
}

async function loadGoogleTarget(userId: string, externalCalendarId: string) {
  const { data: calendar, error } = await supabaseAdmin
    .from('external_calendars')
    .select('id,connection_id,user_id,provider,provider_calendar_id,name,is_default,selected')
    .eq('id', externalCalendarId)
    .eq('user_id', userId)
    .eq('provider', 'google')
    .maybeSingle();
  if (error || !calendar) throw new Error('Choose a Google calendar connected to this account.');
  const { data: connection, error: connError } = await supabaseAdmin
    .from('calendar_connections')
    .select('*')
    .eq('id', calendar.connection_id)
    .eq('user_id', userId)
    .eq('provider', 'google')
    .maybeSingle();
  if (connError || !connection) throw new Error('The Google Calendar connection was not found.');
  return { calendar: calendar as ExternalCalendarRow, connection: connection as CalendarConnectionRow };
}

async function loadLink(userId: string, meetingId: string): Promise<MeetingLinkRow | null> {
  const { data } = await supabaseAdmin
    .from('calendar_meeting_links')
    .select('*')
    .eq('user_id', userId)
    .eq('meeting_id', meetingId)
    .maybeSingle();
  return (data as MeetingLinkRow | null) ?? null;
}

async function getPendingReviewForLink(linkId: string): Promise<ReviewRow | null> {
  const { data } = await supabaseAdmin
    .from('calendar_change_reviews')
    .select('*')
    .eq('link_id', linkId)
    .eq('state', 'pending')
    .maybeSingle();
  return (data as ReviewRow | null) ?? null;
}

async function ensureReview(input: {
  link: MeetingLinkRow;
  meeting: PushableMeeting;
  remote: RemoteEventSnapshot;
}): Promise<ReviewRow> {
  const existing = await getPendingReviewForLink(input.link.id);
  if (existing) return existing;
  const local = meetingSnapshot(input.meeting);
  if (!local) throw new Error('This meeting no longer has a valid time for a calendar review.');
  const { data, error } = await supabaseAdmin
    .from('calendar_change_reviews')
    .insert({
      user_id: input.link.user_id,
      meeting_id: input.link.meeting_id,
      link_id: input.link.id,
      kind: reviewKindForRemote(input.remote),
      local_snapshot: local,
      remote_snapshot: input.remote,
    })
    .select('*')
    .single();
  if (error || !data) throw new Error('Could not save the Google change for review.');
  return data as ReviewRow;
}

async function fetchRemote(
  accessToken: string,
  link: MeetingLinkRow
): Promise<RemoteEventSnapshot | null> {
  const result = await googleRequest(accessToken, eventsUrl(link.provider_calendar_id, link.provider_event_id));
  if (result.status === 404) return null;
  if (!result.event) throw new Error('Google Calendar did not return this event.');
  return remoteFromGoogle(result.event);
}

export async function listMeetingCalendarState(userId: string, meetingId: string) {
  const { data: rows } = await supabaseAdmin
    .from('external_calendars')
    .select('id,connection_id,user_id,provider,provider_calendar_id,name,is_default,selected')
    .eq('user_id', userId)
    .eq('provider', 'google');
  const calendars = ((rows || []) as ExternalCalendarRow[]).filter((row) => row.selected);
  const link = await loadLink(userId, meetingId);
  const pending = link ? await getPendingReviewForLink(link.id) : null;
  return { calendars, link, pendingReview: pending };
}

export type PushResult =
  | { status: 'linked' | 'updated'; link: MeetingLinkRow }
  | { status: 'up_to_date'; link: MeetingLinkRow }
  | { status: 'conflict'; review: ReviewRow };

/** First send: preview is shown by the UI before this is called. */
export async function pushMeetingToGoogle(input: {
  userId: string;
  meetingId: string;
  externalCalendarId: string;
}): Promise<PushResult> {
  const meeting = await loadMeeting(input.userId, input.meetingId);
  if (!meeting) throw new Error('Meeting not found.');
  const snapshot = meetingSnapshot(meeting);
  if (!snapshot) throw new Error('Add a date, start time and length before sending this meeting to Google.');
  const existing = await loadLink(input.userId, input.meetingId);
  if (existing) return updateGoogleFromDokkit({ userId: input.userId, meetingId: input.meetingId });

  const { calendar, connection } = await loadGoogleTarget(input.userId, input.externalCalendarId);
  const accessToken = await accessTokenForConnection(connection);
  const eventId = googleEventIdForMeeting(meeting.id);
  const body = { id: eventId, ...eventBody(meeting) };

  let result = await googleRequest(accessToken, eventsUrl(calendar.provider_calendar_id), {
    method: 'POST',
    body: JSON.stringify(body),
  });
  if (result.status === 409) {
    // A retry after a lost response can find the event already created. Only
    // adopt it when it carries the Dokkit marker.
    result = await googleRequest(accessToken, eventsUrl(calendar.provider_calendar_id, eventId));
    if (result.event && (result.event.description || '') !== 'Managed by Dokkit.') {
      throw new Error('Google already has a different event with this meeting reference. Nothing was changed.');
    }
  }
  if (!result.event) throw new Error('Google Calendar did not save this event. Try again.');

  const { data, error } = await supabaseAdmin
    .from('calendar_meeting_links')
    .insert({
      user_id: input.userId,
      meeting_id: meeting.id,
      connection_id: connection.id,
      external_calendar_id: calendar.id,
      provider: 'google',
      provider_calendar_id: calendar.provider_calendar_id,
      provider_event_id: eventId,
      remote_etag: result.event.etag || null,
      remote_updated_at: result.event.updated || null,
      last_pushed_hash: localContentHash(snapshot),
      link_state: 'linked',
    })
    .select('*')
    .single();
  if (error || !data) throw new Error('Google saved the event, but Dokkit could not save the link. Try sending again.');
  return { status: 'linked', link: data as MeetingLinkRow };
}

/** Explicitly update Google from Dokkit. Refuses to overwrite an unacknowledged Google edit. */
export async function updateGoogleFromDokkit(input: {
  userId: string;
  meetingId: string;
  force?: boolean;
}): Promise<PushResult> {
  const link = await loadLink(input.userId, input.meetingId);
  if (!link) throw new Error('This meeting has not been sent to Google Calendar.');
  const meeting = await loadMeeting(input.userId, input.meetingId);
  if (!meeting) throw new Error('Meeting not found.');
  const snapshot = meetingSnapshot(meeting);
  if (!snapshot) throw new Error('Add a date, start time and length before updating Google.');
  const localHash = localContentHash(snapshot);
  if (localHash === link.last_pushed_hash) return { status: 'up_to_date', link };

  const { connection } = await loadGoogleTarget(input.userId, link.external_calendar_id || '');
  const accessToken = await accessTokenForConnection(connection);
  const remote = await fetchRemote(accessToken, link);
  if (!remote) {
    await supabaseAdmin
      .from('calendar_meeting_links')
      .update({ link_state: 'remote_missing', last_error: 'The Google event was deleted or is no longer visible.', updated_at: new Date().toISOString() })
      .eq('id', link.id)
      .eq('user_id', input.userId);
    throw new Error('The Google event was deleted or is no longer visible. Nothing was changed.');
  }
  if (!input.force && remote.status !== 'cancelled' && remoteContentHash(remote) !== link.last_pushed_hash) {
    return { status: 'conflict', review: await ensureReview({ link, meeting, remote }) };
  }

  const result = await googleRequest(accessToken, eventsUrl(link.provider_calendar_id, link.provider_event_id), {
    method: 'PUT',
    headers: link.remote_etag ? { 'If-Match': link.remote_etag } : undefined,
    body: JSON.stringify(eventBody(meeting)),
  });
  if (result.status === 412) {
    const latest = await fetchRemote(accessToken, link);
    if (latest) return { status: 'conflict', review: await ensureReview({ link, meeting, remote: latest }) };
  }
  if (!result.event) throw new Error('Google Calendar did not accept this update. Try again.');

  const { data, error } = await supabaseAdmin
    .from('calendar_meeting_links')
    .update({
      remote_etag: result.event.etag || null,
      remote_updated_at: result.event.updated || null,
      last_pushed_hash: localHash,
      link_state: 'linked',
      last_error: null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', link.id)
    .eq('user_id', input.userId)
    .select('*')
    .single();
  if (error || !data) throw new Error('Google saved the update, but Dokkit could not save the link state.');
  return { status: 'updated', link: data as MeetingLinkRow };
}

/** Poll linked meetings after a sync. Never changes a meeting by itself. */
export async function reconcileLinkedMeetings(connection: CalendarConnectionRow): Promise<{ reviewed: number }> {
  if (connection.provider !== 'google') return { reviewed: 0 };
  const { data: links } = await supabaseAdmin
    .from('calendar_meeting_links')
    .select('*')
    .eq('user_id', connection.user_id)
    .eq('connection_id', connection.id);
  if (!links || links.length === 0) return { reviewed: 0 };
  const accessToken = await accessTokenForConnection(connection);
  let reviewed = 0;
  for (const link of links as MeetingLinkRow[]) {
    const pending = await getPendingReviewForLink(link.id);
    if (pending) continue;
    const remote = await fetchRemote(accessToken, link);
    if (!remote) {
      await supabaseAdmin
        .from('calendar_meeting_links')
        .update({ link_state: 'remote_missing', last_error: 'The Google event was deleted or is no longer visible.', updated_at: new Date().toISOString() })
        .eq('id', link.id)
        .eq('user_id', connection.user_id);
      continue;
    }
    if (remote.status === 'cancelled' || remoteContentHash(remote) !== link.last_pushed_hash) {
      const meeting = await loadMeeting(connection.user_id, link.meeting_id);
      if (!meeting || !meetingSnapshot(meeting)) continue;
      await ensureReview({ link, meeting, remote });
      reviewed += 1;
    }
  }
  return { reviewed };
}

export async function listCalendarReviews(userId: string) {
  const { data, error } = await supabaseAdmin
    .from('calendar_change_reviews')
    .select('*')
    .eq('user_id', userId)
    .in('state', ['pending', 'applied'])
    .order('created_at', { ascending: false })
    .limit(30);
  if (error) throw new Error('Could not load calendar reviews.');
  return (data || []) as ReviewRow[];
}

export type ReviewActionResult =
  | { status: 'applied' | 'kept_dokkit' | 'undone'; meetingId: string }
  | { status: 'conflict'; error: string };

export async function resolveCalendarReview(input: {
  userId: string;
  reviewId: string;
  action: 'use_google' | 'keep_dokkit' | 'undo';
}): Promise<ReviewActionResult> {
  const { data: reviewData, error } = await supabaseAdmin
    .from('calendar_change_reviews')
    .select('*')
    .eq('id', input.reviewId)
    .eq('user_id', input.userId)
    .maybeSingle();
  if (error || !reviewData) throw new Error('Review not found.');
  const review = reviewData as ReviewRow;

  if (input.action === 'undo') {
    if (review.state !== 'applied' || review.undone_at) throw new Error('Only a change applied from Google can be undone.');
    const meeting = await loadMeeting(input.userId, review.meeting_id);
    if (!meeting) throw new Error('Meeting not found.');
    if (!meetingMatchesRemote(meeting, review.remote_snapshot)) {
      return { status: 'conflict', error: 'This meeting changed after the Google version was applied. Undo would overwrite newer work, so nothing was changed.' };
    }
    const snapshot = meetingSnapshot(meeting);
    if (!snapshot) return { status: 'conflict', error: 'This meeting no longer has a valid time.' };
    const restore = review.local_snapshot;
    const now = new Date().toISOString();
    const { error: updateError } = await supabaseAdmin
      .from('meetings')
      .update({
        text: restore.text,
        start_time: restore.start_time,
        duration_mins: restore.duration_mins,
        location_text: restore.location_text,
        status: restore.status,
        updated_at: now,
      })
      .eq('id', meeting.id)
      .eq('user_id', input.userId)
      .eq('updated_at', snapshot.updated_at);
    if (updateError) throw new Error('Could not undo this change.');
    // Keep the link hash at what Google still holds. The restored Dokkit
    // meeting is now known to be out of date in Google, but no new review is
    // opened until the owner chooses Update Google.
    await supabaseAdmin
      .from('calendar_change_reviews')
      .update({ state: 'undone', undone_at: now })
      .eq('id', review.id)
      .eq('user_id', input.userId);
    return { status: 'undone', meetingId: review.meeting_id };
  }

  if (review.state !== 'pending') throw new Error('This review has already been resolved.');
  if (input.action === 'keep_dokkit') {
    await updateGoogleFromDokkit({ userId: input.userId, meetingId: review.meeting_id, force: true });
    await supabaseAdmin
      .from('calendar_change_reviews')
      .update({ state: 'kept_dokkit', resolved_at: new Date().toISOString() })
      .eq('id', review.id)
      .eq('user_id', input.userId)
      .eq('state', 'pending');
    return { status: 'kept_dokkit', meetingId: review.meeting_id };
  }

  const meeting = await loadMeeting(input.userId, review.meeting_id);
  if (!meeting) throw new Error('Meeting not found.');
  if ((meeting.updated_at || '') !== review.local_snapshot.updated_at) {
    return { status: 'conflict', error: 'This meeting changed since the Google edit was found. Keep Dokkit to send your newer version, or reload the review.' };
  }
  const now = new Date().toISOString();
  const fields = remoteToLocalFields(review.remote_snapshot);
  const { error: updateError } = await supabaseAdmin
    .from('meetings')
    .update({ ...fields, updated_at: now })
    .eq('id', meeting.id)
    .eq('user_id', input.userId)
    .eq('updated_at', review.local_snapshot.updated_at);
  if (updateError) throw new Error('Could not apply the Google version.');
  await supabaseAdmin
    .from('calendar_meeting_links')
    .update({
      last_pushed_hash: remoteContentHash(review.remote_snapshot),
      remote_etag: review.remote_snapshot.etag,
      remote_updated_at: review.remote_snapshot.updated,
      link_state: 'linked',
      last_error: null,
      updated_at: now,
    })
    .eq('id', review.link_id)
    .eq('user_id', input.userId);
  await supabaseAdmin
    .from('calendar_change_reviews')
    .update({ state: 'applied', resolved_at: now })
    .eq('id', review.id)
    .eq('user_id', input.userId)
    .eq('state', 'pending');
  return { status: 'applied', meetingId: review.meeting_id };
}
