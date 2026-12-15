import { test, expect } from '@playwright/test';
import { preparePage, TEST_USER_ID } from './support/session';
import { stubBackend, gotoSurface } from './support/app';

/**
 * Today layer evidence.
 *
 * The day must answer four questions at both widths: which day is this, how
 * much time is committed and left, what fixed commitments occupy the day, and
 * what work comes next. Capture stays the frame's single entry.
 */

const TODAY_MEETINGS = [
  {
    id: 'm1000000-0000-4000-8000-000000000010',
    user_id: TEST_USER_ID,
    text: 'Survey with the Bramble builder',
    kind: 'meeting',
    status: 'planned',
    duration_mins: 45,
    start_time: '2026-03-02T09:30:00.000Z',
    source: 'planned',
    job_id: 'a1000000-0000-4000-8000-000000000001',
    location_text: 'Bramble Close, Bath',
    lat: 51.3811,
    lng: -2.359,
    notes: null,
    updated_at: '2026-03-01T09:00:00.000Z',
  },
  {
    id: 'm1000000-0000-4000-8000-000000000011',
    user_id: TEST_USER_ID,
    text: 'Quote review — Ashworth',
    kind: 'meeting',
    status: 'planned',
    duration_mins: 30,
    start_time: '2026-03-02T14:00:00.000Z',
    source: 'planned',
    job_id: 'a1000000-0000-4000-8000-000000000002',
    location_text: 'Ashworth Road, Bath',
    lat: 51.3851,
    lng: -2.3645,
    notes: null,
    updated_at: '2026-03-01T09:00:00.000Z',
  },
];

test.beforeEach(async ({ page }) => {
  await stubBackend(page, { meetings: TODAY_MEETINGS, calendar_events: [] });
  await preparePage(page, 'light');
});

async function boxY(page: import('@playwright/test').Page, text: string | RegExp) {
  const box = await page.getByText(text).first().boundingBox();
  expect(box, `no box for ${String(text)}`).not.toBeNull();
  return box!.y;
}

test('phone: day identity, capacity, fixed commitments, next work', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await gotoSurface(page, '/app');

  // Which day.
  await expect(page.getByRole('heading', { name: 'Today' }).first()).toBeVisible();
  await expect(page.getByText('Monday, 2 Mar').first()).toBeVisible();

  // How much time is committed and left.
  const header = page.getByTestId('today-instrument');
  await expect(header).toBeVisible();
  await expect(header.getByTestId('today-capacity-gauge')).toBeVisible();
  await expect(header.getByText('Committed')).toBeVisible();
  await expect(header.getByText('Workday left')).toBeVisible();

  // Fixed commitments appear on the timeline at their time.
  const commitment = page.getByText('Survey with the Bramble builder').first();
  await expect(commitment).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText('Quote review — Ashworth').first()).toBeVisible();

  // Work is present, and the morning commitment sits after the 9a task but
  // before the midday task: fixed time orders the day.
  const firstTask = page.getByText('Site visit — Bramble Close bathroom').first();
  await expect(firstTask).toBeVisible();
  const midday = page.getByText('Collect tiles from the yard').first();
  await expect(midday).toBeVisible();
  expect(await boxY(page, 'Site visit — Bramble Close bathroom')).toBeLessThan(
    await boxY(page, 'Survey with the Bramble builder')
  );
  expect(await boxY(page, 'Survey with the Bramble builder')).toBeLessThan(
    await boxY(page, 'Collect tiles from the yard')
  );

  // One capture entry, owned by the frame.
  await expect(page.locator('[data-testid="surface-capture-primary"]')).toHaveCount(1);
});

