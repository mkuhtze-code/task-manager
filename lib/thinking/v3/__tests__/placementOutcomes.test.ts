import { describe, expect, it } from 'vitest';
import {
  isCleanDurationOutcome,
  normalizePlacementOutcome,
  placementOutcomeRowsFromLog,
  summarizePlacementOutcomes,
} from '../placementOutcomes';

describe('placement outcome read model', () => {
  it('counts every outcome and reserves clean duration for measured done', () => {
    const summary = summarizePlacementOutcomes([
      { outcomeKind: 'done', actualMins: 30, clusterLabel: 'Invoices' },
      { outcomeKind: 'done', actualMins: 0, clusterLabel: 'Invoices' },
      { outcomeKind: 'partial', actualMins: 20, clusterLabel: 'Invoices' },
      { outcomeKind: 'carry', actualMins: null, clusterLabel: 'Site work' },
      { outcomeKind: 'skip', actualMins: null, clusterLabel: 'Site work' },
      { outcomeKind: null, actualMins: null, clusterLabel: 'Site work' },
    ]);

    expect(summary).toMatchObject({
      total: 6,
      done: 2,
      partial: 1,
      carry: 1,
      skip: 1,
      unknown: 1,
      cleanDurationCount: 1,
      carryOrSkipRate: 2 / 6,
    });
    expect(summary.byCluster.Invoices).toMatchObject({
      total: 3,
      cleanDurationCount: 1,
      carryOrSkipRate: 0,
    });
    expect(summary.byCluster['Site work'].carryOrSkipRate).toBe(2 / 3);
  });

  it('never treats partial, carry, skip or zero-minute done as clean duration', () => {
    expect(isCleanDurationOutcome({ outcomeKind: 'done', actualMins: 30 })).toBe(true);
    expect(isCleanDurationOutcome({ outcomeKind: 'done', actualMins: 0 })).toBe(false);
    expect(isCleanDurationOutcome({ outcomeKind: 'partial', actualMins: 20 })).toBe(false);
    expect(isCleanDurationOutcome({ outcomeKind: 'carry', actualMins: 20 })).toBe(false);
    expect(isCleanDurationOutcome({ outcomeKind: 'skip', actualMins: 20 })).toBe(false);
  });

  it('normalizes legacy outcome spellings', () => {
    expect(normalizePlacementOutcome('carried')).toBe('carry');
    expect(normalizePlacementOutcome('skipped')).toBe('skip');
    expect(normalizePlacementOutcome('interrupted')).toBe('unknown');
    expect(normalizePlacementOutcome(null)).toBe('unknown');
  });

  it('returns a null rate for an empty history', () => {
    expect(summarizePlacementOutcomes([])).toMatchObject({
      total: 0,
      cleanDurationCount: 0,
      carryOrSkipRate: null,
    });
  });

  it('does not guess an outcome that was never written', () => {
    const rows = placementOutcomeRowsFromLog([
      { task_text: 'Call Sam', cluster_label: 'Calls', actual_mins: null },
    ]);
    expect(rows[0].outcomeKind).toBeNull();
    expect(summarizePlacementOutcomes(rows).unknown).toBe(1);
  });
});
