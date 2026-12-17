import { describe, expect, it } from 'vitest';
import {
  DETAIL_LIMITS,
  directionsHref,
  normalizeCommitmentDetails,
  readCommitmentDetails,
  safeHttpUrl,
  telHref,
} from '@/lib/meetings/commitmentDetails';

describe('commitment details validation', () => {
  it('keeps every allowed field as trimmed text and drops empty values', () => {
    const checked = normalizeCommitmentDetails({
      brief: '  Bring the drawings.  ',
      phone: ' +44 (0)7700 900123 ',
      joinUrl: ' https://meet.example.com/room ',
      arrivalWindow: ' 08:45–09:00 ',
      travelNote: 'Leave by 08:10.',
      accessNote: 'Side gate code 4412.',
      reference: ' BVC-48217 ',
      provider: 'Bath Van Centre',
      cost: '£240',
      bookingUrl: 'https://book.example.com/bvc-48217',
      providerBlank: '   ',
    } as Record<string, string>);

    expect(checked).toEqual({
      ok: false,
      error: 'Unsupported commitment detail field: providerBlank.',
    });

    const valid = normalizeCommitmentDetails({
      brief: '  Bring the drawings.  ',
      phone: ' +44 (0)7700 900123 ',
      joinUrl: ' https://meet.example.com/room ',
      arrivalWindow: ' 08:45–09:00 ',
      travelNote: 'Leave by 08:10.',
      accessNote: 'Side gate code 4412.',
      reference: ' BVC-48217 ',
      provider: 'Bath Van Centre',
      cost: '£240',
      bookingUrl: 'https://book.example.com/bvc-48217',
    } as Record<string, string>);
    expect(valid.ok).toBe(true);
    if (!valid.ok) return;
    expect(valid.value).toEqual({
      brief: 'Bring the drawings.',
      phone: '+44 (0)7700 900123',
      joinUrl: 'https://meet.example.com/room',
      arrivalWindow: '08:45–09:00',
      travelNote: 'Leave by 08:10.',
      accessNote: 'Side gate code 4412.',
      reference: 'BVC-48217',
      provider: 'Bath Van Centre',
      cost: '£240',
      bookingUrl: 'https://book.example.com/bvc-48217',
    });
  });

  it('drops empty strings and null fields', () => {
    expect(normalizeCommitmentDetails({ brief: '   ', cost: null, reference: '' })).toEqual({
      ok: true,
      value: {},
    });
  });

  it('rejects non-object values', () => {
    for (const bad of [null, true, 'text', 42, ['brief']]) {
      expect(normalizeCommitmentDetails(bad).ok).toBe(false);
    }
  });

  it('rejects unknown keys, non-string values and values over their limit', () => {
    expect(normalizeCommitmentDetails({ agenda: 'Not allowed' }).ok).toBe(false);
    expect(normalizeCommitmentDetails({ brief: 42 }).ok).toBe(false);
    expect(
      normalizeCommitmentDetails({ brief: 'x'.repeat(DETAIL_LIMITS.brief + 1) }).ok
    ).toBe(false);
    expect(
      normalizeCommitmentDetails({ cost: 'x'.repeat(DETAIL_LIMITS.cost + 1) }).ok
    ).toBe(false);
  });

  it('accepts only http and https links', () => {
    for (const bad of [
      'javascript:alert(1)',
      'data:text/html,hi',
      'ftp://example.com/file',
      'not-a-url',
      '//example.com/path',
      'tel:0123456789',
    ]) {
      expect(normalizeCommitmentDetails({ joinUrl: bad }).ok).toBe(false);
      expect(normalizeCommitmentDetails({ bookingUrl: bad }).ok).toBe(false);
    }
    expect(normalizeCommitmentDetails({ joinUrl: 'http://example.com/call' }).ok).toBe(true);
    expect(normalizeCommitmentDetails({ bookingUrl: 'HTTPS://example.com/book' }).ok).toBe(true);
  });

  it('rejects phone text with letters', () => {
    expect(normalizeCommitmentDetails({ phone: 'call me maybe' }).ok).toBe(false);
    expect(normalizeCommitmentDetails({ phone: '+44 7700 900123' }).ok).toBe(true);
  });
});

describe('commitment details tolerant reads and links', () => {
  it('reads known text fields only and limits their length', () => {
    const read = readCommitmentDetails({
      brief: '  Remember this.  ',
      cost: 'x'.repeat(DETAIL_LIMITS.cost + 20),
      joinUrl: 'javascript:alert(1)',
      bookingUrl: 'https://example.com/book',
      surprise: 'ignored',
      provider: 42,
    });
    expect(read.brief).toBe('Remember this.');
    expect(read.cost).toHaveLength(DETAIL_LIMITS.cost);
    expect(read.joinUrl).toBeUndefined();
    expect(read.bookingUrl).toBe('https://example.com/book');
    expect(read.provider).toBeUndefined();
    expect('surprise' in read).toBe(false);
  });

  it('returns an empty object for missing or malformed data', () => {
    expect(readCommitmentDetails(null)).toEqual({});
    expect(readCommitmentDetails('nope')).toEqual({});
    expect(readCommitmentDetails([])).toEqual({});
  });

  it('allows only http(s) links to be used', () => {
    expect(safeHttpUrl('https://example.com')).toBe('https://example.com/');
    expect(safeHttpUrl(' http://example.com/x ')).toBe('http://example.com/x');
    expect(safeHttpUrl('javascript:alert(1)')).toBeNull();
    expect(safeHttpUrl('data:text/plain,hi')).toBeNull();
    expect(safeHttpUrl('')).toBeNull();
    expect(safeHttpUrl(undefined)).toBeNull();
  });

  it('builds telephone links only when digits exist', () => {
    expect(telHref('+44 (0)7700 900123')).toBe('tel:+4407700900123');
    expect(telHref('01234 567 890')).toBe('tel:01234567890');
    expect(telHref('call me')).toBeNull();
    expect(telHref('')).toBeNull();
  });

  it('builds directions from coords first, then typed place', () => {
    expect(directionsHref('Bath', 51.3811, -2.359)).toBe(
      'https://www.google.com/maps/dir/?api=1&destination=51.3811%2C-2.359'
    );
    expect(directionsHref(' 12 Milsom Street, Bath ', null, null)).toBe(
      'https://www.google.com/maps/dir/?api=1&destination=12%20Milsom%20Street%2C%20Bath'
    );
    expect(directionsHref('   ', null, null)).toBeNull();
    expect(directionsHref(null, null, null)).toBeNull();
  });
});
