import { test, expect, type Page } from '@playwright/test';
import { preparePage } from './support/session';
import { installStatefulBackend } from './support/statefulBackend';
import { gotoSurface, settleChrome } from './support/app';

/**
 * Guided walkthrough: one full phone-size run from Help "Try it" through a
 * saved capture, and one desktop run that turns the day dial and steps through.
 * Also checks the spotlight never covers the target, the popover stays inside
 * the viewport, progress saves to tutorial_progress, and Esc closes with focus
 * returned.
 */
const USER_SETTINGS = {
  work_start: '08:00',
  work_end: '16:00',
  work_days: [1, 2, 3, 4, 5],
  timezone: 'Pacific/Auckland',
  sort_mode: 'capacity_first',
  account_tier: 'premium',
  billing_status: 'active',
};

async function openWalkthrough(page: Page, path: string) {
  await preparePage(page, 'light');
  const backend = await installStatefulBackend(page, {
    user_settings: [USER_SETTINGS],
    tutorial_progress: [],
    tasks: [],
    jobs: [],
    meetings: [],
    calendar_events: [],
    trips: [],
    trip_days: [],
    activities: [],
  });
  await gotoSurface(page, path);
  await settleChrome(page, false);
  return backend;
}

async function expectPopoverInsideViewport(page: Page) {
  const box = await page.locator('[data-walkthrough-popover]').boundingBox();
  expect(box).not.toBeNull();
  const viewport = page.viewportSize()!;
  expect(box!.x).toBeGreaterThanOrEqual(7);
  expect(box!.y).toBeGreaterThanOrEqual(7);
  expect(box!.x + box!.width).toBeLessThanOrEqual(viewport.width - 7);
  expect(box!.y + box!.height).toBeLessThanOrEqual(viewport.height - 7);
}

test('phone: full guided capture walkthrough advances on real action and saves progress', async ({ page }) => {
  const backend = await openWalkthrough(page, '/app/help/tutorials/capture-anything');
  await page.locator('#step-open').getByRole('button', { name: 'Try it' }).click();
  await page.waitForURL(/\/app\/?\?.*walkthrough=capture-anything/);

  const popover = page.locator('[data-walkthrough-popover]');
  await expect(popover).toBeVisible();

  // Capture opened, which is the real action for step 1. The Nice beat moves
  // it on to typing.
  await expect(popover).toContainText('2 of 4', { timeout: 10_000 });
  await expect(popover).toContainText("Type 'call Julian'");
  await expect(page.locator('[data-walkthrough-spotlight]')).toBeVisible();
  await expectPopoverInsideViewport(page);

  // Typing is detected as the real action for step 2.
  await page.getByLabel('Capture your thoughts').fill('call Julian');
  await expect(popover).toContainText('3 of 4', { timeout: 10_000 });
  await expectPopoverInsideViewport(page);

  // Step 3 moves with Next.
  await popover.getByRole('button', { name: 'Next' }).click();
  await expect(popover).toContainText('4 of 4');
  await expect(popover).toContainText('Tap Add selected to Today');

  // The spotlight cut must leave the real button clickable through the overlay.
  const target = page.locator('[data-walkthrough="capture-commit"]');
  const targetBox = await target.boundingBox();
  const popBox = await popover.boundingBox();
  expect(targetBox).not.toBeNull();
  expect(popBox).not.toBeNull();
  const overlaps =
    targetBox!.x < popBox!.x + popBox!.width &&
    targetBox!.x + targetBox!.width > popBox!.x &&
    targetBox!.y < popBox!.y + popBox!.height &&
    targetBox!.y + targetBox!.height > popBox!.y;
  expect(overlaps).toBe(false);

  await page.getByRole('button', { name: 'Review day dump' }).click();
  const addSelected = page.getByRole('button', { name: /Add selected to Today \(1\)/ });
  await expect(addSelected).toBeEnabled({ timeout: 15_000 });
  await addSelected.click();

  // Saving the capture completes the last step and marks the tutorial done.
  await expect(page.locator('[data-walkthrough-done]')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('[data-walkthrough-done]')).toContainText('finished this walkthrough');
  await expect.poll(() => backend.rows('tutorial_progress').length).toBe(4);
  const savedSteps = backend.rows('tutorial_progress').map((row) => row.step_id).sort();
  expect(savedSteps).toEqual(['add', 'open', 'review', 'type']);

  await page.locator('[data-walkthrough-done]').getByRole('button', { name: 'Done' }).click();
  await expect(page.locator('[data-walkthrough-overlay]')).toHaveCount(0);
});

