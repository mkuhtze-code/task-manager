import { test, expect, type Page } from '@playwright/test';
import { preparePage, TEST_USER_ID } from './support/session';
import { gotoSurface, settleChrome } from './support/app';
import { installStatefulBackend } from './support/statefulBackend';

/**
 * Phone-first review of the refined calendar: Day, Week and Month in portrait
 * and landscape, plus the detail sheet and the New entry sheet. Captures are
 * written to tmp-calendar-review for human inspection during the change.
 */

const DAY = '2026-03-02';
const SHOTS = 'tmp-calendar-review';

const TABLES = {
  user_settings: [
    {
      user_id: TEST_USER_ID,
      work_start: '08:00',
      work_end: '16:00',
      work_days: [1, 2, 3, 4, 5],
      timezone: 'Europe/London',
      account_tier: 'premium',
      billing_status: 'active',
    },
  ],
  jobs: [
    {
      id: 'j2000000-0000-4000-8000-000000000001',
      user_id: TEST_USER_ID,
      name: 'Ashworth roof',
      client: 'Mr Ashworth',
      status: 'active',
      scheduled_date: DAY,
      created_at: '2026-02-20T09:00:00.000Z',
    },
  ],
  calendar_events: [
    {
      id: 'e2000000-0000-4000-8000-000000000011',
      user_id: TEST_USER_ID,
      connection_id: 'c2000000-0000-4000-8000-000000000001',
      provider: 'google',
      calendar_id: 'primary',
      provider_event_id: 'google-1',
      title: 'Client call',
      start_at: `${DAY}T10:00:00.000Z`,
      end_at: `${DAY}T11:00:00.000Z`,
      all_day: false,
      location: 'Bristol depot',
      description: 'Bring the samples. Join https://meet.google.com/abc-defg-hij',
      status: 'confirmed',
      source_url: 'https://calendar.google.com/calendar/event?eid=abc123',
      last_modified: null,
      created_at: '2026-02-24T09:00:00.000Z',
      updated_at: '2026-02-24T09:00:00.000Z',
    },
    {
      id: 'e2000000-0000-4000-8000-000000000012',
      user_id: TEST_USER_ID,
      connection_id: 'c2000000-0000-4000-8000-000000000001',
      provider: 'microsoft',
      calendar_id: null,
      provider_event_id: 'outlook-2',
      title: 'Bath site check',
      start_at: `${DAY}T13:30:00.000Z`,
      end_at: `${DAY}T14:15:00.000Z`,
      all_day: false,
      location: 'Bath',
      description: null,
      status: 'confirmed',
      source_url: null,
      last_modified: null,
      created_at: '2026-02-24T09:00:00.000Z',
      updated_at: '2026-02-24T09:00:00.000Z',
    },
  ],
  meetings: [
    {
      id: 'm2000000-0000-4000-8000-000000000021',
      user_id: TEST_USER_ID,
      text: 'Quote review — Ashworth',
      kind: 'inspection',
      status: 'scheduled',
      duration_mins: 45,
      start_time: `${DAY}T12:00:00.000Z`,
      planned_date: null,
      source: 'manual',
      job_id: 'j2000000-0000-4000-8000-000000000001',
      location_text: 'Ashworth Road, Bath',
      notes: 'Bring the revised quote.',
      details: {},
      updated_at: '2026-02-25T09:00:00.000Z',
      created_at: '2026-02-25T09:00:00.000Z',
    },
  ],
  meeting_participants: [
    {
      id: 'p2000000-0000-4000-8000-000000000001',
      user_id: TEST_USER_ID,
      meeting_id: 'm2000000-0000-4000-8000-000000000021',
      name: 'Sam',
      created_at: '2026-02-25T09:00:00.000Z',
    },
    {
      id: 'p2000000-0000-4000-8000-000000000002',
      user_id: TEST_USER_ID,
      meeting_id: 'm2000000-0000-4000-8000-000000000021',
      name: 'Alex',
      created_at: '2026-02-25T09:00:00.000Z',
    },
  ],
  tasks: [
    {
      id: 't2000000-0000-4000-8000-000000000031',
      user_id: TEST_USER_ID,
      title: 'Order tiles',
      status: 'pending',
      estimate_mins: 30,
      logged_mins: 0,
      job_id: 'j2000000-0000-4000-8000-000000000001',
      surface_date: DAY,
      due_date: DAY,
      created_at: '2026-03-01T09:00:00.000Z',
    },
  ],
};

