import { expect, test, type Page } from '@playwright/test';
import { stubBackend } from './support/app';
import { seedAuthenticatedState } from './support/session';

type ViewportName = '360' | '1440';
type Screen = 'today' | 'jobs' | 'meetings' | 'travel';

type SpeedRecord = {
  screen: Screen;
  from: Screen | null;
  firstPaintMs: number | null;
  freshMs: number | null;
  fromCache: boolean;
  freshFailed: boolean;
};

type ScreenSpec = {
  screen: Screen;
  label: string;
  marker: string;
  root: string;
};

const SCREENS: Record<Screen, ScreenSpec> = {
  today: { screen: 'today', label: 'Today', marker: 'Site visit', root: '.today-desk-page' },
  jobs: { screen: 'jobs', label: 'Jobs', marker: 'Bramble Close bathroom', root: '[data-surface-root="jobs"]' },
  meetings: {
    screen: 'meetings',
    label: 'Meetings',
    marker: 'Survey with the Bramble builder',
    root: '[data-surface-root="meetings"]',
  },
  travel: { screen: 'travel', label: 'Travel', marker: 'Bristol site week', root: '[data-surface-root="travel"]' },
};

const SWITCH_ORDER: Screen[] = ['jobs', 'meetings', 'travel', 'today'];

const COLD_PAIRS: Array<{ from: Screen; path: string }> = [
  { from: 'today', path: '/app' },
  { from: 'jobs', path: '/app/jobs' },
  { from: 'meetings', path: '/app/meetings' },
  { from: 'travel', path: '/app/travel' },
];

const VIEWPORTS: Array<{ name: ViewportName; width: number; height: number }> = [
  { name: '360', width: 360, height: 800 },
  { name: '1440', width: 1440, height: 900 },
];

async function openApp(page: Page, viewport: { width: number; height: number }) {
  await page.setViewportSize(viewport);
  await stubBackend(page);
  await seedAuthenticatedState(page, 'light');
}

async function waitForWarmCaches(page: Page) {
  await page.waitForFunction(
    () => {
      const keys = Object.keys(window.localStorage);
      const hasScreen = (screen: string) =>
        keys.some((key) => key.startsWith('dokkit.screen-cache.v1:') && key.endsWith(`:${screen}`));
      const hasToday = keys.some((key) => key.startsWith('dokkit.offline.cache.v1:') && key.endsWith(':task'));
      return hasScreen('jobs') && hasScreen('meetings') && hasScreen('travel') && hasToday;
    },
    null,
    { timeout: 12_000 }
  );
  // Wait for the idle prefetch pass (data and route payloads) to finish.
  await page.waitForFunction(
    () => document.documentElement.dataset.screenPrefetch === 'done',
    null,
    { timeout: 12_000 }
  );
  await page.waitForTimeout(900);
}

async function tapAndMeasure(
  page: Page,
  to: Screen,
  viewportName: ViewportName,
  timeoutMs = 8000
) {
  const target = SCREENS[to];
  return page.evaluate(
    async ({ to, target, viewportName, timeoutMs }) => {
      const control =
        viewportName === '360'
          ? document.querySelector(`[data-instrument-dock] [role="tab"][data-lens="${to}"]`)
          : [...document.querySelectorAll('nav[aria-label="Products"] a')].find((anchor) =>
              (anchor.textContent || '').trim().startsWith(target.label)
            );
      if (!control) return { error: 'No primary control found', paintMs: null, contentMs: null };
      const start = performance.now();
      (control as HTMLElement).click();
      let paintMs: number | null = null;
      let contentMs: number | null = null;
      await new Promise<void>((resolve) => {
        const check = () => {
          const root = document.querySelector(target.root) as HTMLElement | null;
          const shell = document.querySelector(`[data-surface-loading="${to}"]`);
          if (paintMs === null && (shell || root)) paintMs = performance.now() - start;
          if (root && (root.innerText || '').includes(target.marker)) {
            if (paintMs === null) paintMs = performance.now() - start;
            contentMs = performance.now() - start;
            resolve();
            return;
          }
          if (performance.now() - start > timeoutMs) {
            resolve();
            return;
          }
          requestAnimationFrame(check);
        };
        requestAnimationFrame(check);
      });
      return {
        paintMs: paintMs === null ? null : Math.round(paintMs),
        contentMs: contentMs === null ? null : Math.round(contentMs),
      };
    },
    { to, target, viewportName, timeoutMs }
  );
}

