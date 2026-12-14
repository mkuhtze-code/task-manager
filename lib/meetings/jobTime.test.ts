import { describe, expect, it } from 'vitest';
import {
  cleanJobTimeMins,
  formatJobTimeMins,
  isJobTimeTask,
  jobTimeMarker,
  meetingHasEnded,
} from './jobTime';

const meeting = {
  status: 'scheduled',
  start_time: '2026-03-02T09:30:00.000Z',
  duration_mins: 45,
};
const after = Date.parse('2026-03-02T10:15:00.000Z');

describe('meeting job time', () => {
  it('opens only after the visit has ended', () => {
    expect(meetingHasEnded(meeting, after - 1)).toBe(false);
    expect(meetingHasEnded(meeting, after)).toBe(true);
  });

  it('treats a done or no-show record as ended and a cancelled one as closed', () => {
    expect(meetingHasEnded({ ...meeting, status: 'completed' }, 0)).toBe(true);
    expect(meetingHasEnded({ ...meeting, status: 'no_show' }, 0)).toBe(true);
    expect(meetingHasEnded({ ...meeting, status: 'cancelled' }, after)).toBe(false);
  });

  it('does not guess an end when the record has no length or start', () => {
    expect(meetingHasEnded({ ...meeting, duration_mins: null }, after)).toBe(false);
    expect(meetingHasEnded({ ...meeting, start_time: null }, after)).toBe(false);
  });

  it('accepts whole minutes in one day only', () => {
    expect(cleanJobTimeMins(45)).toBe(45);
    expect(cleanJobTimeMins('45')).toBe(45);
    expect(cleanJobTimeMins(0)).toBeNull();
    expect(cleanJobTimeMins(-5)).toBeNull();
    expect(cleanJobTimeMins(1441)).toBeNull();
    expect(cleanJobTimeMins(12.5)).toBeNull();
    expect(cleanJobTimeMins('abc')).toBeNull();
    expect(cleanJobTimeMins(null)).toBeNull();
  });

  it('marks one task per record', () => {
    const marker = jobTimeMarker('meeting-1');
    expect(isJobTimeTask(marker, 'meeting-1')).toBe(true);
    expect(isJobTimeTask(marker, 'meeting-2')).toBe(false);
    expect(isJobTimeTask(null, 'meeting-1')).toBe(false);
  });

  it('reads time back in plain words', () => {
    expect(formatJobTimeMins(45)).toBe('45 min');
    expect(formatJobTimeMins(60)).toBe('1 hr');
    expect(formatJobTimeMins(75)).toBe('1 hr 15 min');
  });
});
