import { test, expect, type Page } from '@playwright/test';
import { preparePage, TEST_USER_ID } from './support/session';
import { stubBackend, gotoSurface, TEAMS_API_FIXTURES } from './support/app';
import { JOB_ASHWORTH } from './fixtures/data';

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
  { width: 800, height: 360 },
  { width: 740, height: 360 },
  { width: 915, height: 412 },
] as const;
const TRIP_ID = 'p1000000-0000-4000-8000-000000000001';
const MEETING_DETAIL_ID = 'm1000000-0000-4000-8000-000000000001';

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
  {
    id: 'm1000000-0000-4000-8000-000000000003',
    user_id: TEST_USER_ID,
    text: 'Walking cast review at the orthopaedic clinic',
    kind: 'appointment',
    status: 'scheduled',
    duration_mins: 30,
    start_time: '2026-03-03T11:00:00.000Z',
    source: 'manual',
    created_at: '2026-02-24T09:00:00.000Z',
    job_id: null,
    location_text: 'Pukekohe, New Zealand 2120',
    notes: null,
    summary: null,
    updated_at: '2026-03-01T09:00:00.000Z',
  },
  {
    id: 'm1000000-0000-4000-8000-000000000004',
    user_id: TEST_USER_ID,
    text: 'Walking cast',
    kind: 'appointment',
    status: 'scheduled',
    duration_mins: 30,
    start_time: null,
    source: 'manual',
    created_at: '2026-02-24T09:00:00.000Z',
    job_id: null,
    location_text: 'Pukekohe, New Zealand 2120',
    notes: null,
    summary: null,
    updated_at: '2026-03-01T09:00:00.000Z',
  },
  ...Array.from({ length: 6 }, (_, i) => ({
    id: `m1000000-0000-4000-8000-0000000000${10 + i}`,
    user_id: TEST_USER_ID,
    text: `Site follow-up ${i + 1}`,
    kind: 'meeting',
    status: 'scheduled',
    duration_mins: 30,
    start_time: `2026-03-${String(4 + i).padStart(2, '0')}T10:00:00.000Z`,
    source: 'manual',
    created_at: '2026-02-24T09:00:00.000Z',
    job_id: null,
    location_text: null,
    notes: null,
    summary: null,
    updated_at: '2026-03-01T09:00:00.000Z',
  })),
];

const USER_SETTINGS = [
  { user_id: TEST_USER_ID, work_start: '08:00', work_end: '16:00', work_days: [1, 2, 3, 4, 5] },
];

async function openLandscape(page: Page, path: string, viewport: { width: number; height: number }) {
  await page.setViewportSize(viewport);
  await stubBackend(
    page,
    {
      meetings: MEETINGS,
      calendar_events: CALENDAR_EVENTS,
      user_settings: USER_SETTINGS,
    },
    { apiFixtures: TEAMS_API_FIXTURES }
  );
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


async function expectCompactHeader(page: Page, selector: string, maxHeight = 58) {
  const box = await page.locator(selector).first().boundingBox();
  expect(box, `${selector} is missing`).not.toBeNull();
  expect(box!.height, `${selector} is too tall in landscape`).toBeLessThanOrEqual(maxHeight);
}

async function expectMinTouchTargets(page: Page, rootSelector: string) {
  const offenders = await page.locator(rootSelector).first().evaluate((root) => {
    const out: string[] = [];
    const visible = (el: Element) => {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      return r.width > 2 && r.height > 2 && cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) > 0.01;
    };
    for (const el of Array.from(root.querySelectorAll<HTMLElement>('button, [role="button"], [role="tab"]'))) {
      if (!visible(el)) continue;
      if (el.closest('[aria-hidden="true"]') || el.closest('p')) continue;
      const r = el.getBoundingClientRect();
      let w = r.width;
      let h = r.height;
      for (const pseudo of [getComputedStyle(el, '::before'), getComputedStyle(el, '::after')]) {
        if (pseudo.content && pseudo.content !== 'none' && pseudo.content !== 'normal') {
          w = Math.max(w, parseFloat(pseudo.minWidth) || 0, parseFloat(pseudo.width) || 0);
          h = Math.max(h, parseFloat(pseudo.minHeight) || 0, parseFloat(pseudo.height) || 0);
        }
      }
      if (w < 43.5 || h < 43.5) {
        const cls = typeof el.className === 'string' ? el.className.split(/\s+/).slice(0, 2).join('.') : '';
        out.push(`${el.tagName.toLowerCase()}.${cls} ${Math.round(w)}x${Math.round(h)} "${(el.textContent ?? '').trim().slice(0, 20)}"`);
      }
    }
    return out.slice(0, 8);
  });
  expect(offenders, `${rootSelector} has controls under 44px`).toEqual([]);
}

