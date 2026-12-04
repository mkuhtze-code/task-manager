import { describe, expect, it } from 'vitest';
import { buildMeetingsSurfaceModel } from '@/lib/meetings/meetingSurface';
import type { Meeting } from '@/lib/meetingTypes';

const baseMeeting: Meeting = {
  id: 'meeting-1',
  user_id: 'user-1',
  text: 'Dentist appointment',
  duration_mins: 45,
  start_time: '2026-12-05T01:00:00.000Z',
  source: 'manual',
  created_at: '2026-12-04T00:00:00.000Z',
  job_id: null,
  location_text: null,
  lat: null,
  lng: null,
  notes: null,
  summary: null,
};

describe('meeting commitment lifecycle', () => {
  const now = new Date('2026-12-05T00:00:00.000Z');

  it('does not show cancelled commitments in active or historical sections', () => {
    const model = buildMeetingsSurfaceModel({
      meetings: [{ ...baseMeeting, status: 'cancelled' }],
      now,
    });

    expect(model.live).toEqual([]);
    expect(model.today).toEqual([]);
    expect(model.upcoming).toEqual([]);
    expect(model.flexible).toEqual([]);
    expect(model.past).toEqual([]);
    expect(model.rows['meeting-1']).toBeUndefined();
  });

  it('classifies completed commitments as earlier work even if their scheduled time is in the future', () => {
    const model = buildMeetingsSurfaceModel({
      meetings: [{ ...baseMeeting, start_time: '2026-12-06T01:00:00.000Z', status: 'completed' }],
      now,
    });

    expect(model.past).toHaveLength(1);
    expect(model.rows['meeting-1']).toMatchObject({
      phase: 'past',
      phaseLabel: 'Completed',
      pressure: 'done',
    });
    expect(model.upcoming).toEqual([]);
  });

  it('keeps no-show commitments in history without treating them as upcoming', () => {
    const model = buildMeetingsSurfaceModel({
      meetings: [{ ...baseMeeting, start_time: null, status: 'no_show' }],
      now,
    });

    expect(model.past).toHaveLength(1);
    expect(model.rows['meeting-1']?.phaseLabel).toBe('Did not attend');
    expect(model.flexible).toEqual([]);
  });
});
