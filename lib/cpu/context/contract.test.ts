import { describe, expect, it } from 'vitest';
import {
  buildUniversalContextSnapshot,
  snapshotFromInteractionContext,
} from './contract';

const provenance = {
  source: 'test.fixture',
  capturedAt: '2026-12-09T00:00:00.000Z',
  completeness: 'complete' as const,
};

describe('Universal context contract', () => {
  it('enforces one aggregate item budget and reports omitted records', () => {
    const snapshot = buildUniversalContextSnapshot({
      userId: 'user-1',
      capturedAt: provenance.capturedAt,
      maxItems: 3,
      slices: {
        tasks: {
          items: [
            { id: 't1', text: 'One', status: 'open' },
            { id: 't2', text: 'Two', status: 'open' },
          ],
          provenance,
        },
        meetings: {
          items: [
            { id: 'm1', text: 'Meeting one' },
            { id: 'm2', text: 'Meeting two' },
          ],
          provenance,
        },
        calendar: { items: [], provenance },
      },
    });

    expect(snapshot.budget).toEqual({
      maxItems: 3,
      includedItems: 3,
      truncated: true,
    });
    expect(snapshot.slices.tasks.items).toHaveLength(2);
    expect(snapshot.slices.meetings.items).toHaveLength(1);
    expect(snapshot.slices.meetings.omittedCount).toBe(1);
    expect(snapshot.slices.meetings.availability).toBe('partial');
    expect(snapshot.slices.calendar.availability).toBe('available');
  });

  it('marks source-side truncation as partial even when the local budget did not truncate it', () => {
    const snapshot = buildUniversalContextSnapshot({
      userId: 'user-1',
      maxItems: 20,
      slices: {
        tasks: {
          items: [{ id: 't1', text: 'Visible task', status: 'open' }],
          knownCount: 12,
          availability: 'available',
          provenance,
        },
      },
    });

    expect(snapshot.slices.tasks.items).toHaveLength(1);
    expect(snapshot.slices.tasks.knownCount).toBe(12);
    expect(snapshot.slices.tasks.omittedCount).toBe(11);
    expect(snapshot.slices.tasks.availability).toBe('partial');
    expect(snapshot.slices.tasks.provenance.completeness).toBe('bounded');
  });

  it('marks domains that a surface did not provide as unavailable, not empty facts', () => {
    const snapshot = snapshotFromInteractionContext({
      userId: 'user-1',
      surface: 'capture',
      openTaskCount: 7,
      jobs: [],
      meetings: [],
    });

    expect(snapshot.slices.tasks.availability).toBe('partial');
    expect(snapshot.slices.tasks.knownCount).toBe(7);
    expect(snapshot.slices.calendar.availability).toBe('unavailable');
    expect(snapshot.slices.travel.availability).toBe('unavailable');
    expect(snapshot.slices.jobs.availability).toBe('available');
    expect(snapshot.slices.jobs.knownCount).toBe(0);
    expect(snapshot.slices.calendar.provenance.note).toContain('not a complete workspace read');
  });

  it('preserves evidence provenance without promoting it into authority', () => {
    const evidence = {
      id: 'e1',
      kind: 'correction' as const,
      source: 'capture.interpreter',
      sourceId: 'request-1',
      observedAt: provenance.capturedAt,
      confidence: 'high' as const,
      scope: 'request' as const,
      subjectId: 'request-1',
      summary: 'User corrected the date',
      refs: ['semantic-act-1'],
    };
    const snapshot = buildUniversalContextSnapshot({
      userId: 'user-1',
      evidence: [evidence],
      slices: {},
    });

    expect(snapshot.evidence).toEqual([evidence]);
    expect(snapshot.slices.tasks.availability).toBe('unavailable');
  });
});