async function expectSafeTopRespected(page: Page, selector: string) {
  const frame = page.locator('.experience-mobile-frame');
  const before = await page.locator(selector).first().boundingBox();
  expect(before, `${selector} is missing`).not.toBeNull();
  expect(before!.y, `${selector} starts above the screen`).toBeGreaterThanOrEqual(-1);
  await frame.evaluate((el) => el.style.setProperty('--landscape-safe-top', '18px'));
  await page.waitForTimeout(80);
  const after = await page.locator(selector).first().boundingBox();
  expect(after, `${selector} is missing after safe top`).not.toBeNull();
  expect(after!.y, `${selector} does not move below the landscape safe area`).toBeGreaterThanOrEqual(before!.y + 17);
  await frame.evaluate((el) => el.style.removeProperty('--landscape-safe-top'));
  await page.waitForTimeout(40);
}

async function expectSheetFits(page: Page, selector: string, topExtra = 0) {
  const sheet = page.locator(selector).first();
  await expect(sheet).toBeVisible({ timeout: 10_000 });
  const box = await sheet.boundingBox();
  const vp = page.viewportSize()!;
  expect(box).not.toBeNull();
  expect(box!.y, `${selector} top is off-screen`).toBeGreaterThanOrEqual(-1);
  expect(box!.y, `${selector} sits below the top of the screen`).toBeGreaterThanOrEqual(2 + topExtra - 1);
  expect(box!.y + box!.height, `${selector} bottom is cut off`).toBeLessThanOrEqual(vp.height - topExtra + 1);
  return box!;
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
  await stubBackend(
    page,
    {
      meetings: [],
      calendar_events: [],
      tasks: [RING_TASK],
      user_settings: USER_SETTINGS,
    },
    { apiFixtures: TEAMS_API_FIXTURES }
  );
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
    await expect
      .poll(() => countRowsAboveDock(page, '.today-landscape-main .today-period-board__task-row'), { timeout: 10_000 })
      .toBeGreaterThanOrEqual(2);
    expect(await scrollableOverflow(page, '.today-landscape-main')).toBeGreaterThan(40);
    await expect(pane.locator('[data-testid="today-landscape-next"]')).toBeVisible();
    await expectSafeTopRespected(page, '.today-unified-scroll__header .today-redesign-mobile');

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
    await expectSideBySide(page, '.calendar-timeline', '.calendar-day', 100);
    await expectDockDoesNotOverlap(page, '.calendar-timeline');
    await expectSafeTopRespected(page, '.calendar-shell .calendar-toolbar');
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

    const hero = await page.locator('[data-page-header][data-header-surface="meetings"]').boundingBox();
    expect(hero!.height).toBeLessThanOrEqual(60);
    expect(hero!.y).toBeGreaterThanOrEqual(-1);
    await expectSafeTopRespected(page, '[data-page-header][data-header-surface="meetings"]');
    await expect
      .poll(() => countRowsAboveDock(page, '.meetings-landscape-list a.ins-object-row'), { timeout: 10_000 })
      .toBeGreaterThanOrEqual(2);
    await expect(detail.locator('.commitment-brief')).toBeVisible({ timeout: 20_000 });
    await page.waitForTimeout(650); // let the row entrance animation settle

    // Layout audit: one chip row with no cut-off chip, no row collision, and
    // every badge, marker and title inside its own row.
    const audit = await page.evaluate(() => {
      const box = (el: Element) => { const r = el.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, width: r.width, height: r.height }; };
      const listEl = document.querySelector('.meetings-landscape-list') as HTMLElement;
      const filterEl = document.querySelector('.meetings-shell .experience-filter-bar') as HTMLElement;
      const scrollEl = document.querySelector('.meetings-landscape-detail__scroll') as HTMLElement;
      const detailEl = document.querySelector('[data-testid="meetings-landscape-detail"]') as HTMLElement;
      const dockEl = document.querySelector('[data-instrument-dock]') as HTMLElement;
      const heroEl = document.querySelector('.meetings-landscape-detail .commitment-brief') as HTMLElement;
      const chips = Array.from(document.querySelectorAll('.meetings-shell .experience-filter-bar .segmented-btn')).map((el) => ({ text: (el.textContent ?? '').trim(), ...box(el) }));
      const headings = Array.from(document.querySelectorAll('.meetings-landscape-list .meeting-section > header')).map((el) => ({ text: (el.textContent ?? '').trim(), ...box(el) }));
      const rows = Array.from(document.querySelectorAll('.meetings-landscape-list a.ins-object-row')).map((el) => {
        const tag = el.querySelector('.meeting-source-tag');
        const marker = el.querySelector('.meeting-row__marker');
        const title = el.querySelector('.ins-object-row__identity');
        const glance = el.querySelector('.ins-object-row__glance');
        return { text: (title?.textContent ?? '').trim(), ...box(el), title: title ? box(title) : null, glance: glance ? box(glance) : null, tag: tag ? box(tag) : null, marker: marker ? box(marker) : null };
      });
      const facts = Array.from(document.querySelectorAll('.meetings-landscape-detail .commitment-brief__fact')).map((el) => {
        const dd = el.querySelector('dd') as HTMLElement;
        return { label: (el.querySelector('dt')?.textContent ?? '').trim(), value: dd.textContent ?? '', box: box(dd), scrollW: dd.scrollWidth, clientW: dd.clientWidth, scrollH: dd.scrollHeight, clientH: dd.clientHeight };
      });
      return { list: box(listEl), filter: box(filterEl), scroll: box(scrollEl), detail: box(detailEl), dock: box(dockEl), scrollH: scrollEl.scrollHeight, clientH: scrollEl.clientHeight, heroBorderTop: parseFloat(getComputedStyle(heroEl).borderTopWidth), chips, headings, rows, facts };
    });

    expect(audit.rows.length).toBeGreaterThanOrEqual(3);
    expect(audit.chips.length).toBe(3);
    for (const chip of audit.chips) {
      expect(Math.abs(chip.top - audit.chips[0].top), `chip ${chip.text} wrapped to another row`).toBeLessThanOrEqual(1);
      expect(chip.left, `chip ${chip.text} starts off the pane`).toBeGreaterThanOrEqual(audit.list.left - 1);
      expect(chip.right, `chip ${chip.text} is cut off at the pane edge`).toBeLessThanOrEqual(audit.list.right + 1);
      expect(chip.right, `chip ${chip.text} is cut off in the chip row`).toBeLessThanOrEqual(audit.filter.right + 1);
      expect(chip.height).toBeGreaterThanOrEqual(43.5);
    }
    for (const heading of audit.headings) {
      for (const row of audit.rows) {
        const overlaps = row.top < heading.bottom - 1 && row.bottom > heading.top + 1 && row.left < heading.right && row.right > heading.left;
        expect(overlaps, `row "${row.text}" overlaps heading "${heading.text}"`).toBe(false);
      }
    }
    for (let i = 0; i < audit.rows.length; i++) {
      const row = audit.rows[i];
      for (const part of [row.title, row.glance, row.tag, row.marker]) {
        if (!part) continue;
        expect(part.top, `row "${row.text}" part starts above its row`).toBeGreaterThanOrEqual(row.top - 1);
        expect(part.bottom, `row "${row.text}" part ends below its row`).toBeLessThanOrEqual(row.bottom + 1);
        expect(part.left, `row "${row.text}" part starts left of its row`).toBeGreaterThanOrEqual(row.left - 1);
        expect(part.right, `row "${row.text}" part ends right of its row`).toBeLessThanOrEqual(row.right + 1);
      }
      if (row.tag && row.title) {
        const verticalOverlap = row.title.top < row.tag.bottom && row.title.bottom > row.tag.top;
        if (verticalOverlap) expect(row.title.right, `title in "${row.text}" runs into its badge`).toBeLessThanOrEqual(row.tag.left + 1);
      }
      for (let j = i + 1; j < audit.rows.length; j++) {
        const next = audit.rows[j];
        const overlaps = row.top < next.bottom - 1 && row.bottom > next.top + 1;
        expect(overlaps, `row "${row.text}" overlaps row "${next.text}"`).toBe(false);
      }
    }
    expect(audit.detail.bottom, 'detail pane runs under the dock').toBeLessThanOrEqual(audit.dock.top + 2);
    expect(audit.scroll.bottom, 'detail scroll area runs under the dock').toBeLessThanOrEqual(audit.dock.top + 2);
    expect(audit.scrollH - audit.clientH, 'detail pane is not a real scroll area').toBeGreaterThan(20);
    expect(audit.heroBorderTop, 'stray accent line at the top of the detail pane').toBeLessThanOrEqual(1);
    for (const fact of audit.facts) {
      expect(fact.scrollW, `${fact.label} value is clipped horizontally`).toBeLessThanOrEqual(fact.clientW + 1);
      expect(fact.scrollH, `${fact.label} value is clipped vertically`).toBeLessThanOrEqual(fact.clientH + 1);
    }
    await expectNoPageOverflow(page);

    // Selecting another row updates the right pane without navigating away.
    const second = page.locator('.meetings-landscape-list a.ins-object-row[data-experience-object="meeting"]').nth(1);
    await expect(second).toContainText('Quote review — Ashworth');
    await second.click();
    await expect(page).toHaveURL(/\/app\/meetings$/);
    await expect(detail).toContainText('Quote review — Ashworth');
    await expect(page.locator('.meeting-edit-sheet, .capture-sheet[role="dialog"]')).toHaveCount(0);

    // The long appointment time and place are readable when its row is picked.
    const appointment = page.locator('.meetings-landscape-list a.ins-object-row', { hasText: 'Walking cast review' });
    await expect(appointment).toContainText(/appointment/i);
    await appointment.click();
    await expect(detail).toContainText('Walking cast review at the orthopaedic clinic');
    await expect(detail.locator('.commitment-brief')).toContainText('Pukekohe, New Zealand 2120');
    const whenValue = detail.locator('.commitment-brief__fact', { hasText: 'When' }).locator('dd');
    await expect(whenValue).toContainText('11a → 11:30a');
    await whenValue.scrollIntoViewIfNeeded();
    const appointmentAudit = await page.evaluate(() => {
      const box = (el: Element) => { const r = el.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, width: r.width, height: r.height }; };
      const scrollEl = document.querySelector('.meetings-landscape-detail__scroll') as HTMLElement;
      const dockEl = document.querySelector('[data-instrument-dock]') as HTMLElement;
      const facts = Array.from(document.querySelectorAll('.meetings-landscape-detail .commitment-brief__fact')).map((el) => {
        const dd = el.querySelector('dd') as HTMLElement;
        return { label: (el.querySelector('dt')?.textContent ?? '').trim(), value: dd.textContent ?? '', box: box(dd), scrollW: dd.scrollWidth, clientW: dd.clientWidth, scrollH: dd.scrollHeight, clientH: dd.clientHeight };
      });
      return { scroll: box(scrollEl), dock: box(dockEl), facts };
    });
    for (const fact of appointmentAudit.facts) {
      expect(fact.scrollW, `${fact.label} is clipped horizontally`).toBeLessThanOrEqual(fact.clientW + 1);
      expect(fact.box.right, `${fact.label} runs outside the pane`).toBeLessThanOrEqual(appointmentAudit.scroll.right + 1);
      expect(fact.scrollH, `${fact.label} is clipped vertically`).toBeLessThanOrEqual(fact.clientH + 1);
    }
    const whenFact = appointmentAudit.facts.find((f) => f.label === 'When')!;
    expect(whenFact.box.bottom, 'When value is cut off below the scroll pane').toBeLessThanOrEqual(appointmentAudit.scroll.bottom + 1);
    expect(appointmentAudit.scroll.bottom).toBeLessThanOrEqual(appointmentAudit.dock.top + 2);

    // Scrolling to the end leaves the last card above the dock, not under it.
    const endAudit = await page.evaluate(() => {
      const scrollEl = document.querySelector('.meetings-landscape-detail__scroll') as HTMLElement;
      scrollEl.scrollTop = scrollEl.scrollHeight;
      const last = (scrollEl.lastElementChild?.lastElementChild ?? scrollEl.lastElementChild) as HTMLElement;
      const r = last.getBoundingClientRect();
      const sr = scrollEl.getBoundingClientRect();
      const dock = document.querySelector('[data-instrument-dock]')!.getBoundingClientRect();
      return { lastBottom: r.bottom, scrollBottom: sr.bottom, dockTop: dock.top, scrollTop: scrollEl.scrollTop, scrollH: scrollEl.scrollHeight, clientH: scrollEl.clientHeight };
    });
    expect(endAudit.scrollTop + endAudit.clientH).toBeGreaterThanOrEqual(endAudit.scrollH - 2);
    expect(endAudit.scrollBottom).toBeLessThanOrEqual(endAudit.dockTop + 2);
    expect(endAudit.lastBottom, 'last detail card sits under the dock').toBeLessThanOrEqual(endAudit.scrollBottom + 2);
    await expectNoPageOverflow(page);
  });

  test(`landscape ${label}: Jobs and Travel keep compact headers and show rows above the dock`, async ({ page }) => {
    await openLandscape(page, '/app/jobs', viewport);
    await expectHandheldShell(page);
    await expect(page.locator('.jobs-shell .ins-object-row').first()).toBeVisible({ timeout: 20_000 });
    const jobsHero = await page.locator('[data-page-header][data-header-surface="jobs"]').boundingBox();
    expect(jobsHero!.height).toBeLessThanOrEqual(60);
    await expectSafeTopRespected(page, '[data-page-header][data-header-surface="jobs"]');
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
    const travelHero = await page.locator('[data-page-header][data-header-surface="travel"]').boundingBox();
    expect(travelHero!.height).toBeLessThanOrEqual(60);
    await expectSafeTopRespected(page, '[data-page-header][data-header-surface="travel"]');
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

for (const viewport of VIEWPORTS) {
  const label = `${viewport.width}x${viewport.height}`;

  test(`landscape ${label}: Help, settings, teams and connections use compact chrome and two panes`, async ({ page }) => {
    test.setTimeout(240_000);

    // Help index, tutorial, FAQ and Contact: compact header, hero beside content.
    await openLandscape(page, '/app/help', viewport);
    await expectHandheldShell(page);
    await expectCompactHeader(page, '.help-page > .app-header');
    await expect(page.locator('.help-tutorial-card').first()).toBeVisible({ timeout: 20_000 });
    await expectSideBySide(page, '.help-hero', '.help-tutorial-list', 60);
    expect(await scrollableOverflow(page, '.help-page')).toBeGreaterThan(10);
    await expectNoPageOverflow(page);
    await expectMinTouchTargets(page, '.help-page');

    await openLandscape(page, '/app/help/tutorials/capture-anything', viewport);
    await expectHandheldShell(page);
    await expectCompactHeader(page, '.help-page > .app-header');
    await expect(page.locator('.help-step').first()).toBeVisible({ timeout: 20_000 });
    const tutorialHero = await page.locator('.help-tutorial-hero').first().boundingBox();
    expect(tutorialHero!.height).toBeLessThanOrEqual(140);
    const stepCols = await page.locator('.help-steps').evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').length);
    expect(stepCols).toBeGreaterThanOrEqual(2);
    expect(await scrollableOverflow(page, '.help-page')).toBeGreaterThan(20);
    await expectNoPageOverflow(page);
    await expectMinTouchTargets(page, '.help-page');

    await openLandscape(page, '/app/help/faq', viewport);
    await expectHandheldShell(page);
    await expectCompactHeader(page, '.help-page > .app-header');
    await expect(page.locator('.help-faq__item').first()).toBeVisible({ timeout: 20_000 });
    await expectSideBySide(page, '.help-hero', '.help-faq', 60);
    await expectNoPageOverflow(page);
    await expectMinTouchTargets(page, '.help-page');

    await openLandscape(page, '/app/help/contact', viewport);
    await expectHandheldShell(page);
    await expectCompactHeader(page, '.help-page > .app-header');
    await expect(page.locator('.help-contact__form').first()).toBeVisible({ timeout: 20_000 });
    await expectSideBySide(page, '.help-hero', '.help-contact', 60);
    await expectNoPageOverflow(page);
    await expectMinTouchTargets(page, '.help-page');

    // Preferences: vertical nav rail beside a scrolling settings pane.
    await openLandscape(page, '/app/preferences', viewport);
    await expectHandheldShell(page);
    await expectCompactHeader(page, '.prefs-page > .app-header');
    await expect(page.locator('.prefs-content .prefs-section').first()).toBeVisible({ timeout: 20_000 });
    await expectSideBySide(page, '.prefs-nav', '.prefs-content', 100);
    const prefsOverflow = await page.locator('.prefs-content').evaluate((el) => el.scrollHeight - el.clientHeight);
    expect(prefsOverflow).toBeGreaterThan(20);
    await page.locator('.prefs-content').evaluate((el) => { el.scrollTop = 120; });
    expect(await page.locator('.prefs-content').evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
    await expectNoPageOverflow(page);
    await expectMinTouchTargets(page, '.prefs-page');

    // Account: subnav on the left, identity and cards on the right.
    await openLandscape(page, '/app/account', viewport);
    await expectHandheldShell(page);
    await expectCompactHeader(page, '.account-portal > .app-header');
    await expect(page.locator('.account-main .account-card').first()).toBeVisible({ timeout: 20_000 });
    await expectSideBySide(page, '.account-subnav', '.account-main', 100);
    expect(await scrollableOverflow(page, '.account-layout')).toBeGreaterThan(10);
    await expectNoPageOverflow(page);
    await expectMinTouchTargets(page, '.account-portal');

    // Teams home: compact header and a two-column dashboard board.
    await openLandscape(page, '/app/teams', viewport);
    await expectHandheldShell(page);
    await expectCompactHeader(page, '.teams-portal > .app-header');
    await expect(page.locator('.teams-home__board')).toBeVisible({ timeout: 20_000 });
    const teamCols = await page.locator('.teams-home__board').evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').length);
    expect(teamCols).toBeGreaterThanOrEqual(2);
    expect(await scrollableOverflow(page, '.teams-portal__main')).toBeGreaterThan(10);
    await expectNoPageOverflow(page);
    await expectMinTouchTargets(page, '.teams-portal');

    // Team detail: two cards side by side.
    await openLandscape(page, '/app/teams/team-1', viewport);
    await expectHandheldShell(page);
    await expect(page.getByRole('heading', { name: 'Ashworth crew' })).toBeVisible({ timeout: 20_000 });
    await expectCompactHeader(page, '.team-portal > .app-header');
    expect(await scrollableOverflow(page, '.team-screen')).toBeGreaterThan(10);
    const cardBoxes = await page.locator('.team-detail > .team-card').evaluateAll((nodes) =>
      nodes.slice(0, 2).map((node) => { const r = node.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width }; })
    );
    expect(cardBoxes).toHaveLength(2);
    expect(Math.abs(cardBoxes[0].y - cardBoxes[1].y)).toBeLessThanOrEqual(20);
    expect(cardBoxes[1].x).toBeGreaterThan(cardBoxes[0].x + 100);
    await expectNoPageOverflow(page);
    await expectMinTouchTargets(page, '.team-portal');

    // Incoming: compact desk header and a two-column review list.
    await openLandscape(page, '/app/incoming', viewport);
    await expectHandheldShell(page);
    await expectCompactHeader(page, '.incoming-page__header', 80);
    await expect(page.locator('.incoming-page__item').first()).toBeVisible({ timeout: 20_000 });
    const incomingCols = await page.locator('.incoming-page__list').evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').length);
    expect(incomingCols).toBeGreaterThanOrEqual(2);
    expect(await scrollableOverflow(page, '.experience-mobile-frame__workspace')).toBeGreaterThan(10);
    await expectNoPageOverflow(page);
    await expectMinTouchTargets(page, '.incoming-page');

    // Connections: compact desk header and two-column source cards.
    await openLandscape(page, '/app/connections', viewport);
    await expectHandheldShell(page);
    await expectCompactHeader(page, '.incoming-page__header', 80);
    await expect(page.locator('.connections-page__columns')).toBeVisible({ timeout: 20_000 });
    const connCols = await page.locator('.connections-page__columns').evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').length);
    expect(connCols).toBeGreaterThanOrEqual(2);
    const calBox = await page.locator('.calendar-connections').boundingBox();
    const mailBox = await page.locator('.connections-page__email').boundingBox();
    expect(calBox).not.toBeNull();
    expect(mailBox).not.toBeNull();
    expect(calBox!.x + calBox!.width).toBeLessThanOrEqual(mailBox!.x + 4);
    expect(await scrollableOverflow(page, '.experience-mobile-frame__workspace')).toBeGreaterThan(10);
    await expectNoPageOverflow(page);
    await expectMinTouchTargets(page, '.connections-page');
  });

  test(`landscape ${label}: Job, meeting and travel detail use side panes without the dock covering them`, async ({ page }) => {
    test.setTimeout(240_000);

    // Job detail: vertical tabs rail, scrolling workspace beside it.
    await openLandscape(page, `/app/jobs/${JOB_ASHWORTH}`, viewport);
    await expectHandheldShell(page);
    await expectCompactHeader(page, '.job-detail-header');
    await expect(page.locator('.job-mobile-tab')).toHaveCount(4);
    await expect
      .poll(async () => (await page.locator('.job-workspace-layout').boundingBox())?.height ?? 0, { timeout: 10_000 })
      .toBeGreaterThan(60);
    await expectSideBySide(page, '.job-mobile-tabs', '.job-workspace-layout', 60);
    const jobDock = (await page.locator('[data-instrument-dock]').boundingBox())!.y;
    const jobTabs = await page.locator('.job-mobile-tabs').boundingBox();
    const jobWorkspace = await page.locator('.job-workspace-layout').boundingBox();
    expect(jobTabs!.y + jobTabs!.height).toBeLessThanOrEqual(jobDock + 2);
    expect(jobWorkspace!.y + jobWorkspace!.height).toBeLessThanOrEqual(jobDock + 2);
    for (const box of await page.locator('.job-mobile-tab').evaluateAll((nodes) => nodes.map((n) => n.getBoundingClientRect().toJSON()))) {
      expect(box.height).toBeGreaterThanOrEqual(43.5);
    }
    expect(await scrollableOverflow(page, '.job-workspace-layout')).toBeGreaterThan(20);
    await expectNoPageOverflow(page);
    await expectMinTouchTargets(page, '.job-detail-surface');

    // Meeting detail: hero left, facts and more right, no fixed next-step bar.
    await openLandscape(page, `/app/meetings/${MEETING_DETAIL_ID}`, viewport);
    await expectHandheldShell(page);
    await expectCompactHeader(page, '.commitment-topbar');
    await expect(page.locator('.commitment-brief')).toBeVisible({ timeout: 20_000 });
    await expect
      .poll(async () => (await page.locator('.commitment-block').first().boundingBox())?.height ?? 0, { timeout: 10_000 })
      .toBeGreaterThan(100);
    await expectSideBySide(page, '.commitment-brief', '.commitment-block', 100);
    await expect(page.locator('.commitment-mobile-next')).toBeHidden();
    expect(await scrollableOverflow(page, '.commitment-page')).toBeGreaterThan(10);
    await expectNoPageOverflow(page);
    await expectMinTouchTargets(page, '.meeting-detail-surface');

    // Travel detail: day panel left, sequence right, compact header and day strip.
    await openLandscape(page, `/app/travel/${TRIP_ID}`, viewport);
    await expectHandheldShell(page);
    await expect(page.locator('.trip-day-panel')).toBeVisible({ timeout: 20_000 });
    await expectCompactHeader(page, '.travel-detail-header');
    await expectSideBySide(page, '.trip-day-panel', '.ins-detail-section--travel-day', 100);
    const travelDock = (await page.locator('[data-instrument-dock]').boundingBox())!.y;
    const leftPane = await page.locator('.trip-day-panel').boundingBox();
    const rightPane = await page.locator('.ins-detail-section--travel-day').boundingBox();
    expect(leftPane!.y + leftPane!.height).toBeLessThanOrEqual(travelDock + 2);
    expect(rightPane!.y + rightPane!.height).toBeLessThanOrEqual(travelDock + 2);
    for (const box of await page.locator('.trip-day-chip').evaluateAll((nodes) => nodes.map((n) => n.getBoundingClientRect().toJSON()))) {
      expect(box.height).toBeGreaterThanOrEqual(43.5);
    }
    expect(await scrollableOverflow(page, '.trip-day-panel') + await scrollableOverflow(page, '.ins-detail-section--travel-day')).toBeGreaterThan(0);
    await expectNoPageOverflow(page);
    await expectMinTouchTargets(page, '.travel-detail-surface');
  });

  test(`landscape ${label}: sheets, menus, keyboard inset and walkthrough stay on screen`, async ({ page }) => {
    test.setTimeout(240_000);

    // Job edit sheet fits between the top edge and the dock, and scrolls.
    await openLandscape(page, `/app/jobs/${JOB_ASHWORTH}`, viewport);
    await expectHandheldShell(page);
    await page.locator('.job-head-edit').click();
    const jobSheet = await expectSheetFits(page, '.job-detail-sheet');
    expect(await page.locator('.job-detail-sheet').evaluate((el) => el.scrollHeight - el.clientHeight)).toBeGreaterThan(20);
    expect(jobSheet.height).toBeGreaterThanOrEqual(viewport.height - 40);
    await page.keyboard.press('Escape');

    // Meeting depth sheet fits and scrolls.
    await openLandscape(page, `/app/meetings/${MEETING_DETAIL_ID}`, viewport);
    await expectHandheldShell(page);
    await page.locator('.commitment-more-row').first().click();
    await expectSheetFits(page, '.ins-depth-sheet');
    await expect(page.locator('.ins-depth-sheet').getByRole('button', { name: /Close/i }).first()).toBeVisible();
    await page.keyboard.press('Escape');

    // Travel add-stop sheet fits and its actions stay reachable.
    await openLandscape(page, `/app/travel/${TRIP_ID}`, viewport);
    await expectHandheldShell(page);
    await page.getByTestId('travel-add-stop-primary').click();
    await expectSheetFits(page, '.ins-travel-capture-sheet');
    await page.keyboard.press('Escape');

    // Calendar entry sheet fits and scrolls internally.
    await openLandscape(page, '/app/calendar', viewport);
    await expectHandheldShell(page);
    await page.locator('.calendar-timeline').waitFor({ timeout: 20_000 });
    await page.getByRole('button', { name: /New|Add|entry/i }).first().click();
    await expectSheetFits(page, '.calendar-entry__sheet');
    await page.waitForTimeout(400);
    expect(await page.locator('.calendar-entry__sheet').evaluate((el) => el.scrollHeight - el.clientHeight)).toBeGreaterThan(20);
    await expectMinTouchTargets(page, '.calendar-entry__sheet');

    // Gear menu fits in the viewport and its rows have 44px targets.
    await openLandscape(page, '/app', viewport);
    await expectHandheldShell(page);
    await page.getByRole('button', { name: 'Settings and tools' }).last().click();
    const gear = page.locator('.gear-dropdown');
    await expect(gear).toBeVisible();
    const gearBox = await gear.boundingBox();
    expect(gearBox!.y).toBeGreaterThanOrEqual(0);
    expect(gearBox!.y + gearBox!.height).toBeLessThanOrEqual(viewport.height + 1);
    expect(gearBox!.x + gearBox!.width).toBeLessThanOrEqual(viewport.width + 1);
    await expectMinTouchTargets(page, '.gear-dropdown');

    // Calendar marker hit areas are at least 44px square in landscape.
    await openLandscape(page, '/app/calendar', viewport);
    await expect(page.locator('.calendar-timeline').first()).toBeVisible({ timeout: 20_000 });
    await expectMinTouchTargets(page, '.calendar-shell');

    // Keyboard inset keeps the capture field and its action above the keyboard.
    await openLandscape(page, '/app', viewport);
    await expectHandheldShell(page);
    const kbInset = 140;
    await page.evaluate((px) => document.documentElement.style.setProperty('--ime-inset', `${px}px`), kbInset);
    await page.locator('[data-instrument-dock] .ins-system-dock__primary').click();
    const capture = page.locator('.capture-sheet[role="dialog"]');
    await expect(capture).toBeVisible();
    const captureBox = await capture.boundingBox();
    expect(captureBox!.y + captureBox!.height).toBeLessThanOrEqual(viewport.height - kbInset + 1);
    const footer = await capture.locator('.capture-act-footer').boundingBox();
    expect(footer!.y + footer!.height).toBeLessThanOrEqual(viewport.height - kbInset + 1);
    const input = await capture.locator('.capture-act-body').boundingBox();
    expect(input!.y + input!.height).toBeLessThanOrEqual(captureBox!.y + captureBox!.height + 1);
    await expectNoPageOverflow(page);

    // Walkthrough coach mark stays on screen and does not cover its target.
    await openLandscape(page, '/app/help/tutorials/capture-anything', viewport);
    await expectHandheldShell(page);
    await page.evaluate(() => {
      try { localStorage.removeItem('dokkit:walkthrough-active-v1'); } catch { /* ignore */ }
    });
    await page.locator('.help-step__try').first().click();
    const walkPopover = page.locator('[data-walkthrough-popover]');
    await expect(walkPopover).toBeVisible({ timeout: 30_000 });
    const walkSpotlight = page.locator('[data-walkthrough-spotlight]');
    await expect(walkSpotlight).toBeVisible({ timeout: 30_000 });
    const [pop, spot] = await Promise.all([walkPopover.boundingBox(), walkSpotlight.boundingBox()]);
    expect(pop).not.toBeNull();
    expect(spot).not.toBeNull();
    expect(pop!.x).toBeGreaterThanOrEqual(7);
    expect(pop!.y).toBeGreaterThanOrEqual(7);
    expect(pop!.x + pop!.width).toBeLessThanOrEqual(viewport.width - 7);
    expect(pop!.y + pop!.height).toBeLessThanOrEqual(viewport.height - 7);
    const overlaps = pop!.x < spot!.x + spot!.width && pop!.x + pop!.width > spot!.x && pop!.y < spot!.y + spot!.height && pop!.y + pop!.height > spot!.y;
    expect(overlaps, 'walkthrough popover covers its target').toBe(false);
    await expectNoPageOverflow(page);
  });
}

test('landscape 844x390: key surfaces match the landscape visual baselines', async ({ page }) => {
  test.setTimeout(120_000);
  const viewport = { width: 844, height: 390 };

  await openLandscape(page, '/app/help', viewport);
  await page.locator('.help-tutorial-card').first().waitFor({ timeout: 20_000 });
  await expect(page).toHaveScreenshot('landscape-help.png', { timeout: 15_000 });

  await openLandscape(page, '/app/preferences', viewport);
  await page.locator('.prefs-content .prefs-section').first().waitFor({ timeout: 20_000 });
  await expect(page).toHaveScreenshot('landscape-preferences.png', { timeout: 15_000 });

  await openLandscape(page, '/app/teams', viewport);
  await page.locator('.teams-home__board').waitFor({ timeout: 20_000 });
  await expect(page).toHaveScreenshot('landscape-teams.png', { timeout: 15_000 });

  await openLandscape(page, `/app/jobs/${JOB_ASHWORTH}`, viewport);
  await page.locator('.job-workspace-layout').waitFor({ timeout: 20_000 });
  await expect(page).toHaveScreenshot('landscape-job-detail.png', { timeout: 15_000 });

  await openLandscape(page, `/app/meetings/${MEETING_DETAIL_ID}`, viewport);
  await page.locator('.commitment-brief').waitFor({ timeout: 20_000 });
  await expect(page).toHaveScreenshot('landscape-meeting-detail.png', { timeout: 15_000 });

  await openLandscape(page, `/app/travel/${TRIP_ID}`, viewport);
  await page.locator('.trip-day-panel').waitFor({ timeout: 20_000 });
  await expect(page).toHaveScreenshot('landscape-travel-detail.png', { timeout: 15_000 });
});

for (const viewport of VIEWPORTS) {
  const label = `${viewport.width}x${viewport.height}`;

  test(`landscape ${label}: Meetings matches the landscape visual baseline`, async ({ page }) => {
    test.setTimeout(120_000);
    await openLandscape(page, '/app/meetings', viewport);
    await page.locator('.meetings-landscape-list a.ins-object-row').first().waitFor({ timeout: 20_000 });
    await page.locator('.meetings-landscape-detail .commitment-brief').waitFor({ timeout: 20_000 });
    await expect(page).toHaveScreenshot(`landscape-meetings-${label}.png`, { timeout: 15_000 });
  });
}

test('portrait 390x844: landscape rules stay off and key screens keep their portrait layout', async ({ page }) => {
  test.setTimeout(120_000);
  const viewport = { width: 390, height: 844 };

  await openLandscape(page, '/app', viewport);
  await expect(page.locator('.experience-mobile-frame')).not.toHaveClass(/is-phone-landscape/);
  await expect(page.locator('.today-landscape-pane')).toHaveCount(0);
  await expectNoPageOverflow(page);
  await page.locator('.today-period-board__task-row').first().waitFor({ timeout: 20_000 });
  await expect(page).toHaveScreenshot('portrait-today-390x844.png', { timeout: 15_000 });

  await openLandscape(page, '/app/help', viewport);
  await expect(page.locator('.experience-mobile-frame')).not.toHaveClass(/is-phone-landscape/);
  await expect(page.locator('.help-hero')).toBeVisible({ timeout: 20_000 });
  await expectNoPageOverflow(page);
  await expect(page).toHaveScreenshot('portrait-help-390x844.png', { timeout: 15_000 });
});
