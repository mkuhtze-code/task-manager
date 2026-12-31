import { test, expect, type Locator, type Page, type TestInfo } from '@playwright/test';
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
    updated_at: '2026-02-24T09:00:00.000Z',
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
    updated_at: '2026-02-24T09:00:00.000Z',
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
    tasks: [],
    jobs: [],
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

/** Answers a meeting revision the way PATCH /api/meetings/:id does. */
async function stubMeetingMove(page: Page, meeting: (typeof MEETINGS)[number]) {
  let stored = { ...meeting, updated_at: '2026-02-24T09:00:00.000Z' };
  const bodies: Array<{ startTime: string; expectedUpdatedAt: string }> = [];

  await page.route(new RegExp(`/api/meetings/${meeting.id}$`), async (route) => {
    if (route.request().method() !== 'PATCH') {
      await route.fallback();
      return;
    }
    const body = route.request().postDataJSON() as {
      startTime: string;
      expectedUpdatedAt: string;
    };
    bodies.push(body);
    if (body.expectedUpdatedAt !== stored.updated_at) {
      await route.fulfill({
        status: 409,
        contentType: 'application/json',
        body: JSON.stringify({
          error: 'This commitment changed since it was read. Refresh before revising.',
        }),
      });
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
    stored = {
      ...stored,
      start_time: body.startTime,
      updated_at: `2026-02-24T09:0${bodies.length}:00.000Z`,
    };
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ meeting: stored, alreadyApplied: false, verified: true }),
    });
  });

  return { bodies };
}

async function hourHeight(page: Page, selector: string) {
  const axis = page.locator(selector);
  const box = await axis.boundingBox();
  if (!box) throw new Error(`No time axis at ${selector}`);
  const hours = Number(
    await axis.evaluate((node) => getComputedStyle(node).getPropertyValue('--calendar-hours'))
  );
  return box.height / hours;
}

