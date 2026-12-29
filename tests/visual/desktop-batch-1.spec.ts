import { test, expect, type Page } from '@playwright/test';
import { preparePage, AUTH_STORAGE_KEY, TEST_USER_ID } from './support/session';
import { stubBackend, gotoSurface, settle } from './support/app';

/**
 * Desktop batch 1 regressions.
 *
 * Each test reproduces one audited desktop issue that could not be seen by the
 * phone-first surface matrix: onboarding crash, signed-out chrome, admin
 * layout, task inspector placement, quick-switcher overlay and sidebar fit.
 */

const ONBOARDING_SETTINGS = {
  user_id: TEST_USER_ID,
  work_start: '08:00',
  work_end: '16:00',
  work_days: [1, 2, 3, 4, 5],
  timezone: 'Europe/London',
  onboarded: false,
};

function taskRow(page: Page, text: string) {
  return page
    .locator('.today-period-board__task-row')
    .filter({ has: page.locator('.today-period-board__task-copy > strong', { hasText: text }) })
    .first();
}

async function openTaskSheet(page: Page, text: string) {
  const row = taskRow(page, text);
  await row.scrollIntoViewIfNeeded();
  await row.click();
  const sheet = page.locator('[data-testid="today-task-action-sheet"]');
  if (!(await sheet.isVisible().catch(() => false))) {
    await page.waitForTimeout(150);
    await row.click();
  }
  await sheet.waitFor({ timeout: 5000 });
}

async function openToday(page: Page) {
  await gotoSurface(page, '/app');
  await page.locator('.today-period-board__task-row').first().waitFor({ timeout: 20_000 });
}

test('desktop: onboarded false renders onboarding without a hooks crash', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await stubBackend(page, { user_settings: [ONBOARDING_SETTINGS] });
  await preparePage(page, 'light');
  await gotoSurface(page, '/app');

  await expect(page.getByRole('heading', { name: 'Your day, out of your head.' })).toBeVisible({
    timeout: 20_000,
  });
  await expect(page.locator('.onboard-card')).toBeVisible();
  await expect(page.getByText(/Application error|Something went wrong/i)).toHaveCount(0);
  await expect(page.locator('.desk-sidebar')).toHaveCount(1);
});

test('desktop: signed-out login stands alone without sidebar, switcher or account controls', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await stubBackend(page);
  await preparePage(page, 'light');
  await page.addInitScript((key) => {
    try {
      window.localStorage.removeItem(key);
    } catch {
      /* storage unavailable */
    }
  }, AUTH_STORAGE_KEY);
  await gotoSurface(page, '/app');

  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('.auth-standalone')).toBeVisible();
  await expect(page.locator('.desk-shell')).toHaveCount(0);
  await expect(page.locator('.desk-sidebar')).toHaveCount(0);
  await expect(page.locator('.desk-quick-switcher')).toHaveCount(0);
  await expect(page.locator('nav[aria-label="Products"]')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Log out' })).toHaveCount(0);
  await expect(page.getByRole('navigation', { name: 'Settings' })).toHaveCount(0);

  const background = await page
    .locator('.auth-standalone')
    .evaluate((node) => getComputedStyle(node).backgroundColor);
  const bodyBackground = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  expect(background).toBe(bodyBackground);

  await settle(page);
  await expect(page).toHaveScreenshot('login-desktop.png');
});

