import { afterEach, describe, expect, it } from 'vitest';
import { APP_BASE_PATH, appBaseUrl } from './appUrl';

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

describe('appBaseUrl', () => {
  it('adds the app base path to the origin', () => {
    process.env.NEXT_PUBLIC_APP_URL = 'https://dokkit.space/';
    delete process.env.NEXT_PUBLIC_SITE_URL;

    expect(APP_BASE_PATH).toBe('/app');
    expect(appBaseUrl()).toBe('https://dokkit.space/app');
  });

  it('does not double the base path when the env value already has it', () => {
    process.env.NEXT_PUBLIC_APP_URL = 'https://dokkit.space/app';
    delete process.env.NEXT_PUBLIC_SITE_URL;

    expect(appBaseUrl()).toBe('https://dokkit.space/app');
  });

  it('falls back to the site URL and then localhost', () => {
    delete process.env.NEXT_PUBLIC_APP_URL;
    process.env.NEXT_PUBLIC_SITE_URL = 'https://preview.dokkit.test';
    expect(appBaseUrl()).toBe('https://preview.dokkit.test/app');

    delete process.env.NEXT_PUBLIC_SITE_URL;
    expect(appBaseUrl()).toBe('http://localhost:3000/app');
  });
});
