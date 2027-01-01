import { test, expect, type Page } from '@playwright/test';
import { preparePage } from './support/session';
import { stubBackend, gotoSurface, settle, settleChrome } from './support/app';
import { REST_FIXTURES } from './fixtures/data';

/**
 * PR 6 — the Travel layer.
 *
 * A trip must read as the same object as a task, Job and Meeting: one identity,
 * one quiet context, one state marker, and a detail whose title is in the
 * header, whose record panel is neutral paper and whose sections are ruled.
 * The fixture trip is active today, and its days carry real windows, so the
 * day read and the stop rows show real numbers.
 */

const TRIP = 'p1000000-0000-4000-8000-000000000001';

const fixtures = REST_FIXTURES as unknown as Record<string, Array<Record<string, unknown>>>;

const trips = fixtures.trips.map((trip) => ({
  ...trip,
  intent: 'work',
  time_zone: 'Europe/London',
  updated_at: '2026-02-24T09:00:00.000Z',
}));

const tripDays = fixtures.trip_days.map((day) => ({
  ...day,
  day_start: '08:00',
  day_end: '18:00',
  notes: null,
  base_location_text: 'Bristol depot',
}));

async function openTravel(page: Page, width: number, height: number) {
  await page.setViewportSize({ width, height });
  await stubBackend(page, { trips, trip_days: tripDays });
  await preparePage(page, 'light');
  await gotoSurface(page, '/app/travel');
  await expect(page.locator('body')).toContainText('Bristol site week');
  await settleChrome(page, true);
}

async function expectNoOverflow(page: Page) {
  const sizes = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(sizes.scrollWidth).toBeLessThanOrEqual(sizes.innerWidth + 1);
}

test('phone: Travel lists ruled trips, then opens one ruled day', async ({ page }) => {
  await openTravel(page, 390, 844);

  const sections = page.locator('.trip-section');
  await expect(sections).toHaveCount(1);
  await expect(sections.first().getByRole('heading', { level: 2 })).toHaveText('In motion');
  await expect(sections.first().locator('.trip-section-count')).toHaveText('1');

  const rows = page.locator('a.ins-object-row[data-experience-object="trip"]');
  await expect(rows).toHaveCount(1);
  const row = rows.first();
  await expect(row).toHaveAttribute('href', new RegExp('/travel/' + TRIP + '$'));
  await expect(row).toHaveAttribute('data-object-state', 'active');
  await expect(row.locator('.trip-row__marker')).toHaveCount(1);
  await expect(row.locator('.ins-object-row__identity')).toHaveText('Bristol site week');
  await expect(row.locator('.ins-object-row__glance')).toHaveText('Day 1 of 3 · 3 stops');
  await expect(row.locator('.ins-object-row__context')).toHaveText(
    '2 Mar – 4 Mar · 3 days · In motion'
  );
  await expect(page.getByRole('button', { name: 'Delete Bristol site week' })).toBeVisible();

  // The item is a ruled row, not a card, and the delete action is beside it.
  const wrapperShape = await page.locator('.travel-row').first().evaluate((node) => {
    const style = getComputedStyle(node);
    return { radius: style.borderRadius, bottom: style.borderBottomWidth, shadow: style.boxShadow };
  });
  expect(wrapperShape.radius).toBe('0px');
  expect(wrapperShape.bottom).toBe('1px');
  expect(wrapperShape.shadow).toBe('none');

  await expectNoOverflow(page);
  await expect(page).toHaveScreenshot('travel-phone-list.png');

  await row.click();
  await expect(page).toHaveURL(new RegExp('/app/travel/' + TRIP + '$'));

  // The page title is the trip identity, in the shared detail header.
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Bristol site week');

  const panel = page.locator('.trip-record-panel.ins-detail-identity-panel');
  await expect(panel).toBeVisible();
  await expect(panel).toContainText('Trip record');
  await expect(panel).toContainText('2 Mar – 4 Mar');
  await expect(panel).toContainText('2 days planned');
  await expect(panel.getByRole('button', { name: 'Edit dates' })).toBeVisible();
  await expect(page.locator('.trip-timezone-control')).toContainText('Europe/London');

  // The day read is a ruled section with real numbers, not a tinted card.
  const day = page.locator('.trip-day-panel');
  await expect(day).toContainText('Day window');
  await expect(day).toContainText('Add stop');
  await expect(day).not.toContainText('NaN');
  const dayShape = await day.evaluate((node) => {
    const style = getComputedStyle(node);
    return { radius: style.borderRadius, shadow: style.boxShadow, border: style.borderTopWidth };
  });
  expect(dayShape.radius).toBe('0px');
  expect(dayShape.shadow).toBe('none');
  expect(dayShape.border).toBe('0px');

  // Every stop is a scan row: kind and name, facts below, time at the edge.
  const stops = page.locator('.ins-travel-stop-row');
  await expect(stops).toHaveCount(2);
  await expect(stops.first().locator('.ins-travel-stop-row__name')).toHaveText(
    'Drop samples at the Bristol depot'
  );
  await expect(stops.first().locator('.ins-travel-stop-row__glance')).toContainText('10:30a');

  const sequence = page.locator('.ins-detail-section--travel-day');
  await expect(sequence.getByRole('heading', { name: 'Day sequence' })).toBeVisible();
  const sequenceShape = await sequence.evaluate((node) => {
    const style = getComputedStyle(node);
    return { radius: style.borderRadius, shadow: style.boxShadow, border: style.borderTopWidth };
  });
  expect(sequenceShape.radius).toBe('0px');
  expect(sequenceShape.shadow).toBe('none');
  expect(sequenceShape.border).toBe('1px');

  await expectNoOverflow(page);
  await expect(page).toHaveScreenshot('travel-phone-detail.png');
});