async function dragMeeting(page: Page, block: Locator, pixels: number) {
  // The layer bar and clash strip push the grid down on a short viewport.
  // Bring the block fully on screen before a mouse drag can reach it.
  await block.scrollIntoViewIfNeeded();
  const box = await block.boundingBox();
  if (!box) throw new Error('No meeting block to drag');
  const x = box.x + box.width / 2;
  const y = box.y + Math.min(10, box.height / 2);
  await page.mouse.move(x, y);
  await page.mouse.down();
  // Moving a block needs a deliberate hold first, so a normal drag or scroll
  // never shifts a meeting by accident.
  await expect(block).toHaveAttribute('data-dragging', 'true');
  await page.mouse.move(x, y + pixels, { steps: 12 });
  await page.mouse.up();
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
  await expect(day).not.toContainText('Counted once. Overlapping blocks merge.');
  await expect(day.getByRole('button', { name: 'About the day count' })).toBeVisible();
  await expect(day.locator('.calendar-origin')).toHaveText(
    '2 from Outlook · 1 Dokkit meeting · 1 Outlook mirror excluded'
  );

  // The layer bar names each source. The fit read names the double-booking.
  await expect(page.getByRole('region', { name: 'Calendar layers' })).toBeVisible();
  await expect(page.locator('.calendar-layer[data-layer="tasks"]')).toContainText('0');
  await expect(page.locator('.calendar-layer[data-layer="external"]')).toContainText('3');
  const clash = page.getByRole('region', { name: 'Clash in this period' });
  await expect(clash).toContainText('One clash');
  await expect(clash).toContainText('Supplier call');
  await expect(clash).toContainText('Bramble design review');
  await expect(clash).toContainText('30 minutes');
  await expect(day.locator('.calendar-fit')).toContainText('4 commitments');
  await expect(day.locator('.calendar-fit')).toContainText('1 clash');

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

  // A Dokkit meeting opens the same detail sheet from the day list as from
  // its calendar block. It no longer jumps to the meeting record page.
  const meetingRow = day.locator('.calendar-row[data-commitment-layer="meetings"]');
  await expect(meetingRow).toHaveCount(1);
  expect(await meetingRow.evaluate((node) => node.tagName)).toBe('BUTTON');
  await expect(meetingRow).toContainText('Quote review — Ashworth');
  await expect(meetingRow).toContainText('1:00p–1:45p · 45m');

  // The dentist is in the day but outside capacity.
  const outside = page.getByRole('region', { name: 'Outside the workday' });
  await expect(outside).toContainText('Dentist');
  await expect(outside).toContainText('Not counted');

  await expectNoOverflow(page);
  await expect(page).toHaveScreenshot('calendar-phone-day.png');

  // The day-list meeting opens the same detail sheet as the timeline block.
  await meetingRow.click();
  const meetingDetail = page.getByRole('dialog', { name: 'Commitment details' });
  await expect(meetingDetail).toContainText('Quote review — Ashworth');
  await expect(meetingDetail.getByRole('button', { name: 'Edit meeting' })).toBeVisible();
  await expect(meetingDetail.getByRole('button', { name: 'Delete' })).toBeVisible();
  await page.getByRole('button', { name: 'Close details' }).click();
  await expect(meetingDetail).toHaveCount(0);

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
  await stubBackend(page, {
    calendar_events: CALENDAR_EVENTS,
    meetings: MEETINGS,
    tasks: [],
    jobs: [],
    user_settings: USER_SETTINGS,
  });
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

test('wide: a Dokkit meeting moves by drag, saves and undoes', async ({ page }, testInfo) => {
  await openCalendar(page, 1440, 900, themeOf(testInfo));

  const quote = page.locator('.calendar-event', { hasText: 'Quote review — Ashworth' });
  await expect(quote).toHaveAttribute('data-draggable', 'true');
  await expect(page.locator('.calendar-event', { hasText: 'Supplier call' })).toHaveAttribute(
    'data-draggable',
    'false'
  );

  const moves = await stubMeetingMove(page, MEETINGS[1]);
  const hour = await hourHeight(page, '.calendar-timeline__frame');
  const saved = page.waitForResponse(
    (response) =>
      response.url().endsWith(`/api/meetings/${DOKKIT_MEETING_ID}`) &&
      response.request().method() === 'PATCH'
  );
  await dragMeeting(page, quote, hour);
  expect((await saved).status()).toBe(200);

  await expect(page.locator('.calendar-move')).toContainText(
    'Saved. Quote review — Ashworth moved to 2:00p.'
  );
  await expect(quote).toHaveAttribute('aria-label', /2:00p–2:45p/);
  expect(moves.bodies).toEqual([
    {
      startTime: '2026-03-02T14:00:00.000Z',
      expectedUpdatedAt: '2026-02-24T09:00:00.000Z',
    },
  ]);
  await expect(page).toHaveScreenshot('calendar-wide-moved.png');

  const undone = page.waitForResponse(
    (response) =>
      response.url().endsWith(`/api/meetings/${DOKKIT_MEETING_ID}`) &&
      response.request().method() === 'PATCH'
  );
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  expect((await undone).status()).toBe(200);

  await expect(page.locator('.calendar-move')).toContainText(
    'Move undone. Quote review — Ashworth is back at 1:00p.'
  );
  await expect(quote).toHaveAttribute('aria-label', /1:00p–1:45p/);
  expect(moves.bodies[1]).toEqual({
    startTime: '2026-03-02T13:00:00.000Z',
    expectedUpdatedAt: '2026-02-24T09:01:00.000Z',
  });
});

test('wide: the week grid moves the same Dokkit meeting', async ({ page }, testInfo) => {
  await openCalendar(page, 1440, 900, themeOf(testInfo));
  await page.getByRole('button', { name: 'Week', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Week timetable' })).toBeVisible();

  const moves = await stubMeetingMove(page, MEETINGS[1]);
  const quote = page.locator('.calendar-week__column .calendar-event', {
    hasText: 'Quote review — Ashworth',
  });
  await expect(quote).toHaveAttribute('data-draggable', 'true');

  const hour = await hourHeight(page, '.calendar-week__body');
  const saved = page.waitForResponse(
    (response) =>
      response.url().endsWith(`/api/meetings/${DOKKIT_MEETING_ID}`) &&
      response.request().method() === 'PATCH'
  );
  await dragMeeting(page, quote, hour);
  expect((await saved).status()).toBe(200);

  await expect(page.locator('.calendar-move')).toContainText(
    'Saved. Quote review — Ashworth moved to 2:00p.'
  );
  await expect(quote).toHaveAttribute('aria-label', /2:00p–2:45p/);
  expect(moves.bodies).toHaveLength(1);
});

/**
 * Answers 500 for one table until the returned undo runs. The route is added
 * after `stubBackend`, so it wins for that one table.
 */
async function failTable(page: Page, table: 'tasks' | 'jobs') {
  const pattern = `**/rest/v1/${table}**`;
  await page.route(pattern, (route) =>
    route.fulfill({
      status: 500,
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' },
      body: JSON.stringify({ message: 'This table could not be read.' }),
    })
  );
  return () => page.unroute(pattern);
}

test('layers: a failed tasks and jobs read is partial until Retry recovers', async ({
  page,
}, testInfo) => {
  const tasks = [
    {
      id: 't4000000-0000-4000-8000-000000000001',
      user_id: TEST_USER_ID,
      text: 'Delivery',
      status: 'pending',
      surface_date: DAY,
      due_date: null,
      intended_time: '14:00',
      estimate_mins: 30,
      time_role: 'act',
      job_id: null,
      location_text: 'Gate 3',
      order_index: 0,
      created_at: '2026-02-24T09:00:00.000Z',
    },
  ];
  const jobs = [
    {
      id: 'j4000000-0000-4000-8000-000000000001',
      user_id: TEST_USER_ID,
      name: 'Delivery · Gate 3',
      client: 'Ashworth',
      location_text: 'Gate 3',
      scheduled_date: DAY,
      created_at: '2026-02-24T09:00:00.000Z',
    },
  ];
  const meetings = [
    {
      id: 'm4000000-0000-4000-8000-000000000001',
      user_id: TEST_USER_ID,
      text: 'Board review',
      duration_mins: 240,
      start_time: `${DAY}T09:00:00.000Z`,
      source: 'planned',
      status: 'planned',
      job_id: null,
      location_text: null,
      updated_at: '2026-02-24T09:00:00.000Z',
    },
  ];

  await page.setViewportSize({ width: 1440, height: 900 });
  await stubBackend(page, {
    calendar_events: [
      eventRow('e4000000-0000-4000-8000-000000000001', 'Fitting', '13:30', '14:30'),
    ],
    meetings,
    tasks,
    jobs,
    user_settings: USER_SETTINGS,
  });
  const readTasks = await failTable(page, 'tasks');
  const readJobs = await failTable(page, 'jobs');
  await preparePage(page, themeOf(testInfo));
  await gotoSurface(page, '/app/calendar');
  await expect(page.getByRole('heading', { level: 1, name: 'Calendar' })).toBeVisible();

  // Neither pill can know a count, so both show a dash. The bar names them.
  const tasksPill = page.locator('.calendar-layer[data-layer="tasks"]');
  const jobsPill = page.locator('.calendar-layer[data-layer="jobs"]');
  await expect(tasksPill).toHaveAttribute('data-unavailable', 'true');
  await expect(jobsPill).toHaveAttribute('data-unavailable', 'true');
  await expect(tasksPill.locator('.calendar-layer__count')).toHaveText('—');
  await expect(jobsPill.locator('.calendar-layer__count')).toHaveText('—');
  await page.getByRole('button', { name: 'About calendar layers' }).click();
  await expect(page.getByRole('dialog', { name: 'About calendar layers' })).toContainText(
    'Tasks and Jobs did not load'
  );
  await page.keyboard.press('Escape');

  // The rail keeps the hours it knows, and it does not call an unread day free.
  const monday = page.locator('.calendar-day-rail button').first();
  const tuesday = page.locator('.calendar-day-rail button').nth(1);
  await expect(monday.locator('.calendar-day-load')).toHaveText('5h');
  await expect(tuesday.locator('.calendar-day-load')).toHaveText('Not read');
  await expect(tuesday).toHaveAttribute('aria-label', /not read/);

  // The fit read says it is partial. It never says there is no clash.
  const partial = page.locator('.calendar-clash');
  await expect(partial).toContainText('Fit read is partial');
  await expect(partial).toContainText('Tasks and Jobs did not load');
  await expect(partial).not.toContainText('0 clashes');
  await expect(page.locator('.calendar-fit')).toContainText('Fit read is partial');
  await expect(page.locator('.calendar-fit')).not.toContainText('0 clashes');
  await expect(page).toHaveScreenshot('calendar-layers-partial.png');

  // Retry reads both layers again. The drawing, the rail and the clash return.
  await readTasks();
  await readJobs();
  await partial.getByRole('button', { name: 'Retry' }).click();

  await expect(tasksPill).not.toHaveAttribute('data-unavailable', 'true');
  await expect(jobsPill).not.toHaveAttribute('data-unavailable', 'true');
  await expect(tasksPill.locator('.calendar-layer__count')).toHaveText('1');
  await expect(jobsPill.locator('.calendar-layer__count')).toHaveText('1');
  await page.getByRole('button', { name: 'About calendar layers' }).click();
  await expect(page.getByRole('dialog', { name: 'About calendar layers' })).toContainText('Every layer is drawn');
  await page.keyboard.press('Escape');
  await expect(tuesday.locator('.calendar-day-load')).toHaveText('Free');
  await expect(page.locator('.calendar-fit')).toContainText('4 commitments · 1 clash');
  await expect(page.locator('.calendar-marker')).toContainText('Delivery');
  await expect(page.locator('.calendar-band__item')).toContainText('Delivery · Gate 3');
  await expect(partial).toContainText('One clash');
  await expect(partial).toContainText('30 minutes');

  // The week read counts the same recovered layers.
  await page.getByRole('button', { name: 'Week', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Week timetable' })).toBeVisible();
  await expect(page.locator('.calendar-range-read')).toContainText('4 commitments');
  await expect(page.locator('.calendar-range-read')).toContainText('1 clash');
  await expect(page.locator('.calendar-range-read')).not.toContainText('did not load');
});

test('layers: hidden Tasks leaves the Week drawing but keeps the clash and count', async ({
  page,
}, testInfo) => {
  const events = [eventRow('e3000000-0000-4000-8000-000000000001', 'Fitting', '13:30', '14:30')];
  const meetings = [
    {
      id: 'm3000000-0000-4000-8000-000000000001',
      user_id: TEST_USER_ID,
      text: 'Board review',
      duration_mins: 240,
      start_time: `${DAY}T09:00:00.000Z`,
      source: 'planned',
      status: 'planned',
      job_id: null,
      location_text: null,
      updated_at: '2026-02-24T09:00:00.000Z',
    },
  ];
  const tasks = [
    {
      id: 't3000000-0000-4000-8000-000000000001',
      user_id: TEST_USER_ID,
      text: 'Delivery',
      status: 'pending',
      surface_date: DAY,
      due_date: null,
      intended_time: '14:00',
      estimate_mins: 30,
      time_role: 'act',
      job_id: 'j3000000-0000-4000-8000-000000000001',
      location_text: 'Gate 3',
      order_index: 0,
      created_at: '2026-02-24T09:00:00.000Z',
    },
  ];
  const jobs = [
    {
      id: 'j3000000-0000-4000-8000-000000000001',
      user_id: TEST_USER_ID,
      name: 'Delivery · Gate 3',
      client: 'Ashworth',
      location_text: 'Gate 3',
      scheduled_date: DAY,
      created_at: '2026-02-24T09:00:00.000Z',
    },
  ];

  await page.setViewportSize({ width: 1440, height: 900 });
  await stubBackend(page, {
    calendar_events: events,
    meetings,
    tasks,
    jobs,
    user_settings: USER_SETTINGS,
  });
  await preparePage(page, themeOf(testInfo));
  await gotoSurface(page, '/app/calendar');
  await expect(page.getByRole('heading', { level: 1, name: 'Calendar' })).toBeVisible();

  const tasksPill = page.locator('.calendar-layer[data-layer="tasks"]');
  await expect(tasksPill).toContainText('1');
  await expect(page.locator('.calendar-marker')).toHaveCount(1);
  await expect(page.locator('.calendar-marker')).toContainText('Delivery');
  await expect(page.locator('.calendar-band__item')).toContainText('Delivery · Gate 3');
  await expect(page.locator('.calendar-event[data-layer="external"]')).toContainText('Fitting');

  const clash = page.getByRole('region', { name: 'Clash in this period' });
  await expect(clash).toContainText('One clash');
  await expect(clash).toContainText('Fitting runs 1:30p–2:30p');
  await expect(clash).toContainText('Delivery needs you at 2:00p');
  await expect(clash).toContainText('30 minutes');
  await expect(page.locator('.calendar-fit')).toContainText('4 commitments · 1 clash');
  await expect(page).toHaveScreenshot('calendar-layers-day.png');

  // Tasks leave the drawing. The count, the fit read and the clash stay.
  await tasksPill.click();
  await expect(tasksPill).toHaveAttribute('data-on', 'false');
  await expect(page.locator('.calendar-marker')).toHaveCount(0);
  await page.getByRole('button', { name: 'About calendar layers' }).click();
  await expect(page.getByRole('dialog', { name: 'About calendar layers' })).toContainText('Hidden layers still count');
  await page.keyboard.press('Escape');
  await expect(page.locator('.calendar-fit')).toContainText('4 commitments · 1 clash');
  await expect(clash).toContainText('Tasks hidden. The clash still counts.');
  await expect(tasksPill).toContainText('1');

  await page.getByRole('button', { name: 'Week', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Week timetable' })).toBeVisible();
  await expect(page.locator('.calendar-marker')).toHaveCount(0);
  await expect(page.locator('.calendar-week__band')).toContainText('Delivery · Gate 3');
  await expect(page.locator('.calendar-event[data-layer="external"]')).toContainText('Fitting');
  await expect(page.locator('.calendar-clash')).toContainText('Delivery needs you at 2:00p');
  await expect(page.locator('.calendar-range-read')).toContainText('4 commitments');
  await expect(page.locator('.calendar-range-read')).toContainText('1 clash');
  await expect(page).toHaveScreenshot('calendar-layers-week-hidden.png');

  // All on again: the Week gets the task diamond back, and the job band stays.
  await page.getByRole('button', { name: 'Show all layers', exact: true }).click();
  await expect(page.locator('.calendar-marker')).toHaveCount(1);
  await expect(page.locator('.calendar-week__band')).toContainText('Delivery · Gate 3');
  await expect(page).toHaveScreenshot('calendar-layers-week.png');

  // Month keeps the same three forms: a band, a diamond and a block.
  await page.getByRole('button', { name: 'Month', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Month grid' })).toBeVisible();
  await expect(page.locator('.calendar-month__chip--marker')).toContainText('Delivery');
  await expect(page.locator('.calendar-month__chip--band')).toContainText('Gate 3');
  await expect(page).toHaveScreenshot('calendar-layers-month.png');
  await page.getByRole('button', { name: 'Week', exact: true }).click();

  // Solo isolates one layer for reading. The fit read still counts all four.
  await page.getByRole('button', { name: 'Solo one layer', exact: true }).click();
  await page.getByRole('button', { name: 'About calendar layers' }).click();
  await expect(page.getByRole('dialog', { name: 'About calendar layers' })).toContainText(
    'Solo on: only Tasks is drawn'
  );
  await page.keyboard.press('Escape');
  await expect(page.locator('.calendar-marker')).toHaveCount(1);
  await expect(page.locator('.calendar-event')).toHaveCount(0);
  await expect(page.locator('.calendar-range-read')).toContainText('4 commitments · 1 clash');

  await page.locator('.calendar-layer[data-layer="meetings"]').click();
  await page.getByRole('button', { name: 'About calendar layers' }).click();
  await expect(page.getByRole('dialog', { name: 'About calendar layers' })).toContainText(
    'Solo on: only Meetings is drawn'
  );
  await page.keyboard.press('Escape');
  await expect(page.locator('.calendar-marker')).toHaveCount(0);
  await expect(page.locator('.calendar-event')).toHaveCount(1);

  await page.getByRole('button', { name: 'Solo one layer', exact: true }).click();
  await expect(page.locator('.calendar-marker')).toHaveCount(1);
  await expect(page.locator('.calendar-event')).toHaveCount(2);
  await expect(page.locator('.calendar-week__band')).toHaveCount(1);
});

test('phone: calendar controls have at least 44px tap areas', async ({ page }) => {
  await openCalendar(page, 390, 844, 'light');
  await page.getByRole('button', { name: 'Month', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Month grid' })).toBeVisible();
  for (const selector of ['.calendar-month__date', '.calendar-month__chip', '.calendar-layer', '.calendar-layers__action']) {
    const area = await page.evaluate((sel) => {
      const node = document.querySelector(sel);
      if (!node) return null;
      const style = getComputedStyle(node, '::after');
      return {
        content: style.content,
        width: Math.max(Number.parseFloat(style.width) || 0, Number.parseFloat(style.minWidth) || 0),
        height: Math.max(Number.parseFloat(style.height) || 0, Number.parseFloat(style.minHeight) || 0),
        pointerEvents: style.pointerEvents,
      };
    }, selector);
    expect(area, selector).not.toBeNull();
    expect(area!.content, selector).not.toBe('none');
    expect(area!.width, selector).toBeGreaterThanOrEqual(44);
    expect(area!.height, selector).toBeGreaterThanOrEqual(44);
    expect(area!.pointerEvents, selector).not.toBe('none');
  }
});

test('phone: calendar event meta and weekday labels are at least 11px', async ({ page }) => {
  await openCalendar(page, 390, 844, 'light');
  const meta = page.locator('.calendar-event__meta').first();
  await expect(meta).toBeVisible();
  const metaSize = await meta.evaluate((node) => Number.parseFloat(getComputedStyle(node).fontSize));
  expect(metaSize).toBeGreaterThanOrEqual(11);
  await page.getByRole('button', { name: 'Month', exact: true }).click();
  const weekday = page.locator('.calendar-month__weekdays span').first();
  await expect(weekday).toBeVisible();
  const weekdaySize = await weekday.evaluate((node) => Number.parseFloat(getComputedStyle(node).fontSize));
  expect(weekdaySize).toBeGreaterThanOrEqual(11);
});

test('phone: calendar event meta wraps to show the clash and read-only state', async ({ page }) => {
  await openCalendar(page, 390, 844, 'light');
  const meta = page.locator('.calendar-event__meta').filter({ hasText: 'read-only' }).first();
  await expect(meta).toBeVisible();
  const metrics = await meta.evaluate((node) => {
    const style = getComputedStyle(node);
    const nodeRect = node.getBoundingClientRect();
    const parentRect = node.parentElement!.getBoundingClientRect();
    return {
      text: node.textContent ?? '',
      scrollWidth: node.scrollWidth,
      clientWidth: node.clientWidth,
      fontSize: Number.parseFloat(style.fontSize),
      whiteSpace: style.whiteSpace,
      fits: nodeRect.bottom <= parentRect.bottom + 1 && nodeRect.right <= parentRect.right + 1,
    };
  });
  expect(metrics.text).toContain('read-only · clash');
  expect(metrics.whiteSpace).not.toBe('nowrap');
  expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.clientWidth + 1);
  expect(metrics.fontSize).toBeGreaterThanOrEqual(11);
  expect(metrics.fits).toBe(true);
});

test('phone 430: calendar keeps a 12px floor, no clipped labels and no overflow in every view', async ({ page }) => {
  await openCalendar(page, 430, 900, 'light');

  const minFont = await page.evaluate(() => {
    const nodes = Array.from(document.querySelectorAll<HTMLElement>('.calendar-shell *'));
    let smallest = { size: 16, tag: '', cls: '', text: '' };
    for (const node of nodes) {
      if (node.children.length !== 0
        || (node.textContent ?? '').trim().length === 0
        || node.getClientRects().length === 0
        || getComputedStyle(node).visibility === 'hidden'
        || node.closest('[aria-hidden="true"]')) continue;
      const size = Number.parseFloat(getComputedStyle(node).fontSize);
      if (Number.isFinite(size) && size < smallest.size) {
        smallest = { size, tag: node.tagName.toLowerCase(), cls: node.className, text: (node.textContent ?? '').trim().slice(0, 40) };
      }
    }
    return smallest;
  });
  expect(minFont.size, `${minFont.tag}.${minFont.cls} "${minFont.text}"`).toBeGreaterThanOrEqual(12);

  for (const view of ['Day', 'Week', 'Month'] as const) {
    await page.getByRole('button', { name: view, exact: true }).click();
    await page.waitForTimeout(200);
    const state = await page.evaluate(() => {
      const clipped = Array.from(document.querySelectorAll<HTMLElement>('.calendar-shell .calendar-day-load, .calendar-shell .calendar-day-weekday, .calendar-shell .calendar-month__weekdays span'))
        .filter((node) => node.getClientRects().length > 0
          && node.scrollWidth > node.clientWidth + 1
          && getComputedStyle(node).textOverflow === 'ellipsis')
        .map((node) => node.textContent ?? '');
      return {
        overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
        clipped,
      };
    });
    expect(state.overflow, `${view} overflow`).toBe(false);
    expect(state.clipped, `${view} clipped labels`).toEqual([]);
  }
});