async function openCalendar(page: Page, width: number, height: number, view: 'Day' | 'Week' | 'Month') {
  await page.setViewportSize({ width, height });
  const backend = await installStatefulBackend(page, TABLES, {
    api: [
      { match: /\/api\/incoming\/proposals$/, body: { count: 0, proposals: [], informationalEmails: [] } },
      { match: /\/api\/billing\/summary$/, body: { isPro: true, accountTier: 'premium', billingStatus: 'active', tier: 'premium' } },
    ],
  });
  await preparePage(page, 'light');
  await gotoSurface(page, '/app/calendar');
  await expect(page.getByRole('heading', { level: 1, name: 'Calendar' })).toBeVisible();
  await expect(page.locator('.calendar-day-rail button')).toHaveCount(7);
  await settleChrome(page, false);
  if (view !== 'Day') {
    await page.getByRole('button', { name: view, exact: true }).click();
  }
  await expectNoOverflow(page);
  return backend;
}

async function expectNoOverflow(page: Page) {
  const sizes = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(sizes.scrollWidth).toBeLessThanOrEqual(sizes.innerWidth + 1);
}

async function expectTapTargets(page: Page, selector: string) {
  const sizes = await page.locator(selector).evaluateAll((nodes) =>
    nodes.map((node) => {
      const rect = node.getBoundingClientRect();
      return { width: Math.round(rect.width), height: Math.round(rect.height), label: node.getAttribute('aria-label') ?? node.textContent?.trim() ?? '' };
    }),
  );
  expect(sizes.length).toBeGreaterThan(0);
  for (const size of sizes) {
    expect(size.height, `${selector} "${size.label}" height`).toBeGreaterThanOrEqual(44);
    expect(size.width, `${selector} "${size.label}" width`).toBeGreaterThanOrEqual(44);
  }
}

