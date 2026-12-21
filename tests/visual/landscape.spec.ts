import { test, expect, type Page } from '@playwright/test';
import { preparePage, TEST_USER_ID } from './support/session';
import { stubBackend, gotoSurface } from './support/app';

/**
 * Phone landscape viewport checks: Today, Calendar and Meetings must use two
 * panes at 844x390 and 915x412, keep the handheld shell and dock, and never
 * rely on a floating capture button over a row.
 */

const DAY = '2026-03-02';
const VIEWPORTS = [
  { width: 844, height: 390 },
  { width: 915, height: 412 },
] as const;

const CALENDAR_EVENTS = [
  {
    id: 'e2000000-0000-4000-8000-000000000001',
    user_id: TEST_USER_ID,
    connection_id: 'c2000000-0000-4000-8000-000000000001',
    provider: 'microsoft',
    calendar_id: null,
    provider_event_id: 'e2000000-0000-4000-8000-000000000001',
    title: 'Supplier call',
    start_at: `${DAY}T10:00:00.000Z`,
    end_at: `${DAY}T11:00:00.000Z`,
    all_day: false,
    location: 'Bristol depot',
    description: null,
    status: 'confirmed',
    source_url: null,
    last_modified: null,
    created_at: '2026-02-24T09:00:00.000Z',
    updated_at: '2026-02-24T09:00:00.000Z',
  },
];

const MEETINGS = [
  {
    id: 'm1000000-0000-4000-8000-000000000001',
    user_id: TEST_USER_ID,
    text: 'Survey with the Bramble builder',
    kind: 'meeting',
    status: 'scheduled',
    duration_mins: 45,
    start_time: `${DAY}T09:30:00.000Z`,
    source: 'manual',
    created_at: '2026-02-24T09:00:00.000Z',
    job_id: null,
    location_text: 'Bramble Close, Bath',
    notes: null,
    summary: null,
    updated_at: '2026-03-01T09:00:00.000Z',
  },
  {
    id: 'm1000000-0000-4000-8000-000000000002',
    user_id: TEST_USER_ID,
    text: 'Quote review — Ashworth',
    kind: 'call',
    status: 'scheduled',
    duration_mins: 30,
    start_time: `${DAY}T14:00:00.000Z`,
    source: 'manual',
    created_at: '2026-02-24T09:00:00.000Z',
    job_id: null,
    location_text: null,
    notes: null,
    summary: null,
    updated_at: '2026-03-01T09:00:00.000Z',
  },
];

const USER_SETTINGS = [
  { user_id: TEST_USER_ID, work_start: '08:00', work_end: '16:00', work_days: [1, 2, 3, 4, 5] },
];

async function openLandscape(page: Page, path: string, viewport: { width: number; height: number }) {
  await page.setViewportSize(viewport);
  await stubBackend(page, {
    meetings: MEETINGS,
    calendar_events: CALENDAR_EVENTS,
    user_settings: USER_SETTINGS,
  });
  await preparePage(page, 'light');
  await gotoSurface(page, path);
}

async function expectNoPageOverflow(page: Page) {
  const m = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(m.scrollWidth).toBeLessThanOrEqual(m.innerWidth + 1);
}

const RING_TASK = {
  id: 'r1000000-0000-4000-8000-000000000001',
  user_id: TEST_USER_ID,
  text: 'Ring planned task',
  status: 'pending',
  source: 'planned',
  estimate_mins: 30,
  logged_mins: 0,
  started_at: null,
  due_today: true,
  order_index: 0,
  created_at: '2026-03-01T09:00:00.000Z',
  surface_date: DAY,
  due_date: null,
  intended_time: '09:00',
  location_text: null,
  lat: null,
  lng: null,
  requires_visit: null,
  drive_mins_to_next: 0,
  route_polyline: null,
  info: '',
  job_id: null,
  original_input: null,
  time_role: 'act',
  trigger_condition: null,
  team_offer_id: null,
  team_offer_acknowledged_at: null,
};

async function openRingFixture(page: Page, viewport: { width: number; height: number }) {
  await page.setViewportSize(viewport);
  await stubBackend(page, {
    meetings: [],
    calendar_events: [],
    tasks: [RING_TASK],
    user_settings: USER_SETTINGS,
  });
  await preparePage(page, 'light');
  await gotoSurface(page, '/app');
}

