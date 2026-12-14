import { describe, expect, it } from 'vitest';
import {
  cleanContactEmail,
  cleanContactName,
  cleanContactPhone,
  contactKey,
  mailtoHref,
  telHref,
} from './contact';

describe('client contact rules', () => {
  it('keeps one name, single-spaced and trimmed', () => {
    expect(cleanContactName('  Ann   Price ')).toBe('Ann Price');
    expect(cleanContactName('   ')).toBeNull();
    expect(cleanContactName(null)).toBeNull();
    expect(cleanContactName('x'.repeat(200))).toHaveLength(120);
  });

  it('treats the same name in another case as one client', () => {
    expect(contactKey('Ann Price')).toBe(contactKey(' ann  PRICE '));
  });

  it('accepts a real phone number and refuses letters', () => {
    expect(cleanContactPhone('07700 900123')).toBe('07700 900123');
    expect(cleanContactPhone('+44 (0)7700 900123')).toBe('+44 (0)7700 900123');
    expect(cleanContactPhone('call me')).toBeNull();
    expect(cleanContactPhone('12')).toBeNull();
    expect(cleanContactPhone('')).toBeNull();
  });

  it('accepts one address shape and refuses the rest', () => {
    expect(cleanContactEmail(' ann@example.com ')).toBe('ann@example.com');
    expect(cleanContactEmail('ann@example')).toBeNull();
    expect(cleanContactEmail('ann example.com')).toBeNull();
    expect(cleanContactEmail('')).toBeNull();
  });

  it('builds links that keep the dialler and the mail app honest', () => {
    expect(telHref('+44 (0)7700 900123')).toBe('tel:+4407700900123');
    expect(telHref('07700 900123')).toBe('tel:07700900123');
    expect(mailtoHref(' ann@example.com ')).toBe('mailto:ann@example.com');
  });
});
