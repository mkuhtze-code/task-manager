import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { extractNextAssetUrls } from '../serviceWorker';

describe('offline shell', () => {
  it('finds unique Next asset URLs in the cached document', () => {
    const html =
      '<link href="/app/_next/static/css/a.css" rel="stylesheet">' +
      '<script src="/app/_next/static/chunks/b.js"></script>' +
      '<script src="/app/_next/static/chunks/b.js"></script>';
    expect(extractNextAssetUrls(html)).toEqual([
      '/app/_next/static/css/a.css',
      '/app/_next/static/chunks/b.js',
    ]);
  });

  it('registers the service worker when the app starts', () => {
    const bootstrap = readFileSync(join(process.cwd(), 'components/OfflineSyncBootstrap.tsx'), 'utf8');
    expect(bootstrap).toContain('scheduleOfflineShellRegistration');
    const sw = readFileSync(join(process.cwd(), 'public/sw.js'), 'utf8');
    expect(sw).toContain('extractAssetUrls');
  });
});
