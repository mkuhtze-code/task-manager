import { describe, expect, it } from 'vitest';
import { parseCaptureProposalEnrichment } from '../captureProposalSchema';

describe('capture proposal advisory schema', () => {
  it('accepts bounded duration and grounded place suggestions', () => {
    expect(parseCaptureProposalEnrichment({
      estimateSuggestions: [{ proposalId: 'p1', estimateMins: 35, confidence: 0.9 }],
      placeSuggestions: [{ proposalId: 'p1', locationText: 'Mellons Bay', confidence: 0.92 }],
      jobSuggestions: [],
      taskUpdateSuggestions: [],
      titleRevisions: [],
    })).toMatchObject({
      estimateSuggestions: [{ proposalId: 'p1', estimateMins: 35, confidence: 0.9 }],
      placeSuggestions: [{ proposalId: 'p1', locationText: 'Mellons Bay', confidence: 0.92 }],
    });
  });

  it('rejects invalid durations and low-confidence hypotheses', () => {
    expect(parseCaptureProposalEnrichment({
      estimateSuggestions: [{ proposalId: 'p1', estimateMins: 1441, confidence: 0.9 }],
    })).toBeNull();
    expect(parseCaptureProposalEnrichment({
      placeSuggestions: [{ proposalId: 'p1', locationText: 'Mellons Bay', confidence: 0.69 }],
    })).toBeNull();
  });

  it('retains legacy additional-proposal output for hostile-input tests without granting it merge authority', () => {
    expect(parseCaptureProposalEnrichment({
      additionalProposals: [{ summary: 'Invented task', sourceText: 'Invented task' }],
    })).toMatchObject({ additionalProposals: [{ summary: 'Invented task' }] });
  });
});