test.describe('refined calendar on a phone', () => {
  test('Day portrait and landscape', async ({ page }) => {
    await openCalendar(page, 390, 844, 'Day');
    await expect(page.locator('.calendar-day-ring')).toBeVisible();
    await expect(page.locator('.calendar-stage--day .calendar-timeline')).toBeVisible();
    await expect(page.locator('.calendar-detail')).toHaveCount(0);
    await expectTapTargets(page, '.calendar-toolbar button, .calendar-new, .calendar-day-rail button, .calendar-day__add, .calendar-day-ring');
    await page.screenshot({ path: `${SHOTS}/day-portrait.png` });

    await page.setViewportSize({ width: 844, height: 390 });
    await settleChrome(page, false);
    await expectNoOverflow(page);
    await expect(page.locator('.calendar-header')).toBeHidden();
    const timeline = await page.locator('.calendar-timeline').boundingBox();
    const list = await page.locator('.calendar-day').boundingBox();
    expect(timeline && list && timeline.x < list.x).toBeTruthy();
    await page.screenshot({ path: `${SHOTS}/day-landscape.png` });
  });

  test('Week portrait list and landscape grid with day pane', async ({ page }) => {
    await openCalendar(page, 390, 844, 'Week');
    await expect(page.locator('.calendar-week-list')).toBeVisible();
    const days = page.locator('.calendar-week-list > *');
    await expect(days).toHaveCount(7);
    await expect(page.locator('.calendar-week-list')).toContainText('Client call');
    await expect(page.locator('.calendar-week-list')).toContainText('Quote review');
    await expect(page.locator('.calendar-week-list')).toContainText('more');
    await expect(page.locator('.calendar-week')).toBeHidden();
    await expectTapTargets(page, '.calendar-week-list button');
    await page.screenshot({ path: `${SHOTS}/week-portrait.png` });

    await page.setViewportSize({ width: 844, height: 390 });
    await settleChrome(page, false);
    await expectNoOverflow(page);
    await expect(page.locator('.calendar-week__column')).toHaveCount(7);
    await expect(page.locator('.calendar-week-side')).toBeVisible();
    const grid = await page.locator('.calendar-week').boundingBox();
    const side = await page.locator('.calendar-week-side').boundingBox();
    expect(grid && side && grid.x < side.x).toBeTruthy();
    await expect(page.locator('.calendar-week-side')).toContainText('Quote review');
    await expectTapTargets(page, '.calendar-week-side__days button');
    await page.screenshot({ path: `${SHOTS}/week-landscape.png` });
  });

  test('Month portrait selected day and landscape two-pane', async ({ page }) => {
    await openCalendar(page, 390, 844, 'Month');
    await expect(page.locator('.calendar-month__date')).toHaveCount(42);
    const aside = page.getByRole('complementary', { name: 'Selected day 2026-03-02' });
    await expect(aside).toBeVisible();
    await expect(aside).toContainText('Monday 2 Mar');
    await expect(aside).toContainText('Client call');
    await expect(aside).toContainText('Quote review');
    await expect(page.locator('.calendar-month')).not.toContainText('Rotate');
    await page.screenshot({ path: `${SHOTS}/month-portrait.png` });
    await aside.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${SHOTS}/month-portrait-selected.png` });

    await aside.getByRole('button', { name: 'Select Tuesday 3 March' }).count();
    await page.getByRole('button', { name: 'Select Tuesday 3 March' }).click();
    await expect(page.getByRole('complementary', { name: 'Selected day 2026-03-03' })).toBeVisible();
    await expect(page.getByRole('complementary', { name: 'Selected day 2026-03-03' })).toContainText('Tuesday 3 Mar');

    await page.setViewportSize({ width: 844, height: 390 });
    await settleChrome(page, false);
    await expectNoOverflow(page);
    await expect(page.locator('.calendar-rotate-hint')).toBeHidden();
    const main = await page.locator('.calendar-month__main').boundingBox();
    const day = await page.locator('.calendar-month__day').boundingBox();
    expect(main && day && main.x < day.x).toBeTruthy();
    await expect(page.locator('.calendar-month__date')).toHaveCount(42);
    await page.screenshot({ path: `${SHOTS}/month-landscape.png` });
  });

  test('detail sheet for a Google event and a Dokkit meeting', async ({ page }) => {
    const backend = await openCalendar(page, 390, 844, 'Day');
    const detail = page.getByRole('dialog', { name: 'Commitment details' });

    await page.locator('.calendar-list .calendar-row').filter({ hasText: 'Client call' }).click();
    await expect(detail).toBeVisible();
    await expect(detail.getByRole('link', { name: 'Open in Google Calendar' })).toHaveAttribute(
      'href',
      'https://calendar.google.com/calendar/event?eid=abc123',
    );
    await expect(detail.getByRole('link', { name: 'Join link' })).toHaveAttribute(
      'href',
      'https://meet.google.com/abc-defg-hij',
    );
    await expect(detail.getByRole('button', { name: 'Edit meeting' })).toHaveCount(0);
    await detail.evaluate((node) => Promise.all(node.getAnimations({ subtree: true }).map((animation) => animation.finished)));
    await expectTapTargets(page, '.calendar-detail button, .calendar-detail a');
    await page.screenshot({ path: `${SHOTS}/detail-google.png` });
    await detail.getByRole('button', { name: 'Close details' }).click();
    await expect(detail).toHaveCount(0);

    // The day-list row and the timeline block open the same editable sheet.
    const meetingRow = page.locator('.calendar-list .calendar-row').filter({ hasText: 'Quote review' });
    expect(await meetingRow.evaluate((node) => node.tagName)).toBe('BUTTON');
    await meetingRow.click();
    await expect(detail).toBeVisible();
    await expect(detail).toContainText('Sam, Alex');
    await expect(detail.getByRole('link', { name: 'Ashworth roof' })).toBeVisible();
    await expect(detail.getByRole('button', { name: 'Edit meeting' })).toBeVisible();
    await expect(detail.getByRole('button', { name: 'Delete' })).toBeVisible();
    await detail.getByRole('button', { name: 'Close details' }).click();
    await expect(detail).toHaveCount(0);
    await page.locator('.calendar-stage--day .calendar-event').filter({ hasText: 'Quote review' }).click();
    await expect(detail).toBeVisible();
    await expect(detail).toContainText('Sam, Alex');
    await expect(detail.getByRole('link', { name: 'Ashworth roof' })).toBeVisible();
    await detail.getByRole('button', { name: 'Edit meeting' }).click();
    await detail.getByLabel('Name').fill('Quote review — Ashworth (moved)');
    await detail.getByRole('button', { name: 'Save' }).click();
    await expect(detail).toContainText('Quote review — Ashworth (moved)');
    expect(backend.apiCalls.some((call) => call.method === 'PATCH' && call.path.includes('/api/meetings/'))).toBeTruthy();
    await page.screenshot({ path: `${SHOTS}/detail-edit.png` });

    await detail.getByRole('button', { name: 'Delete' }).click();
    await expect(detail.getByRole('alertdialog', { name: 'Confirm delete meeting' })).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/detail-delete-confirm.png` });
    await detail.getByRole('button', { name: 'Delete meeting' }).click();
    await expect(detail).toHaveCount(0);
    expect(backend.apiCalls.some((call) => call.method === 'DELETE' && call.path.includes('/api/meetings/'))).toBeTruthy();
  });

  test('New entry sheet creates a meeting and offers task capture', async ({ page }) => {
    const backend = await openCalendar(page, 390, 844, 'Day');
    await page.getByRole('button', { name: 'New', exact: true }).click();
    const sheet = page.getByRole('dialog', { name: 'New calendar entry' });
    await expect(sheet).toBeVisible();
    await expect(sheet.getByLabel('Day')).toHaveValue('2026-03-02');
    await sheet.evaluate((node) => Promise.all(node.getAnimations().map((animation) => animation.finished)));
    await expectTapTargets(page, '.calendar-entry button, .calendar-entry__tabs button');
    await page.screenshot({ path: `${SHOTS}/entry-sheet.png` });

    await sheet.getByLabel('Name').fill('Site visit at Ashworth');
    await sheet.getByLabel('Start').fill('14:30');
    await sheet.getByLabel('Minutes').fill('45');
    await sheet.getByLabel('People').fill('Sam, Alex');
    await sheet.getByLabel('Job').selectOption({ label: 'Ashworth roof' });
    await sheet.getByRole('button', { name: 'Save meeting' }).click();
    await expect(sheet).toBeHidden();
    await expect(page.locator('.calendar-list')).toContainText('Site visit at Ashworth');
    const post = backend.apiCalls.find((call) => call.method === 'POST' && call.path === '/api/meetings');
    expect(post?.body).toMatchObject({
      text: 'Site visit at Ashworth',
      jobId: 'j2000000-0000-4000-8000-000000000001',
      participants: ['Sam', 'Alex'],
    });

    await page.getByRole('button', { name: 'New', exact: true }).click();
    await sheet.getByRole('tab', { name: 'Task' }).click();
    await expect(sheet.getByRole('button', { name: 'Open task capture' })).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/entry-task.png` });
  });
});





test('refined calendar: one failed layer keeps the others and offers one Retry line', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await installStatefulBackend(page, TABLES, {
    api: [
      { match: /\/api\/incoming\/proposals$/, body: { count: 0, proposals: [], informationalEmails: [] } },
      { match: /\/api\/billing\/summary$/, body: { isPro: true, accountTier: 'premium', billingStatus: 'active', tier: 'premium' } },
    ],
  });
  let fail = true;
  await page.route('**/rest/v1/calendar_events**', async (route) => {
    if (!fail) return route.fallback();
    await route.fulfill({
      status: 500,
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' },
      body: JSON.stringify({ message: 'This table could not be read.' }),
    });
  });
  await preparePage(page, 'light');
  await gotoSurface(page, '/app/calendar');
  await expect(page.getByRole('heading', { level: 1, name: 'Calendar' })).toBeVisible();

  const external = page.locator('.calendar-layer[data-layer="external"]');
  await expect(external).toHaveAttribute('data-unavailable', 'true');
  await expect(external.locator('.calendar-layer__count')).toHaveText('—');
  await expect(page.locator('.calendar-layer[data-layer="meetings"]')).toContainText('1');
  await expect(page.locator('.calendar-clash')).toContainText('Fit read is partial');
  await expect(page.locator('.calendar-clash')).toContainText('External did not load');
  await expect(page.locator('.calendar-clash').getByRole('button', { name: 'Retry' })).toHaveCount(1);
  // The meetings layer still draws while the external layer is unread.
  await expect(page.locator('.calendar-list')).toContainText('Quote review');
  await page.screenshot({ path: `${SHOTS}/partial-layer.png` });

  fail = false;
  await page.locator('.calendar-clash').getByRole('button', { name: 'Retry' }).click();
  await expect(external).not.toHaveAttribute('data-unavailable', 'true');
  await expect(external.locator('.calendar-layer__count')).toHaveText('2');
  await expect(page.locator('.calendar-clash')).toHaveCount(0);
  await expect(page.locator('.calendar-list')).toContainText('Client call');
});
