import { test, expect, type Page } from '@playwright/test';
import { preparePage, TEST_USER_ID } from './support/session';
import { stubBackend, gotoSurface } from './support/app';

/**
 * Phone landscape viewport checks.
 *
 * Cover 844x390 and 740x360 (a typical tall phone and a short one). Each
 * surface must keep the handheld shell, show several rows above the compact
 * dock, have a pane that really scrolls, avoid horizontal overflow, and keep
 * Capture in the dock instead of floating over content. Nothing may switch to
 * the desktop rail at this height.
 */

const DAY = '2026-03-02';
const VIEWPORTS = [
  { width: 844, height: 390 },
  { width: 740, height: 360 },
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

async function expectHandheldShell(page: Page) {
  await expect(page.locator('.experience-mobile-frame')).toHaveClass(/is-phone-landscape/);
  await expect(page.locator('.desk-shell')).toHaveCount(0);
  await expect(page.locator('[data-instrument-dock]')).toBeVisible();
  await expect(page.locator('.surface-capture-fab')).toBeHidden();
}

async function expectNoPageOverflow(page: Page) {
  const m = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(m.scrollWidth).toBeLessThanOrEqual(m.innerWidth + 1);
}

/** Largest scrollable overflow inside a region (the region or any descendant). */
async function scrollableOverflow(page: Page, selector: string) {
  return page.locator(selector).first().evaluate((root) => {
    const nodes = [root, ...Array.from(root.querySelectorAll('*'))];
    let max = 0;
    for (const node of nodes) {
      const el = node as HTMLElement;
      const style = getComputedStyle(el);
      if (!/(auto|scroll)/.test(style.overflowY)) continue;
      max = Math.max(max, el.scrollHeight - el.clientHeight);
    }
    return max;
  });
}

async function expectDockDoesNotOverlap(page: Page, selector: string) {
  const dock = await page.locator('[data-instrument-dock]').boundingBox();
  const pane = await page.locator(selector).first().boundingBox();
  expect(dock).not.toBeNull();
  expect(pane).not.toBeNull();
  expect(pane!.y + pane!.height).toBeLessThanOrEqual(dock!.y + 2);
}

async function countRowsAboveDock(page: Page, selector: string) {
  const dock = await page.locator('[data-instrument-dock]').boundingBox();
  return page.locator(selector).evaluateAll((els, dockTop) => {
    return els.filter((el) => {
      const r = el.getBoundingClientRect();
      return r.top >= 0 && r.top < dockTop - 24 && r.bottom > r.top;
    }).length;
  }, dock!.y);
}

async function expectSideBySide(page: Page, leftSelector: string, rightSelector: string, minHeight = 140) {
  const left = await page.locator(leftSelector).first().boundingBox();
  const right = await page.locator(rightSelector).first().boundingBox();
  expect(left).not.toBeNull();
  expect(right).not.toBeNull();
  expect(left!.x + left!.width).toBeLessThanOrEqual(right!.x + 4);
  expect(left!.width).toBeGreaterThan(120);
  expect(right!.width).toBeGreaterThan(120);
  expect(left!.height).toBeGreaterThan(minHeight);
  expect(right!.height).toBeGreaterThan(minHeight);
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

test('landscape: ring sits in the right pane and gap or item detail uses the same pane', async ({ page }) => {
  await openRingFixture(page, { width: 844, height: 390 });
  await expectHandheldShell(page);
  const inlineRing = page.locator('.today-landscape-pane .day-dial--inline');
  await expect(inlineRing).toBeVisible({ timeout: 20_000 });
  await expect(inlineRing.getByTestId('day-dial-ring')).toBeVisible();

  await tapRingSegment(page, 'free', '.today-landscape-pane');
  const gap = page.locator('.today-landscape-pane [data-testid="today-landscape-gap"]');
  await expect(gap).toBeVisible();
  await expect(gap).toContainText('Free gap');
  const pane = await page.locator('.today-landscape-pane').boundingBox();
  const gapBox = await gap.boundingBox();
  expect(gapBox!.x).toBeGreaterThanOrEqual(pane!.x - 2);

  await tapRingSegment(page, 'work', '.today-landscape-pane');
  const detail = page.locator('[data-testid="today-landscape-pane"] .desk-pane-detail--landscape');
  await expect(detail).toBeVisible({ timeout: 10_000 });
  await expect(detail.locator('input').first()).toHaveValue('Ring planned task');
  await expect(gap).toHaveCount(0);
  await expect(page.locator('.task-detail-sheet')).toHaveCount(0);
  await expectNoPageOverflow(page);
});

for (const viewport of VIEWPORTS) {
  const label = `${viewport.width}x${viewport.height}`;

  test(`landscape ${label}: Today shows several tasks, scrolls, and opens detail in the right pane`, async ({ page }) => {
    await openLandscape(page, '/app', viewport);
    await expectHandheldShell(page);

    const left = page.locator('.today-landscape-main');
    const pane = page.locator('.today-landscape-pane');
    await expect(left.locator('.today-period-board__task-row').first()).toBeVisible({ timeout: 20_000 });
    await expect(pane).toBeVisible();
    await expectSideBySide(page, '.today-landscape-main', '.today-landscape-pane');

    // Several tasks are visible above the dock, not only a heading or one line.
    await expectDockDoesNotOverlap(page, '.today-landscape-main');
    await expectDockDoesNotOverlap(page, '.today-landscape-pane');
    const visibleRows = await countRowsAboveDock(page, '.today-landscape-main .today-period-board__task-row');
    expect(visibleRows).toBeGreaterThanOrEqual(2);
    expect(await scrollableOverflow(page, '.today-landscape-main')).toBeGreaterThan(40);
    expect(await scrollableOverflow(page, '.today-landscape-pane')).toBeGreaterThan(20);

    // Capture lives inside the dock and does not float over the panes.
    const dock = page.locator('[data-instrument-dock]');
    const primary = dock.locator('.ins-system-dock__primary');
    await expect(primary).toBeVisible();
    await expect(primary).toContainText('Capture');
    const dockBox = await dock.boundingBox();
    const primaryBox = await primary.boundingBox();
    expect(primaryBox!.y + primaryBox!.height).toBeLessThanOrEqual(dockBox!.y + dockBox!.height + 1);
    expect(dockBox!.y + dockBox!.height).toBeLessThanOrEqual(viewport.height + 1);
    await expectNoPageOverflow(page);

    // Tapping a task opens its detail in the right pane, not a modal sheet.
    await left.locator('.today-period-board__task-row').first().click();
    const detail = page.locator('[data-testid="today-landscape-pane"] .desk-pane-detail--landscape');
    await expect(detail).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('.task-detail-sheet')).toHaveCount(0);
    await expect(left.locator('.today-period-board__task-row').first()).toBeVisible();

    const title = detail.locator('.desk-detail-title');
    await expect(title).toBeVisible();
    const titleBox = await title.boundingBox();
    const paneBox = await pane.boundingBox();
    expect(titleBox!.y).toBeGreaterThanOrEqual(paneBox!.y - 2);
    expect(titleBox!.y + titleBox!.height).toBeLessThanOrEqual(dockBox!.y);
    await expect(detail.locator('.desk-detail-action-pills')).toBeVisible();
    const pillsBox = await detail.locator('.desk-detail-action-pills').boundingBox();
    expect(pillsBox!.y).toBeGreaterThanOrEqual(paneBox!.y);
    expect(pillsBox!.y + pillsBox!.height).toBeLessThanOrEqual(dockBox!.y + 1);
    expect(await scrollableOverflow(page, '.today-landscape-pane')).toBeGreaterThan(20);
    await expect(primary).toBeVisible();
    await expectNoPageOverflow(page);
  });

  test(`landscape ${label}: Calendar day timeline scrolls, selects detail, and month uses two panes`, async ({ page }) => {
    await openLandscape(page, '/app/calendar', viewport);
    await expectHandheldShell(page);
    await expect(page.locator('.calendar-shell')).toHaveClass(/is-phone-landscape/);
    await expect(page.locator('.calendar-timeline')).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('.calendar-day')).toBeVisible();
    await expect(page.locator('.calendar-shell .calendar-header')).toBeHidden();
    await expectSideBySide(page, '.calendar-timeline', '.calendar-day', 120);
    await expectDockDoesNotOverlap(page, '.calendar-timeline');
    expect(await scrollableOverflow(page, '.calendar-shell .calendar-timeline')).toBeGreaterThan(46);

    // The agenda shows content above the dock.
    const agendaRows = await countRowsAboveDock(page, '.calendar-day .calendar-row, .calendar-day [class*="row"]');
    expect(agendaRows).toBeGreaterThanOrEqual(1);
    await expectNoPageOverflow(page);

    // Selecting an event moves its detail into the right pane.
    const eventRow = page.locator('.calendar-day .calendar-row[data-commitment-origin="calendar"]').first();
    await expect(eventRow).toBeVisible();
    await eventRow.click();
    const detail = page.locator('.calendar-detail');
    await expect(detail).toBeVisible();
    const detailBox = await detail.boundingBox();
    const dock = await page.locator('[data-instrument-dock]').boundingBox();
    expect(detailBox!.x).toBeGreaterThanOrEqual(viewport.width * 0.45);
    expect(detailBox!.y + detailBox!.height).toBeLessThanOrEqual(dock!.y + 2);
    await expect(detail).toContainText('Supplier call');
    await expect(page.locator('.calendar-shell .calendar-stage--day > .calendar-day')).toBeHidden();
    await expectNoPageOverflow(page);

    // Week view keeps the grid on the left and a day summary on the right.
    await page.getByRole('button', { name: 'Close details' }).click();
    await page.getByRole('button', { name: 'Week', exact: true }).click();
    await expect(page.getByRole('region', { name: 'Week timetable' })).toBeVisible();
    const weekSide = page.locator('[data-testid="calendar-week-side"]');
    await expect(weekSide).toBeVisible();
    const sideBox = await weekSide.boundingBox();
    expect(sideBox!.x).toBeGreaterThanOrEqual(viewport.width * 0.45);

    // Month uses the second pane: the grid on the left and the selected day on the right.
    await page.getByRole('button', { name: 'Month', exact: true }).click();
    await expect(page.getByTestId('calendar-rotate-hint')).toHaveCount(0);
    await expect(page.getByRole('region', { name: 'Month grid' })).toBeVisible();
    await expect(page.locator('.calendar-month__day')).toBeVisible();
    await expectSideBySide(page, '.calendar-month__main', '.calendar-month__day');
    await expect(page.locator('.calendar-month__date')).toHaveCount(42);
    await expectNoPageOverflow(page);
  });

  test(`landscape ${label}: Meetings shows compact chrome, multiple rows and detail in the right pane`, async ({ page }) => {
    await openLandscape(page, '/app/meetings', viewport);
    await expectHandheldShell(page);
    await expect(page.locator('.meetings-shell')).toHaveClass(/is-phone-landscape/);
    await expect(page.locator('.meetings-landscape-list')).toBeVisible({ timeout: 20_000 });
    const detail = page.locator('[data-testid="meetings-landscape-detail"]');
    await expect(detail).toBeVisible();
    await expectSideBySide(page, '.meetings-landscape-list', '[data-testid="meetings-landscape-detail"]');
    await expectDockDoesNotOverlap(page, '.meetings-landscape-list');
    await expectDockDoesNotOverlap(page, '[data-testid="meetings-landscape-detail"]');

    const hero = await page.locator('.meetings-shell > .ins-surface-instrument').boundingBox();
    expect(hero!.height).toBeLessThanOrEqual(60);
    const meetingsVisible = await countRowsAboveDock(page, '.meetings-landscape-list a.ins-object-row');
    expect(meetingsVisible).toBeGreaterThanOrEqual(2);
    expect(await scrollableOverflow(page, '[data-testid="meetings-landscape-detail"]')).toBeGreaterThan(20);

    // Selecting another row updates the right pane without navigating away.
    const second = page.locator('.meetings-landscape-list a.ins-object-row[data-experience-object="meeting"]').nth(1);
    await expect(second).toContainText('Quote review — Ashworth');
    await second.click();
    await expect(page).toHaveURL(/\/app\/meetings$/);
    await expect(detail).toContainText('Quote review — Ashworth');
    await expect(page.locator('.meeting-edit-sheet, .capture-sheet[role="dialog"]')).toHaveCount(0);
    await expectNoPageOverflow(page);
  });

  test(`landscape ${label}: Jobs and Travel keep compact headers and show rows above the dock`, async ({ page }) => {
    await openLandscape(page, '/app/jobs', viewport);
    await expectHandheldShell(page);
    await expect(page.locator('.jobs-shell .ins-object-row').first()).toBeVisible({ timeout: 20_000 });
    const jobsHero = await page.locator('.jobs-shell .jobs-instrument').boundingBox();
    expect(jobsHero!.height).toBeLessThanOrEqual(60);
    const jobsPad = await page
      .locator('.experience-mobile-frame__workspace')
      .evaluate((el) => parseFloat(getComputedStyle(el).paddingBottom));
    expect(jobsPad).toBeGreaterThanOrEqual(48);
    const jobsVisible = await countRowsAboveDock(page, '.jobs-shell .ins-object-row');
    expect(jobsVisible).toBeGreaterThanOrEqual(2);
    const jobsScroll = await page.locator('.experience-mobile-frame__workspace').evaluate((el) => el.scrollHeight - el.clientHeight);
    expect(jobsScroll).toBeGreaterThan(40);
    await expectNoPageOverflow(page);

    await openLandscape(page, '/app/travel', viewport);
    await expectHandheldShell(page);
    await expect(page.locator('.travel-shell .travel-row').first()).toBeVisible({ timeout: 20_000 });
    const travelHero = await page.locator('.travel-shell .ins-surface-instrument').boundingBox();
    expect(travelHero!.height).toBeLessThanOrEqual(60);
    const travelPad = await page
      .locator('.experience-mobile-frame__workspace')
      .evaluate((el) => parseFloat(getComputedStyle(el).paddingBottom));
    expect(travelPad).toBeGreaterThanOrEqual(48);
    const travelRow = await page.locator('.travel-shell .travel-row').first().boundingBox();
    const dock = await page.locator('[data-instrument-dock]').boundingBox();
    expect(travelRow!.y).toBeGreaterThanOrEqual(0);
    expect(travelRow!.y).toBeLessThan(dock!.y - 24);
    await expectNoPageOverflow(page);
  });

  test(`landscape ${label}: Capture sheet keeps its header and action visible`, async ({ page }) => {
    await openLandscape(page, '/app', viewport);
    await expectHandheldShell(page);
    const primary = page.locator('[data-instrument-dock] .ins-system-dock__primary');
    await expect(primary).toBeVisible();
    await primary.click();

    const sheet = page.locator('.capture-sheet[role="dialog"]');
    await expect(sheet).toBeVisible();
    const header = sheet.locator('.capture-sheet-header, .day-act-header').first();
    await expect(header).toBeVisible();
    const footer = sheet.locator('.capture-act-footer');
    await expect(footer).toBeVisible();
    const headerBox = await header.boundingBox();
    const footerBox = await footer.boundingBox();
    expect(headerBox!.y).toBeGreaterThanOrEqual(0);
    expect(footerBox!.y + footerBox!.height).toBeLessThanOrEqual(viewport.height + 1);
    const bodyBox = await sheet.locator('.capture-act-body').boundingBox();
    expect(bodyBox!.height).toBeGreaterThan(60);
    await expect(footer.locator('button').first()).toBeVisible();
    await expectNoPageOverflow(page);
  });
}