async function tapRingSegment(page: Page, kind: string, scope = '') {
  const path = page.locator(`${scope} .day-dial__segment.is-${kind}`).first();
  await expect(path).toBeVisible({ timeout: 20_000 });
  const point = await path.evaluate((el) => {
    const svgPath = el as SVGPathElement;
    const svg = svgPath.ownerSVGElement!;
    const p = svgPath.getPointAtLength(svgPath.getTotalLength() / 2);
    const rect = svg.getBoundingClientRect();
    return {
      x: rect.left + (p.x / 280) * rect.width,
      y: rect.top + (p.y / 280) * rect.height,
    };
  });
  await page.mouse.click(point.x, point.y);
}

test('portrait: tapping a free gap and a booked segment works on the day ring', async ({ page }) => {
  await openRingFixture(page, { width: 390, height: 844 });
  await page.locator('.today-hero__dial:visible, .today-day-object-header__dial:visible').first().click();
  await expect(page.locator('.day-dial__card')).toBeVisible({ timeout: 20_000 });

  await tapRingSegment(page, 'free', '.day-dial__card');
  const gapPanel = page.getByRole('region', { name: 'Free gap details' });
  await expect(gapPanel).toBeVisible();
  await expect(gapPanel).toContainText('This gap is free in the day plan.');
  await gapPanel.getByRole('button', { name: 'Close details' }).click();

  await tapRingSegment(page, 'work', '.day-dial__card');
  await expect(page.locator('.task-detail-sheet')).toBeVisible({ timeout: 10_000 });
  await expect(page.locator('.task-detail-sheet')).toContainText('Ring planned task');
  await expect(page.locator('.day-dial__card')).toHaveCount(0);
  await expect(page.locator(`[data-task-id="${RING_TASK.id}"]`).first()).toBeAttached();
  await expectNoPageOverflow(page);
});

test('landscape: ring sits with the plan and gap or item detail uses the right pane', async ({ page }) => {
  await openRingFixture(page, { width: 844, height: 390 });
  await expect(page.locator('.experience-mobile-frame')).toHaveClass(/is-phone-landscape/);
  const inlineRing = page.locator('.today-landscape-main .day-dial--inline');
  await expect(inlineRing).toBeVisible({ timeout: 20_000 });
  await expect(inlineRing.getByTestId('day-dial-ring')).toBeVisible();

  await tapRingSegment(page, 'free', '.today-landscape-main');
  const gap = page.locator('.today-landscape-pane [data-testid="today-landscape-gap"]');
  await expect(gap).toBeVisible();
  await expect(gap).toContainText('Free gap');
  const pane = await page.locator('.today-landscape-pane').boundingBox();
  const gapBox = await gap.boundingBox();
  expect(gapBox!.x).toBeGreaterThanOrEqual(pane!.x - 2);

  await tapRingSegment(page, 'work', '.today-landscape-main');
  const detail = page.locator('[data-testid="today-landscape-pane"] .desk-pane-detail--landscape');
  await expect(detail).toBeVisible({ timeout: 10_000 });
  await expect(detail.locator('input').first()).toHaveValue('Ring planned task');
  await expect(gap).toHaveCount(0);
  await expect(page.locator('.task-detail-sheet')).toHaveCount(0);
  await expectNoPageOverflow(page);
});

