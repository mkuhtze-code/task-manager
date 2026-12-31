import { test, expect } from '@playwright/test';
import { preparePage } from './support/session';
import { stubBackend, gotoSurface } from './support/app';

/**
 * App frame contract.
 *
 * The frame owns one navigation spine, one capture entry and one selected
 * state. These checks run at phone (390) and wide (1440) widths, because the
 * dock and the rail are two presentations of the same spine, not two products.
 */

test.beforeEach(async ({ page }) => {
  await stubBackend(page);
  await preparePage(page, 'light');
});

test('phone: one dock, one capture entry, four stable tabs', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await gotoSurface(page, '/app');

  const docks = page.locator('[data-instrument-dock]');
  await expect(docks).toHaveCount(1);
  const dock = docks.first();
  await expect(dock).toBeVisible();

  const tabs = dock.getByRole('tab');
  await expect(tabs).toHaveCount(4);
  await expect(page.getByRole('tab', { name: 'Today' })).toHaveAttribute('aria-selected', 'true');

  // 44px-class targets and a dock that sits fully inside the viewport.
  const tabHeights = await tabs.evaluateAll((nodes) =>
    nodes.map((node) => node.getBoundingClientRect().height)
  );
  for (const height of tabHeights) expect(height).toBeGreaterThanOrEqual(44);
  const dockBox = await dock.boundingBox();
  expect(dockBox).not.toBeNull();
  expect(dockBox!.y + dockBox!.height).toBeLessThanOrEqual(844 + 1);

  // One capture control, and the content can scroll clear of it above the dock.
  const capture = page.locator('[data-testid="surface-capture-primary"]');
  await expect(capture).toHaveCount(1);
  await expect(capture).toBeVisible();
  await expect(capture).toHaveText(/Capture/);
  const clearance = await page
    .locator('.experience-mobile-frame__workspace')
    .evaluate((node) => Number.parseFloat(getComputedStyle(node).paddingBottom));
  expect(clearance).toBeGreaterThanOrEqual(150);

  // Jobs owns its create action in the instrument, so the frame adds no second one.
  await page.getByRole('tab', { name: /^Jobs/ }).click();
  await page.waitForURL((url) => url.pathname === '/app/jobs');
  await expect(page.getByRole('tab', { name: /^Jobs/ })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('tab', { name: 'Today' })).toHaveAttribute('aria-selected', 'false');
  await expect(page.getByText('Every job')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('button', { name: /New job/i }).first()).toBeVisible();
  await expect(capture).toHaveCount(0);
});

test('phone: a team adds a Today header control, not a fifth dock tab', async ({ page }) => {
  await stubBackend(page);
  await page.route('**/api/teams', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        teams: [{ teamId: 'team-1', teamName: 'Ashworth crew', role: 'owner' }],
      }),
    });
  });
  await preparePage(page, 'light');

  for (const width of [360, 390, 430]) {
    await page.setViewportSize({ width, height: 844 });
    await gotoSurface(page, '/app');

    const dock = page.locator('[data-instrument-dock]');
    await expect(dock).toBeVisible();
    const tabs = dock.getByRole('tab');
    await expect(tabs).toHaveCount(4);
    await expect(page.getByRole('tab', { name: 'Teams' })).toHaveCount(0);

    const tabBoxes = await tabs.evaluateAll((nodes) =>
      nodes.map((node) => {
        const rect = node.getBoundingClientRect();
        return { top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right, height: rect.height };
      })
    );
    for (const box of tabBoxes) {
      expect(Math.abs(box.top - tabBoxes[0].top)).toBeLessThanOrEqual(1);
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(box.left).toBeGreaterThanOrEqual(0);
      expect(box.right).toBeLessThanOrEqual(width + 1);
    }

    const dockBox = await dock.boundingBox();
    expect(dockBox).not.toBeNull();
    expect(dockBox!.height).toBeLessThanOrEqual(100);
    const capture = page.locator('[data-testid="surface-capture-primary"]');
    await expect(capture).toHaveCount(1);
    const captureBox = await capture.boundingBox();
    expect(captureBox).not.toBeNull();
    expect(captureBox!.y + captureBox!.height).toBeLessThanOrEqual(dockBox!.y + 1);
    for (const box of tabBoxes) {
      const overlaps =
        captureBox!.x < box.right &&
        captureBox!.x + captureBox!.width > box.left &&
        captureBox!.y < box.bottom &&
        captureBox!.y + captureBox!.height > box.top;
      expect(overlaps).toBe(false);
    }

    const teamsLink = page.getByTestId('today-teams-control');
    await expect(teamsLink).toBeVisible();
    await expect(teamsLink).toHaveAttribute('href', /\/app\/teams$/);
    const linkBox = await teamsLink.boundingBox();
    expect(linkBox).not.toBeNull();
    expect(linkBox!.width).toBeGreaterThanOrEqual(44);
    expect(linkBox!.height).toBeGreaterThanOrEqual(44);
    expect(linkBox!.x).toBeGreaterThanOrEqual(0);
    expect(linkBox!.x + linkBox!.width).toBeLessThanOrEqual(width + 1);
    expect(linkBox!.y).toBeGreaterThanOrEqual(0);
    expect(linkBox!.y + linkBox!.height).toBeLessThanOrEqual(844);
  }

  await page.setViewportSize({ width: 390, height: 844 });
  await gotoSurface(page, '/app');
  await page.getByTestId('today-teams-control').click();
  await page.waitForURL((url) => url.pathname === '/app/teams');
});

