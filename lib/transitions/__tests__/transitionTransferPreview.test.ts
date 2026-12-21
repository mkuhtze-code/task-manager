import { describe, expect, it } from 'vitest';
import { assessWorkspaceDayTransitions } from '@/lib/transitions/workspaceDayTransitions';
import { previewWorkspaceDayTransfer } from '@/lib/transitions/transitionTransferPreview';
import { previewWorkspaceDayChange } from '@/lib/transitions/transitionImpactPreview';

const source = assessWorkspaceDayTransitions({
  day: '2026-12-06', timeZone: 'Pacific/Auckland',
  openWork: [{ id: 'task-a', title: 'Prepare materials', status: 'open', intendedTime: '09:00', timeRole: 'act', surfaceDate: '2026-12-06', placementState: 'timed', remainingEstimateMins: 30, durationKnown: true }],
  commitments: [{ id: 'meeting-a', type: 'meeting', title: 'Client meeting', startAt: '2026-12-05T22:00:00.000Z', endAt: '2026-12-05T23:00:00.000Z' }],
  jobs: [{ id: 'job-a', name: 'Riverside', scheduledDate: '2026-12-06' }],
});
const destination = assessWorkspaceDayTransitions({
  day: '2026-12-07', timeZone: 'Pacific/Auckland',
  openWork: [{ id: 'task-b', title: 'Install fixtures', status: 'open', intendedTime: '10:00', timeRole: 'act', surfaceDate: '2026-12-07', placementState: 'timed', remainingEstimateMins: 60, durationKnown: true }],
  commitments: [],
  jobs: [{ id: 'job-b', name: 'Harbour', scheduledDate: '2026-12-07' }],
});

describe('workspace transition day transfer preview', () => {
  it('assesses source and destination days without moving or mutating the commitment', () => {
    const result = previewWorkspaceDayTransfer(source, destination, {
      targetId: 'task-a', startMinute: 540, durationMins: 30,
    });
    expect(result.days.map((day) => day.role)).toEqual(['source','destination']);
    expect(result.days[0].sequence.map((item) => item.id)).toEqual(['meeting-a']);
    expect(result.days[1].sequence.map((item) => item.id)).toEqual(['task-a','task-b']);
    expect(result.days[0].dateOnlyJobs).toEqual(source.dateOnlyJobs);
    expect(result.days[1].dateOnlyJobs).toEqual(destination.dateOnlyJobs);
    expect(result.authority).toBe('preview_only');
    expect(result.persistedRecordsChanged).toBe(false);
    expect(source.sequence.map((item) => item.id)).toEqual(['task-a','meeting-a']);
  });

  it('rejects same-day and missing-source transfers', () => {
    expect(() => previewWorkspaceDayTransfer(source, source, { targetId: 'task-a', startMinute: 540, durationMins: 30 })).toThrow();
    expect(() => previewWorkspaceDayTransfer(source, destination, { targetId: 'missing', startMinute: 540, durationMins: 30 })).toThrow();
  });

  it('names overlaps on the destination day when a moved meeting lands on an event', () => {
    const destinationWithEvent = assessWorkspaceDayTransitions({
      day: '2026-12-07', timeZone: 'Pacific/Auckland', openWork: [],
      commitments: [{
        id: 'event-1', type: 'calendar', title: 'Final Day - End Of Year',
        startAt: '2026-12-06T22:00:00.000Z', endAt: '2026-12-07T01:00:00.000Z',
      }],
      jobs: [],
    });
    const result = previewWorkspaceDayTransfer(source, destinationWithEvent, {
      targetId: 'meeting-a', startMinute: 720, durationMins: 60,
    });
    expect(result.days[1].sequence.map((item) => item.id)).toContain('meeting-a');
    expect(result.overlaps).toEqual([expect.objectContaining({
      day: '2026-12-07', role: 'destination', idA: 'event-1', titleA: 'Final Day - End Of Year', idB: 'meeting-a', titleB: 'Client meeting', overlapMins: 60,
    })]);
    expect(result.days[1].projectedStatusCounts.conflict).toBeGreaterThanOrEqual(1);
  });

  it('names overlaps in a same-day change preview', () => {
    const sourceWithEvent = assessWorkspaceDayTransitions({
      day: '2026-12-07', timeZone: 'Pacific/Auckland', openWork: [],
      commitments: [
        { id: 'event-1', type: 'calendar', title: 'Final Day - End Of Year', startAt: '2026-12-06T22:00:00.000Z', endAt: '2026-12-07T01:00:00.000Z' },
        { id: 'meeting-b', type: 'meeting', title: 'Supplier call', startAt: '2026-12-07T01:00:00.000Z', endAt: '2026-12-07T02:00:00.000Z' },
      ],
      jobs: [],
    });
    const preview = previewWorkspaceDayChange(sourceWithEvent, {
      operation: 'update', targetId: 'meeting-b', startMinute: 720, durationMins: 60,
    });
    expect(preview.overlaps).toEqual([expect.objectContaining({
      idA: 'event-1', titleA: 'Final Day - End Of Year', idB: 'meeting-b', titleB: 'Supplier call', overlapMins: 60,
    })]);
    expect(preview.projectedStatusCounts.conflict).toBeGreaterThanOrEqual(1);
  });

  it('previews moving a non-fixed task using the destination time when the source open work supplies it', () => {
    const result = previewWorkspaceDayTransfer(source, destination, {
      targetId: 'task-untimed', startMinute: 600, durationMins: 20,
    }, {
      id: 'task-untimed', kind: 'task', title: 'Visit Henderson', startMinute: 600, durationMins: 20,
      jobContext: { id: 'job-h', name: 'Henderson', location: null }, place: null,
    });
    expect(result.days[1].sequence.map((item) => item.id)).toContain('task-untimed');
    expect(result.authority).toBe('preview_only');
    expect(result.persistedRecordsChanged).toBe(false);
  });
});
