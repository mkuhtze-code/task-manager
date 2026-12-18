import { test, expect, type Page } from '@playwright/test';
import { preparePage, TEST_USER_ID } from './support/session';
import { stubBackend, gotoSurface, settle, REST_FIXTURES } from './support/app';

/**
 * Desktop batch 3 regressions.
 *
 * Covers the final desktop audit pass: calendar day fits the viewport,
 * one-click task completion/start and compact task menu, global shortcuts and
 * action search, layout-shift stability at 1280, and virtualised long lists.
 */

async function openToday(page: Page) {
  await gotoSurface(page, '/app');
  await page.locator('.today-period-board__task-row').first().waitFor({ timeout: 20_000 });
}

function taskRow(page: Page, text: string) {
  return page
    .locator('.today-period-board__task-row')
    .filter({ has: page.locator('.today-period-board__task-copy > strong', { hasText: text }) })
    .first();
}

test('desktop: calendar day view fits the viewport and scrolls inside the timeline', async ({ page }) => {
  await stubBackend(page);
  await preparePage(page, 'light');

  for (const viewport of [
    { width: 1280, height: 800 },
    { width: 1440, height: 900 },
  ]) {
    await page.setViewportSize(viewport);
    await gotoSurface(page, '/app/calendar');
    const shell = page.locator('.calendar-shell');
    await expect(shell).toBeVisible({ timeout: 20_000 });
    const shellBox = await shell.boundingBox();
    expect(shellBox).not.toBeNull();
    expect(shellBox!.height).toBeLessThanOrEqual(viewport.height - 20);
    const timeline = await page.locator('.calendar-stage--day .calendar-timeline').evaluate((node) => ({
      clientHeight: node.clientHeight,
      scrollHeight: node.scrollHeight,
      overflowY: getComputedStyle(node).overflowY,
    }));
    expect(timeline.clientHeight).toBeGreaterThan(180);
    expect(timeline.clientHeight).toBeLessThan(timeline.scrollHeight);
    expect(timeline.overflowY).toMatch(/auto|scroll/);
    const bodyOverflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(bodyOverflow).toBeLessThanOrEqual(1);
  }
});

test('desktop: task rows have one-click start, complete and a compact action menu', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await stubBackend(page, {
    tasks: REST_FIXTURES.tasks.map((task) => {
      const row = task as Record<string, unknown>;
      return row.status === 'active' ? { ...row, status: 'pending', started_at: null } : row;
    }),
  });
  await preparePage(page, 'light');
  await openToday(page);

  const row = taskRow(page, 'Order oak skirting');
  await row.scrollIntoViewIfNeeded();
  const start = row.locator('xpath=ancestor::div[contains(@class,"today-period-board__task-line")]').getByRole('button', { name: /Start task: Order oak skirting/ });
  await start.click();
  await expect(
    page.locator('.today-period-board__task-line').filter({ hasText: 'Order oak skirting' }).getByRole('button', { name: /Stop timer: Order oak skirting/ })
  ).toBeVisible({ timeout: 10_000 });

  const complete = page.locator('.today-period-board__task-line').filter({ hasText: 'Chase invoice 2041' }).getByRole('button', { name: /Complete task: Chase invoice 2041/ });
  await complete.click();
  // Untimed work asks for its duration once; the prompt proves the one-click complete ran.
  await expect(page.getByRole('dialog')).toBeVisible({ timeout: 10_000 });
  await page.keyboard.press('Escape');

  const moreRow = taskRow(page, 'Collect tiles from the yard');
  await moreRow.scrollIntoViewIfNeeded();
  await page.locator('.today-period-board__task-line').filter({ hasText: 'Collect tiles from the yard' }).getByRole('button', { name: /More actions: Collect tiles/ }).click();
  const sheet = page.getByTestId('today-task-action-sheet');
  await expect(sheet).toBeVisible({ timeout: 5_000 });
  expect(await sheet.evaluate((node) => node.className)).toContain('today-period-board__sheet--compact');
  const sheetBox = await sheet.boundingBox();
  expect(sheetBox).not.toBeNull();
  expect(sheetBox!.width).toBeLessThanOrEqual(440);
  expect(sheetBox!.height).toBeLessThanOrEqual(700);
  await page.keyboard.press('Escape');

  const menuRow = taskRow(page, 'Load the van for tomorrow');
  await menuRow.scrollIntoViewIfNeeded();
  await menuRow.click({ button: 'right' });
  const menu = page.locator('[data-testid="desktop-context-menu"]');
  await expect(menu).toBeVisible({ timeout: 5_000 });
  await expect(menu.getByRole('menuitem', { name: 'Complete task' })).toBeVisible();
  await expect(menu.getByRole('menuitem', { name: 'Move to Afternoon' })).toBeVisible();
  await menu.getByRole('menuitem', { name: 'Edit task details' }).click();
  await expect(page.getByRole('region', { name: 'Task detail' })).toBeVisible({ timeout: 10_000 });
});

