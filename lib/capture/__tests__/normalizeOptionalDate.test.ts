import { describe, expect, it } from 'vitest';
import { normalizeOptionalDate } from '../normalizeOptionalDate';

describe('normalizeOptionalDate', () => {
  it.each([undefined, null, '', '   ', '\t'])('normalizes missing/blank value %j to null', (value) => {
    expect(normalizeOptionalDate(value)).toBeNull();
  });

  it('trims a real ISO date without changing its value', () => {
    expect(normalizeOptionalDate(' 2026-10-25 ')).toBe('2026-10-25');
  });
});