test('phone: the capture control never sits over the first task row', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await gotoSurface(page, '/app');

  const capture = page.locator('[data-testid="surface-capture-primary"]');
  await expect(capture).toBeVisible({ timeout: 20_000 });
  const firstTask = page
    .locator('.today-period-board__task-row')
    .filter({ hasText: 'Site visit — Bramble Close bathroom' })
    .first();
  await expect(firstTask).toBeVisible({ timeout: 20_000 });
  const workspace = page.locator('.experience-mobile-frame__workspace');
  const captureBox = await capture.boundingBox();
  const taskBox = await firstTask.boundingBox();
  const workspaceBox = await workspace.boundingBox();
  expect(captureBox).not.toBeNull();
  expect(taskBox).not.toBeNull();
  expect(workspaceBox).not.toBeNull();
  // The scrolling workspace ends above the capture control, so no row can paint
  // under it even when the first task is partly scrolled at the fold.
  expect(workspaceBox!.y + workspaceBox!.height).toBeLessThanOrEqual(captureBox!.y + 1);
  const visibleTop = Math.max(taskBox!.y, workspaceBox!.y);
  const visibleBottom = Math.min(taskBox!.y + taskBox!.height, workspaceBox!.y + workspaceBox!.height);
  const overlaps =
    visibleBottom > visibleTop &&
    captureBox!.x < taskBox!.x + taskBox!.width &&
    captureBox!.x + captureBox!.width > taskBox!.x &&
    captureBox!.y < visibleBottom &&
    captureBox!.y + captureBox!.height > visibleTop;
  expect(overlaps).toBe(false);
});

test('wide: the day header states the same read and numbers', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await gotoSurface(page, '/app');

  const header = page.getByRole('banner', { name: 'Today context' });
  await expect(header).toBeVisible({ timeout: 20_000 });
  await expect(header.getByRole('heading', { name: 'Today' })).toBeVisible();
  await expect(header.getByText('Monday, 2 Mar')).toBeVisible();

  // Committed and remaining time are stated, not only drawn.
  await expect(header.getByLabel('Committed demand and remaining workday time')).toBeVisible();
  const text = await header.innerText();
  expect(text).toMatch(/committed/i);
  expect(text).toMatch(/workday left/i);
  expect(text).toMatch(/room|clear|on track|tight/i);

  // The same fixed commitment is on the day board, with work after it.
  await expect(page.getByText('Survey with the Bramble builder').first()).toBeVisible({
    timeout: 20_000,
  });
  await expect(page.getByText('Site visit — Bramble Close bathroom').first()).toBeVisible();
  await expect(page.locator('[data-testid="surface-capture-primary"]')).toHaveCount(1);
});

test('phone: Today commitment edit has at least a 44px tap area', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await stubBackend(page, { meetings: TODAY_MEETINGS, calendar_events: [] });
  await preparePage(page, 'light');
  await gotoSurface(page, '/app');
  const edit = page.locator('.today-period-board__commitment-edit').first();
  await expect(edit).toBeAttached({ timeout: 20_000 });
  await edit.scrollIntoViewIfNeeded();
  await expect(edit).toBeVisible();
  const area = await edit.evaluate((node) => {
    const style = getComputedStyle(node, '::after');
    return {
      content: style.content,
      width: Math.max(Number.parseFloat(style.width) || 0, Number.parseFloat(style.minWidth) || 0),
      height: Math.max(Number.parseFloat(style.height) || 0, Number.parseFloat(style.minHeight) || 0),
      pointerEvents: style.pointerEvents,
    };
  });
  expect(area.content).not.toBe('none');
  expect(area.width).toBeGreaterThanOrEqual(44);
  expect(area.height).toBeGreaterThanOrEqual(44);
  expect(area.pointerEvents).not.toBe('none');
});

test('phone: the active timer title shows in full without an ellipsis', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await stubBackend(page);
  await preparePage(page, 'light');
  await gotoSurface(page, '/app');

  const title = page.locator('.dokkit-player-title').first();
  await expect(title).toBeVisible({ timeout: 20_000 });
  await expect(title).toHaveText('Site visit — Bramble Close bathroom');
  const metrics = await title.evaluate((node) => {
    const style = getComputedStyle(node);
    return {
      scrollWidth: node.scrollWidth,
      clientWidth: node.clientWidth,
      textOverflow: style.textOverflow,
    };
  });
  expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.clientWidth + 1);
  expect(metrics.textOverflow).not.toBe('ellipsis');
});

test('phone: Today information labels are at least 11px', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await stubBackend(page);
  await preparePage(page, 'light');
  await gotoSurface(page, '/app');
  await expect(page.locator('.today-next-commitment__label').first()).toBeVisible({ timeout: 20_000 });
  const sizes = await page.evaluate(() =>
    ['.today-next-commitment__label', '.today-period-board__commitment-kind']
      .map((selector) => document.querySelector(selector))
      .filter((node): node is Element => node !== null)
      .map((node) => Number.parseFloat(getComputedStyle(node).fontSize))
  );
  expect(sizes.length).toBeGreaterThan(0);
  for (const size of sizes) expect(size).toBeGreaterThanOrEqual(11);
});