test('phone: a queue route marks one current destination', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await gotoSurface(page, '/app/incoming');

  const dock = page.locator('[data-instrument-dock]');
  await expect(dock).toBeVisible();
  await expect(dock).toHaveAttribute('data-current-lens', 'none');

  for (const name of ['Today', 'Jobs', 'Meetings', 'Travel']) {
    await expect(page.getByRole('tab', { name: new RegExp(`^${name}`) })).toHaveAttribute(
      'aria-selected',
      'false'
    );
  }

  // The queue itself is the current destination, not Today.
  await expect(dock.locator('.ins-system-dock__incoming')).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('[data-testid="surface-capture-primary"]')).toHaveCount(0);
});

test('phone: permanent dock stays on Connections and Claude/MCP with Today current', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const path of ['/app/connections', '/app/integrations/claude']) {
    await gotoSurface(page, path);
    const dock = page.locator('[data-instrument-dock]');
    await expect(dock).toBeVisible();
    await expect(dock).toHaveAttribute('data-current-lens', 'today');
    await expect(dock.getByRole('tab', { name: /^Today/ })).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('.experience-mobile-frame')).toHaveClass(/experience-mobile-frame/);
    const workspace = page.locator('.experience-mobile-frame__workspace');
    const clearance = await workspace.evaluate((node) => Number.parseFloat(getComputedStyle(node).paddingBottom));
    const dockBox = await dock.boundingBox();
    expect(dockBox).not.toBeNull();
    expect(clearance, 'workspace clears the compact dock with a safe margin').toBeGreaterThanOrEqual(dockBox!.height + 10);
  }
});

test('phone landscape: permanent dock uses the compact 48px bar above content on Connections', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await gotoSurface(page, '/app/connections');
  const dock = page.locator('[data-instrument-dock]');
  await expect(dock).toBeVisible();
  await expect(page.locator('.experience-mobile-frame')).toHaveClass(/is-phone-landscape/);
  await expect(dock.getByRole('tab', { name: /^Today/ })).toHaveAttribute('aria-selected', 'true');
  const dockBox = await dock.boundingBox();
  expect(dockBox).not.toBeNull();
  expect(dockBox!.height).toBeLessThanOrEqual(60);
  expect(dockBox!.y + dockBox!.height).toBeLessThanOrEqual(390 + 1);
  const clearance = await page
    .locator('.experience-mobile-frame__workspace')
    .evaluate((node) => Number.parseFloat(getComputedStyle(node).paddingBottom));
  expect(clearance).toBeGreaterThanOrEqual(48);
});

test('phone: Connections has a working exit back and Done to Today', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await gotoSurface(page, '/app/connections');
  await expect(page.locator('[data-instrument-dock]')).toBeVisible();
  const back = page.getByRole('button', { name: 'Back', exact: true });
  await expect(back).toBeVisible();
  await back.click();
  await page.waitForURL((url) => url.pathname === '/app');

  await gotoSurface(page, '/app/connections');
  const done = page.getByRole('button', { name: 'Done', exact: true });
  await done.scrollIntoViewIfNeeded();
  await expect(done).toBeVisible();
  await done.click();
  await page.waitForURL((url) => url.pathname === '/app');
});

test('wide: one rail, one selected lens, reserved capture clearance', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await gotoSurface(page, '/app');

  await expect(page.locator('[data-instrument-dock]')).toBeHidden();
  await expect(page.locator('nav[aria-label="Products"]')).toHaveCount(1);
  const products = page.locator('nav[aria-label="Products"]');
  await expect(products).toBeVisible();
  await expect(products.getByRole('link', { name: 'Today' })).toHaveAttribute('aria-current', 'page');
  await expect(
    page.locator('.desk-sidebar').getByRole('link', { name: /Incoming/ })
  ).toHaveCount(1);
  await expect(products.getByRole('link', { name: 'Jobs' })).toHaveCount(1);

  const capture = page.locator('[data-testid="surface-capture-primary"]');
  await expect(capture).toHaveCount(1);
  await expect(capture).toBeVisible();
  const captureBox = await capture.boundingBox();
  expect(captureBox).not.toBeNull();
  expect(captureBox!.y + captureBox!.height).toBeLessThanOrEqual(900 + 1);

  const padding = await page
    .locator('.desk-main-body')
    .evaluate((node) => Number.parseFloat(getComputedStyle(node).paddingBottom));
  expect(padding).toBeGreaterThanOrEqual(72);
});

test('wide: a lens route keeps the rail and the page create action', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await gotoSurface(page, '/app/jobs');

  const products = page.locator('nav[aria-label="Products"]');
  await expect(products).toHaveCount(1);
  await expect(products.getByRole('link', { name: 'Jobs' })).toHaveAttribute('aria-current', 'page');
  await expect(products.getByRole('link', { name: 'Today' })).not.toHaveAttribute('aria-current', 'page');

  // Jobs owns create in its workspace header; the frame does not add a second one.
  await expect(page.locator('[data-testid="surface-capture-primary"]')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /New job/i }).first()).toBeVisible();
});
