import { describe, expect, it } from 'vitest';
import { normalizeSupabaseUrl } from './supabaseUrl';

describe('normalizeSupabaseUrl', () => {
  it('keeps a plain project URL unchanged', () => {
    expect(normalizeSupabaseUrl('https://ref.supabase.co')).toBe('https://ref.supabase.co');
  });

  it('strips a REST endpoint path and trailing slash', () => {
    expect(normalizeSupabaseUrl('https://ref.supabase.co/rest/v1/')).toBe(
      'https://ref.supabase.co'
    );
  });

  it('strips a REST endpoint path without a trailing slash', () => {
    expect(normalizeSupabaseUrl('https://ref.supabase.co/rest/v1')).toBe(
      'https://ref.supabase.co'
    );
  });

  it('trims spaces and trailing slashes', () => {
    expect(normalizeSupabaseUrl('  https://ref.supabase.co//  ')).toBe(
      'https://ref.supabase.co'
    );
  });
});
