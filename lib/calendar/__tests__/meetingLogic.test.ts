import { describe, expect, it } from 'vitest';
import {
  localContentHash,
  meetingMatchesRemote,
  meetingSnapshot,
  remoteContentHash,
  remoteMatchesPushed,
  remoteToLocalFields,
  type RemoteEventSnapshot,
} from '@/lib/calendar/meetingLogic';

const MEETING = {
  id: 'm1',
  user_id: 'u1',
  text: 'Site visit',
  duration_mins: 60,
  start_time: '2026-12-17T10:00:00.000Z',
  location_text: '14 King Street',
  status: 'scheduled',
  updated_at: '2026-12-16T09:00:00.000Z',
};

const REMOTE: RemoteEventSnapshot = {
  title: 'Site visit',
  start: '2026-12-17T10:00:00.000Z',
  end: '2026-12-17T11:00:00.000Z',
  location: '14 King Street',
  status: 'confirmed',
  etag: '"v1"',
  updated: '2026-12-16T09:01:00.000Z',
};

describe('meeting calendar push and review rules', () => {
  it('requires a date, time and length before a meeting can be pushed', () => {
    expect(meetingSnapshot({ ...MEETING, start_time: null })).toBeNull();
    expect(meetingSnapshot({ ...MEETING, duration_mins: 0 })).toBeNull();
    expect(meetingSnapshot({ ...MEETING, status: 'cancelled' })).toBeNull();
    expect(meetingSnapshot(MEETING)).toMatchObject({ text: 'Site visit', duration_mins: 60 });
  });

  it('recognises an unchanged Google event and a Google-side edit', () => {
    const hash = localContentHash(meetingSnapshot(MEETING)!);
    expect(remoteContentHash(REMOTE)).toBe(hash);
    expect(remoteMatchesPushed(REMOTE, hash)).toBe(true);
    expect(remoteMatchesPushed({ ...REMOTE, title: 'Moved by client' }, hash)).toBe(false);
    expect(remoteMatchesPushed({ ...REMOTE, status: 'cancelled' }, hash)).toBe(false);
  });

  it('turns a Google event into the meeting fields and checks whether they already match', () => {
    expect(remoteToLocalFields(REMOTE)).toEqual({
      text: 'Site visit',
      start_time: '2026-12-17T10:00:00.000Z',
      duration_mins: 60,
      location_text: '14 King Street',
      status: 'scheduled',
    });
    expect(meetingMatchesRemote(MEETING, REMOTE)).toBe(true);
    expect(meetingMatchesRemote({ ...MEETING, text: 'Site visit updated' }, REMOTE)).toBe(false);
    expect(remoteToLocalFields({ ...REMOTE, status: 'cancelled' }).status).toBe('cancelled');
  });
});
