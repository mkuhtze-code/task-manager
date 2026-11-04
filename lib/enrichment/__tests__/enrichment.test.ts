import { describe, expect, it } from 'vitest';
import { parseEnrichedMeaning } from '../schema';
import { shouldBoost } from '../shouldBoost';
import { applyEnrichedItemSummaries, mergeEnrichmentProposal } from '../mergeProposal';

describe('capture enrichment contracts', () => {
  it('accepts a valid bounded proposal', () => {
    expect(parseEnrichedMeaning({ title: 'Call Sam', confidence: 0.8, locationText: null, listAction: 'none' }))
      .toMatchObject({ title: 'Call Sam', confidence: 0.8, listAction: 'none' });
  });

  it('rejects invalid and partial proposals', () => {
    expect(parseEnrichedMeaning({ title: 'Call Sam' })).toBeNull();
    expect(parseEnrichedMeaning({ title: 'Call Sam', confidence: 1.2 })).toBeNull();
    expect(parseEnrichedMeaning({ title: 'Call Sam', confidence: 0.8, items: ['ok', 4] })).toBeNull();
  });

  it('only fires for one of the ambiguity gates', () => {
    expect(shouldBoost({ raw: 'Call Sam' }, {
      activeListExists: false, listActionAmbiguous: false, deterministicLocationOrJobWeak: false,
    })).toBe(false);
    expect(shouldBoost({ raw: 'Call Sam and email Lee' }, {
      activeListExists: false, listActionAmbiguous: false, deterministicLocationOrJobWeak: false,
    })).toBe(true);
  });

  it('keeps deterministic strong fields authoritative', () => {
    const merged = mergeEnrichmentProposal({
      title: 'Call Sam', locationText: 'Main Road', possibleJobId: 'job-a',
      titleIsStrong: true, locationIsStrong: true, jobIsStrong: true, listActionIsStrong: true,
    }, {
      title: 'Call Alex', locationText: 'Other Road', possibleJobId: 'job-b', confidence: 0.95,
    });
    expect(merged).toMatchObject({ title: 'Call Sam', locationText: 'Main Road', possibleJobId: 'job-a' });
  });
});
