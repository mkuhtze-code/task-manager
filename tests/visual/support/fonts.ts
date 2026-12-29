import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';

/**
 * Pinned webfonts.
 *
 * The app self-hosts one Inter Latin file from public/fonts, so its text
 * metrics are fixed in production. Production mono is the platform font, which
 * differs between machines, so the suite still pins that role to the vendored
 * JetBrains Mono bytes via an injected suite-only stylesheet.
 *
 * `fixtures/fonts/fonts.css` is kept as the source of the pinned files, with
 * its urls rewritten to the fake host below.
 */
const FONT_DIR = path.join(__dirname, '..', 'fixtures', 'fonts');
// Kept as the fake host used in the fixture stylesheet for its asset-presence check.
export const FONT_ASSET_HOST = 'https://fonts.gstatic.com';
const FONT_CSS = fs
  .readFileSync(path.join(FONT_DIR, 'fonts.css'), 'utf8')
  .replaceAll('https://dokkit-visual-fonts.test', FONT_ASSET_HOST);

/** Serves the app's fonts from disk and refuses any real font CDN request. */
const MONO_PIN_CSS = `
@font-face {
  font-family: 'JetBrains Mono';
  font-style: normal;
  font-weight: 500;
  font-display: swap;
  src: url('/app/__visual-fonts/jetbrains-latin-500.woff2') format('woff2');
  unicode-range: U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD;
}
@font-face {
  font-family: 'JetBrains Mono';
  font-style: normal;
  font-weight: 600;
  font-display: swap;
  src: url('/app/__visual-fonts/jetbrains-latin-600.woff2') format('woff2');
  unicode-range: U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD;
}
:root:root { --font-mono: 'JetBrains Mono', ui-monospace, monospace; }
`;

export async function pinFonts(page: Page) {
  // The app no longer requests Google's CSS, so inject the mono pin directly.
  // Serve it under the app origin because production CSP allows only self/data.
  await page.addInitScript((css) => {
    const inject = () => {
      const style = document.createElement('style');
      style.dataset.dokkitVisualFonts = 'true';
      style.textContent = css;
      document.head.appendChild(style);
    };
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', inject, { once: true });
    } else {
      inject();
    }
  }, MONO_PIN_CSS);

  const PINNED_FILES: Record<string, string> = {
    'jetbrains-latin-500.woff2': 'tDbv2o-flEEny0FZhsfKu5WU4zr3E_BX0PnT8RD8yKwBNntkaToggR7BYRbKPxDcwg.woff2',
    'jetbrains-latin-600.woff2': 'tDbv2o-flEEny0FZhsfKu5WU4zr3E_BX0PnT8RD8yKwBNntkaToggR7BYRbKPxDcwg.woff2',
  };
  await page.route('**/__visual-fonts/**', (route) => {
    const name = path.basename(new URL(route.request().url()).pathname);
    const mapped = PINNED_FILES[name];
    const file = mapped ? path.join(FONT_DIR, mapped) : '';
    if (!file || !fs.existsSync(file)) {
      return route.fulfill({ status: 404, body: '' });
    }
    return route.fulfill({
      status: 200,
      contentType: 'font/woff2',
      body: fs.readFileSync(file),
    });
  });

  // Belt and braces: if a pin URL ever changes shape, fail loudly with a font 404
  // rather than silently rendering CI baselines in a fallback typeface.
  await page.route('https://dokkit-visual-fonts.test/**', (route) => route.abort());
}

/** True when every vendored font file referenced by the stylesheet exists on disk. */
export function missingFontAssets(): string[] {
  const referenced = [...FONT_CSS.matchAll(/url\((?:\w+:)?\/\/[^/]+\/([^)]+)\)/g)].map((m) => m[1]);
  return [...new Set(referenced)].filter((name) => !fs.existsSync(path.join(FONT_DIR, name)));
}
