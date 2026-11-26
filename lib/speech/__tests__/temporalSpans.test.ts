import { describe, expect, it } from 'vitest';
import { resolveTemporalOverlaps, temporalForClause } from '../semantic/temporalSpans';
import type { TemporalReference } from '../types';

const tomorrow = (): TemporalReference => ({
  raw: 'tomorrow',
  kind: 'tomorrow',
  resolvedDate: '2026-11-27',
  resolvedTime: null,
  isCorrection: false,
  confidence: 'high',
});

describe('span-aware temporal resolution', () => {
  it('allocates repeated identical date phrases to separate source occurrences', () => {
    const resolved = resolveTemporalOverlaps(
      'Call Ben tomorrow at 9am. Email Sarah tomorrow at 11am.',
      [tomorrow(), tomorrow()],
    );
    expect(resolved).toHaveLength(2);
    expect(temporalForClause('Call Ben tomorrow at 9am', resolved)?.resolvedDate).toBe('2026-11-27');
    expect(temporalForClause('Email Sarah tomorrow at 11am', resolved)?.resolvedDate).toBe('2026-11-27');
  });

  it('deduplicates repeated detector hits that point to the same single source span', () => {
    const resolved = resolveTemporalOverlaps('Call Ben tomorrow.', [tomorrow(), tomorrow()]);
    expect(resolved).toHaveLength(1);
  });
});
