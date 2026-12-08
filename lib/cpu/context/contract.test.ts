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

    expect(snapshot.budget).toMatchObject({
      maxItems: 3,
      includedItems: 3,
      truncated: true,
      maxTravelStops: 80,
      includedTravelStops: 0,
      truncatedTravelStops: false,
    });
    expect(snapshot.slices.tasks.items).toHaveLength(2);
    expect(snapshot.slices.meetings.items).toHaveLength(1);
    expect(snapshot.slices.meetings.omittedCount).toBe(1);
    expect(snapshot.slices.meetings.availability).toBe('partial');
    expect(snapshot.slices.calendar.availability).toBe('available');
  });

  it('reserves context budget across domains so a large task ledger cannot starve the rest', () => {
    const snapshot = buildUniversalContextSnapshot({
      userId: 'user-1',
      maxItems: 10,
      slices: {
        tasks: { items: Array.from({ length: 20 }, (_, index) => ({ id: `t${index}`, text: 'Task', status: 'open' as const })), provenance },
        meetings: { items: Array.from({ length: 5 }, (_, index) => ({ id: `m${index}`, text: 'Meeting' })), provenance },
        calendar: { items: Array.from({ length: 5 }, (_, index) => ({ id: `c${index}`, title: 'Calendar', startAt: '2026-12-09T00:00:00.000Z' })), provenance },
        travel: { items: Array.from({ length: 5 }, (_, index) => ({ tripId: `trip${index}`, tripName: 'Trip' })), provenance },
        jobs: { items: Array.from({ length: 5 }, (_, index) => ({ id: `j${index}`, name: 'Job' })), provenance },
      },
    });

    expect(snapshot.budget).toMatchObject({ maxItems: 10, includedItems: 10, truncated: true });
    expect(snapshot.slices.tasks.items).toHaveLength(4);
    expect(snapshot.slices.meetings.items).toHaveLength(2);
    expect(snapshot.slices.calendar.items).toHaveLength(1);
    expect(snapshot.slices.travel.items).toHaveLength(1);
    expect(snapshot.slices.jobs.items).toHaveLength(2);
    expect(Object.values(snapshot.slices).every((slice) => slice.availability === 'partial')).toBe(true);
  });

  it('reclaims unused domain reservations instead of wasting the context budget', () => {
    const snapshot = buildUniversalContextSnapshot({
      userId: 'user-1',
      maxItems: 10,
      slices: {
        tasks: { items: [], knownCount: 0, availability: 'available', provenance },
        jobs: {
          items: Array.from({ length: 20 }, (_, index) => ({ id: `j${index}`, name: 'Job' })),
          knownCount: 20,
          availability: 'available',
          provenance,
        },
      },
    });

    expect(snapshot.budget.includedItems).toBe(10);
    expect(snapshot.slices.jobs.items).toHaveLength(10);
    expect(snapshot.slices.jobs.omittedCount).toBe(10);
    expect(snapshot.slices.jobs.availability).toBe('partial');
  });

  it('bounds nested itinerary stops independently and marks Travel partial', () => {
    const capturedAt = provenance.capturedAt;
    const snapshot = buildUniversalContextSnapshot({
      userId: 'user-1',
      maxItems: 20,
      maxTravelStops: 3,
      slices: {
        travel: {
          items: [{
            tripId: 'trip-1',
            tripName: 'Long itinerary',
            stops: Array.from({ length: 5 }, (_, index) => ({
              id: `stop-${index}`,
              label: `Stop ${index}`,
            })),
          }],
          knownCount: 1,
          availability: 'available',
          provenance: { source: 'test.travel', capturedAt, completeness: 'complete' },
        },
      },
    });

    expect(snapshot.slices.travel.items[0].stops).toHaveLength(3);
    expect(snapshot.slices.travel.items[0].omittedStops).toBe(2);
    expect(snapshot.slices.travel.availability).toBe('partial');
    expect(snapshot.slices.travel.provenance.completeness).toBe('bounded');
    expect(snapshot.budget).toMatchObject({
      maxTravelStops: 3,
      includedTravelStops: 3,
      truncatedTravelStops: true,
      truncated: true,
    });
  });

  it('reports omitted evidence and sanitizes invalid budget inputs', () => {
    const evidence = Array.from({ length: 105 }, (_, index) => ({
      id: `e${index}`,
      kind: 'observation' as const,
      source: 'test.source',
      observedAt: provenance.capturedAt,
      confidence: 'medium' as const,
      scope: 'workspace' as const,
      summary: 'Evidence',
      refs: [],
    }));
    const snapshot = buildUniversalContextSnapshot({
      userId: 'user-1',
      maxItems: Number.NaN,
      maxTravelStops: Number.NaN,
      evidence,
      slices: {},
    });

    expect(snapshot.budget.maxItems).toBe(240);
    expect(snapshot.budget.maxTravelStops).toBe(80);
    expect(snapshot.evidence).toHaveLength(100);
    expect(snapshot.budget).toMatchObject({
      maxEvidence: 100,
      includedEvidence: 100,
      omittedEvidence: 5,
      evidenceTruncated: true,
      truncated: true,
    });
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
    expect(snapshot.budget).toMatchObject({ maxEvidence: 100, includedEvidence: 1, omittedEvidence: 0, evidenceTruncated: false });
    expect(snapshot.slices.tasks.availability).toBe('unavailable');
  });
});
