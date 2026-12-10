import { describe, expect, it } from 'vitest';
import { buildUniversalContextSnapshot, type UniversalContextSnapshotInput } from '@/lib/cpu/context/contract';
import { buildOperationalReasoning } from '@/lib/intelligence/operationalReasoning';

function snapshot(
  surface: string,
  overrides: Partial<UniversalContextSnapshotInput['slices']> = {},
) {
  const capturedAt = '2026-12-09T00:00:00.000Z';
  const provenance = (source: string) => ({ source, capturedAt, completeness: 'complete' as const });
  return buildUniversalContextSnapshot({
    userId: null,
    surface,
    capturedAt,
    timeZone: 'Pacific/Auckland',
    slices: {
      tasks: {
        items: [{
          id: 'task-1', text: 'Prepare site pack', status: 'open',
          intendedTime: '09:00', placementState: 'timed', timeRole: 'act',
          surfaceDate: '2026-12-09', estimateMins: 90, remainingMins: 90,
          durationKnown: true, jobId: 'job-1',
        }],
        availability: 'available',
        provenance: provenance('tasks'),
      },
      jobs: {
        items: [{ id: 'job-1', name: 'Riverside', locationText: '12 River Road', scheduledDate: '2026-12-09' }],
        availability: 'available',
        provenance: provenance('jobs'),
      },
      meetings: {
        items: [{
          id: 'meeting-1', text: 'Client review',
          startAt: '2026-12-08T20:30:00.000Z', durationMins: 30,
          endAt: '2026-12-08T21:00:00.000Z', jobId: 'job-1',
        }],
        availability: 'available',
        provenance: provenance('meetings'),
      },
      calendar: { items: [], availability: 'available', provenance: provenance('calendar') },
      travel: { items: [], availability: 'available', provenance: provenance('travel') },
      ...overrides,
    },
  });
}

describe('shared operational reasoning', () => {
  it('produces the same reasoning for the same evidence on different surfaces', () => {
    const today = buildOperationalReasoning({
      snapshot: snapshot('today'),
      day: '2026-12-09',
      timeZone: 'Pacific/Auckland',
    });
    const readDay = buildOperationalReasoning({
      snapshot: snapshot('claude.read_day'),
      day: '2026-12-09',
      timeZone: 'Pacific/Auckland',
    });

    // Surface identity is not evidence. The reasoning must not change with it.
    expect(readDay.operationalAssessment).toEqual(today.operationalAssessment);
    expect(readDay.domains).toEqual(today.domains);
    expect(readDay.consensus).toEqual(today.consensus);
    expect(readDay.v3Day).toEqual(today.v3Day);
  });

  it('is deterministic for identical inputs', () => {
    const input = { snapshot: snapshot('today'), day: '2026-12-09', timeZone: 'Pacific/Auckland' };
    expect(buildOperationalReasoning(input)).toEqual(buildOperationalReasoning(input));
  });

  it('never calls a day clear when V3 had no clock or window', () => {
    const result = buildOperationalReasoning({
      snapshot: snapshot('today'),
      day: '2026-12-09',
      timeZone: 'Pacific/Auckland',
    });
    expect(result.v3Day.supplied).toBe(false);
    expect(result.v3Day.status).toBe('unavailable');
    expect(result.v3Day.reason).not.toBeNull();
    expect(result.consensus.status).toBe('incomplete');
    expect(result.consensus.status).not.toBe('clear');
  });

  it('adds V3 day reasoning from the canonical snapshot, not a second parser', () => {
    const result = buildOperationalReasoning({
      snapshot: snapshot('today'),
      day: '2026-12-09',
      timeZone: 'Pacific/Auckland',
      now: new Date('2026-12-09T08:00:00.000Z'),
      remainingWindowMins: 480,
      workEndMins: 16 * 60,
    });
    expect(result.v3Day.supplied).toBe(true);
    expect(['comfortable', 'tight', 'overloaded', 'clear']).toContain(result.v3Day.status);
    expect(result.v3Day.freshness).toBe('unknown');
    expect(result.consensus.reasons.join(' ')).toMatch(/V3 day status/);
  });

  it('keeps explicit overlap separate from unverifiable movement', () => {
    const result = buildOperationalReasoning({
      snapshot: snapshot('today'),
      day: '2026-12-09',
      timeZone: 'Pacific/Auckland',
    });
    expect(result.consensus.conflictCount).toBeGreaterThan(0);
    expect(result.consensus.unverifiableCount).toBeGreaterThan(0);
    expect(result.domains.tasks.conflictingIds).toContain('task-1');
  });

  it('reports partial coverage as incomplete, never as clear', () => {
    const result = buildOperationalReasoning({
      snapshot: snapshot('claude.read_day', {
        jobs: {
          items: [],
          knownCount: null,
          availability: 'partial',
          provenance: { source: 'restricted', capturedAt: '2026-12-09T00:00:00.000Z', completeness: 'partial' },
        },
      }),
      day: '2026-12-09',
      timeZone: 'Pacific/Auckland',
      now: new Date('2026-12-09T08:00:00.000Z'),
      remainingWindowMins: 480,
      workEndMins: 16 * 60,
    });
    expect(result.domains.jobs.coverage).toBe('partial');
    expect(result.consensus.status).toBe('incomplete');
    expect(result.domains.jobs.mayMutate).toBe(false);
    expect(result.authority).toBe('read_only');
  });
});
