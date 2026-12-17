import { createHash } from 'crypto';

export interface LocalMeetingSnapshot {
  text: string;
  start_time: string;
  duration_mins: number;
  location_text: string | null;
  status: 'scheduled' | 'tentative';
  updated_at: string;
}

export interface RemoteEventSnapshot {
  title: string;
  start: string;
  end: string;
  location: string | null;
  status: 'confirmed' | 'tentative' | 'cancelled';
  etag: string | null;
  updated: string | null;
}

export interface PushableMeeting {
  id: string;
  user_id: string;
  text: string;
  duration_mins: number;
  start_time: string | null;
  location_text?: string | null;
  status?: string | null;
  updated_at?: string | null;
}

export function meetingSnapshot(meeting: PushableMeeting): LocalMeetingSnapshot | null {
  if (!meeting.start_time || !(meeting.duration_mins > 0)) return null;
  if (meeting.status && !['scheduled', 'tentative'].includes(meeting.status)) return null;
  const start = new Date(meeting.start_time);
  if (Number.isNaN(start.getTime())) return null;
  return {
    text: meeting.text.trim() || 'Meeting',
    start_time: start.toISOString(),
    duration_mins: Math.round(meeting.duration_mins),
    location_text: meeting.location_text?.trim() || null,
    status: meeting.status === 'tentative' ? 'tentative' : 'scheduled',
    updated_at: meeting.updated_at || '',
  };
}

export function localContentHash(snapshot: LocalMeetingSnapshot): string {
  return createHash('sha256')
    .update(
      JSON.stringify({
        title: snapshot.text,
        start: snapshot.start_time,
        end: new Date(Date.parse(snapshot.start_time) + snapshot.duration_mins * 60_000).toISOString(),
        location: snapshot.location_text,
      })
    )
    .digest('hex');
}

export function remoteContentHash(snapshot: RemoteEventSnapshot): string {
  return createHash('sha256')
    .update(
      JSON.stringify({
        title: snapshot.title,
        start: snapshot.start,
        end: snapshot.end,
        location: snapshot.location,
      })
    )
    .digest('hex');
}

/** Google event ids allow base32hex; a UUID's hex digits are already valid. */
export function googleEventIdForMeeting(meetingId: string): string {
  const compact = meetingId.toLowerCase().replace(/[^0-9a-f]/g, '');
  return compact.length >= 5 ? compact : createHash('sha256').update(meetingId).digest('hex').slice(0, 32);
}

export function remoteToLocalFields(remote: RemoteEventSnapshot) {
  const duration = Math.max(1, Math.round((Date.parse(remote.end) - Date.parse(remote.start)) / 60_000));
  return {
    text: remote.title,
    start_time: remote.start,
    duration_mins: duration,
    location_text: remote.location,
    status: remote.status === 'cancelled' ? 'cancelled' : remote.status === 'tentative' ? 'tentative' : 'scheduled',
  };
}

export function remoteMatchesPushed(remote: RemoteEventSnapshot, lastPushedHash: string): boolean {
  return remote.status === 'confirmed' && remoteContentHash(remote) === lastPushedHash;
}

export function reviewKindForRemote(remote: RemoteEventSnapshot): 'remote_changed' | 'remote_cancelled' {
  return remote.status === 'cancelled' ? 'remote_cancelled' : 'remote_changed';
}

/** The meeting fields currently equal what "Use Google version" would apply. */
export function meetingMatchesRemote(meeting: PushableMeeting, remote: RemoteEventSnapshot): boolean {
  const fields = remoteToLocalFields(remote);
  if ((meeting.text || '').trim() !== fields.text) return false;
  if ((meeting.location_text || null) !== fields.location_text) return false;
  if (meeting.status !== fields.status) return false;
  if (!meeting.start_time || new Date(meeting.start_time).toISOString() !== fields.start_time) return false;
  return Math.round(meeting.duration_mins) === fields.duration_mins;
}