test('desktop: admin owns its layout and stays readable at 1280, 1440 and 1920', async ({ page }) => {
  const overviewPayload = {
    generatedAt: '2026-03-02T09:00:00.000Z',
    overall: 'attention',
    overallLabel: 'Attention needed',
    overallDetail: '1 item needs attention.',
    topMetrics: [
      { key: 'accounts', label: 'Accounts', value: 12, display: '12', note: 'Total accounts' },
      { key: 'active', label: 'Active (7d)', value: 5, display: '5' },
      { key: 'errors', label: 'Errors (24h)', value: 1, display: '1', state: 'attention' },
      { key: 'signups', label: 'New (7d)', value: 2, display: '2' },
    ],
    signups: {
      series: [
        { date: '2026-03-01', value: 1 },
        { date: '2026-03-02', value: 1 },
      ],
      seriesLabel: 'Signups — last 30 days',
    },
    errorsByDay: { series: [], seriesLabel: 'Errors — last 14 days' },
    accounts: {
      total: 12,
      active: 5,
      terminated: 0,
      notOnboarded: 1,
      byTier: { trusted_tester: 1, free: 8, premium: 3 },
      newUsers7d: 2,
      newUsersPrev7d: 1,
      newUsers30d: 6,
      activeUsers7d: 5,
      recent: [{ id: 'u1', email: 'visual@dokkit.test', createdAt: '2026-03-01T10:00:00.000Z' }],
      recentChanges: [
        { id: 'u1', email: 'visual@dokkit.test', status: 'active', updatedAt: '2026-03-01T10:00:00.000Z' },
      ],
    },
    productAreas: [
      { key: 'today', name: 'Today', href: '/today', headline: '3', headlineLabel: 'tasks', metrics: [{ key: 'open', label: 'Open', value: 3, display: '3' }] },
      { key: 'jobs', name: 'Jobs', href: '/jobs', headline: '2', headlineLabel: 'jobs', metrics: [{ key: 'active', label: 'Active', value: 2, display: '2' }] },
      { key: 'meetings', name: 'Meetings', href: '/meetings', headline: '4', headlineLabel: 'meetings', metrics: [{ key: 'week', label: 'This week', value: 4, display: '4' }] },
      { key: 'travel', name: 'Travel', href: '/travel', headline: '1', headlineLabel: 'trips', metrics: [{ key: 'trips', label: 'Trips', value: 1, display: '1' }] },
      { key: 'thinking', name: 'Thinking', href: '/analytics', headline: '0', headlineLabel: 'notes', metrics: [{ key: 'notes', label: 'Notes', value: 0, display: '0' }] },
      { key: 'patterns', name: 'Patterns', href: '/analytics', headline: '2', headlineLabel: 'signals', metrics: [{ key: 'signals', label: 'Signals', value: 2, display: '2' }] },
    ],
    surfaces: { today: 5, jobs: 2, travel: 1 },
    system: {
      components: [
        { key: 'db', label: 'Database', state: 'operational', detail: 'Healthy' },
        { key: 'auth', label: 'Auth', state: 'operational', detail: 'Healthy' },
      ],
    },
    attention: [
      { severity: 'warning', title: '1 open feedback item', detail: 'Waiting for a reply.', href: '/admin/feedback' },
    ],
    activity: [
      {
        id: 'a1',
        type: 'account',
        title: 'New account',
        detail: 'visual@dokkit.test',
        timestamp: '2026-03-02T08:30:00.000Z',
        href: '/admin/users',
      },
    ],
    feedback: {
      total: 2,
      open: 1,
      replied: 1,
      recent: [
        {
          id: 'f1',
          label: 'Idea',
          message: 'Looks good',
          pageContext: 'Today',
          numberOfReplies: 0,
          createdAt: '2026-03-02T08:00:00.000Z',
        },
      ],
    },
    business: {
      stripe: { state: 'operational', detail: 'Configured', href: 'https://dashboard.stripe.com' },
      planned: ['Annual plans'],
    },
    infrastructure: [{ key: 'hosting', label: 'Hosting', state: 'operational', detail: 'Healthy' }],
    limitations: ['Revenue is estimated.'],
  };

  await stubBackend(page, { admins: [{ user_id: TEST_USER_ID }] });
  await page.route('**/api/admin/overview', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(overviewPayload),
    });
  });
  await page.route('**/api/admin/business', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        generatedAt: '2026-03-02T09:00:00.000Z',
        stripe: { configured: true, state: 'operational', detail: 'Stripe secret key present (test mode).', mode: 'test' },
        tiers: { free: 8, premium: 3, trusted_tester: 1 },
        subscriptions: { active: 3, trialing: 0, past_due: 0, canceled: 0, unpaid: 0, incomplete: 0, other: 0, total: 3 },
        estimatedMrrDisplay: '£18.00',
        estimatedMrrCents: 1800,
        currency: 'GBP',
        billingEvents7d: 4,
        failedPaymentsSignal: 0,
        attention: [],
      }),
    });
  });
  await preparePage(page, 'light');

  for (const width of [1280, 1440, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    await gotoSurface(page, '/app/admin');

    await expect(page.locator('.adm-shell')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText('Attention needed').first()).toBeVisible();
    await expect(page.locator('.desk-shell')).toHaveCount(0);
    await expect(page.locator('.desk-sidebar')).toHaveCount(0);
    await expect(page.locator('nav[aria-label="Products"]')).toHaveCount(0);

    const sidebarBox = await page.locator('.adm-sidebar-wrap').boundingBox();
    expect(sidebarBox).not.toBeNull();
    expect(sidebarBox!.width).toBeGreaterThanOrEqual(220);
    expect(sidebarBox!.x).toBeGreaterThanOrEqual(0);

    const mainBox = await page.locator('.adm-main').boundingBox();
    expect(mainBox).not.toBeNull();
    expect(mainBox!.x).toBeGreaterThanOrEqual(sidebarBox!.x + sidebarBox!.width - 1);
    expect(mainBox!.width).toBeGreaterThanOrEqual(900);

    const topbarBox = await page.locator('.adm-topbar').boundingBox();
    expect(topbarBox).not.toBeNull();
    expect(topbarBox!.width).toBeGreaterThanOrEqual(width - 1);

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth
    );
    expect(overflow).toBeLessThanOrEqual(1);

    await settle(page);
    await expect(page).toHaveScreenshot(`admin-overview-${width}.png`);
  }
});