test('wide: Travel keeps the register and opens the same trip record', async ({ page }) => {
  await openTravel(page, 1440, 900);

  await expect(page.locator('.desk-travel-register')).toContainText('TRAVEL REGISTER');
  const rows = page.locator('a.ins-object-row[data-experience-object="trip"]');
  await expect(rows).toHaveCount(1);
  await expect(rows.first().locator('.ins-object-row__identity')).toHaveText('Bristol site week');

  await expectNoOverflow(page);
  await expect(page).toHaveScreenshot('travel-wide-list.png');

  await rows.first().click();
  await expect(page).toHaveURL(new RegExp('/app/travel/' + TRIP + '$'));
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Bristol site week');
  await expect(page.locator('.trip-record-panel')).toContainText('2 days planned');
  await expect(page.locator('.trip-day-panel')).not.toContainText('NaN');
  await expect(page.locator('.ins-travel-stop-row')).toHaveCount(2);
  await expect(page.getByRole('heading', { name: 'Day sequence' })).toBeVisible();

  await expectNoOverflow(page);
  await expect(page).toHaveScreenshot('travel-wide-detail.png');
});

test('phone: travel controls have at least 44px tap areas', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const activities = fixtures.activities.map((activity) => ({ ...activity, lat: 51.3811, lng: -2.359 }));
  await stubBackend(page, { trips, trip_days: tripDays, activities });
  await preparePage(page, 'light');
  await gotoSurface(page, '/app/travel');
  await expect(page.locator('body')).toContainText('Bristol site week');
  await settleChrome(page, true);
  await page.locator('a.ins-object-row[data-experience-object="trip"]').first().click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Bristol site week');
  await expect(page.locator('.trip-stop-maps-link').first()).toBeVisible();
  for (const selector of ['.trip-stop-maps-link', '.ins-travel-stop-row .check-btn', '.trip-timezone-trigger']) {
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

test('phone: the trip banner subtitle wraps without an ellipsis', async ({ page }) => {
  await openTravel(page, 390, 844);

  const sub = page.locator('.travel-aware-banner-sub').first();
  await expect(sub).toBeVisible();
  const metrics = await sub.evaluate((node) => {
    const style = getComputedStyle(node);
    return {
      scrollWidth: node.scrollWidth,
      clientWidth: node.clientWidth,
      whiteSpace: style.whiteSpace,
    };
  });
  expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.clientWidth + 1);
  expect(metrics.whiteSpace).not.toBe('nowrap');
});

test('phone 360: a long trip glance keeps the name readable and both stop totals agree', async ({ page }) => {
  const LAW_TRIP = 'p1000000-0000-4000-8000-000000000011';
  const LAW_DAY_ONE = 'p2000000-0000-4000-8000-000000000011';
  const LAW_DAY_TWO = 'p2000000-0000-4000-8000-000000000012';
  const baseTrip = {
    user_id: '00000000-0000-4000-8000-000000000001',
    intent: 'work',
    time_zone: 'Europe/London',
    created_at: '2026-02-24T09:00:00.000Z',
    updated_at: '2026-02-24T09:00:00.000Z',
  };
  const lawActivities = [
    {
      id: 'c1000000-0000-4000-8000-000000000011',
      user_id: '00000000-0000-4000-8000-000000000001',
      trip_day_id: LAW_DAY_ONE,
      text: 'Arrive and settle in',
      activity_type: 'stop',
      time_type: 'flexible',
      location_text: 'In laws house',
      status: 'pending',
      stop_kind: 'leisure',
      presence: 'duration',
      estimate_mins: 60,
      order_index: 0,
    },
    {
      id: 'c1000000-0000-4000-8000-000000000012',
      user_id: '00000000-0000-4000-8000-000000000001',
      trip_day_id: LAW_DAY_TWO,
      text: 'Head home',
      activity_type: 'stop',
      time_type: 'flexible',
      location_text: 'Home',
      status: 'pending',
      stop_kind: 'leisure',
      presence: 'duration',
      estimate_mins: 30,
      order_index: 0,
    },
  ];
  const trips = [
    {
      ...baseTrip,
      id: LAW_TRIP,
      name: 'In laws',
      start_date: '2026-03-02',
      end_date: '2026-03-03',
    },
  ];
  const tripDays = [
    { id: LAW_DAY_ONE, trip_id: LAW_TRIP, user_id: '00000000-0000-4000-8000-000000000001', date: '2026-03-02' },
    { id: LAW_DAY_TWO, trip_id: LAW_TRIP, user_id: '00000000-0000-4000-8000-000000000001', date: '2026-03-03' },
  ];

  await page.setViewportSize({ width: 360, height: 800 });
  await stubBackend(page, {
    trips,
    trip_days: tripDays,
    activities: lawActivities,
  });
  await preparePage(page, 'light');
  await gotoSurface(page, '/app/travel');
  await expect(page.locator('body')).toContainText('In laws');
  await settleChrome(page, true);
  await settle(page);

  const banner = page.locator('.travel-aware-banner').first();
  await expect(banner.locator('.travel-aware-banner-meta')).toContainText('Day 1 of 2 · 2 stops');

  const lawRow = page.locator('a.ins-object-row[data-trip-id="' + LAW_TRIP + '"]');
  await expect(lawRow.locator('.ins-object-row__identity')).toHaveText('In laws');
  await expect(lawRow.locator('.ins-object-row__glance')).toHaveText(
    'Day 1 of 2 · ends tomorrow · 2 stops'
  );

  // The name stays on one line and does not collapse to one letter per line
  // beside the longer active glance. The delete action stays in the row.
  const lawMetrics = await lawRow.locator('.ins-object-row__identity').evaluate((node) => {
    const style = getComputedStyle(node);
    const rect = node.getBoundingClientRect();
    return {
      width: rect.width,
      height: rect.height,
      lineHeight: Number.parseFloat(style.lineHeight),
      wordBreak: style.wordBreak,
      scrollWidth: node.scrollWidth,
      clientWidth: node.clientWidth,
    };
  });
  expect(lawMetrics.width).toBeGreaterThanOrEqual(36);
  expect(lawMetrics.height).toBeLessThanOrEqual(lawMetrics.lineHeight * 1.6);
  expect(lawMetrics.wordBreak).toBe('normal');
  expect(lawMetrics.scrollWidth).toBeLessThanOrEqual(lawMetrics.clientWidth + 1);
  await expect(page.getByRole('button', { name: 'Delete In laws' })).toBeVisible();

  await expectNoOverflow(page);
});

test('phone 360: other trip rows keep a readable title beside the glance', async ({ page }) => {
  await openTravel(page, 360, 800);

  const row = page.locator('a.ins-object-row[data-experience-object="trip"]').first();
  await expect(row.locator('.ins-object-row__identity')).toHaveText('Bristol site week');
  await expect(row.locator('.ins-object-row__glance')).toHaveText('Day 1 of 3 · 3 stops');
  const metrics = await row.locator('.ins-object-row__identity').evaluate((node) => {
    const style = getComputedStyle(node);
    const rect = node.getBoundingClientRect();
    return {
      height: rect.height,
      lineHeight: Number.parseFloat(style.lineHeight),
      wordBreak: style.wordBreak,
      scrollWidth: node.scrollWidth,
      clientWidth: node.clientWidth,
    };
  });
  // A long name may wrap at word boundaries, but it never collapses to letters.
  expect(metrics.height).toBeLessThanOrEqual(metrics.lineHeight * 2.2);
  expect(metrics.wordBreak).toBe('normal');
  expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.clientWidth + 1);
  await expectNoOverflow(page);
});

test('phone: travel day metrics are at least 11px', async ({ page }) => {
  await openTravel(page, 390, 844);
  await page.locator('a.ins-object-row[data-experience-object="trip"]').first().click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Bristol site week');
  const metric = page.locator('.travel-detail-surface .trip-day-plan-glance__item span').first();
  await expect(metric).toBeVisible();
  const size = await metric.evaluate((node) => Number.parseFloat(getComputedStyle(node).fontSize));
  expect(size).toBeGreaterThanOrEqual(11);
});