test('phone: keyboard arrows move, Esc closes and focus returns', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await openWalkthrough(page, '/app/help/tutorials/shape-your-day');

  const tryIt = page.locator('#step-start').getByRole('button', { name: 'Try it' });
  await tryIt.focus();
  await tryIt.click();
  await page.waitForURL(/\/app\/?\?.*walkthrough=shape-your-day/);
  const popover = page.locator('[data-walkthrough-popover]');
  await expect(popover).toContainText('1 of 5');

  // Scope the start step's real action away from the dial: arrow keys advance
  // and go back when focus is not in a typing field.
  await page.keyboard.press('ArrowRight');
  await expect(popover).toContainText('2 of 5');
  await page.keyboard.press('ArrowLeft');
  await expect(popover).toContainText('1 of 5');

  await page.keyboard.press('Escape');
  await expect(page.locator('[data-walkthrough-overlay]')).toHaveCount(0);
  await expect(page.locator('[data-walkthrough="day-dial"]')).toBeFocused();
});

test('desktop: guided day walkthrough turns the dial and finishes all five steps', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const backend = await openWalkthrough(page, '/app/help/tutorials/shape-your-day');

  await page.locator('#step-start').getByRole('button', { name: 'Try it' }).click();
  await page.waitForURL(/\/app\/?\?.*walkthrough=shape-your-day/);

  const popover = page.locator('[data-walkthrough-popover]');
  await expect(popover).toContainText('1 of 5');
  await expect(page.locator('[data-walkthrough-spotlight]')).toBeVisible();
  await expectPopoverInsideViewport(page);

  // Tapping the real ring is the dial action and advances by itself.
  await page.locator('[data-walkthrough="day-dial"]').click();
  await expect(popover).toContainText('2 of 5', { timeout: 10_000 });
  await expect(page.locator('.day-dial__card')).toBeVisible();
  await page.locator('.day-dial__close').click();

  // The rest move with Next on the real Today screen.
  for (const counter of ['3 of 5', '4 of 5', '5 of 5']) {
    await popover.getByRole('button', { name: 'Next' }).click();
    await expect(popover).toContainText(counter);
    await expectPopoverInsideViewport(page);
  }
  await popover.getByRole('button', { name: 'Next' }).click();

  await expect(page.locator('[data-walkthrough-done]')).toBeVisible();
  await expect.poll(() => backend.rows('tutorial_progress').length).toBe(5);
  expect(backend.rows('tutorial_progress').map((row) => row.step_id).sort()).toEqual([
    'close',
    'next',
    'rain',
    'start',
    'work',
  ]);
});

test('first-run offer starts the walkthrough on the real Today screen', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await preparePage(page, 'light');
  await page.addInitScript(() => {
    window.localStorage.setItem('dokkit:walkthrough-offer-v1', 'pending');
  });
  await installStatefulBackend(page, {
    user_settings: [{ ...USER_SETTINGS, onboarded: true }],
    tutorial_progress: [],
    tasks: [],
    jobs: [],
    meetings: [],
    calendar_events: [],
    trips: [],
    trip_days: [],
    activities: [],
  });
  await gotoSurface(page, '/app');
  await settleChrome(page, false);

  const offer = page.locator('[data-walkthrough-offer]');
  await expect(offer).toBeVisible({ timeout: 10_000 });
  await offer.getByRole('button', { name: 'Show me' }).click();

  const popover = page.locator('[data-walkthrough-popover]');
  await expect(popover).toContainText('1 of 4');
  await expect(popover).toContainText('Tap the Capture bar');
  await expect(page.locator('[data-walkthrough-spotlight]')).toBeVisible();
  expect(
    await page.evaluate(() => window.localStorage.getItem('dokkit:walkthrough-offer-v1')),
  ).toBe('started');

  await popover.getByRole('button', { name: 'Skip' }).click();
  await expect(page.locator('[data-walkthrough-overlay]')).toHaveCount(0);
  await expect(offer).toHaveCount(0);
});
