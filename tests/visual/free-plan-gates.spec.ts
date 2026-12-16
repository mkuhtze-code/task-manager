import { expect, test, type Page } from '@playwright/test';
import {
  FREE_SUBSCRIPTION_ROW,
  gotoSurface,
  stubBackend,
} from './support/app';
import { preparePage } from './support/session';
import { JOB_HOLLOWAY } from './fixtures/data';

const FREE_OPTIONS = { subscriptionRow: FREE_SUBSCRIPTION_ROW };
const JOB_ID = JOB_HOLLOWAY;
const MEETING_ID = 'm1000000-0000-4000-8000-000000000001';
const TRIP_ID = 'p1000000-0000-4000-8000-000000000001';

async function expectNoPaywall(page: Page) {
  await expect(page).not.toHaveURL(/\/account\/billing(\?|$)/);
  await expect(page.locator('.pro-plan-gate')).toHaveCount(0);
  await expect(page.getByText('available on the Dokkit plan')).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'View plan' })).toHaveCount(0);
}

async function openFreeSurface(
  page: Page,
  path: string,
  options: { theme?: 'light' | 'dark' } = {}
) {
  await stubBackend(page, {}, FREE_OPTIONS);
  await preparePage(page, options.theme ?? 'light');
  await gotoSurface(page, path);
}

test.describe('free account with plan gates open', () => {
  test('reaches every formerly gated screen with no paywall or upgrade nag', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openFreeSurface(page, '/app/jobs');

    // Desktop navigation shows the Pro destinations and no Dokkit upgrade popover.
    const productNav = page.locator('.desk-product-nav');
    await expect(productNav).toBeVisible();
    await expect(productNav.getByRole('link', { name: 'Jobs', exact: true })).toBeVisible();
    await expect(productNav.getByRole('link', { name: 'Meetings', exact: true })).toBeVisible();
    await expect(productNav.getByRole('link', { name: 'Travel', exact: true })).toBeVisible();
    await expect(page.locator('.desk-product-tab-plan')).toHaveCount(0);
    await expect(page.locator('.desk-plan-popover')).toHaveCount(0);

    // Jobs list and detail.
    await expect(page.getByText('Ashworth kitchen refit').first()).toBeVisible();
    await expectNoPaywall(page);

    await gotoSurface(page, `/app/jobs/${JOB_ID}`);
    await expect(page.getByText('Holloway extension').first()).toBeVisible();
    await expectNoPaywall(page);

    // Meetings list and detail.
    await gotoSurface(page, '/app/meetings');
    await expect(page.getByText('Survey with the Bramble builder').first()).toBeVisible();
    await expectNoPaywall(page);

    await gotoSurface(page, `/app/meetings/${MEETING_ID}`);
    await expect(page.getByText('Survey with the Bramble builder').first()).toBeVisible();
    await expect(page.locator('.meetings-plan-gate')).toHaveCount(0);
    await expectNoPaywall(page);

    // Travel list and detail.
    await gotoSurface(page, '/app/travel');
    await expect(page.getByText('Bristol site week').first()).toBeVisible();
    await expectNoPaywall(page);

    await gotoSurface(page, `/app/travel/${TRIP_ID}`);
    await expect(page.getByText('Bristol site week').first()).toBeVisible();
    await expectNoPaywall(page);

    // Calendar opens without redirect or paywall.
    await gotoSurface(page, '/app/calendar');
    await expect(page.getByRole('heading', { level: 1, name: 'Calendar' })).toBeVisible();
    await expectNoPaywall(page);

    // Preferences export defaults and calendar integration are unlocked.
    await gotoSurface(page, '/app/preferences');
    await expect(page.getByText('Export defaults', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Connect Microsoft Calendar' })).toBeVisible();
    await expect(page.locator('.prefs-plan-note')).toHaveCount(0);
    await expect(page.getByText('available on the Dokkit plan')).toHaveCount(0);
  });

  test('phone dock tabs open Jobs, Meetings and Travel instead of billing', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openFreeSurface(page, '/app');

    const dock = page.locator('[data-instrument-dock]').first();
    await expect(dock).toBeVisible();
    await expect(dock.getByRole('tab', { name: 'Jobs' })).toBeVisible();
    await expect(dock.getByRole('tab', { name: 'Jobs' })).not.toHaveAttribute(
      'aria-label',
      /plan/i
    );

    await dock.getByRole('tab', { name: 'Meetings' }).click();
    await expect(page).toHaveURL(/\/app\/meetings$/);
    await expect(page.getByText('Survey with the Bramble builder').first()).toBeVisible();
    await expectNoPaywall(page);

    await gotoSurface(page, '/app');
    await page
      .locator('[data-instrument-dock]')
      .first()
      .getByRole('tab', { name: 'Travel' })
      .click();
    await expect(page).toHaveURL(/\/app\/travel$/);
    await expect(page.getByText('Bristol site week').first()).toBeVisible();
    await expectNoPaywall(page);
  });

  test('billing page still opens directly and keeps the upgrade action', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await stubBackend(page, {}, FREE_OPTIONS);
    await page.route('**/api/billing/summary', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          email: 'visual@dokkit.test',
          tier: 'free',
          planName: 'Free',
          planSummary: 'Today and tasks.',
          isPro: false,
          billingStatus: 'none',
          subscriptionStatus: null,
          cancelAtPeriodEnd: false,
          currentPeriodEnd: null,
          priceId: null,
          priceDisplay: '£6.00',
          interval: 'month',
          currency: 'gbp',
        }),
      });
    });
    await preparePage(page, 'light');
    await gotoSurface(page, '/app/account/billing');

    await expect(page.getByText('Current plan', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Upgrade to Dokkit' })).toBeVisible();
  });
});
