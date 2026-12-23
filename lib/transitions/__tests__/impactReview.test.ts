import { describe, expect, it } from 'vitest';
import { impactNeedsReview } from '@/lib/transitions/impactReview';
import { assessWorkspaceDayTransitions } from '@/lib/transitions/workspaceDayTransitions';
import { previewWorkspaceDayChange } from '@/lib/transitions/transitionImpactPreview';
import { previewWorkspaceDayTransfer } from '@/lib/transitions/transitionTransferPreview';

const day = assessWorkspaceDayTransitions({
  day: '2026-12-07',
  timeZone: 'Pacific/Auckland',
  openWork: [],
  commitments: [
    { id: 'event-1', type: 'calendar', title: 'Final Day - End Of Year', startAt: '2026-12-06T22:00:00.000Z', endAt: '2026-12-07T01:00:00.000Z' },
    { id: 'meeting-b', type: 'meeting', title: 'Supplier call', startAt: '2026-12-07T01:00:00.000Z', endAt: '2026-12-07T02:00:00.000Z' },
  ],
  jobs: [],
});

describe('impact review clean-save rule', () => {
  it('skips review when a new meeting only adds unknown route or timing', () => {
    const preview = previewWorkspaceDayChange(day, {
      operation: 'create', proposalId: 'new-meeting', kind: 'meeting',
      title: 'Site visit', startMinute: 9 * 60, durationMins: 30,
    });
    expect(preview.impacts.length).toBeGreaterThan(0);
    expect(preview.projectedStatusCounts.unverifiable).toBeGreaterThan(preview.baselineStatusCounts.unverifiable);
    expect(impactNeedsReview(preview)).toBe(false);
  });

  it('shows review for a new conflict caused by an overlap', () => {
    const preview = previewWorkspaceDayChange(day, {
      operation: 'update', targetId: 'meeting-b', startMinute: 12 * 60, durationMins: 60,
    });
    expect(preview.projectedStatusCounts.conflict).toBeGreaterThan(preview.baselineStatusCounts.conflict);
    expect(impactNeedsReview(preview)).toBe(true);
  });

  it('shows review for a new tight arrival', () => {
    const result = {
      impacts: [{
        transitionId: 'a->b',
        before: { status: 'clear' },
        after: { status: 'tight' },
      }],
      baselineStatusCounts: { clear: 1, tight: 0, conflict: 0, unverifiable: 0 },
      projectedStatusCounts: { clear: 0, tight: 1, conflict: 0, unverifiable: 0 },
    };
    expect(impactNeedsReview(result)).toBe(true);
  });

  it('shows review when a move creates a conflict on the destination day', () => {
    const source = assessWorkspaceDayTransitions({
      day: '2026-12-06', timeZone: 'Pacific/Auckland',
      openWork: [{ id: 'task-a', title: 'Prepare materials', status: 'open', intendedTime: '09:00', timeRole: 'act', surfaceDate: '2026-12-06', placementState: 'timed', remainingEstimateMins: 30, durationKnown: true }],
      commitments: [{ id: 'meeting-a', type: 'meeting', title: 'Client meeting', startAt: '2026-12-05T22:00:00.000Z', endAt: '2026-12-05T23:00:00.000Z' }],
      jobs: [],
    });
    const destination = assessWorkspaceDayTransitions({
      day: '2026-12-07', timeZone: 'Pacific/Auckland', openWork: [], jobs: [],
      commitments: [{ id: 'event-1', type: 'calendar', title: 'Final Day - End Of Year', startAt: '2026-12-06T22:00:00.000Z', endAt: '2026-12-07T01:00:00.000Z' }],
    });
    const result = previewWorkspaceDayTransfer(source, destination, { targetId: 'meeting-a', startMinute: 720, durationMins: 60 });
    expect(result.projectedStatusCounts.conflict).toBeGreaterThan(0);
    expect(impactNeedsReview(result)).toBe(true);
  });

  it('keeps date-only Job reviews', () => {
    expect(impactNeedsReview({
      impacts: [], baselineStatusCounts: {}, projectedStatusCounts: {},
      dateOnlyChanges: [{ jobId: 'job-1', title: 'Bramble Close', fromDate: '2026-03-02', toDate: '2026-03-04' }],
    })).toBe(true);
  });
});
