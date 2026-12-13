import { test, expect, type Page, type TestInfo } from '@playwright/test';
import { preparePage, TEST_USER_ID } from './support/session';
import { stubBackend, gotoSurface, settleChrome } from './support/app';

/**
 * PR 7 — Calendar as a time lens.
 *
 * The mocked Microsoft data holds one overlapping pair, one tentative block,
 * one cancelled event, one event outside the workday, and a legacy Outlook
 * mirror row that stands for the same block as a provider event. The day must
 * show each commitment once and count the work time once: 10:00–11:00 and
 * 10:30–11:30 merge to 1h 30m, the 13:00 meeting adds 45m, and the 18:30
 * dentist sits outside capacity. Total: 2h 15m committed, 5h 45m left.
 */

const DAY = '2026-03-02';
const WORKDAY_EVENT_LOCATION = 'Bristol depot';
const DOKKIT_MEETING_ID = 'm2000000-0000-4000-8000-000000000002';
const MIRROR_MEETING_ID = 'm2000000-0000-4000-8000-000000000001';

function eventRow(
  id: string,
  title: string,
  start: string,
  end: string,
  extra: Record<string, unknown> = {}
) {
  return {
    id,
    user_id: TEST_USER_ID,
    connection_id: 'c2000000-0000-4000-8000-000000000001',
    provider: 'microsoft',
    calendar_id: null,
    provider_event_id: id,
    title,
    start_at: `${DAY}T${start}:00.000Z`,
    end_at: `${DAY}T${end}:00.000Z`,
    all_day: false,
    location: null,
    description: null,
    status: 'confirmed',
    source_url: null,
    last_modified: null,
    created_at: '2026-02-24T09:00:00.000Z',
    updated_at: '2026-02-24T09:00:00.000Z',
    ...extra,
  };
}

const CALENDAR_EVENTS = [
  eventRow('e2000000-0000-4000-8000-000000000001', 'Supplier call', '10:00', '11:00', {
    location: WORKDAY_EVENT_LOCATION,
  }),
  eventRow(
    'e2000000-0000-4000-8000-000000000002',
    'Bramble design review',
    '10:30',
    '11:30',
    { status: 'tentative', location: 'Bramble Close, Bath' }
  ),
  eventRow('e2000000-0000-4000-8000-000000000003', 'Dentist', '18:30', '19:15'),
  eventRow('e2000000-0000-4000-8000-000000000004', 'Old site meeting', '09:00', '10:00', {
    status: 'cancelled',
  }),
];

const MEETINGS = [
  {
    id: MIRROR_MEETING_ID,
    user_id: TEST_USER_ID,
    text: 'Supplier call',
    duration_mins: 60,
    start_time: `${DAY}T10:00:00.000Z`,
    source: 'outlook',
    status: 'planned',
    job_id: null,
    location_text: null,
  },
  {
    id: DOKKIT_MEETING_ID,
    user_id: TEST_USER_ID,
    text: 'Quote review — Ashworth',
    duration_mins: 45,
    start_time: `${DAY}T13:00:00.000Z`,
    source: 'planned',
    status: 'planned',
    job_id: null,
    location_text: 'Ashworth Road, Bath',
  },
];

const USER_SETTINGS = [
  {
    user_id: TEST_USER_ID,
    work_start: '08:00',
    work_end: '16:00',
    work_days: [1, 2, 3, 4, 5],
  },
];

function themeOf(testInfo: TestInfo): 'light' | 'dark' {
  const theme = (testInfo.project.metadata as { theme?: 'light' | 'dark' }).theme;
  return theme === 'dark' ? 'dark' : 'light';
}

async function openCalendar(
  page: Page,
  width: number,
  height: number,
  theme: 'light' | 'dark'
) {
  await page.setViewportSize({ width, height });
  await stubBackend(page, {
    calendar_events: CALENDAR_EVENTS,
    meetings: MEETINGS,
    user_settings: USER_SETTINGS,
  });
  await preparePage(page, theme);
  await gotoSurface(page, '/app/calendar');
  await expect(page.getByRole('heading', { level: 1, name: 'Calendar' })).toBeVisible();
  // Prove the run is in the theme it draws: a light baseline under a dark
  // project would otherwise compare clean and say nothing about dark mode.
  if (theme === 'dark') {
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  } else {
    await expect(page.locator('html')).not.toHaveAttribute('data-theme', 'dark');
  }
  await expect(page.locator('.calendar-day-rail button')).toHaveCount(7);
  await settleChrome(page, true);
}

