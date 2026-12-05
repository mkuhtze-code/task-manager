import { describe, expect, it } from 'vitest';
import { previewWorkspaceDayChange } from '@/lib/transitions/transitionImpactPreview';
import { assessWorkspaceDayTransitions } from '@/lib/transitions/workspaceDayTransitions';

const baseline = assessWorkspaceDayTransitions({
  day: '2026-12-06', timeZone: 'Pacific/Auckland',
  openWork: [{ id: 'task-a', title: 'Prepare materials', status: 'open', intendedTime: '09:00', timeRole: 'act', surfaceDate: '2026-12-06', placementState: 'timed', remainingEstimateMins: 45, durationKnown: true, place: 'Depot' }],
  commitments: [{ id: 'meeting-a', type: 'meeting', title: 'Client meeting', startAt: '2026-12-05T22:00:00.000Z', endAt: '2026-12-05T23:00:00.000Z', allDay: false, place: 'Client office' }],
  jobs: [],
});

describe('transition impact preview', () => {
  it('previews a new fixed commitment and reports downstream impact without mutating baseline', () => {
    const preview = previewWorkspaceDayChange(baseline, { operation: 'create', proposalId: 'new-call', kind: 'meeting', title: 'Supplier call', startMinute: 630, durationMins: 30 });
    expect(preview.sequence.map((item) => item.id)).toEqual(['task-a', 'preview:new-call', 'meeting-a']);
    expect(preview.authority).toBe('preview_only');
    expect(preview.persistedRecordsChanged).toBe(false);
    expect(preview.impacts.some((impact) => impact.transitionId === 'preview:new-call->meeting-a')).toBe(true);
    expect(baseline.sequence.map((item) => item.id)).toEqual(['task-a', 'meeting-a']);
  });
  it('invalidates route evidence when a location changes', () => {
    const travelBaseline = assessWorkspaceDayTransitions({
      day: '2026-12-06', timeZone: 'Pacific/Auckland', openWork: [], commitments: [], jobs: [],
      travel: { trip: { id: 'trip-1', timeZone: 'Pacific/Auckland', localDate: '2026-12-06' }, day: { id: 'trip-day-1', date: '2026-12-06', baseDriveMins: 15 },
        stops: [
          { id: 'stop-a', title: 'First stop', status: 'pending', estimateMins: 20, timeType: 'fixed', fixedTime: '09:00', driveMinsToNext: 25, orderIndex: 0, location: 'A' },
          { id: 'stop-b', title: 'Second stop', status: 'pending', estimateMins: 20, timeType: 'fixed', fixedTime: '10:00', driveMinsToNext: null, orderIndex: 1, location: 'B' },
        ] },
    });
    expect(travelBaseline.transitions[1].evidence.durationMins).toBe(25);
    const preview = previewWorkspaceDayChange(travelBaseline, { operation: 'update', targetId: 'stop-a', startMinute: 540, place: 'New address' });
    expect(preview.impacts.find((impact) => impact.after.to.id === 'stop-b')?.after.evidence.status).toBe('unknown');
  });
  it('rejects invalid time and unknown target', () => {
    expect(() => previewWorkspaceDayChange(baseline, { operation: 'update', targetId: 'missing', startMinute: 1500 })).toThrow();
  });
});
