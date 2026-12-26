import { afterEach, describe, expect, it } from 'vitest';
import {
  APP_ACCOUNT_TEAMS_PATH,
  LIVE_APP_ORIGIN,
  getAppRedirectUrl,
  getAuthOrigin,
  getPasswordRecoveryRedirectUrl,
} from '@/lib/auth/redirectUrls';

const previous = {
  app: process.env.NEXT_PUBLIC_APP_URL,
  site: process.env.NEXT_PUBLIC_SITE_URL,
};

afterEach(() => {
  if (previous.app === undefined) delete process.env.NEXT_PUBLIC_APP_URL;
  else process.env.NEXT_PUBLIC_APP_URL = previous.app;
  if (previous.site === undefined) delete process.env.NEXT_PUBLIC_SITE_URL;
  else process.env.NEXT_PUBLIC_SITE_URL = previous.site;
});

describe('Dokkit auth return URLs', () => {
  it('returns OAuth and magic-link sign-ins to the app base path', () => {
    expect(getAppRedirectUrl('https://dokkit.space')).toBe('https://dokkit.space/app');
  });

  it('returns password recovery to the app recovery screen', () => {
    expect(getPasswordRecoveryRedirectUrl('https://dokkit.space')).toBe(
      'https://dokkit.space/app/reset-password'
    );
  });

  it('returns a sign-in to a requested app path, such as the Teams section', () => {
    expect(getAppRedirectUrl('https://dokkit.space', APP_ACCOUNT_TEAMS_PATH)).toBe(
      'https://dokkit.space/app/account?section=teams'
    );
  });

  it('supports local and preview origins without losing the app base path', () => {
    expect(getAppRedirectUrl('http://localhost:3000')).toBe('http://localhost:3000/app');
    expect(getAppRedirectUrl('https://preview.example.vercel.app')).toBe(
      'https://preview.example.vercel.app/app'
    );
  });

  it('maps the apex domain to the live www origin used by Android App Links', () => {
    delete process.env.NEXT_PUBLIC_APP_URL;
    delete process.env.NEXT_PUBLIC_SITE_URL;

    expect(getAuthOrigin('https://dokkit.space')).toBe(LIVE_APP_ORIGIN);
    expect(getAppRedirectUrl(getAuthOrigin('https://dokkit.space'))).toBe(
      'https://www.dokkit.space/app'
    );
    expect(getPasswordRecoveryRedirectUrl(getAuthOrigin('https://dokkit.space'))).toBe(
      'https://www.dokkit.space/app/reset-password'
    );
  });

  it('prefers the configured public app URL, even when it includes /app', () => {
    process.env.NEXT_PUBLIC_APP_URL = 'https://dokkit.space/app/';
    delete process.env.NEXT_PUBLIC_SITE_URL;

    expect(getAuthOrigin('https://preview.example.vercel.app')).toBe(LIVE_APP_ORIGIN);

    process.env.NEXT_PUBLIC_APP_URL = 'https://preview.example.vercel.app';
    expect(getAuthOrigin('http://localhost:3000')).toBe(
      'https://preview.example.vercel.app'
    );
  });

  it('keeps localhost when no live app URL is configured', () => {
    delete process.env.NEXT_PUBLIC_APP_URL;
    delete process.env.NEXT_PUBLIC_SITE_URL;

    expect(getAuthOrigin('http://localhost:3000')).toBe('http://localhost:3000');
    expect(getAuthOrigin('https://preview.example.vercel.app')).toBe(
      'https://preview.example.vercel.app'
    );
    expect(getAuthOrigin('not a url')).toBe(LIVE_APP_ORIGIN);
  });
});
