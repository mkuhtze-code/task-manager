import { describe, expect, it, beforeAll } from 'vitest';
import {
  decryptToken,
  encryptToken,
  isTokenEncrypted,
  signOAuthUserId,
  verifyOAuthUserId,
} from '@/lib/calendar/tokens';

describe('calendar tokens - AES-256-GCM encryption', () => {
  beforeAll(() => {
    process.env.CALENDAR_TOKEN_ENCRYPTION_KEY = 'a'.repeat(64);
  });

  it('round-trips a token', () => {
    const plaintext = 'secret-access-token-1234567890';
    const ciphertext = encryptToken(plaintext);
    expect(isTokenEncrypted(ciphertext)).toBe(true);
    expect(ciphertext.startsWith('enc:')).toBe(true);
    expect(decryptToken(ciphertext)).toBe(plaintext);
  });

  it('produces a different ciphertext for the same plaintext (random IV)', () => {
    const a = encryptToken('same-token');
    const b = encryptToken('same-token');
    expect(a).not.toBe(b);
    expect(decryptToken(a)).toBe(decryptToken(b));
  });

  it('passes legacy plaintext values through untouched', () => {
    expect(isTokenEncrypted('legacy-plaintext')).toBe(false);
    expect(decryptToken('legacy-plaintext')).toBe('legacy-plaintext');
  });

  it('rejects a tampered ciphertext', () => {
    const ciphertext = encryptToken('tamper-me');
    const tampered = ciphertext.slice(0, -2) + (ciphertext.endsWith('A') ? 'B' : 'A');
    expect(() => decryptToken(tampered)).toThrow();
  });

  it('signs an OAuth user id cookie and verifies the exact user', () => {
    const userId = '6f1c2b3a-4d5e-4f60-8a9b-0c1d2e3f4a5b';
    const signed = signOAuthUserId(userId);
    expect(signed.startsWith(userId + '.')).toBe(true);
    expect(verifyOAuthUserId(signed)).toBe(userId);
    expect(verifyOAuthUserId(null)).toBeNull();
    expect(verifyOAuthUserId('')).toBeNull();
    expect(verifyOAuthUserId(userId)).toBeNull();
  });

  it('rejects a swapped user id, tampered signature or malformed value', () => {
    const signed = signOAuthUserId('user-a');
    expect(verifyOAuthUserId(signed.replace('user-a', 'user-b'))).toBeNull();
    // Flip the first signature character. The last base64url character can
    // carry only padding bits, so changing it may decode to the same bytes and
    // make this assertion flaky.
    const [userId, issuedAt, signature] = signed.split('.');
    const tampered = (signature[0] === 'A' ? 'B' : 'A') + signature.slice(1);
    expect(verifyOAuthUserId([userId, issuedAt, tampered].join('.'))).toBeNull();
    expect(verifyOAuthUserId('user-a.not-a-number.signature')).toBeNull();
  });

  it('rejects an expired signed OAuth user id cookie', () => {
    const issuedAt = 1_000_000;
    const signed = signOAuthUserId('user-a', issuedAt);
    expect(verifyOAuthUserId(signed, issuedAt + 600_000)).toBe('user-a');
    expect(verifyOAuthUserId(signed, issuedAt + 600_001)).toBeNull();
    expect(verifyOAuthUserId(signed, issuedAt - 1)).toBeNull();
  });

  it('rejects missing/invalid keys with a clear error', () => {
    delete process.env.CALENDAR_TOKEN_ENCRYPTION_KEY;
    expect(() => encryptToken('x')).toThrow(/CALENDAR_TOKEN_ENCRYPTION_KEY/);
    process.env.CALENDAR_TOKEN_ENCRYPTION_KEY = 'tooshort';
    expect(() => encryptToken('x')).toThrow(/32 bytes/);
  });
});