test('desktop: edit task details opens in the right inspector beside the visible board', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await stubBackend(page);
  await preparePage(page, 'light');
  await openToday(page);
  await page.locator('.travel-aware-banner').waitFor({ state: 'visible', timeout: 20_000 });

  const row = taskRow(page, 'Order oak skirting');
  await openTaskSheet(page, 'Order oak skirting');
  await page.getByRole('button', { name: 'Edit task details' }).click();

  const detail = page.getByRole('region', { name: 'Task detail' });
  await expect(detail).toBeVisible();
  await expect
    .poll(async () => detail.evaluate((node) => node.parentElement === document.body))
    .toBe(true);

  const detailBox = await detail.boundingBox();
  expect(detailBox).not.toBeNull();
  expect(detailBox!.y).toBeGreaterThanOrEqual(0);
  expect(detailBox!.y + detailBox!.height).toBeLessThanOrEqual(900 + 1);
  expect(detailBox!.x).toBeGreaterThanOrEqual(0);
  expect(detailBox!.x + detailBox!.width).toBeLessThanOrEqual(1440 + 1);

  const rowBox = await row.boundingBox();
  expect(rowBox).not.toBeNull();
  expect(rowBox!.y).toBeGreaterThanOrEqual(0);
  expect(rowBox!.y + rowBox!.height).toBeLessThanOrEqual(900 + 1);
  expect(rowBox!.x + rowBox!.width).toBeLessThanOrEqual(detailBox!.x + 1);

  // Opening the pane can leave the scrolling day at a 2px scroll offset.
  await page.evaluate(() => {
    document.querySelectorAll<HTMLElement>('.desk-main-body').forEach((node) => {
      node.scrollTop = 0;
      node.scrollLeft = 0;
    });
  });
  await settle(page);
  await expect(page).toHaveScreenshot('task-detail-desktop-pane.png');
});

test('phone: edit task details still uses the bottom sheet', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await stubBackend(page);
  await preparePage(page, 'light');
  await openToday(page);

  await openTaskSheet(page, 'Order oak skirting');
  await page.getByRole('button', { name: 'Edit task details' }).click();
  await expect(page.locator('.td-sheet')).toBeVisible();
  await expect(page.locator('.desk-pane-detail')).toHaveCount(0);
});

test('desktop: quick switcher overlay is portalled to the body and covers the viewport', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await stubBackend(page);
  await preparePage(page, 'light');
  await openToday(page);

  await page.keyboard.press('Control+K');
  const search = page.getByRole('combobox', { name: 'Search Dokkit' });
  await expect(search).toBeVisible();

  const backdrop = page.locator('.desk-quick-switcher__backdrop');
  await expect(backdrop).toHaveCount(1);
  await expect
    .poll(async () => backdrop.evaluate((node) => node.parentElement === document.body))
    .toBe(true);

  const backdropBox = await backdrop.boundingBox();
  expect(backdropBox).not.toBeNull();
  expect(backdropBox!.x).toBeLessThanOrEqual(0);
  expect(backdropBox!.y).toBeLessThanOrEqual(0);
  expect(backdropBox!.width).toBeGreaterThanOrEqual(1440);
  expect(backdropBox!.height).toBeGreaterThanOrEqual(900);

  const dialog = page.getByRole('dialog', { name: 'Quick navigation' });
  const dialogBox = await dialog.boundingBox();
  expect(dialogBox).not.toBeNull();
  expect(dialogBox!.y).toBeGreaterThanOrEqual(0);
  expect(dialogBox!.y + dialogBox!.height).toBeLessThanOrEqual(900 + 1);

  const topAtBottom = await page.evaluate(() => {
    const node = document.elementFromPoint(1300, 700);
    return Boolean(node?.closest('.desk-quick-switcher__backdrop'));
  });
  expect(topAtBottom).toBe(true);

  await settle(page);
  await expect(page).toHaveScreenshot('quick-switcher-desktop.png');
});

