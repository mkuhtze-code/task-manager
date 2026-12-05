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
      ],
      commitments: [{ ...base.commitments[0], id: 'all-day', allDay: true }],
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

  it('does not place a commitment on the requested day using UTC date when its local date differs', () => {
    const result = assessWorkspaceDayTransitions({
      ...base,
      openWork: [],
      commitments: [{
        id: 'wrong-local-day', type: 'meeting', title: 'Late meeting',
        startAt: '2026-12-05T10:00:00.000Z', endAt: '2026-12-05T11:00:00.000Z',
      }],
    });
    expect(result.sequence).toEqual([]);
  });
});
