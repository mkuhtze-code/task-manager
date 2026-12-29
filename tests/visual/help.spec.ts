import { test, expect } from '@playwright/test';
import { preparePage, TEST_USER_ID } from './support/session';
import { installStatefulBackend } from './support/statefulBackend';
import { gotoSurface, settle, settleChrome } from './support/app';

/**
 * Help area: Tutorials, a tutorial, FAQ and Contact at phone width.
 *
 * Runs against the same in-memory backend as the other phone tests. The
 * tutorial_progress table stores the ticks, and /api/contact is stubbed so the
 * sent confirmation can be checked without sending real mail.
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

async function openHelp(page: import('@playwright/test').Page, theme: 'light' | 'dark', path: string) {
  await preparePage(page, theme);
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
  }, {
    api: [{ match: /\/api\/contact$/, body: { ok: true, id: 'fb-help-1' } }],
  });
  await gotoSurface(page, path);
  await settleChrome(page, false);
  return backend;
}

for (const theme of ['light', 'dark'] as const) {
  test(`help list at 360 ${theme}`, async ({ page }) => {
    const backend = await openHelp(page, theme, '/app/help');
    await expect(page.getByRole('heading', { name: 'Learn it by doing it.' })).toBeVisible();
    await expect(page.getByRole('tab', { name: 'Tutorials' })).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('.help-tutorial-card')).toHaveCount(6);
    await expect(page).toHaveScreenshot(`help-list-360-${theme}.png`, { fullPage: true });
    expect(backend.rows('tutorial_progress')).toEqual([]);
  });

  test(`tutorial at 360 ${theme}`, async ({ page }) => {
    const backend = await openHelp(page, theme, '/app/help/tutorials/capture-anything');
    await expect(page.getByRole('heading', { name: 'Capture anything in seconds' })).toBeVisible();
    await expect(page.locator('.help-step')).toHaveCount(4);
    await expect(page.getByRole('button', { name: 'Try it' })).toHaveCount(4);
    await expect(page).toHaveScreenshot(`help-tutorial-360-${theme}.png`, { fullPage: true });

    // Tick one step by hand and confirm it saves to the account table.
    await page.locator('.help-step').first().getByRole('button', { name: 'Mark done' }).click();
    await expect(page.getByText('1 of 4 steps done')).toBeVisible();
    await expect.poll(() => backend.rows('tutorial_progress').length).toBe(1);
    expect(backend.rows('tutorial_progress')[0]).toMatchObject({
      user_id: TEST_USER_ID,
      tutorial_slug: 'capture-anything',
      step_id: 'open',
    });

    // Skip a step without marking it done, and undo the skip.
    const secondStep = page.locator('.help-step').nth(1);
    await secondStep.getByRole('button', { name: 'Skip step' }).click();
    await expect(secondStep.getByText('Skipped. You can come back to this step any time.')).toBeVisible();
    await secondStep.getByRole('button', { name: 'Undo skip' }).click();
    await expect(secondStep.getByText('Skipped. You can come back to this step any time.')).toHaveCount(0);

    // Finish returns to Today cleanly.
    await page.getByRole('link', { name: 'Finish tutorial' }).click();
    await page.waitForURL(/\/app\/?(\?.*)?$/);
    await expect(page.locator('[data-instrument-dock]')).toBeVisible();
  });

  test(`faq at 360 ${theme}`, async ({ page }) => {
    await openHelp(page, theme, '/app/help/faq');
    await expect(page.getByRole('heading', { name: 'Quick answers.' })).toBeVisible();
    await expect(page.getByRole('tab', { name: 'FAQ' })).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('.help-faq__item')).toHaveCount(10);
    const android = page.locator('.help-faq__item').first();
    await android.locator('summary').click();
    await expect(android.locator('.help-faq__answer')).toBeVisible();
    await expect(android).toContainText('Download for Android');
    const howItWorks = page.locator('.help-faq__item').filter({ hasText: 'How does Dokkit work?' });
    await howItWorks.locator('summary').click();
    await expect(howItWorks.getByRole('link', { name: 'See how Dokkit works' })).toHaveAttribute(
      'href',
      /\/help$/,
    );
    await expect(page).toHaveScreenshot(`help-faq-360-${theme}.png`, { fullPage: true });
  });

  test(`contact at 360 ${theme}`, async ({ page }) => {
    const backend = await openHelp(page, theme, '/app/help/contact');
    await expect(page.getByRole('heading', { name: 'Tell us what happened.' })).toBeVisible();
    await expect(page.getByRole('tab', { name: 'Contact' })).toHaveAttribute('aria-selected', 'true');
    await expect(page).toHaveScreenshot(`help-contact-360-${theme}.png`, { fullPage: true });

    await page.getByRole('button', { name: 'Bug', exact: true }).click();
    await page.getByRole('textbox', { name: 'Message' }).fill('The calendar moved a meeting to the wrong day.');
    await page.getByLabel(/Email/).fill('owner@example.co.nz');
    await page.getByRole('button', { name: 'Send message' }).click();
    await expect(page.getByText('Message sent')).toBeVisible();
    await expect(page.getByText('It reached the support inbox.')).toBeVisible();

    const contactCall = backend.apiCalls.find((call) => call.path === '/api/contact');
    expect(contactCall?.method).toBe('POST');
    expect(contactCall?.body).toMatchObject({
      subject: 'Bug report',
      message: 'The calendar moved a meeting to the wrong day.',
      email: 'owner@example.co.nz',
      pageContext: 'app/help/contact',
    });
  });
}

test('Try it launches the guided walkthrough on the real capture screen', async ({ page }) => {
  await openHelp(page, 'light', '/app/help/tutorials/capture-anything');
  const typeStep = page.locator('#step-type');
  await typeStep.getByRole('button', { name: 'Try it' }).click();
  await page.waitForURL(/\/app\/?\?.*capture=1/);
  await expect(page.getByRole('dialog', { name: 'Capture the day' })).toBeVisible();
  await expect(page.locator('[data-walkthrough-overlay]')).toBeVisible();
  await expect(page.locator('[data-walkthrough-popover]')).toContainText('2 of 4');
  await expect(page.locator('[data-walkthrough-popover]')).toContainText("Type 'call Julian'");
  await expect(page.locator('.help-cue')).toHaveCount(0);
});
