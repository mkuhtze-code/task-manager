import { test, expect } from '@playwright/test';
import { preparePage } from './support/session';
import { stubBackend, gotoSurface, settle, settleChrome } from './support/app';
import { ANALYTICS_FIXTURES } from './fixtures/data';

/**
 * The eight key surfaces, captured at every viewport and in both themes.
 *
 * Baselines live in `tests/visual/__screenshots__` and are committed. A run that
 * changes them is a layout change someone must look at — that is the whole point.
 */
// Routes carry the app's `/app` basePath (see playwright.config.ts).
// `marker` is text that only this surface renders: it proves the screenshot is
// the intended surface and not an empty shell, a 404 or a gate redirect.
// Markers are copy that every breakpoint renders, so the same assertion holds at
// 360, 900 and 1440. Nav labels ("Meetings") are no good: the sidebar carries them
// on every surface, so they would match anything.
// `seed` is a row from tests/visual/fixtures/data.ts that must be on screen.
// The marker proves the surface loaded; the seed proves its *data* did. Without
// it, a slow server render was screenshot mid-fill and the diff looked like a
// layout change across the whole content column.
const SURFACES = [
  { name: 'today', path: '/app', marker: /Midday/, seed: 'Site visit' },
  {
    name: 'jobs',
    path: '/app/jobs',
    marker: /Every job\. Its work, place and progress/,
    seed: 'Bramble Close bathroom',
  },
  {
    name: 'meetings',
    path: '/app/meetings',
    marker: /MEETING INTELLIGENCE|CONVERSATION RECORD/i,
    seed: 'Survey with the Bramble builder',
  },
  { name: 'travel', path: '/app/travel', marker: /Daily mobility/, seed: 'Bristol site week' },
  {
    name: 'incoming',
    path: '/app/incoming',
    marker: /Work arriving from email and connected tools/,
    seed: 'tile delivery',
  },
  // The learning summary is analytics-only vocabulary and survives both states.
  {
    name: 'analytics',
    path: '/app/analytics',
    marker: /What it has learned|How well its estimates hold up/i,
    seed: 'Chase invoice 2038',
    rest: ANALYTICS_FIXTURES,
  },
  { name: 'preferences', path: '/app/preferences', marker: /How Dokkit behaves for you/ },
  // The headline breaks across two lines, so match the second half only.
  { name: 'welcome', path: '/app/welcome', marker: /somewhere to go/ },
] as const;

for (const surface of SURFACES) {
  test(`${surface.name} renders without layout drift`, async ({ page }, testInfo) => {
    const { theme } = testInfo.project.metadata as { theme: 'light' | 'dark' };

    await stubBackend(page, 'rest' in surface ? surface.rest : {});
    await preparePage(page, theme);
    await gotoSurface(page, surface.path);

    // Wait for the surface to finish its own loading before anything is captured.
    // A fixed settle is not enough: Today and Meetings paint an empty shell first
    // and fill in after their reads resolve, which used to screenshot as a blank page.
    await expect(page.locator('body')).toContainText(surface.marker, { timeout: 15_000 });
    // The shell is up; wait for the seeded rows to be painted too, then let any
    // in-flight fetch finish before the fonts settle.
    if ('seed' in surface && surface.seed) {
      await expect(page.locator('body')).toContainText(surface.seed, { timeout: 15_000 });
    }
    await page.waitForLoadState('networkidle').catch(() => {});
    await settle(page);
    // The dock shows its Incoming action once the proposal count arrives; the
    // fixtures always provide pending work, except on Incoming itself, which
    // suppresses the action by design.
    await settleChrome(page, !surface.path.startsWith('/app/incoming'));

    // Guard 1: this is the intended surface, not an error page or a gate redirect.
    const body = await page.evaluate(() => document.body.innerText);
    expect(body, `${surface.name} looks empty`).not.toMatch(/could not be found|Application error/i);
    // A short surface is legitimate (Analytics is ~170 chars on a phone); an
    // empty shell is not. The marker above is the real identity check.
    expect(body.length, `${surface.name} rendered almost no text`).toBeGreaterThan(150);
    expect(body, `${surface.name} is not the expected surface`).toMatch(surface.marker);

    // Guard 2: nothing overflows the viewport horizontally at any breakpoint.
    // A screenshot diff would catch this too, but this tells you *what* broke.
    const overflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(overflow.scrollWidth, `${surface.name} overflows horizontally`).toBeLessThanOrEqual(
      overflow.innerWidth + 1
    );

    await expect(page).toHaveScreenshot(`${surface.name}.png`);
  });
}
