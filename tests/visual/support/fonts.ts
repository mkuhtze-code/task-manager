import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';

/**
 * Pinned webfonts.
 *
 * The app loads Inter, JetBrains Mono and Space Mono from Google Fonts via a
 * `<link>` in app/layout.tsx. Rendering text with a live CDN makes screenshots
 * machine-dependent: a blocked request falls back to different metrics and every
 * baseline shifts. So the exact woff2 files the app asks for are vendored in
 * `fixtures/fonts/` and served locally. Same bytes, same metrics, everywhere.
 *
 * `fixtures/fonts/fonts.css` is the real stylesheet Google returns for the exact
 * href in app/layout.tsx, with its urls rewritten to the fake host below.
 * To refresh: re-fetch that href and the files it references.
 */
const FONT_DIR = path.join(__dirname, '..', 'fixtures', 'fonts');
// Serve the pinned files from fonts.gstatic.com, which the production CSP
// allows in font-src. The vendored CSS still points at the fake host, so
// rewrite it at load time instead of loosening the app's CSP for tests.
export const FONT_ASSET_HOST = 'https://fonts.gstatic.com';
const FONT_CSS = fs
  .readFileSync(path.join(FONT_DIR, 'fonts.css'), 'utf8')
  .replaceAll('https://dokkit-visual-fonts.test', FONT_ASSET_HOST);

/** Serves the app's fonts from disk and refuses any real font CDN request. */
export async function pinFonts(page: Page) {
  await page.route('https://fonts.googleapis.com/**', (route) =>
    route.fulfill({ status: 200, contentType: 'text/css; charset=utf-8', body: FONT_CSS })
  );

  await page.route(`${FONT_ASSET_HOST}/**`, (route) => {
    const name = path.basename(new URL(route.request().url()).pathname);
    const file = path.join(FONT_DIR, name);
    if (!name || !fs.existsSync(file)) {
      return route.fulfill({ status: 404, body: '' });
    }
    return route.fulfill({
      status: 200,
      contentType: 'font/woff2',
      body: fs.readFileSync(file),
    });
  });

  // Belt and braces: if the href ever changes shape, fail loudly with a font 404
  // rather than silently rendering CI baselines in a fallback typeface.
  await page.route('https://dokkit-visual-fonts.test/**', (route) => route.abort());
}

/** True when every vendored font file referenced by the stylesheet exists on disk. */
export function missingFontAssets(): string[] {
  const referenced = [...FONT_CSS.matchAll(/url\((?:\w+:)?\/\/[^/]+\/([^)]+)\)/g)].map((m) => m[1]);
  return [...new Set(referenced)].filter((name) => !fs.existsSync(path.join(FONT_DIR, name)));
}
