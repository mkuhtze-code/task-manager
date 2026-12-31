import { test, expect, type Page } from '@playwright/test';
import { preparePage, TEST_USER_ID } from './support/session';
import { stubBackend, gotoSurface, settle, settleChrome, REST_FIXTURES } from './support/app';

/**
 * Today and Meetings polish — full-height scrolling under the floating
 * Capture / Record pill, clean NEXT card, list rhythm and empty states.
 *
 * Baselines cover 360 × 640, 360 × 800 and 1440 × 900 in light and dark,
 * with a top capture and a scrolled-to-bottom capture for each.
 */

const CREATED = '2026-02-24T09:00:00.000Z';
const BASE_MEETINGS = (REST_FIXTURES as unknown as Record<string, Array<Record<string, unknown>>>).meetings;
const MEETINGS = BASE_MEETINGS.map((row, index) => ({
  ...row,
  start_time:
    index === 0
      ? '2026-03-02T09:30:00.000Z'
      : index === 1
        ? '2026-03-02T14:00:00.000Z'
        : '2026-03-06T11:00:00.000Z',
  source: 'planned',
  updated_at: CREATED,
}));

const VIEWPORTS = [
  { name: '360x640', width: 360, height: 640 },
  { name: '360x800', width: 360, height: 800 },
  { name: '1440', width: 1440, height: 900 },
] as const;

async function installFixtures(page: Page, overrides: Record<string, unknown[]> = {}) {
  await stubBackend(page, { meetings: MEETINGS, calendar_events: [], ...overrides });
  await page.route('**/api/teams', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        teams: [{ teamId: 'team-1', teamName: 'Ashworth crew', role: 'owner' }],
      }),
    });
  });
}

async function scrollToEnd(page: Page) {
  await page.evaluate(() => {
    const root = document.querySelector<HTMLElement>(
      '.today-period-board, .today-placement-review, .meetings-workspace, .meetings-shell .empty-state'
    );
    let node: HTMLElement | null = root;
    while (node) {
      const style = getComputedStyle(node);
      if (/(auto|scroll)/.test(style.overflowY) && node.scrollHeight > node.clientHeight + 1) {
        node.scrollTop = node.scrollHeight;
      }
      node = node.parentElement;
    }
    window.scrollTo(0, document.documentElement.scrollHeight + document.body.scrollHeight);
  });
  await page.waitForTimeout(200);
}

async function geometry(page: Page) {
  return page.evaluate(() => {
    const workspace = document.querySelector('.experience-mobile-frame__workspace') as HTMLElement | null;
    const pill = document.querySelector('[data-testid="surface-capture-primary"]') as HTMLElement | null;
    const dock = document.querySelector('[data-instrument-dock]') as HTMLElement | null;
    const ws = workspace?.getBoundingClientRect();
    const pillBox = pill?.getBoundingClientRect();
    const dockBox = dock?.getBoundingClientRect();
    return {
      viewportHeight: window.innerHeight,
      innerWidth: window.innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
      workspaceBottom: ws?.bottom ?? null,
      workspaceScrolls: workspace ? workspace.scrollHeight > workspace.clientHeight + 1 : false,
      pillPresent: Boolean(pill),
      pillPosition: pill ? getComputedStyle(pill).position : null,
      pillTop: pillBox?.top ?? null,
      pillBottom: pillBox?.bottom ?? null,
      dockTop: dockBox?.top ?? null,
    };
  });
}

