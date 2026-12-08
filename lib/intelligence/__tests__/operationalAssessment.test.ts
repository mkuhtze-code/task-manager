import { describe, expect, it } from 'vitest';
import { buildUniversalContextSnapshot, type UniversalContextSnapshotInput } from '@/lib/cpu/context/contract';
import { buildUniversalOperationalAssessment } from '@/lib/intelligence/operationalAssessment';

function snapshot(overrides: Partial<UniversalContextSnapshotInput['slices']> = {}) {
  const capturedAt = '2026-12-09T00:00:00.000Z';
  const provenance = (source: string) => ({ source, capturedAt, completeness: 'complete' as const });
  return buildUniversalContextSnapshot({
    userId: null, surface: 'test', capturedAt, timeZone: 'Pacific/Auckland',
    slices: {
      tasks: { items: [{ id: 'task-1', text: 'Prepare site pack', status: 'open', intendedTime: '09:00', placementState: 'timed', timeRole: 'act', surfaceDate: '2026-12-09', estimateMins: 90, remainingMins: 90, durationKnown: true, jobId: 'job-1' }], availability: 'available', provenance: provenance('tasks') },
      jobs: { items: [{ id: 'job-1', name: 'Riverside', locationText: '12 River Road', scheduledDate: '2026-12-09' }], availability: 'available', provenance: provenance('jobs') },
      meetings: { items: [{ id: 'meeting-1', text: 'Client review', startAt: '2026-12-08T20:30:00.000Z', durationMins: 30, endAt: '2026-12-08T21:00:00.000Z', jobId: 'job-1' }], availability: 'available', provenance: provenance('meetings') },
      calendar: { items: [], availability: 'available', provenance: provenance('calendar') },
      travel: { items: [], availability: 'available', provenance: provenance('travel') },
      ...overrides,
    },
  });
}

describe('universal operational assessment', () => {
  it('coordinates fixed commitments, overlaps and stored Job links', () => {
    const result = buildUniversalOperationalAssessment(snapshot(), { day: '2026-12-09', timeZone: 'Pacific/Auckland' });
    expect(result.timeline.map((item) => item.id)).toEqual(['task-1', 'meeting-1']);
    expect(result.conflicts.some((item) => item.kind === 'overlap' && item.affectedIds.includes('task-1'))).toBe(true);
    expect(result.relationships).toContainEqual({
      sourceId: 'task-1', sourceKind: 'task', targetId: 'job-1', targetKind: 'job', evidence: 'stored_foreign_key',
    });
    expect(result.dateOnlyJobs).toEqual([{ id: 'job-1', name: 'Riverside', location: '12 River Road', scheduledDate: '2026-12-09' }]);
  });

  it('does not infer missing Job links when the Jobs slice is partial', () => {
    const result = buildUniversalOperationalAssessment(snapshot({
      jobs: { items: [], knownCount: null, availability: 'partial', provenance: { source: 'restricted', capturedAt: '2026-12-09T00:00:00.000Z', completeness: 'partial' } },
    }), { day: '2026-12-09', timeZone: 'Pacific/Auckland' });
    expect(result.unresolvedJobLinks).toEqual([]);
    expect(result.coverage.status).toBe('partial');
    expect(result.summary.status).toBe('incomplete');
  });

  it('keeps unknown route evidence separate from actual conflicts', () => {
    const result = buildUniversalOperationalAssessment(snapshot(), { day: '2026-12-09', timeZone: 'Pacific/Auckland' });
    expect(result.summary.transitionConflicts).toBe(0);
    expect(result.summary.unverifiableTransitions).toBeGreaterThan(0);
  });

  it('excludes completed, conditional and carried work from fixed anchors', () => {
    const data = snapshot({
      tasks: { items: [
        { id: 'done', text: 'Done', status: 'done', intendedTime: '09:00', placementState: 'timed' },
        { id: 'conditional', text: 'Conditional', status: 'open', intendedTime: '10:00', timeRole: 'conditional', placementState: 'timed' },
        { id: 'carried', text: 'Carried', status: 'open', intendedTime: '11:00', placementState: 'timed', isCarriedForward: true },
      ], availability: 'available', provenance: { source: 'tasks', capturedAt: '2026-12-09T00:00:00.000Z', completeness: 'complete' } },
    });
    const result = buildUniversalOperationalAssessment(data, { day: '2026-12-09', timeZone: 'Pacific/Auckland' });
    expect(result.timeline.map((item) => item.id)).not.toContain('done');
    expect(result.timeline.map((item) => item.id)).not.toContain('conditional');
    expect(result.timeline.map((item) => item.id)).not.toContain('carried');
  });

  it('does not call an unknown record count complete', () => {
    const data = snapshot({
      jobs: { items: [], knownCount: null, availability: 'available', provenance: { source: 'jobs', capturedAt: '2026-12-09T00:00:00.000Z', completeness: 'unknown' } },
    });
    const result = buildUniversalOperationalAssessment(data, { day: '2026-12-09', timeZone: 'Pacific/Auckland' });
    expect(result.coverage.complete).toBe(false);
    expect(result.coverage.status).toBe('partial');
  });
});