async function expectNoOverflow(page: Page) {
  const sizes = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(sizes.scrollWidth).toBeLessThanOrEqual(sizes.innerWidth + 1);
}

function weekdaySection(page: Page) {
  return page.getByRole('region', { name: /Commitments on Monday/ });
}

test('phone: Calendar reads the day and the week with one counted load', async ({ page }, testInfo) => {
  await openCalendar(page, 390, 844, themeOf(testInfo));

  await expect(page.locator('.calendar-kicker')).toHaveText('Time lens');
  await expect(page.getByRole('link', { name: 'Today', exact: true })).toBeVisible();

  // Week context: seven days, each with its counted load, Monday selected.
  await expect(page.locator('.calendar-day-rail button[aria-current="date"]')).toContainText('2');
  await expect(page.locator('.calendar-day-rail button[aria-current="date"]')).toContainText(
    '2h 15m'
  );

  const day = weekdaySection(page);
  await expect(day.getByRole('heading', { level: 2 })).toHaveText(/Monday,? 2 Mar/);
  await expect(day.locator('.calendar-day-count')).toHaveText('3');
  await expect(day.locator('.calendar-read')).toHaveText(
    '2h 15m committed · 5h 45m left of the 8h workday'
  );
  await expect(day).toContainText('Counted once. Overlapping blocks merge.');
  await expect(day.locator('.calendar-origin')).toHaveText(
    '2 from Outlook · 1 Dokkit meeting · 1 Outlook mirror excluded'
  );

  // Two provider blocks and one Dokkit meeting. The mirror row is not a third
  // "Supplier call".
  const rows = day.locator('.calendar-row');
  await expect(rows).toHaveCount(3);
  // The day's own list holds one row per commitment. The timeline above it
  // draws the same block, so the mirror check is scoped to the day read.
  await expect(day.getByText('Supplier call')).toHaveCount(1);
  await expect(page.getByText('Old site meeting')).toHaveCount(0);

  const providerRows = day.locator('.calendar-row[data-commitment-origin="calendar"]');
  await expect(providerRows).toHaveCount(2);
  await expect(providerRows.first()).toContainText('Outlook · read-only');
  // A provider row opens its details. It is still not a link to a record.
  expect(await providerRows.first().evaluate((node) => node.tagName)).toBe('BUTTON');

  const meetingRow = day.locator(`a[href$="/meetings/${DOKKIT_MEETING_ID}"]`);
  await expect(meetingRow).toHaveCount(1);
  await expect(meetingRow).toContainText('Quote review — Ashworth');
  await expect(meetingRow).toContainText('1:00p–1:45p · 45m');

  // The dentist is in the day but outside capacity.
  const outside = page.getByRole('region', { name: 'Outside the workday' });
  await expect(outside).toContainText('Dentist');
  await expect(outside).toContainText('Not counted');

  await expectNoOverflow(page);
  await expect(page).toHaveScreenshot('calendar-phone-day.png');

  // A phone month compresses each block to a dot, so every day still reads.
  await page.getByRole('button', { name: 'Month', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Month grid' })).toBeVisible();
  await expectNoOverflow(page);
  await expect(page).toHaveScreenshot('calendar-phone-month.png');
});

test('wide: the same day read, and another day states its own load', async ({ page }, testInfo) => {
  await openCalendar(page, 1440, 900, themeOf(testInfo));

  const day = weekdaySection(page);
  await expect(day.locator('.calendar-read')).toHaveText(
    '2h 15m committed · 5h 45m left of the 8h workday'
  );
  await expect(day.locator('.calendar-row')).toHaveCount(3);
  await expect(day.locator('.calendar-origin')).toContainText('1 Outlook mirror excluded');
  await expect(page.locator('.calendar-day-rail button[aria-current="date"]')).toContainText(
    '2h 15m'
  );

  // Another day is empty, and it says so without emptying the frame.
  await page.getByRole('button', { name: /^Tuesday/ }).click();
  const tuesday = page.getByRole('region', { name: /Commitments on Tuesday/ });
  await expect(tuesday.getByRole('heading', { level: 2 })).toHaveText(/Tuesday,? 3 Mar/);
  await expect(tuesday.getByText('No commitments on this day.')).toBeVisible();
  await expect(tuesday.locator('.calendar-read')).toHaveText(
    '0m committed · 8h left of the 8h workday'
  );

  await page.getByRole('button', { name: /^Monday/ }).click();
  await expect(weekdaySection(page).getByRole('heading', { level: 2 })).toHaveText(/Monday,? 2 Mar/);

  await expectNoOverflow(page);
  await expect(page).toHaveScreenshot('calendar-wide-day.png');

  // The week draws the same commitments on one time axis.
  await page.getByRole('button', { name: 'Week', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Week timetable' })).toBeVisible();
  await expect(page.locator('.calendar-week__column')).toHaveCount(7);
  await expect(page.locator('.calendar-week__day')).toHaveCount(7);
  await expect(page.locator('.calendar-event', { hasText: 'Supplier call' })).toHaveCount(1);
  await expect(page.locator('.calendar-range-read')).toContainText('2h 15m committed');
  await expect(page).toHaveScreenshot('calendar-wide-week.png');

  // The month borrows whole weeks and still fits the page.
  await page.getByRole('button', { name: 'Month', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Month grid' })).toBeVisible();
  await expect(page.locator('.calendar-month__cell')).toHaveCount(42);
  await expect(page.locator('.calendar-month__chip', { hasText: 'Supplier call' })).toHaveCount(1);
  await expectNoOverflow(page);
  await expect(page).toHaveScreenshot('calendar-wide-month.png');

  // A month block opens its details, and a Dokkit meeting links to its record.
  await page.locator('.calendar-month__chip', { hasText: 'Quote review' }).click();
  const detail = page.getByRole('dialog', { name: 'Commitment details' });
  await expect(detail).toContainText('Quote review — Ashworth');
  await expect(detail).toContainText('1:00p–1:45p');
  await expect(detail.getByRole('link', { name: 'Open meeting' })).toHaveAttribute(
    'href',
    /\/meetings\/m2000000-0000-4000-8000-000000000002$/
  );
  await expect(page).toHaveScreenshot('calendar-wide-detail.png');
  await page.getByRole('button', { name: 'Close details' }).click();
  await expect(detail).toHaveCount(0);

  // A day in the month opens its own read.
  await page.getByRole('button', { name: /^Open Monday 2 March$/ }).click();
  await expect(weekdaySection(page).getByRole('heading', { level: 2 })).toHaveText(/Monday,? 2 Mar/);
  await expect(page.locator('.calendar-timeline')).toBeVisible();

  // One step forward moves the whole lens; today brings it back.
  await page.getByRole('button', { name: 'Next day' }).click();
  const tuesdayAgain = page.getByRole('region', { name: /Commitments on Tuesday/ });
  await expect(tuesdayAgain.locator('.calendar-read')).toHaveText(
    '0m committed · 8h left of the 8h workday'
  );
  await page.getByRole('button', { name: 'Go to today' }).click();
  await expect(weekdaySection(page).getByRole('heading', { level: 2 })).toHaveText(/Monday,? 2 Mar/);
});

test('the lens opens from the shared date control', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await stubBackend(page, { calendar_events: CALENDAR_EVENTS, meetings: MEETINGS, user_settings: USER_SETTINGS });
  await preparePage(page, themeOf(testInfo));

  await gotoSurface(page, '/app/meetings');
  await expect(page.locator('body')).toContainText('Quote review — Ashworth');

  // A marker on this window survives only if the move is client-side.
  await page.evaluate(() => {
    (window as unknown as { __dokkitLensStay: string }).__dokkitLensStay = 'same document';
  });

  await page.getByRole('button', { name: 'Select date' }).click();
  await page.getByRole('link', { name: 'Open the calendar lens' }).click();

  await expect(page).toHaveURL(/\/app\/calendar$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Calendar' })).toBeVisible();
  await expect(weekdaySection(page)).toContainText('Supplier call');
  expect(
    await page.evaluate(
      () => (window as unknown as { __dokkitLensStay?: string }).__dokkitLensStay
    )
  ).toBe('same document');
});