for (const theme of ['light', 'dark'] as const) {
  for (const viewport of VIEWPORTS) {
    test(`Today ${theme} ${viewport.name}: full-height scroll, NEXT card and clear last card`, async ({ page }) => {
      test.setTimeout(90_000);
      await installFixtures(page);
      await preparePage(page, theme);
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await gotoSurface(page, '/app');
      await page.locator('.today-period-board__task-row').first().waitFor({ timeout: 20_000 });
      await settleChrome(page, true);
      await settle(page);
      if (viewport.width < 768) {
        await expect(page.locator('.today-redesign-mobile .today-teams-link')).toBeVisible({ timeout: 5000 });
      }

      const top = await geometry(page);
      expect(top.scrollWidth).toBeLessThanOrEqual(top.innerWidth + 1);
      if (viewport.width < 768) {
        // Content fills the screen down to the bottom nav; the pill floats on top.
        expect(top.pillPresent).toBe(true);
        expect(top.pillPosition).toBe('fixed');
        expect(Math.abs((top.workspaceBottom ?? 0) - top.viewportHeight)).toBeLessThanOrEqual(1.5);
        expect(top.workspaceScrolls).toBe(true);
        expect((top.pillBottom ?? 0)).toBeLessThanOrEqual((top.dockTop ?? top.viewportHeight) + 1);
      } else {
        const padding = await page.locator('.desk-main-body').evaluate((node) => Number.parseFloat(getComputedStyle(node).paddingBottom));
        expect(padding).toBeGreaterThanOrEqual(88);
      }

      if (viewport.width < 768) {
        // Utility row: Teams and More share one height and stay >= 44px.
        // Close the day sits in More during the day, outside the main layout.
        await expect(page.locator('.today-redesign-mobile .today-closeout-primary')).toHaveCount(0);
        const utility = await page.evaluate(() => {
          const selectors = [
            '.today-redesign-mobile .today-teams-link',
            '.today-redesign-mobile .today-more-btn',
          ];
          return selectors.map((selector) => {
            const el = document.querySelector<HTMLElement>(selector);
            if (!el) return null;
            const r = el.getBoundingClientRect();
            return { selector, width: r.width, height: r.height };
          }).filter(Boolean) as Array<{ selector: string; width: number; height: number }>;
        });
        expect(utility.length).toBe(2);
        for (const item of utility) {
          expect(item.width, item.selector).toBeGreaterThanOrEqual(43.5);
          expect(item.height, item.selector).toBeGreaterThanOrEqual(43.5);
        }
        const heights = utility.map((item) => Math.round(item.height));
        expect(Math.max(...heights) - Math.min(...heights)).toBeLessThanOrEqual(1);
      }

      // NEXT card: title first, one short lead line, quiet chips and second line.
      const nextCard = await page.evaluate(() => {
        const row = document.querySelector<HTMLElement>('.today-period-board__task-line.is-next');
        if (!row) return null;
        const lead = row.querySelector<HTMLElement>('.today-period-board__next-lead');
        const chips = Array.from(row.querySelectorAll<HTMLElement>('.today-period-board__next-chip'));
        const title = row.querySelector<HTMLElement>('.today-period-board__task-copy > strong');
        const state = row.querySelector<HTMLElement>('.today-period-board__task-state');
        const after = row.querySelector<HTMLElement>('.today-period-board__next-after');
        return {
          title: title?.textContent ?? '',
          titleTop: title?.getBoundingClientRect().top ?? 0,
          stateTop: state?.getBoundingClientRect().top ?? 0,
          leadText: lead?.textContent ?? '',
          leadHeight: lead?.getBoundingClientRect().height ?? 0,
          leadFontSize: lead ? Number.parseFloat(getComputedStyle(lead).fontSize) : 0,
          chips: chips.map((chip) => chip.textContent ?? ''),
          after: after?.textContent ?? '',
          rowText: row.textContent ?? '',
        };
      });
      expect(nextCard).not.toBeNull();
      expect(nextCard!.title).toContain('Site visit');
      expect(nextCard!.stateTop).toBeLessThanOrEqual(nextCard!.titleTop + 6);
      expect(nextCard!.leadText.trim().length).toBeGreaterThan(0);
      expect(nextCard!.leadFontSize).toBeGreaterThanOrEqual(12);
      expect(nextCard!.rowText).not.toMatch(/Stored estimate[^·]*·\s*Fits/);
      expect(nextCard!.after.trim().startsWith('Next:')).toBe(true);

      await expect(page).toHaveScreenshot(`today-${theme}-${viewport.name}-top.png`);

      if (viewport.name === '360x640') {
        // Bring the NEXT card into view: title, one lead line, chips and a quiet second line.
        await page.evaluate(() => {
          const row = document.querySelector<HTMLElement>('.today-period-board__task-line.is-next')!;
          const workspace = document.querySelector<HTMLElement>('.experience-mobile-frame__workspace')!;
          workspace.scrollTop += row.getBoundingClientRect().top - 110;
        });
        await page.waitForTimeout(150);
        const nextClear = await page.evaluate(() => {
          const row = document.querySelector<HTMLElement>('.today-period-board__task-line.is-next')!;
          const rowBox = row.getBoundingClientRect();
          const pill = document.querySelector<HTMLElement>('[data-testid="surface-capture-primary"]')!;
          return { top: rowBox.top, bottom: rowBox.bottom, pillTop: pill.getBoundingClientRect().top };
        });
        expect(nextClear.top).toBeGreaterThanOrEqual(40);
        expect(nextClear.bottom).toBeLessThanOrEqual(nextClear.pillTop - 8);
        await expect(page).toHaveScreenshot(`today-${theme}-360x640-next.png`);
      }

      await scrollToEnd(page);
      const lastBox = await page.evaluate(() => {
        const cards = Array.from(
          document.querySelectorAll<HTMLElement>(
            '.today-period-board__period, .today-future-reminders, .today-placement-review'
          )
        ).filter((node) => node.getBoundingClientRect().width > 0);
        const last = cards.reduce((lowest, node) =>
          node.getBoundingClientRect().bottom > lowest.getBoundingClientRect().bottom ? node : lowest
        );
        const r = last.getBoundingClientRect();
        const cap = document.querySelector<HTMLElement>('[data-testid="surface-capture-primary"]');
        const capBox = cap?.getBoundingClientRect();
        const dock = document.querySelector<HTMLElement>('[data-instrument-dock]');
        const dockBox = dock?.getBoundingClientRect();
        return {
          top: r.top,
          bottom: r.bottom,
          capTop: capBox?.top ?? window.innerHeight,
          dockTop: dockBox?.top ?? window.innerHeight,
          viewportHeight: window.innerHeight,
        };
      });
      expect(lastBox.top).toBeGreaterThan(0);
      expect(lastBox.bottom).toBeLessThanOrEqual(lastBox.capTop - 8);
      expect(lastBox.bottom).toBeLessThanOrEqual(lastBox.dockTop - 8);
      await expect(page).toHaveScreenshot(`today-${theme}-${viewport.name}-bottom.png`);
    });

    test(`Meetings ${theme} ${viewport.name}: full-height list, counts and clear last row`, async ({ page }) => {
      test.setTimeout(90_000);
      await installFixtures(page);
      await preparePage(page, theme);
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await gotoSurface(page, '/app/meetings');
      await expect(page.locator('body')).toContainText('Survey with the Bramble builder');
      await settleChrome(page, true);
      await settle(page);

      const top = await geometry(page);
      expect(top.scrollWidth).toBeLessThanOrEqual(top.innerWidth + 1);
      if (viewport.width < 768) {
        expect(top.pillPresent).toBe(true);
        expect(top.pillPosition).toBe('fixed');
        expect(Math.abs((top.workspaceBottom ?? 0) - top.viewportHeight)).toBeLessThanOrEqual(1.5);
        expect(top.pillBottom ?? 0).toBeLessThanOrEqual((top.dockTop ?? top.viewportHeight) + 1);
        await expect(page.locator('[data-testid="meetings-add-primary"]')).toBeVisible();
        await expect(page.locator('[data-testid="meetings-add-primary"]')).toContainText('Add meeting');
        await expect(page.locator('[data-testid="surface-capture-primary"]')).toContainText('Add meeting');

        const controls = await page.evaluate(() => {
          const selectors = [
            '.meetings-shell .surface-search',
            '.meetings-shell .experience-filter-bar .segmented-btn',
            '.meetings-shell .surface-date-picker-pill',
          ];
          return selectors.flatMap((selector) =>
            Array.from(document.querySelectorAll<HTMLElement>(selector)).map((el) => {
              const r = el.getBoundingClientRect();
              return { selector, text: el.textContent?.trim() ?? '', width: r.width, height: r.height };
            })
          );
        });
        expect(controls.length).toBeGreaterThanOrEqual(5);
        for (const control of controls) {
          expect(control.height, `${control.selector} ${control.text}`).toBeGreaterThanOrEqual(43.5);
          expect(control.width, `${control.selector} ${control.text}`).toBeGreaterThanOrEqual(43.5);
        }

        // Counts stay readable and nothing is clipped.
        const clipped = await page.evaluate(() => {
          const nodes = Array.from(
            document.querySelectorAll<HTMLElement>(
              '.meeting-pulse__label, .meeting-pulse__value, .meeting-pulse__note, .meeting-section-title, .meeting-section-lede, .meeting-section-count, .ins-object-row__identity, .ins-object-row__context'
            )
          );
          return nodes
            .filter((node) => node.getBoundingClientRect().width > 0)
            .filter((node) => {
              const style = getComputedStyle(node);
              const hiddenX = ['hidden', 'clip', 'auto', 'scroll'].includes(style.overflowX);
              return (hiddenX && node.scrollWidth > node.clientWidth + 1) || (node.scrollHeight > node.clientHeight + 2 && style.overflowY === 'hidden');
            })
            .map((node) => ({ cls: node.className, text: node.textContent?.trim().slice(0, 40) }));
        });
        expect(clipped).toEqual([]);
      } else {
        await expect(page.locator('[data-testid="meetings-add-primary"]')).toBeVisible();
        await expect(page.locator('[data-testid="meetings-add-primary"]')).toContainText('Add meeting');
        await expect(page.locator('[data-testid="meetings-capture-link"]')).toBeVisible();
        await expect(page.locator('[data-testid="meetings-capture-link"]')).toHaveText('Capture on Today');
        await expect(page.locator('[data-testid="surface-capture-primary"]')).toHaveCount(0);
      }

      await expect(page).toHaveScreenshot(`meetings-${theme}-${viewport.name}-top.png`);

      await scrollToEnd(page);
      const end = await page.evaluate(() => {
        const rows = Array.from(document.querySelectorAll<HTMLElement>('.meeting-list .ins-object-row'));
        const last = rows.reduce((lowest, node) =>
          node.getBoundingClientRect().bottom > lowest.getBoundingClientRect().bottom ? node : lowest
        );
        const r = last.getBoundingClientRect();
        const cap = document.querySelector<HTMLElement>('[data-testid="surface-capture-primary"]');
        const capBox = cap?.getBoundingClientRect();
        const dock = document.querySelector<HTMLElement>('[data-instrument-dock]');
        const dockBox = dock?.getBoundingClientRect();
        return {
          top: r.top,
          bottom: r.bottom,
          capTop: capBox?.top ?? window.innerHeight,
          dockTop: dockBox?.top ?? window.innerHeight,
          viewportHeight: window.innerHeight,
        };
      });
      expect(end.top).toBeGreaterThan(0);
      expect(end.bottom).toBeLessThanOrEqual(end.viewportHeight);
      expect(end.bottom).toBeLessThanOrEqual(end.capTop - 8);
      expect(end.bottom).toBeLessThanOrEqual(end.dockTop - 8);
      await expect(page).toHaveScreenshot(`meetings-${theme}-${viewport.name}-bottom.png`);
    });
  }

  for (const viewport of [{ name: 'phone', width: 360, height: 800 }, { name: 'desktop', width: 1440, height: 900 }] as const) {
    test(`Close the day stays in More until the last 30 minutes of the workday (${theme}, ${viewport.name})`, async ({ page }) => {
      test.setTimeout(90_000);
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await preparePage(page, theme);
      const settings = {
        user_id: TEST_USER_ID,
        work_start: '08:00',
        work_end: '09:20',
        work_days: [1, 2, 3, 4, 5],
        onboarded: true,
      };
      await installFixtures(page, { user_settings: [settings] });
      await gotoSurface(page, '/app');
      await page.locator('.today-period-board__task-row').first().waitFor({ timeout: 20_000 });
      await settle(page);
      if (viewport.width < 768) {
        await expect(page.locator('.today-redesign-mobile .today-teams-link')).toBeVisible({ timeout: 5000 });
      }

      // The frozen clock is 09:00 in Europe/London, 20 minutes before work_end.
      await expect(page.locator('.today-closeout-primary:visible')).toHaveCount(1, { timeout: 10_000 });
      await expect(page.locator('.today-closeout-primary:visible')).toContainText('Close the day');
      await expect(page.locator('.today-closeout-primary:visible')).toContainText('Planned vs actual');
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
      expect(overflow).toBe(true);
      if (viewport.width < 768) {
        const row = await page.evaluate(() => {
          const selectors = [
            '.today-redesign-mobile .today-closeout-primary',
            '.today-redesign-mobile .today-teams-link',
            '.today-redesign-mobile .today-more-btn',
          ];
          return selectors.map((selector) => {
            const el = document.querySelector<HTMLElement>(selector);
            if (!el) return null;
            const rect = el.getBoundingClientRect();
            return { selector, left: rect.left, right: rect.right, top: rect.top, width: rect.width, height: rect.height };
          });
        });
        expect(row.every(Boolean)).toBe(true);
        for (const item of row) {
          expect(item!.selector).toBeTruthy();
          expect(item!.width, item!.selector).toBeGreaterThanOrEqual(43.5);
          expect(item!.height, item!.selector).toBeGreaterThanOrEqual(43.5);
          expect(item!.right, item!.selector).toBeLessThanOrEqual(360.5);
        }
        const tops = row.map((item) => Math.round(item!.top));
        expect(Math.max(...tops) - Math.min(...tops)).toBeLessThanOrEqual(1);
        const sorted = [...row].sort((a, b) => a!.left - b!.left);
        expect(sorted[0]!.left).toBeGreaterThanOrEqual(-0.5);
        expect(sorted[0]!.right).toBeLessThanOrEqual(sorted[1]!.left + 0.5);
        expect(sorted[1]!.right).toBeLessThanOrEqual(sorted[2]!.left + 0.5);
      }
      // The More menu still offers Close the day at the same time.
      await page.locator('.today-more-btn:visible').first().click();
      await expect(page.locator('[data-testid="today-tools-panel"]').getByRole('button', { name: /Close the day/ })).toBeVisible();
    });

    test(`Close the day stays in More before the final 30 minutes and with no workday end (${theme}, ${viewport.name})`, async ({ page }) => {
      test.setTimeout(90_000);
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await preparePage(page, theme);
      const earlySettings = {
        user_id: TEST_USER_ID,
        work_start: '08:00',
        work_end: '10:00',
        work_days: [1, 2, 3, 4, 5],
        onboarded: true,
      };
      await installFixtures(page, { user_settings: [earlySettings] });
      await gotoSurface(page, '/app');
      await page.locator('.today-period-board__task-row').first().waitFor({ timeout: 20_000 });
      await settle(page);

      // 09:00 is an hour before work_end, so the main Today layout has no prompt.
      await expect(page.locator('.today-closeout-primary:visible')).toHaveCount(0);
      await page.locator('.today-more-btn:visible').first().click();
      await expect(page.locator('[data-testid="today-tools-panel"]').getByRole('button', { name: /Close the day/ })).toBeVisible();
      await page.locator('.today-more-btn:visible').first().click();

      // With no workday end stored, the prompt stays in More only.
      await page.unroute('**/rest/v1/**');
      await installFixtures(page);
      await gotoSurface(page, '/app');
      await page.locator('.today-period-board__task-row').first().waitFor({ timeout: 20_000 });
      await settle(page);
      await expect(page.locator('.today-closeout-primary:visible')).toHaveCount(0);
      await page.locator('.today-more-btn:visible').first().click();
      await expect(page.locator('[data-testid="today-tools-panel"]').getByRole('button', { name: /Close the day/ })).toBeVisible();
    });
  }

  test(`Day tools shows Daily mobility as one quiet row on a narrow phone (${theme})`, async ({ page }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 360, height: 800 });
    await preparePage(page, theme);
    await installFixtures(page);
    await gotoSurface(page, '/app');
    await page.locator('.today-period-board__task-row').first().waitFor({ timeout: 20_000 });
    await settle(page);
    await page.locator('.today-more-btn:visible').first().click();
    const panel = page.locator('[data-testid="today-tools-panel"]');
    const row = panel.getByRole('button', { name: /Daily mobility/ });
    await expect(row).toBeVisible();
    await expect(row).toHaveClass(/today-tool-card/);
    await expect(panel.locator('.daily-mobility-panel-head')).toHaveCount(0);
    await expect(panel.locator('.daily-mobility-eyebrow')).toHaveCount(0);
    await expect(panel.getByRole('button', { name: /Assess routes|Refresh routes/ })).toHaveCount(0);
    await expect(row).toContainText('Daily mobility');
    await expect(row).toContainText('Compare Home and Office routes');
    await expect(row).toContainText('Open');

    const geometry = await row.evaluate((el) => {
      const rect = el.getBoundingClientRect();
      const small = el.querySelector<HTMLElement>('.today-tool-card__copy small');
      const action = el.querySelector<HTMLElement>('.today-tool-card__action');
      const panelEl = el.closest<HTMLElement>('[data-testid="today-tools-panel"]')!;
      const panelRect = panelEl.getBoundingClientRect();
      const smallStyle = small ? getComputedStyle(small) : null;
      return {
        left: rect.left,
        right: rect.right,
        top: rect.top,
        bottom: rect.bottom,
        height: rect.height,
        panelLeft: panelRect.left,
        panelRight: panelRect.right,
        smallHeight: small?.getBoundingClientRect().height ?? 0,
        smallFontSize: smallStyle ? Number.parseFloat(smallStyle.fontSize) : 0,
        smallScrollWidth: small?.scrollWidth ?? 0,
        smallClientWidth: small?.clientWidth ?? 0,
        actionText: action?.textContent ?? '',
      };
    });
    expect(geometry.left).toBeGreaterThanOrEqual(geometry.panelLeft - 0.5);
    expect(geometry.right).toBeLessThanOrEqual(Math.min(360.5, geometry.panelRight + 0.5));
    expect(geometry.height).toBeGreaterThanOrEqual(43.5);
    expect(geometry.smallHeight).toBeLessThanOrEqual(geometry.smallFontSize * 1.6);
    expect(geometry.smallScrollWidth).toBeLessThanOrEqual(geometry.smallClientWidth + 1);
    expect(geometry.actionText).toBe('Open');
    // Other Day tools rows keep the same shape and rhythm.
    await expect(panel.getByRole('button', { name: /Close the day/ })).toHaveClass(/today-tool-card/);
    await expect(row).toContainText('Daily mobility');
  });

  test(`Today ${theme}: event travel shows leave-by and drive blocks before and after the event`, async ({ page }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 360, height: 800 });
    await preparePage(page, theme);
    await installFixtures(page);
    const meetingId = (MEETINGS[0] as Record<string, unknown>).id as string;
    await page.route('**/api/mobility/event-travel**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          schemaVersion: 1,
          date: '2026-03-02',
          timeZone: 'Europe/London',
          origin: { label: 'Office' },
          returnTo: { label: 'Home' },
          startPointMissing: false,
          provider: 'google_routes_traffic_aware',
          events: [{
            id: `meeting:${meetingId}`,
            source: 'meeting',
            recordId: meetingId,
            title: 'Survey with the Bramble builder',
            startAt: '2026-03-02T09:30:00.000Z',
            endAt: '2026-03-02T10:15:00.000Z',
            driveMins: 18,
            leaveByAt: '2026-03-02T09:12:00.000Z',
            originLabel: 'Office',
            startPointMissing: false,
            routeUnavailable: false,
            outbound: {
              id: `event-travel-out:meeting:${meetingId}`,
              title: 'Drive to Survey with the Bramble builder',
              startAt: '2026-03-02T09:12:00.000Z',
              endAt: '2026-03-02T09:30:00.000Z',
              driveMins: 18,
              detail: 'From Office',
              scheduled: true,
            },
            returnTrip: {
              id: `event-travel-back:meeting:${meetingId}`,
              title: 'Drive back home',
              startAt: '2026-03-02T10:15:00.000Z',
              endAt: '2026-03-02T10:37:00.000Z',
              driveMins: 22,
              detail: 'To Home',
              scheduled: true,
            },
          }],
        }),
      });
    });

    await gotoSurface(page, '/app');
    await page.locator('.today-period-board__task-row').first().waitFor({ timeout: 20_000 });
    await settle(page);

    const eventRow = page.locator('.today-period-board__commitment[data-kind="meeting"]').filter({ hasText: 'Survey with the Bramble builder' });
    await expect(eventRow).toContainText('18 min drive');
    await expect(eventRow).toContainText('Leave by 09:12');
    const mapLink = page.getByRole('link', { name: 'Directions to Survey with the Bramble builder' });
    await expect(mapLink).toBeVisible();
    await expect(mapLink).toHaveAttribute('href', /google\.com\/maps\/dir/);
    await expect(mapLink).toHaveAttribute('target', '_blank');
    const driveOut = page.locator('.today-period-board__commitment[data-kind="travel"]').filter({ hasText: 'Drive to Survey with the Bramble builder' });
    const driveBack = page.locator('.today-period-board__commitment[data-kind="travel"]').filter({ hasText: 'Drive back home' });
    await expect(driveOut).toBeVisible();
    await expect(driveBack).toBeVisible();
    await expect(driveOut).toContainText('From Office');
    await expect(driveBack).toContainText('22m');

    const order = await page.evaluate(() => {
      const nodes = Array.from(document.querySelectorAll<HTMLElement>('.today-period-board__commitment'));
      const indexOf = (kind: string, needle: string) => nodes.findIndex(
        (node) => node.dataset.kind === kind && (node.textContent ?? '').includes(needle)
      );
      return {
        driveOut: indexOf('travel', 'Drive to Survey with the Bramble builder'),
        event: indexOf('meeting', 'Survey with the Bramble builder'),
        driveBack: indexOf('travel', 'Drive back home'),
      };
    });
    expect(order.driveOut).toBeGreaterThanOrEqual(0);
    expect(order.driveOut).toBeLessThan(order.event);
    expect(order.event).toBeLessThan(order.driveBack);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  });

  test(`Today ${theme}: event detail shows drive time and offers add or make a trip`, async ({ page }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 360, height: 800 });
    await preparePage(page, theme);
    await installFixtures(page);
    const meetingId = (MEETINGS[0] as Record<string, unknown>).id as string;
    const tripId = 'p1000000-0000-4000-8000-000000000001';
    let linked = false;
    const summary = {
      id: `meeting:${meetingId}`,
      source: 'meeting',
      recordId: meetingId,
      title: 'Survey with the Bramble builder',
      startAt: '2026-03-02T09:30:00.000Z',
      endAt: '2026-03-02T10:15:00.000Z',
      driveMins: 18,
      leaveByAt: '2026-03-02T09:12:00.000Z',
      originLabel: 'Office',
      startPointMissing: false,
      routeUnavailable: false,
      outbound: {
        id: `event-travel-out:meeting:${meetingId}`,
        title: 'Drive to Survey with the Bramble builder',
        startAt: '2026-03-02T09:12:00.000Z',
        endAt: '2026-03-02T09:30:00.000Z',
        driveMins: 18,
        detail: 'From Office',
        scheduled: true,
      },
      returnTrip: null,
    };
    await page.route('**/api/mobility/event-travel**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          schemaVersion: 1,
          date: '2026-03-02',
          timeZone: 'Europe/London',
          origin: { label: 'Office' },
          returnTo: { label: 'Home' },
          startPointMissing: false,
          events: [summary, { ...summary, id: 'meeting:second-stop', recordId: 'second-stop', title: 'Second visit' }],
        }),
      });
    });
    await page.route('**/rest/v1/meetings**', async (route) => {
      if (route.request().method() !== 'GET') return route.fallback();
      const updated = { ...MEETINGS[0], trip_id: linked ? tripId : null };
      const wantsObject = (route.request().headers()['accept'] ?? '').includes('vnd.pgrst.object');
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: {
          'content-range': '0-0/1',
          'access-control-allow-origin': '*',
          'access-control-expose-headers': 'content-range',
        },
        body: JSON.stringify(wantsObject ? updated : [updated]),
      });
    });
    await page.route(`**/api/meetings/${meetingId}`, async (route) => {
      if (route.request().method() !== 'PATCH') return route.fallback();
      const body = route.request().postDataJSON() as { tripId?: string | null };
      if (body.tripId !== tripId) {
        await route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ error: 'bad trip' }) });
        return;
      }
      linked = true;
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ verified: true, meeting: { ...MEETINGS[0], trip_id: tripId } }),
      });
    });

    await gotoSurface(page, `/app/meetings/${meetingId}`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Survey with the Bramble builder');
    await expect(page.locator('body')).toContainText('18 min drive');
    await expect(page.locator('body')).toContainText('Leave by 09:12');
    await expect(page.getByRole('link', { name: 'Open directions' }).first()).toBeVisible();
    const actions = page.locator('[data-testid="event-trip-actions"]');
    await expect(actions).toBeVisible();
    await expect(actions.getByRole('button', { name: 'Make a trip' })).toBeVisible();
    await actions.getByRole('button', { name: 'Add to trip' }).click();
    await actions.getByRole('button', { name: /Bristol site week/ }).click();
    await expect(actions).toContainText('In trip:');
    await expect(actions.getByRole('link', { name: 'Bristol site week' })).toHaveAttribute('href', `/app/travel/${tripId}`);
  });

  test(`Meetings ${theme} empty states fit the phone`, async ({ page }) => {
    test.setTimeout(60_000);
    await installFixtures(page, { meetings: [], calendar_events: [] });
    await preparePage(page, theme);
    await page.setViewportSize({ width: 360, height: 640 });
    await gotoSurface(page, '/app/meetings');
    await expect(page.getByText('No conversations yet')).toBeVisible({ timeout: 15_000 });
    await settleChrome(page, true);
    await settle(page);

    await scrollToEnd(page);
    const empty = await page.evaluate(() => {
      const card = document.querySelector<HTMLElement>('.meetings-shell .empty-state')!;
      const r = card.getBoundingClientRect();
      const pill = document.querySelector<HTMLElement>('[data-testid="surface-capture-primary"]')!;
      const pillBox = pill.getBoundingClientRect();
      const workspace = document.querySelector<HTMLElement>('.experience-mobile-frame__workspace')!;
      return {
        top: r.top,
        left: r.left,
        right: r.right,
        bottom: r.bottom,
        pillTop: pillBox.top,
        pillRight: pillBox.right,
        workspaceBottom: workspace.getBoundingClientRect().bottom,
        viewportHeight: window.innerHeight,
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      };
    });
    expect(empty.scrollWidth).toBeLessThanOrEqual(empty.innerWidth + 1);
    expect(empty.left).toBeGreaterThanOrEqual(0);
    expect(empty.right).toBeLessThanOrEqual(empty.innerWidth + 0.5);
    expect(empty.top).toBeGreaterThan(0);
    expect(empty.bottom).toBeLessThanOrEqual(empty.pillTop - 8);
    expect(Math.abs(empty.workspaceBottom - empty.viewportHeight)).toBeLessThanOrEqual(1.5);
    await expect(page).toHaveScreenshot(`meetings-empty-${theme}-360x640.png`);
  });

  test(`Meetings ${theme} filtered empty state fits the phone`, async ({ page }) => {
    test.setTimeout(60_000);
    await installFixtures(page);
    await preparePage(page, theme);
    await page.setViewportSize({ width: 360, height: 640 });
    await gotoSurface(page, '/app/meetings');
    await expect(page.locator('body')).toContainText('Survey with the Bramble builder');
    await settleChrome(page, true);
    await settle(page);

    await page.getByLabel('Search meetings').fill('nothing matches this');
    await expect(page.getByText('Nothing in this view')).toBeVisible({ timeout: 5000 });
    await scrollToEnd(page);
    const filtered = await page.evaluate(() => {
      const card = document.querySelector<HTMLElement>('.meetings-shell .empty-state')!;
      const r = card.getBoundingClientRect();
      const pill = document.querySelector<HTMLElement>('[data-testid="surface-capture-primary"]')!;
      return {
        top: r.top,
        left: r.left,
        right: r.right,
        bottom: r.bottom,
        pillTop: pill.getBoundingClientRect().top,
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      };
    });
    expect(filtered.scrollWidth).toBeLessThanOrEqual(filtered.innerWidth + 1);
    expect(filtered.left).toBeGreaterThanOrEqual(0);
    expect(filtered.right).toBeLessThanOrEqual(filtered.innerWidth + 0.5);
    expect(filtered.top).toBeGreaterThan(0);
    expect(filtered.bottom).toBeLessThanOrEqual(filtered.pillTop - 8);
  });
}
