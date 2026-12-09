import { describe, expect, it } from 'vitest';
import { verifyActProposals } from '@/lib/enrichment/actProposals';

const raw = 'Remind me to call Dana tomorrow. Maybe email Sarah about the quote.';

describe('verifyActProposals', () => {
  it('accepts a verbatim action span and marks it advisory', () => {
    const result = verifyActProposals(raw, [
      { span: 'call Dana tomorrow', kind: 'action', confidence: 0.9 },
    ]);
    expect(result.accepted).toEqual([
      { span: 'call Dana tomorrow', kind: 'action', confidence: 0.9, advisory: true },
    ]);
    expect(result.rejected).toEqual([]);
  });

  it('rejects a paraphrase that is not in the raw text', () => {
    const result = verifyActProposals(raw, [
      { span: 'Call Dana tomorrow', kind: 'action', confidence: 0.95 },
    ]);
    expect(result.accepted).toEqual([]);
    expect(result.rejected[0].reason).toBe('not_verbatim');
  });

  it('rejects a speculative span even with high confidence', () => {
    const result = verifyActProposals(raw, [
      { span: 'Maybe email Sarah about the quote', kind: 'action', confidence: 0.99 },
    ]);
    expect(result.accepted).toEqual([]);
    expect(result.rejected[0].reason).toBe('unsafe_span');
  });

  it('rejects a span that overlaps a blocked deterministic act', () => {
    const result = verifyActProposals(
      'Can you call Ben?',
      [{ span: 'Can you call Ben', kind: 'question', confidence: 0.9 }],
      [{ rawSpan: 'Can you call Ben', kind: 'question', blocksTaskCreation: true }],
    );
    expect(result.accepted).toEqual([]);
    expect(result.rejected[0].reason).toBe('blocked_overlap');
  });

  it('rejects a span already covered by a deterministic act', () => {
    const result = verifyActProposals(
      'Call Dana tomorrow.',
      [{ span: 'Call Dana tomorrow', kind: 'action', confidence: 0.9 }],
      [{ rawSpan: 'Call Dana tomorrow', kind: 'action', blocksTaskCreation: false }],
    );
    expect(result.accepted).toEqual([]);
    expect(result.rejected[0].reason).toBe('duplicate');
  });

  it('keeps only the first of two overlapping proposals', () => {
    const result = verifyActProposals(raw, [
      { span: 'call Dana tomorrow', kind: 'action', confidence: 0.9 },
      { span: 'Dana tomorrow', kind: 'action', confidence: 0.9 },
    ]);
    expect(result.accepted).toHaveLength(1);
    expect(result.rejected[0].reason).toBe('duplicate');
  });

  it('caps accepted acts and rejects low confidence and bad shapes', () => {
    const long = Array.from({ length: 12 }, (_, index) => `call Dana ${index}`).join('. ');
    const proposals = [
      ...Array.from({ length: 9 }, (_, index) => ({
        span: `call Dana ${index}`,
        kind: 'action',
        confidence: 0.9,
      })),
      { span: 'call Dana 0', kind: 'action', confidence: 0.5 },
      { span: 42, kind: 'action', confidence: 0.9 },
      null,
    ];
    const result = verifyActProposals(long, proposals);
    expect(result.accepted).toHaveLength(8);
    expect(result.rejected.map((item) => item.reason)).toContain('over_limit');
    expect(result.rejected.map((item) => item.reason)).toContain('low_confidence');
    expect(result.rejected.map((item) => item.reason)).toContain('invalid_shape');
  });
});
