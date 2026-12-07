import { describe, expect, it } from 'vitest';
import {
  getAppRedirectUrl,
  getPasswordRecoveryRedirectUrl,
} from '@/lib/auth/redirectUrls';

describe('Dokkit auth return URLs', () => {
  it('returns OAuth and magic-link sign-ins to the app base path', () => {
    expect(getAppRedirectUrl('https://dokkit.space')).toBe('https://dokkit.space/app');
  });

  it('returns password recovery to the app recovery screen', () => {
    expect(getPasswordRecoveryRedirectUrl('https://dokkit.space')).toBe(
      'https://dokkit.space/app/reset-password'
    );
  });

  it('supports local and preview origins without losing the app base path', () => {
    expect(getAppRedirectUrl('http://localhost:3000')).toBe('http://localhost:3000/app');
    expect(getAppRedirectUrl('https://preview.example.vercel.app')).toBe(
      'https://preview.example.vercel.app/app'
    );
  });
});