async function readLastRecord(page: Page, screen: Screen): Promise<SpeedRecord> {
  await page.waitForFunction(
    (wanted) => {
      try {
        const store = JSON.parse(window.localStorage.getItem('dokkit.speed.v1') || '{}');
        const last = store.switches?.[store.switches.length - 1];
        return last?.screen === wanted && last.freshMs !== null;
      } catch {
        return false;
      }
    },
    screen,
    { timeout: 10_000 }
  );
  return page.evaluate(() => {
    const store = JSON.parse(window.localStorage.getItem('dokkit.speed.v1') || '{}');
    return store.switches[store.switches.length - 1] as SpeedRecord;
  });
}



test.describe('primary screen switch timings', () => {
  for (const viewport of VIEWPORTS) {
    test(`warm switches paint cached data fast at ${viewport.name}`, async ({ page }) => {
      await openApp(page, viewport);
      await page.goto('/app', { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('.today-desk-page', { timeout: 15_000 });
      await waitForWarmCaches(page);

      let from: Screen = 'today';
      for (const to of SWITCH_ORDER) {
        const measured = await tapAndMeasure(page, to, viewport.name);
        expect(measured.error).toBeUndefined();
        expect(measured.contentMs).not.toBeNull();
        const record = await readLastRecord(page, to);

        console.log(
          `[speed] ${viewport.name} warm ${from}→${to}: first paint ${record.firstPaintMs} ms, fresh ${record.freshMs} ms, cached ${record.fromCache}`
        );
        expect(record.from).toBe(from);
        expect(record.fromCache).toBe(true);
        expect(record.firstPaintMs).not.toBeNull();
        // The browser captures the old header for the shared view transition before
        // committing the new screen; this headless capture adds to tap latency.
        expect(record.firstPaintMs as number).toBeLessThan(350);
        expect(record.freshMs).not.toBeNull();
        expect(record.freshMs as number).toBeLessThan(400);
        // The rendered screen content must be visible too, not just the shell.
        expect(measured.contentMs as number).toBeLessThan(350);
        expect(await page.locator(SCREENS[to].root).first().innerText()).toContain(SCREENS[to].marker);

        from = to;
        // Let the idle warm-up for the next tap run without a pending read.
        await page.waitForTimeout(1150);
      }
    });

    test(`cold switches paint the shell before fresh data at ${viewport.name}`, async ({ page }) => {
      await openApp(page, viewport);
      // Clear screen caches and turn idle prefetch off before every cold load.
      await page.addInitScript(() => {
        try {
          window.requestIdleCallback = () => 0;
          window.cancelIdleCallback = () => undefined;
          for (const key of Object.keys(window.localStorage)) {
            if (
              key.startsWith('dokkit.screen-cache.') ||
              key.startsWith('dokkit.offline.cache.') ||
              key.startsWith('dokkit.speed.')
            ) {
              window.localStorage.removeItem(key);
            }
          }
        } catch {
          /* storage unavailable */
        }
      });

      for (const pair of COLD_PAIRS) {
        await page.goto(pair.path, { waitUntil: 'domcontentloaded' });
        const source = SCREENS[pair.from];
        await page.waitForFunction(
          ({ root, marker }) => {
            const node = document.querySelector(root) as HTMLElement | null;
            return Boolean(node && (node.innerText || '').includes(marker));
          },
          { root: source.root, marker: source.marker },
          { timeout: 15_000 }
        );

        // Tap at once, before any idle prefetch has had time to warm the target.
        const to = SWITCH_ORDER[(SWITCH_ORDER.indexOf(pair.from) + 1) % SWITCH_ORDER.length];
        const measured = await tapAndMeasure(page, to, viewport.name);
        expect(measured.error).toBeUndefined();
        const record = await readLastRecord(page, to);

        console.log(
          `[speed] ${viewport.name} cold ${pair.from}→${to}: first paint ${record.firstPaintMs} ms, fresh ${record.freshMs} ms, cached ${record.fromCache}`
        );
        expect(record.from).toBe(pair.from);
        expect(record.fromCache).toBe(false);
        expect(record.firstPaintMs).not.toBeNull();
        // Cold has no cache and no idle warm-up: it paints the shell, then data.
        expect(record.firstPaintMs as number).toBeLessThan(1000);
        expect(record.freshMs).not.toBeNull();
        expect(record.freshMs as number).toBeLessThan(1200);
        expect(await page.locator(SCREENS[to].root).first().innerText()).toContain(SCREENS[to].marker);
      }
    });
  }

  test('network-blocked refresh paints cached Jobs and keeps the last good data', async ({ page }) => {
    const viewport = VIEWPORTS[0];
    await openApp(page, viewport);
    await page.goto('/app', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.today-desk-page', { timeout: 15_000 });
    await waitForWarmCaches(page);

    // Block every server read after the cache was warmed.
    await page.route('**/rest/v1/**', (route) => route.abort());
    await page.route('**/api/**', (route) => route.abort());

    const measured = await tapAndMeasure(page, 'jobs', '360');
    expect(measured.error).toBeUndefined();
    expect(measured.contentMs as number).toBeLessThan(350);
    await expect(page.locator(SCREENS.jobs.root).first()).toContainText(SCREENS.jobs.marker);

    const record = await readLastRecord(page, 'jobs');
    expect(record.fromCache).toBe(true);
    expect(record.freshFailed).toBe(true);
    expect(record.firstPaintMs as number).toBeLessThan(350);

    // The quiet retry state appears above the retained list, never a blank page.
    await expect(page.locator('[data-state-action="retry"]').first()).toContainText("Jobs couldn't load");
    await page.waitForTimeout(400);
    await expect(page.locator(SCREENS.jobs.root).first()).toContainText(SCREENS.jobs.marker);
  });

  test('rapid back-and-forth taps keep the last tap and do not duplicate a Jobs read', async ({ page }) => {
    const viewport = VIEWPORTS[0];
    await openApp(page, viewport);
    await page.goto('/app', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.today-desk-page', { timeout: 15_000 });
    await waitForWarmCaches(page);

    let jobsListReads = 0;
    await page.route('**/rest/v1/**', async (route) => {
      const url = new URL(route.request().url());
      if (
        url.pathname.endsWith('/rest/v1/jobs') &&
        url.searchParams.get('select') === '*' &&
        url.searchParams.get('order') === 'created_at.desc'
      ) {
        jobsListReads += 1;
      }
      // Hold the refresh open long enough that the return tap lands in flight.
      await new Promise((resolve) => setTimeout(resolve, 1200));
      await route.fallback();
    });

    for (const to of ['jobs', 'meetings', 'jobs'] as Screen[]) {
      await page.locator(`[data-instrument-dock] [role="tab"][data-lens="${to}"]`).click();
      await page.waitForTimeout(70);
    }

    await expect(page).toHaveURL(/\/app\/jobs$/);
    await expect(page.locator(SCREENS.jobs.root).first()).toContainText(SCREENS.jobs.marker);
    await page.waitForTimeout(1400);

    const screens = await page.evaluate(() => {
      const store = JSON.parse(window.localStorage.getItem('dokkit.speed.v1') || '{}');
      return (store.switches || []).map((item: { screen: string }) => item.screen);
    });
    expect(screens.slice(-3)).toEqual(['jobs', 'meetings', 'jobs']);
    expect(jobsListReads).toBe(1);
  });
});
