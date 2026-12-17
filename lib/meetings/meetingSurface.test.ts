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
    expect(model.toClose).toEqual([]);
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

  it('shows a day-only meeting on its day with No fixed time and keeps it off today load', () => {
    const model = buildMeetingsSurfaceModel({
      meetings: [{ ...baseMeeting, start_time: null, planned_date: '2026-12-05', duration_mins: 30 }],
      now,
    });
    expect(model.today).toHaveLength(1);
    expect(model.flexible).toEqual([]);
    expect(model.rows['meeting-1']).toMatchObject({
      phase: 'today',
      relativeLine: 'Today · No fixed time',
    });
    expect(model.todayLoadMins).toBe(0);

    const future = buildMeetingsSurfaceModel({
      meetings: [{ ...baseMeeting, id: 'meeting-2', start_time: null, planned_date: '2026-12-08' }],
      now,
    });
    expect(future.upcoming).toHaveLength(1);
    expect(future.rows['meeting-2']?.relativeLine).toBe('Tue · No fixed time');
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

describe('the closed rule and To close', () => {
  const afterTheMeeting = new Date('2026-12-06T00:00:00.000Z');

  it('keeps a past record that is not marked done in To close', () => {
    const model = buildMeetingsSurfaceModel({
      meetings: [{ ...baseMeeting, status: 'scheduled' }],
      now: afterTheMeeting,
    });

    expect(model.past).toHaveLength(1);
    expect(model.toClose).toHaveLength(1);
    // The group carries the reason, so the row keeps its quiet past pressure.
    expect(model.rows['meeting-1']).toMatchObject({
      phase: 'past',
      phaseLabel: 'To close',
      pressure: 'done',
      closeReason: 'Not marked done',
    });
  });

  it('keeps a done record with open actions in To close', () => {
    const model = buildMeetingsSurfaceModel({
      meetings: [{ ...baseMeeting, status: 'completed' }],
      now: afterTheMeeting,
      openActionsByMeeting: { 'meeting-1': 2 },
    });

    expect(model.toClose).toHaveLength(1);
    expect(model.rows['meeting-1']).toMatchObject({
      phaseLabel: 'Completed',
      closeReason: '2 open actions',
    });
  });

  it('closes a done record with no open actions into Earlier', () => {
    const model = buildMeetingsSurfaceModel({
      meetings: [{ ...baseMeeting, status: 'completed' }],
      now: afterTheMeeting,
    });

    expect(model.toClose).toEqual([]);
    expect(model.past).toHaveLength(1);
    expect(model.rows['meeting-1']?.closeReason).toBeNull();
  });

  it('treats a no-show with an open action as not closed', () => {
    const model = buildMeetingsSurfaceModel({
      meetings: [{ ...baseMeeting, status: 'no_show' }],
      now: afterTheMeeting,
      openActionsByMeeting: { 'meeting-1': 1 },
    });

    expect(model.toClose).toHaveLength(1);
    expect(model.rows['meeting-1']).toMatchObject({
      phaseLabel: 'Did not attend',
      closeReason: '1 open action',
    });
  });

  it('takes a future record marked done out of Ahead at once', () => {
    const model = buildMeetingsSurfaceModel({
      meetings: [
        { ...baseMeeting, start_time: '2026-12-09T01:00:00.000Z', status: 'completed' },
      ],
      now: afterTheMeeting,
      openActionsByMeeting: { 'meeting-1': 1 },
    });

    expect(model.upcoming).toEqual([]);
    expect(model.past).toHaveLength(1);
    expect(model.toClose).toHaveLength(1);
  });
});