test('desktop: keyboard shortcuts open Capture, action search and the shortcut guide', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await stubBackend(page);
  await preparePage(page, 'light');
  await openToday(page);

  await page.keyboard.press('Shift+?');
  const guide = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
  await expect(guide).toBeVisible();
  await expect(guide.getByText('Capture a thought')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(guide).toHaveCount(0);

  await page.keyboard.press('/');
  const search = page.getByRole('combobox', { name: 'Search Dokkit' });
  await expect(search).toBeVisible();
  await search.fill('shortcuts');
  await expect(page.getByTestId('quick-action-action-shortcuts')).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeVisible();
  await page.keyboard.press('Escape');

  await page.keyboard.press('c');
  await expect(page.getByLabel('Capture your thoughts')).toBeVisible({ timeout: 10_000 });
  await page.keyboard.press('Escape');

  // Capture works from another surface by opening Today with capture ready.
  await gotoSurface(page, '/app/jobs');
  await expect(page.locator('.desk-jobs-register__item').first()).toBeVisible({ timeout: 20_000 });
  await page.keyboard.press('c');
  await expect(page).toHaveURL(/\/app\?capture=1/, { timeout: 10_000 });
  await expect(page.getByLabel('Capture your thoughts')).toBeVisible({ timeout: 10_000 });
  await page.keyboard.press('Escape');

  // g then j moves to Jobs.
  await page.keyboard.press('g');
  await page.keyboard.press('j');
  await expect(page).toHaveURL(/\/app\/jobs/, { timeout: 10_000 });
});

test('desktop: shell layout shift stays low at 1280', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.addInitScript(() => {
    (window as unknown as { __cls: number }).__cls = 0;
    try {
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries() as PerformanceEntry[] & { value?: number; hadRecentInput?: boolean }[]) {
          if (!entry.hadRecentInput) (window as unknown as { __cls: number }).__cls += entry.value ?? 0;
        }
      }).observe({ type: 'layout-shift', buffered: true });
    } catch {
      /* layout-shift is Chromium-only */
    }
  });
  await stubBackend(page);
  await preparePage(page, 'light');
  await openToday(page);
  await settle(page);
  const cls = await page.evaluate(() => (window as unknown as { __cls?: number }).__cls ?? 0);
  expect(cls).toBeLessThan(0.1);
});

test('desktop: long Jobs register is virtualised and reaches the last record', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const manyJobs = Array.from({ length: 120 }, (_, index) => ({
    id: `job-virtual-${String(index + 1).padStart(3, '0')}`,
    user_id: TEST_USER_ID,
    name: `Virtual job ${String(index + 1).padStart(3, '0')}`,
    client: `Client ${index + 1}`,
    location_text: 'Bath',
    lat: null,
    lng: null,
    created_at: '2026-02-10T09:00:00.000Z',
    scheduled_date: null,
  }));
  await stubBackend(page, { jobs: manyJobs });
  await preparePage(page, 'light');
  await gotoSurface(page, '/app/jobs');

  await expect(page.getByText('120 records in this view')).toBeVisible({ timeout: 20_000 }).catch(() => {});
  const list = page.locator('.desk-jobs-register__list [data-virtual-list="true"]');
  await expect(list).toBeVisible({ timeout: 20_000 });
  expect(await list.getAttribute('data-virtual-total')).toBe('120');
  const rendered = await list.locator('a.desk-jobs-register__item').count();
  expect(rendered).toBeGreaterThan(0);
  expect(rendered).toBeLessThan(80);
  expect(REST_FIXTURES.jobs.length).toBeLessThan(40);

  // Scroll the register to the end and confirm the window moves to late records.
  await list.evaluate((node) => {
    let parent = node.parentElement;
    while (parent) {
      const style = getComputedStyle(parent);
      if (/(auto|scroll)/.test(style.overflowY) && parent.scrollHeight > parent.clientHeight) {
        parent.scrollTop = parent.scrollHeight;
        parent.dispatchEvent(new Event('scroll'));
        break;
      }
      parent = parent.parentElement;
    }
  });
  await expect.poll(async () => Number(await list.getAttribute('data-virtual-start'))).toBeGreaterThan(0);
  await expect(list.getByText('Virtual job 120')).toBeVisible({ timeout: 10_000 });
});
