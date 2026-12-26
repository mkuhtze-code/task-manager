import { test, expect, type Page } from '@playwright/test';
import { preparePage } from './support/session';
import { stubBackend, gotoSurface } from './support/app';

/**
 * Desktop experience pass.
 *
 * Covers Today's timeline + context pane layout across desktop widths, the
 * URL-backed task detail pane (refresh, browser Back, focus return), keyboard
 * flow in Today and the workspace registers, Jobs and Meetings list/detail
 * panes, and reduced-motion behaviour.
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

async function openTaskDetail(page: Page, text: string) {
  const row = taskRow(page, text);
  await row.scrollIntoViewIfNeeded();
  await row.click();
  const sheet = page.getByTestId('today-task-action-sheet');
  if (!(await sheet.isVisible().catch(() => false))) {
    await page.waitForTimeout(150);
    await row.click();
  }
  await sheet.waitFor({ timeout: 5_000 });
  await page.getByRole('button', { name: 'Edit task details' }).click();
  await expect(page.getByRole('region', { name: 'Task detail', exact: true })).toBeVisible({ timeout: 10_000 });
}

function intersects(a: { x: number; y: number; width: number; height: number }, b: { x: number; y: number; width: number; height: number }) {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

test('desktop: Today uses the timeline plus a context pane at 1280 through 2560', async ({ page }) => {
  test.setTimeout(120_000);
  await stubBackend(page);
  await preparePage(page, 'light');

  const viewports = [
    { width: 1280, height: 800 },
    { width: 1440, height: 900 },
    { width: 1728, height: 1000 },
    { width: 1920, height: 1080 },
    { width: 2560, height: 1300 },
  ];

  for (const viewport of viewports) {
    await page.setViewportSize(viewport);
    await openToday(page);

    const board = page.locator('.today-period-board');
    const pane = page.getByTestId('today-context-pane');
    await expect(pane).toBeVisible();
    await expect(pane.getByRole('heading', { name: /What.s next/ })).toBeVisible();
    await expect(pane.getByRole('heading', { name: 'Coming up' })).toBeVisible();
    await expect(pane.getByRole('heading', { name: 'Open work', exact: true })).toBeVisible();
    await expect(pane.locator('.today-context-pane__work-row').first()).toBeVisible();

    const boardBox = await board.boundingBox();
    const paneBox = await pane.boundingBox();
    expect(boardBox).not.toBeNull();
    expect(paneBox).not.toBeNull();
    // Side by side: the context pane starts at or after the timeline's right edge.
    expect(paneBox!.x).toBeGreaterThanOrEqual(boardBox!.x + boardBox!.width - 1);
    expect(paneBox!.x + paneBox!.width).toBeLessThanOrEqual(viewport.width + 1);
    expect(paneBox!.height).toBeGreaterThan(280);
    expect(boardBox!.width).toBeGreaterThan(560);

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(1);

    // The floating Capture control must not cover interactive context-pane rows.
    const fab = await page.locator('[data-testid="surface-capture-primary"]').boundingBox();
    if (fab) {
      const rowBoxes = await pane
        .locator('.today-context-pane__work-row, .today-context-pane__open, .today-context-pane__commitment')
        .evaluateAll((nodes) => nodes.map((node) => {
          const rect = node.getBoundingClientRect();
          return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
        }));
      for (const rect of rowBoxes) {
        // Only the part inside the scrollable pane is visible on screen.
        const visible = {
          x: rect.x,
          y: Math.max(rect.y, paneBox!.y),
          width: rect.width,
          height: Math.max(0, Math.min(rect.y + rect.height, paneBox!.y + paneBox!.height) - Math.max(rect.y, paneBox!.y)),
        };
        if (visible.height > 1 && visible.y < viewport.height && visible.y + visible.height > 0) {
          expect(intersects(visible, fab)).toBe(false);
        }
      }
    }
  }

  await page.setViewportSize({ width: 1440, height: 900 });
  await openToday(page);
  await expect(page).toHaveScreenshot('today-context-pane-1440.png');
});

test('phone: Today stays single column with no desktop context pane', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await stubBackend(page);
  await preparePage(page, 'light');
  await openToday(page);
  await expect(page.getByTestId('today-context-pane')).toHaveCount(0);
  const boardBox = await page.locator('.today-period-board').boundingBox();
  expect(boardBox).not.toBeNull();
  expect(boardBox!.width).toBeLessThanOrEqual(390);
});

test('desktop: task detail pane is URL-backed, survives refresh, and Back or Escape closes it', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await stubBackend(page);
  await preparePage(page, 'light');
  await openToday(page);

  await openTaskDetail(page, 'Order oak skirting');
  const openedUrl = new URL(page.url());
  expect(openedUrl.searchParams.get('task')).toBe('t1000000-0000-4000-8000-000000000003');
  expect(openedUrl.searchParams.get('open')).toBe('1');
  // The selected row is highlighted and the context pane gives way to the detail pane.
  await expect(page.locator('.today-period-board__task-line.is-focused')).toHaveCount(1);
  await expect(page.getByTestId('today-context-pane')).toBeHidden();

  // Refresh keeps the pane open.
  await page.reload({ waitUntil: 'load' });
  await expect(page.getByRole('region', { name: 'Task detail', exact: true })).toBeVisible({ timeout: 20_000 });
  await expect(page).toHaveURL(/task=t1000000-0000-4000-8000-000000000003/);

  // Browser Back closes the refreshed pane and brings the context pane back.
  await page.goBack();
  await expect(page.getByRole('region', { name: 'Task detail', exact: true })).toHaveCount(0);
  await expect(page).not.toHaveURL(/open=1/);
  await expect(page.getByTestId('today-context-pane')).toBeVisible();
});

test('desktop: Today arrow keys open and move the detail pane, Escape closes it', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await stubBackend(page);
  await preparePage(page, 'light');
  await openToday(page);

  await page.locator('.today-period-board__task-row').first().focus();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('region', { name: 'Task detail', exact: true })).toBeVisible({ timeout: 10_000 });
  const firstTask = new URL(page.url()).searchParams.get('task');
  expect(firstTask).toBeTruthy();

  await page.keyboard.press('ArrowDown');
  await expect.poll(async () => new URL(page.url()).searchParams.get('task')).not.toBe(firstTask);
  const secondTask = new URL(page.url()).searchParams.get('task');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('region', { name: 'Task detail', exact: true })).toHaveCount(0);
  await expect(page).not.toHaveURL(/open=1/);
  // Focus returns to the row of the task that was open.
  await expect.poll(async () =>
    page.evaluate((id) => Boolean(document.activeElement?.closest(`[data-task-id="${id}"]`)), secondTask)
  ).toBe(true);
  await expect(page.getByTestId('today-context-pane')).toBeVisible();
});

test('desktop: Jobs and Meetings keep list plus detail panes with active row highlight and Back', async ({ page }) => {
  test.setTimeout(120_000);
  await stubBackend(page);
  await preparePage(page, 'light');

  for (const viewport of [
    { width: 1280, height: 800 },
    { width: 1440, height: 900 },
    { width: 1920, height: 1080 },
  ]) {
    await page.setViewportSize(viewport);

    // Jobs list → detail keeps the register and the inspector beside the canvas.
    await gotoSurface(page, '/app/jobs');
    const jobRows = page.locator('a.desk-jobs-register__item');
    await expect(jobRows.first()).toBeVisible({ timeout: 20_000 });
    await jobRows.first().click();
    await expect(page).toHaveURL(/\/app\/jobs\/[^/]+$/);
    const activeJob = page.locator('.desk-job-navigator__job.is-active');
    await expect(activeJob).toBeVisible({ timeout: 20_000 });
    await expect(activeJob).toHaveAttribute('aria-current', 'page');
    const main = await page.locator('.desk-workspace__main').boundingBox();
    const inspector = await page.locator('.desk-workspace__inspector').boundingBox();
    const navigator = await page.locator('.desk-workspace__navigator').boundingBox();
    expect(main && inspector && navigator).toBeTruthy();
    expect(inspector!.x).toBeGreaterThanOrEqual(main!.x + main!.width - 1);
    expect(main!.x).toBeGreaterThanOrEqual(navigator!.x + navigator!.width - 1);
    expect(inspector!.x + inspector!.width).toBeLessThanOrEqual(viewport.width + 1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
    await page.goBack();
    await expect(page).toHaveURL(/\/app\/jobs$/);
    await expect(jobRows.first()).toBeVisible({ timeout: 20_000 });
  }

  // Jobs register arrow keys move focus and Enter opens the focused row.
  await page.setViewportSize({ width: 1440, height: 900 });
  await gotoSurface(page, '/app/jobs');
  const jobRows = page.locator('a.desk-jobs-register__item');
  await expect(jobRows.first()).toBeVisible({ timeout: 20_000 });
  await jobRows.first().focus();
  await page.keyboard.press('ArrowDown');
  const href = await page.evaluate(() => (document.activeElement as HTMLAnchorElement | null)?.getAttribute('href') ?? '');
  expect(href).toMatch(/^\/app\/jobs\/.+/);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(new RegExp(`${href}$`));

  // Meetings list → detail highlights the active meeting and keeps three panes.
  await gotoSurface(page, '/app/meetings');
  const meetingRows = page.locator('a.desk-meetings-register__item');
  await expect(meetingRows.first()).toBeVisible({ timeout: 20_000 });
  await meetingRows.first().click();
  await expect(page).toHaveURL(/\/app\/meetings\/[^/]+$/);
  const mNavigator = page.locator('.desk-meeting-navigator');
  await expect(mNavigator).toBeVisible({ timeout: 20_000 });
  const mMain = await page.locator('.desk-workspace__main').boundingBox();
  const mInspector = await page.locator('.desk-workspace__inspector').boundingBox();
  expect(mMain && mInspector).toBeTruthy();
  expect(mInspector!.x).toBeGreaterThanOrEqual(mMain!.x + mMain!.width - 1);

  // Related meetings highlight the active one; with no siblings the navigator says so.
  const navItems = mNavigator.locator('.desk-meeting-navigator__item');
  if ((await navItems.count()) > 0) {
    await expect(mNavigator.locator('.desk-meeting-navigator__item.is-active')).toHaveCount(1);
    await expect(mNavigator.locator('.desk-meeting-navigator__item.is-active')).toHaveAttribute('aria-current', 'page');
  } else {
    await expect(mNavigator.locator('.desk-meeting-navigator__empty')).toBeVisible();
  }
  await page.goBack();
  await expect(page).toHaveURL(/\/app\/meetings$/);
  await expect(meetingRows.first()).toBeVisible({ timeout: 20_000 });
});

test('desktop: reduced motion turns off the new pane and row transitions', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 1440, height: 900 });
  await stubBackend(page);
  await preparePage(page, 'light');
  await openToday(page);
  const pane = page.getByTestId('today-context-pane');
  const animation = await pane.evaluate((node) => getComputedStyle(node).animationName);
  expect(animation).toBe('none');
  const rowTransition = await pane
    .locator('.today-context-pane__work-row')
    .first()
    .evaluate((node) => getComputedStyle(node).transitionDuration);
  for (const part of rowTransition.split(',')) {
    expect(Number.parseFloat(part)).toBeLessThanOrEqual(0.001);
  }
});