for (const viewport of VIEWPORTS) {
  const label = `${viewport.width}x${viewport.height}`;

  test(`landscape ${label}: Today uses day plan left and detail/capture right`, async ({ page }) => {
    await openLandscape(page, '/app', viewport);
    await expect(page.locator('.experience-mobile-frame')).toHaveClass(/is-phone-landscape/);
    await expect(page.locator('.today-landscape-main .today-period-board__task-row').first()).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('.today-landscape-pane')).toBeVisible();
    await expect(page.locator('.today-landscape-empty')).toBeVisible();

    // Mobile dock remains on screen; no floating capture over rows.
    const dock = page.locator('[data-instrument-dock]');
    await expect(dock).toBeVisible();
    await expect(page.locator('.surface-capture-fab')).toBeHidden();
    const dockBox = await dock.boundingBox();
    expect(dockBox!.y + dockBox!.height).toBeLessThanOrEqual(viewport.height + 1);

    const pane = page.locator('.today-landscape-pane');
    await expect(pane.getByRole('button', { name: 'Capture' })).toBeVisible();

    // Two panes sit side by side and do not overlap.
    const left = await page.locator('.today-landscape-main').boundingBox();
    const right = await pane.boundingBox();
    expect(left!.x + left!.width).toBeLessThanOrEqual(right!.x + 2);

    // Capture bar sits above the dock, never floating over a task.
    const capture = await pane.getByRole('button', { name: 'Capture' }).boundingBox();
    expect(capture!.y + capture!.height).toBeLessThanOrEqual(dockBox!.y + 1);
    await expectNoPageOverflow(page);

    // Tapping a task opens its detail in the right pane, not a modal sheet.
    await page.locator('.today-period-board__task-row').first().click();
    await expect(page.locator('[data-testid="today-landscape-pane"] .desk-pane-detail--landscape')).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('.task-detail-sheet')).toHaveCount(0);
    await expect(pane.getByRole('button', { name: 'Capture' })).toBeVisible();
    await expect(page.locator('.today-landscape-main .today-period-board__task-row').first()).toBeVisible();
  });

  test(`landscape ${label}: Calendar puts the grid left and day/event detail right`, async ({ page }) => {
    await openLandscape(page, '/app/calendar', viewport);
    await expect(page.locator('.calendar-shell')).toHaveClass(/is-phone-landscape/);
    await expect(page.locator('.calendar-timeline')).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('.calendar-day')).toBeVisible();
    await expect(page.locator('.calendar-shell .calendar-header')).toBeHidden();

    const timeline = await page.locator('.calendar-timeline').boundingBox();
    const day = await page.locator('.calendar-day').boundingBox();
    expect(timeline!.x + timeline!.width).toBeLessThanOrEqual(day!.x + 2);

    // Selecting an event moves its detail into the right pane.
    await page.locator('.calendar-day .calendar-row[data-commitment-origin="calendar"]').first().click();
    const detail = page.locator('.calendar-detail');
    await expect(detail).toBeVisible();
    const detailBox = await detail.boundingBox();
    expect(detailBox!.x).toBeGreaterThanOrEqual(viewport.width * 0.45);
    await expect(page.locator('.calendar-shell .calendar-stage--day > .calendar-day')).toBeHidden();
    await expect(page.locator('.calendar-detail')).toContainText('Supplier call');
    await expectNoPageOverflow(page);

    // Week view keeps the grid on the left and a day summary on the right.
    await page.getByRole('button', { name: 'Close details' }).click();
    await page.getByRole('button', { name: 'Week', exact: true }).click();
    await expect(page.getByRole('region', { name: 'Week timetable' })).toBeVisible();
    const weekSide = page.locator('[data-testid="calendar-week-side"]');
    await expect(weekSide).toBeVisible();
    const sideBox = await weekSide.boundingBox();
    expect(sideBox!.x).toBeGreaterThanOrEqual(viewport.width * 0.45);
  });

  test(`landscape ${label}: Meetings puts the list left and selects meeting detail right`, async ({ page }) => {
    await openLandscape(page, '/app/meetings', viewport);
    await expect(page.locator('.meetings-shell')).toHaveClass(/is-phone-landscape/);
    await expect(page.locator('.meetings-landscape-list')).toBeVisible({ timeout: 20_000 });
    const detail = page.locator('[data-testid="meetings-landscape-detail"]');
    await expect(detail).toBeVisible();

    const list = await page.locator('.meetings-landscape-list').boundingBox();
    const right = await detail.boundingBox();
    expect(list!.x + list!.width).toBeLessThanOrEqual(right!.x + 2);

    // Selecting another row updates the right pane without navigating away.
    const second = page.locator('.meetings-landscape-list a.ins-object-row[data-experience-object="meeting"]').nth(1);
    await expect(second).toContainText('Quote review — Ashworth');
    await second.click();
    await expect(page).toHaveURL(/\/app\/meetings$/);
    await expect(detail).toContainText('Quote review — Ashworth');
    await expect(page.locator('.meeting-edit-sheet, .capture-sheet[role="dialog"]')).toHaveCount(0);
    await expectNoPageOverflow(page);
  });
}

