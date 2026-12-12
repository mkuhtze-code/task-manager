import { test, expect, type Page } from '@playwright/test';
import { preparePage, TEST_USER_ID } from './support/session';
import { stubBackend, gotoSurface, settleChrome } from './support/app';

/**
 * PR 8 — persistence and offline recovery.
 *
 * Two kinds of evidence:
 *   1. A queued change is real. A forced write failure on Jobs keeps the Job on
 *      this device, says so, and replays it when the server returns.
 *   2. Pending, failed and retry are true for every mutation family. The queue
 *      is seeded with one task, job, meeting and travel change; a forced write
 *      failure leaves all four kept and reported, and Retry sync clears them.
 * A capture draft is local text: it survives a reload.
 */

const QUEUE_KEY = `dokkit.offline.queue.v1:${TEST_USER_ID}`;

async function failServerWrites(page: Page, state: { failing: boolean }) {
  await page.route('**/rest/v1/**', async (route) => {
    const method = route.request().method();
    if (state.failing && method !== 'GET' && method !== 'HEAD') {
      await route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({ message: 'storage unavailable' }),
      });
      return;
    }
    await route.fallback();
  });
}

async function seedOneChangePerFamily(page: Page) {
  await page.evaluate(
    ({ userId, key }) => {
      const now = new Date().toISOString();
      const rows = [
        ['task', 't3000000-0000-4000-8000-000000000001'],
        ['job', 'j3000000-0000-4000-8000-000000000001'],
        ['meeting', 'm3000000-0000-4000-8000-000000000001'],
        ['travel', 'a3000000-0000-4000-8000-000000000001'],
      ].map(([entity, id], index) => ({
        id: `sync-seed-${index}`,
        clientOpId: `seed-${entity}`,
        userId,
        entity,
        action: 'update',
        entityId: id,
        payload: { id, user_id: userId },
        createdAt: now,
        attempts: 0,
        lastError: null,
        status: 'pending',
      }));
      localStorage.setItem(key, JSON.stringify(rows));
    },
    { userId: TEST_USER_ID, key: QUEUE_KEY }
  );
}

test('a forced write failure keeps the Job on this device, then replays it', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await stubBackend(page);
  const server = { failing: true };
  await failServerWrites(page, server);
  await preparePage(page, 'light');

  await gotoSurface(page, '/app/jobs');
  await page.getByTestId('jobs-create-primary').click();
  await page.locator('#new-job-name').fill('Kestrel roof survey');
  await page.getByRole('button', { name: 'Create job' }).click();

  const notice = page.locator('[data-persistence-notice="jobs"]');
  await expect(notice).toContainText(/saved on this device/i);
  await expect(page.locator('[data-pending-sync="jobs"]')).toContainText('Kestrel roof survey');

  // The immediate replay also fails, so the chrome says so and offers Retry.
  await expect(page.getByRole('status').filter({ hasText: /Couldn't sync 1 change/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Retry sync' })).toBeVisible();

  server.failing = false;
  await page.getByRole('button', { name: 'Retry sync' }).click();

  await expect(page.getByRole('button', { name: 'Retry sync' })).toHaveCount(0);
  await expect(page.locator('[data-pending-sync="jobs"]')).toHaveCount(0);
  await expect(page.locator('body')).not.toContainText(/Couldn't sync/i);
});

test('pending, failed and retry are true for every mutation family', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await stubBackend(page);
  const server = { failing: true };
  await failServerWrites(page, server);
  await preparePage(page, 'light');

  await gotoSurface(page, '/app/jobs');
  await seedOneChangePerFamily(page);
  await page.reload();
  await settleChrome(page, true);

  const bar = page.getByRole('status').filter({ hasText: /change/ });
  await expect(bar).toContainText(/Couldn't sync 4 changes/);
  await expect(page.getByRole('button', { name: 'Retry sync' })).toBeVisible();

  // Nothing was dropped: four changes are still on the queue.
  const kept = await page.evaluate((key) => {
    const rows = JSON.parse(localStorage.getItem(key) ?? '[]') as Array<{ status: string }>;
    return rows.map((row) => row.status).sort();
  }, QUEUE_KEY);
  expect(kept).toEqual(['failed', 'failed', 'failed', 'failed']);

  server.failing = false;
  await page.getByRole('button', { name: 'Retry sync' }).click();

  await expect(page.getByRole('button', { name: 'Retry sync' })).toHaveCount(0);
  await expect(page.locator('body')).not.toContainText(/Couldn't sync/i);
  const recovered = await page.evaluate((key) => {
    const rows = JSON.parse(localStorage.getItem(key) ?? '[]') as Array<{ status: string }>;
    return rows.filter((row) => row.status !== 'done');
  }, QUEUE_KEY);
  expect(recovered).toEqual([]);
});

test('a capture draft survives a reload', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await stubBackend(page);
  await preparePage(page, 'light');
  await gotoSurface(page, '/app');
  await settleChrome(page, true);

  await page.getByRole('button', { name: 'Capture' }).first().click();
  const composer = page.getByLabel('Capture your thoughts');
  await composer.fill('Call the supplier about Friday');
  await page.waitForTimeout(700);
  await page.reload();
  await settleChrome(page, true);

  await page.getByRole('button', { name: 'Capture' }).first().click();
  await expect(page.getByLabel('Capture your thoughts')).toHaveValue(
    'Call the supplier about Friday'
  );
});
