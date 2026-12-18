import { describe, expect, it } from 'vitest';
import { assessCommitmentTransitions } from '@/lib/transitions/commitmentTransitions';
import { assessWorkspaceDayTransitions } from '@/lib/transitions/workspaceDayTransitions';
import { previewWorkspaceDayChange } from '@/lib/transitions/transitionImpactPreview';

describe('day overlap pressure fixes', () => {
  it('reports a negative gap as a conflict even when travel evidence is unknown', () => {
    const result = assessCommitmentTransitions({
      dayStartMins: 540,
      items: [
        { id: 'a', kind: 'task', fixedStartMins: 540, durationMins: 30, incomingTravelMins: null },
        { id: 'b', kind: 'meeting', fixedStartMins: 540, durationMins: 60, incomingTravelMins: null },
      ],
    });
    expect(result[1].availableMins).toBe(-30);
    expect(result[1].status).toBe('unverifiable');
  });

  it('counts a same-start overlap as a conflict when one duration is unknown', () => {
    const baseline = assessWorkspaceDayTransitions({
      day: '2026-12-20', timeZone: 'Pacific/Auckland',
      openWork: [
        { id: 'email', title: 'Email engineer', status: 'open', intendedTime: '14:00', surfaceDate: '2026-12-20', placementState: 'timed', timeRole: 'act', durationKnown: true, remainingEstimateMins: 15 },
        { id: 'pickup', title: 'Pick up Sikaflex', status: 'open', intendedTime: '14:00', surfaceDate: '2026-12-20', placementState: 'timed', timeRole: 'act', durationKnown: false },
      ],
      commitments: [{ id: 'crane', type: 'meeting', title: 'Crane booking', startAt: '2026-12-20T01:00:00.000Z', endAt: '2026-12-20T03:00:00.000Z' }],
      jobs: [],
    });
    expect(baseline.sequence).toHaveLength(3);
    const preview = previewWorkspaceDayChange(baseline, { operation: 'create', proposalId: 'p1', kind: 'meeting', title: 'Site call', startMinute: 840, durationMins: 60 });
    expect(preview.projectedStatusCounts.conflict).toBeGreaterThan(0);
  });
});
