import { expect, test, type Page } from '@playwright/test';
import {
  FREE_SUBSCRIPTION_ROW,
  gotoSurface,
  stubBackend,
} from './support/app';
import { preparePage } from './support/session';

const FREE_OPTIONS = { subscriptionRow: FREE_SUBSCRIPTION_ROW };

const FREE_BILLING_SUMMARY = {
  email: 'visual@dokkit.test',
  tier: 'free',
  planName: 'Free',
  planSummary: 'Today and tasks.',
  isPro: false,
  isOwner: false,
  isLapsed: false,
  readOnly: true,
  billingStatus: 'none',
  subscriptionStatus: null,
  cancelAtPeriodEnd: false,
  currentPeriodEnd: null,
  priceId: null,
  priceDisplay: '$12.00',
  interval: 'month',
  currency: 'nzd',
  stripeConfigured: true,
};

async function stubFreeBillingSummary(page: Page, overrides: Record<string, unknown> = {}) {
  await page.route('**/api/billing/summary', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ ...FREE_BILLING_SUMMARY, ...overrides }),
    });
  });
}

async function openFreeSurface(
  page: Page,
  path: string,
  options: { theme?: 'light' | 'dark' } = {}
) {
  await stubBackend(page, {}, FREE_OPTIONS);
  await stubFreeBillingSummary(page);
  await preparePage(page, options.theme ?? 'light');
  await gotoSurface(page, path);
}

test.describe('free account with the billing gate on', () => {
  test('routes gated Pro surfaces to the calm upgrade screen with prices', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openFreeSurface(page, '/app/jobs');

    await expect(page).toHaveURL(/\/account\/billing\?feature=jobs$/);
    await expect(page.getByText('Locked until you subscribe')).toBeVisible();
    await expect(page.getByText('Your data is never deleted.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Start free trial — $12/month' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Choose yearly — $99/year' })).toBeVisible();
  });

  test('phone dock Pro tabs route to billing instead of opening the surface', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openFreeSurface(page, '/app');

    const dock = page.locator('[data-instrument-dock]').first();
    await expect(dock).toBeVisible();
    await dock.getByRole('tab', { name: 'Jobs' }).click();
    await expect(page).toHaveURL(/\/account\/billing\?feature=jobs$/);
  });

  test('billing page opens directly and keeps the upgrade action', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await stubBackend(page, {}, FREE_OPTIONS);
    await stubFreeBillingSummary(page, { isLapsed: true, billingStatus: 'canceled' });
    await preparePage(page, 'light');
    await gotoSurface(page, '/app/account/billing');

    await expect(page.getByText('Your Dokkit plan has ended').first()).toBeVisible();
    await expect(page.getByText('Current plan', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Upgrade to Dokkit' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Start free trial — $12/month' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Choose yearly — $99/year' })).toBeVisible();
  });
});
