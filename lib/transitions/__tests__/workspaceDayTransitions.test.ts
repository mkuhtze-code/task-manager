import { describe, expect, it } from 'vitest';
import { assessWorkspaceDayTransitions } from '@/lib/transitions/workspaceDayTransitions';

describe('workspace day transition assessment', () => {
  const base = {
    day: '2026-12-05',
    timeZone: 'Pacific/Auckland',
    jobs: [
      { id: 'job-1', name: 'Riverside', location: '12 River Road', scheduledDate: '2026-12-05' },
      { id: 'job-2', name: 'Harbour', location: '8 Wharf Street', scheduledDate: '2026-12-06' },
    ],
    openWork: [{
      id: 'task-1', title: 'Prepare quote', status: 'open', intendedTime: '09:00',
      timeRole: 'act', surfaceDate: '2026-12-05', placementState: 'timed',
      remainingEstimateMins: 30, durationKnown: true,
      job: { id: 'job-1', name: 'Riverside', location: '12 River Road' },
    }],
    commitments: [{
      id: 'meeting-1', type: 'meeting', title: 'Site inspection',
      startAt: '2026-12-04T21:00:00.000Z', endAt: '2026-12-04T21:45:00.000Z',
      allDay: false, jobId: 'job-1', place: null,
    }],
  };

  it('merges fixed Tasks and Meetings in workspace-local time and retains linked Job context', () => {
    const result = assessWorkspaceDayTransitions(base);
    expect(result.sequence.map((item) => item.id)).toEqual(['task-1', 'meeting-1']);
    expect(result.sequence[1]).toMatchObject({
      kind: 'meeting',
      startMinute: 600,
      jobContext: { id: 'job-1', name: 'Riverside', location: '12 River Road' },
    });
    expect(result.transitions[1]).toMatchObject({
      id: 'task-1->meeting-1',
      availableMins: 30,
      evidence: { status: 'unknown', durationMins: null },
      status: 'unverifiable',
    });
  });

  it('carries active Travel disruption evidence into the shared workspace assessment', () => {
    const disruption = {
      id: 'disruption-1',
      tripId: 'trip-1',
      tripName: 'North Island',
      tripDayId: 'trip-day-1',
      activityId: 'flight-1',
      title: 'Flight delayed',
      kind: 'delay',
      status: 'open' as const,
      evidenceStatus: 'documented',
      observedAt: '2026-12-05T08:00:00.000Z',
      impact: {
        status: 'conflict' as const,
        severity: 'critical' as const,
        linkedActivityId: 'flight-1',
        linkedActivityTitle: 'Flight',
        timingShiftMins: 75,
        nextFixedActivityId: 'meeting-1',
        nextFixedActivityTitle: 'Client meeting',
        baselineWindowMins: 60,
        projectedWindowMins: -15,
        routeEvidence: 'not_assessed' as const,
        explanation: 'The revised arrival conflicts with the next fixed activity.',
        itineraryChanged: false as const,
      },
    };
    const result = assessWorkspaceDayTransitions({ ...base, disruptions: [disruption] });
    expect(result.disruptions).toEqual([disruption]);
    expect(result.disruptions[0].impact.status).toBe('conflict');
  });

  it('keeps date-only Jobs outside the timed sequence', () => {
    const result = assessWorkspaceDayTransitions(base);
    expect(result.dateOnlyJobs).toEqual([{
      id: 'job-1', name: 'Riverside', location: '12 River Road', scheduledDate: '2026-12-05',
    }]);
    expect(result.sequence.some((item) => item.id === 'job-1')).toBe(false);
  });

  it('does not promote projected, carried, conditional, deadline or all-day items into fixed anchors', () => {
    const result = assessWorkspaceDayTransitions({
      ...base,
      openWork: [
        { id: 'projected', title: 'Projected', intendedTime: '10:00', placementState: 'projected' },
        { id: 'carried', title: 'Carried', intendedTime: '11:00', placementState: 'timed', isCarriedForward: true },
        { id: 'conditional', title: 'Conditional', intendedTime: '12:00', placementState: 'timed', timeRole: 'conditional' },
        { id: 'deadline', title: 'Deadline', intendedTime: '13:00', placementState: 'timed', timeRole: 'deadline' },
        { id: 'future-due', title: 'Future reminder', intendedTime: '14:00', placementState: 'timed', dueDate: '2026-12-06' },
      ],
      commitments: [{ ...base.commitments[0], id: 'all-day', allDay: true }],
      travel: {
        present: true,
        trip: { id: 'trip-1', timeZone: 'Pacific/Auckland', localDate: '2026-12-05' },
        day: { id: 'trip-day-1', date: '2026-12-05', baseDriveMins: null },
        stops: [{ id: 'all-day-stop', title: 'Work all day', status: 'pending', presence: 'all_day', timeType: 'fixed', fixedTime: '09:00', orderIndex: 0 }],
      },
    });
    expect(result.sequence).toEqual([]);
    expect(result.transitions).toEqual([]);
  });

  it('preserves unknown travel evidence and leaves the first day window unknown', () => {
    const result = assessWorkspaceDayTransitions(base);
    expect(result.transitions[0]).toMatchObject({
      id: 'day-base->task-1',
      availableMins: null,
      evidence: { status: 'unknown', source: 'unknown', durationMins: null },
      status: 'unverifiable',
    });
    expect(result.evidence).toMatchObject({
      routeEvidence: 'not_assessed',
      firstWindow: 'unknown',
      missingTravelEvidenceRemainsUnknown: true,
    });
  });

  it('reuses saved Travel legs only between adjacent Trip-local stops in the merged sequence', () => {
    const result = assessWorkspaceDayTransitions({
      ...base,
      openWork: [],
      commitments: [],
      travel: {
        present: true,
        trip: { id: 'trip-1', name: 'North Island', timeZone: 'Pacific/Auckland', localDate: '2026-12-05' },
        day: { id: 'trip-day-1', date: '2026-12-05', baseDriveMins: 15 },
        stops: [
          { id: 'stop-1', title: 'Collect materials', status: 'pending', estimateMins: 15, timeType: 'fixed', fixedTime: '10:00', driveMinsToNext: 20, orderIndex: 0 },
          { id: 'stop-2', title: 'Riverside site', status: 'pending', estimateMins: 30, timeType: 'fixed', fixedTime: '11:00', driveMinsToNext: null, orderIndex: 1 },
        ],
      },
    });
    expect(result.sequence.map((item) => item.id)).toEqual(['stop-1', 'stop-2']);
    expect(result.transitions[0]).toMatchObject({
      id: 'day-base->stop-1',
      evidence: { status: 'known', source: 'saved_itinerary', durationMins: 15 },
      availableMins: null,
      status: 'unverifiable',
    });
    expect(result.transitions[1]).toMatchObject({
      id: 'stop-1->stop-2',
      evidence: { status: 'known', source: 'saved_itinerary', durationMins: 20 },
      availableMins: 45,
      slackMins: 25,
      status: 'clear',
    });
  });

  it('converts Trip-local fixed times into the requested workspace timezone before merging', () => {
    const result = assessWorkspaceDayTransitions({
      day: '2026-12-05',
      timeZone: 'Pacific/Honolulu',
      openWork: [],
      jobs: [],
      commitments: [{
        id: 'meeting-1', type: 'meeting', title: 'Client call',
        startAt: '2026-12-05T10:45:00.000Z', endAt: '2026-12-05T11:00:00.000Z',
      }],
      travel: {
        present: true,
        trip: { id: 'trip-1', timeZone: 'Pacific/Auckland', localDate: '2026-12-05' },
        day: { id: 'trip-day-1', date: '2026-12-05', baseDriveMins: null },
        stops: [{
          id: 'stop-1', title: 'Late Auckland stop', status: 'pending',
          estimateMins: 15, timeType: 'fixed', fixedTime: '23:30',
          driveMinsToNext: null, orderIndex: 0,
        }],
      },
    });
    expect(result.sequence.map((item) => item.id)).toEqual(['stop-1', 'meeting-1']);
    expect(result.sequence[0].startMinute).toBe(30);
    expect(result.sequence[1].startMinute).toBe(45);
    expect(result.transitions[1]).toMatchObject({ availableMins: 0, status: 'unverifiable' });
  });

  it('keeps saved route evidence unknown when a fixed Meeting shares a Travel stop clock', () => {
    const result = assessWorkspaceDayTransitions({
      ...base,
      openWork: [],
      commitments: [{
        id: 'zz-meeting-at-stop', type: 'meeting', title: 'Client review',
        startAt: '2026-12-04T22:00:00.000Z', endAt: '2026-12-04T22:30:00.000Z',
      }],
      travel: {
        present: true,
        trip: { id: 'trip-1', timeZone: 'Pacific/Auckland', localDate: '2026-12-05' },
        day: { id: 'trip-day-1', date: '2026-12-05', baseDriveMins: null },
        stops: [
          { id: 'stop-1', title: 'First site', status: 'pending', estimateMins: 15, timeType: 'fixed', fixedTime: '10:00', driveMinsToNext: 20, orderIndex: 0 },
          { id: 'stop-2', title: 'Second site', status: 'pending', estimateMins: 30, timeType: 'fixed', fixedTime: '11:00', orderIndex: 1 },
        ],
      },
    });
    expect(result.sequence.map((item) => item.id)).toContain('zz-meeting-at-stop');
    const secondStopTransition = result.transitions.find((item) => item.to.id === 'stop-2');
    expect(secondStopTransition?.evidence).toMatchObject({ status: 'unknown', durationMins: null });
  });

  it('does not treat default-zero Travel route fields as verified evidence', () => {
    const result = assessWorkspaceDayTransitions({
      ...base,
      openWork: [],
      commitments: [],
      travel: {
        present: true,
        trip: { id: 'trip-1', timeZone: 'Pacific/Auckland', localDate: '2026-12-05' },
        day: { id: 'trip-day-1', date: '2026-12-05', baseDriveMins: 0 },
        stops: [
          { id: 'stop-1', title: 'First site', status: 'pending', estimateMins: 15, timeType: 'fixed', fixedTime: '10:00', driveMinsToNext: 0, orderIndex: 0 },
          { id: 'stop-2', title: 'Second site', status: 'pending', estimateMins: 30, timeType: 'fixed', fixedTime: '11:00', driveMinsToNext: 0, orderIndex: 1 },
        ],
      },
    });
    expect(result.transitions[0].evidence).toMatchObject({ status: 'unknown', source: 'unknown', durationMins: null });
    expect(result.transitions[1].evidence).toMatchObject({ status: 'unknown', source: 'unknown', durationMins: null });
    expect(result.evidence.routeEvidence).toBe('not_assessed');
  });

  it('breaks a saved Travel leg when a Meeting is inserted between its stops', () => {
    const result = assessWorkspaceDayTransitions({
      ...base,
      openWork: [],
      commitments: [{
        id: 'meeting-between', type: 'meeting', title: 'Client review',
        startAt: '2026-12-04T21:30:00.000Z', endAt: '2026-12-04T21:45:00.000Z',
      }],
      travel: {
        present: true,
        trip: { id: 'trip-1', timeZone: 'Pacific/Auckland', localDate: '2026-12-05' },
        day: { id: 'trip-day-1', date: '2026-12-05', baseDriveMins: null },
        stops: [
          { id: 'stop-1', title: 'First site', status: 'pending', estimateMins: 15, timeType: 'fixed', fixedTime: '10:00', driveMinsToNext: 20, orderIndex: 0 },
          { id: 'stop-2', title: 'Second site', status: 'pending', estimateMins: 30, timeType: 'fixed', fixedTime: '11:00', orderIndex: 1 },
        ],
      },
    });
    expect(result.sequence.map((item) => item.id)).toEqual(['stop-1', 'meeting-between', 'stop-2']);
    expect(result.transitions[1].evidence).toMatchObject({ status: 'unknown', durationMins: null });
    expect(result.transitions[2].evidence).toMatchObject({ status: 'unknown', durationMins: null });
    expect(result.transitions[2].status).toBe('unverifiable');
  });

  it('does not place a commitment on the requested day using UTC date when its local date differs', () => {
    const result = assessWorkspaceDayTransitions({
      ...base,
      openWork: [],
      commitments: [{
        id: 'wrong-local-day', type: 'meeting', title: 'Late meeting',
        startAt: '2026-12-04T10:00:00.000Z', endAt: '2026-12-04T11:00:00.000Z',
      }],
    });
    expect(result.sequence).toEqual([]);
  });
});