test('desktop: sidebar has no test Layout control and remembers collapse', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await stubBackend(page);
  await preparePage(page, 'light');
  await openToday(page);

  const sidebar = page.locator('.desk-sidebar');
  await expect(sidebar).toBeVisible();
  await expect(sidebar.getByText(/Layout/)).toHaveCount(0);
  await expect(sidebar.getByRole('button', { name: /layout/i })).toHaveCount(0);

  const main = sidebar.getByRole('navigation', { name: 'Products' });
  await expect(main.getByRole('link', { name: /Today/ })).toBeVisible();
  await expect(main.getByRole('link', { name: 'Jobs', exact: true })).toBeVisible();
  await expect(main.getByRole('link', { name: 'Meetings', exact: true })).toBeVisible();
  await expect(main.getByRole('link', { name: 'Travel', exact: true })).toBeVisible();
  await expect(sidebar.getByRole('navigation', { name: 'More' }).getByRole('link', { name: /Incoming/ })).toBeVisible();
  await expect(sidebar.getByRole('navigation', { name: 'Account and settings' }).getByRole('link', { name: 'Account' })).toBeVisible();

  const wide = await sidebar.boundingBox();
  await sidebar.getByRole('button', { name: 'Collapse sidebar' }).click();
  await expect(sidebar).toHaveAttribute('data-collapsed', 'true');
  await expect.poll(async () => (await sidebar.boundingBox())?.width ?? 999).toBeLessThanOrEqual(70);
  const narrow = await sidebar.boundingBox();
  expect(narrow!.width).toBeLessThan(wide!.width);

  await page.reload({ waitUntil: 'load' });
  await page.locator('.desk-sidebar').waitFor();
  await expect(page.locator('.desk-sidebar')).toHaveAttribute('data-collapsed', 'true');
  await page.locator('.desk-sidebar').getByRole('button', { name: 'Expand sidebar' }).click();
  await expect(page.locator('.desk-sidebar')).toHaveAttribute('data-collapsed', 'false');
});

test('desktop: sidebar fits 800 and 900 heights with 44px rows and visible Tools', async ({ page }) => {
  await stubBackend(page);
  await preparePage(page, 'light');

  for (const viewport of [
    { width: 1440, height: 800 },
    { width: 1440, height: 900 },
    { width: 1280, height: 800 },
  ]) {
    await page.setViewportSize(viewport);
    await openToday(page);

    const sidebar = page.locator('.desk-sidebar');
    await expect(sidebar).toBeVisible();

    const scroll = await sidebar.evaluate((node) => ({
      scrollHeight: node.scrollHeight,
      clientHeight: node.clientHeight,
    }));
    expect(scroll.scrollHeight).toBeLessThanOrEqual(scroll.clientHeight + 1);

    const itemHeights = await page
      .locator('.desk-sidebar .desk-product-tab, .desk-sidebar .desk-nav-item')
      .evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().height));
    expect(itemHeights.length).toBeGreaterThan(0);
    for (const height of itemHeights) {
      expect(height).toBeGreaterThanOrEqual(44);
      expect(height).toBeLessThanOrEqual(48);
    }

    const tools = page.locator('.desk-sidebar-tools');
    await expect(tools).toBeVisible();
    const gear = tools.getByRole('button', { name: 'Settings and tools' });
    await expect(gear).toBeVisible();
    const gearBox = await gear.boundingBox();
    expect(gearBox).not.toBeNull();
    expect(gearBox!.y).toBeGreaterThanOrEqual(0);
    expect(gearBox!.y + gearBox!.height).toBeLessThanOrEqual(viewport.height + 1);
  }

  await page.setViewportSize({ width: 1440, height: 800 });
  await openToday(page);
  await settle(page);
  await expect(page).toHaveScreenshot('sidebar-fit-1440x800.png');
});
