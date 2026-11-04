import { describe, expect, it } from 'vitest';
import { parseEnrichedMeaning } from '../schema';
import { shouldBoost } from '../shouldBoost';
import { areEnrichedItemsGrounded, applyEnrichedItemSummaries, mergeEnrichmentProposal } from '../mergeProposal';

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

  it('applies grounded provider items to deterministic review rows without changing metadata', () => {
    const proposals = [
      { summary: 'Check the latest figures with Sarah', blocked: false, reason: 'positive_action', temporalRaw: 'before Friday' },
      { summary: 'Update the proposal to reflect the revised budget', blocked: false, reason: 'positive_action', temporalRaw: undefined },
      { summary: 'Send the updated version to James for approval', blocked: false, reason: 'positive_action', temporalRaw: undefined },
    ];
    const result = applyEnrichedItemSummaries(proposals, [
      'Check latest figures with Sarah',
      'Update proposal using revised budget',
      'Send updated version to James for approval',
    ], 'Before Friday, check the latest figures with Sarah, update the proposal to reflect the revised budget, and send the updated version to James for approval.');
    expect(result.map((item) => item.summary)).toEqual([
      'Check latest figures with Sarah',
      'Update proposal using revised budget',
      'Send updated version to James for approval',
    ]);
    expect(result[0].temporalRaw).toBe('before Friday');
  });

  it('rejects provider items that are not grounded in the source or do not match action count', () => {
    const proposals = [
      { summary: 'Call Sarah', blocked: false, reason: 'positive_action' },
      { summary: 'Email James', blocked: false, reason: 'positive_action' },
    ];
    expect(applyEnrichedItemSummaries(proposals, ['Call Sarah', 'Buy a new car'], 'Call Sarah and email James')).toBe(proposals);
    expect(applyEnrichedItemSummaries(proposals, ['Call Sarah'], 'Call Sarah and email James')).toBe(proposals);
  });

  it('grounds proposed item sets against the original capture', () => {
    const source = 'Before Friday, check the latest figures with Sarah, update the proposal to reflect the revised budget, send it to James for approval, and book the meeting room.';
    expect(areEnrichedItemsGrounded([
      'Check latest figures with Sarah',
      'Update proposal using revised budget',
      'Send proposal to James for approval',
      'Book the meeting room',
    ], source)).toBe(true);
    expect(areEnrichedItemsGrounded([
      'Check latest figures with Sarah',
      'Book a holiday in Fiji',
    ], source)).toBe(false);
  });
});
