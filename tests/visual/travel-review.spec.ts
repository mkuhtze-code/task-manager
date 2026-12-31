import { test, expect, type Page } from '@playwright/test';
import path from 'node:path';
import fs from 'node:fs';
import { preparePage, TEST_USER_ID } from './support/session';
import { stubBackend, gotoSurface, settle, settleChrome } from './support/app';

/**
 * Design-review capture for the Travel phone pass.
 *
 * Set TRAVEL_REVIEW=before or TRAVEL_REVIEW=after to write 360 px screenshots
 * into docs/design-review/travel-360/. The Fiji trip mirrors the owner's real
 * trip shape: an eight-day multi-stop trip with stops, a flight, a stay,
 * booking records, a prep list and a linked event.
 */

const phase = process.env.TRAVEL_REVIEW;
test.skip(!phase, 'Design-review capture only (set TRAVEL_REVIEW=before|after)');

const OUT_DIR = path.resolve('docs/design-review/travel-360');
const USER_ID = TEST_USER_ID;
const CREATED = '2026-02-24T09:00:00.000Z';
const TRIP_ID = 'f1000000-0000-4000-8000-000000000001';
const DAY_TODAY = 'f2000000-0000-4000-8000-000000000003';
const DAY_PLAN = 'f2000000-0000-4000-8000-000000000004';
const DAY_DATES = [
  '2026-02-28', '2026-03-01', '2026-03-02', '2026-03-03',
  '2026-03-04', '2026-03-05', '2026-03-06', '2026-03-07',
];
const DAY_IDS = DAY_DATES.map((_, index) => `f2000000-0000-4000-8000-00000000000${index + 1}`);

const FIJI_TRIP = {
  id: TRIP_ID,
  user_id: USER_ID,
  name: 'Fiji',
  start_date: DAY_DATES[0],
  end_date: DAY_DATES[DAY_DATES.length - 1],
  intent: 'personal',
  time_zone: 'Pacific/Auckland',
  notes: 'Denarau first, then Malolo.',
  created_at: CREATED,
  updated_at: CREATED,
};

const FIJI_DAYS = DAY_DATES.map((date, index) => ({
  id: DAY_IDS[index],
  trip_id: TRIP_ID,
  user_id: USER_ID,
  date,
  title: index < 4 ? 'Denarau' : 'Malolo Island',
  day_start: '08:00',
  day_end: '20:00',
  notes: null,
  base_location_text: index < 4 ? 'Sofitel Fiji Resort, Denarau Island' : 'Six Senses Fiji, Malolo Island',
  base_lat: index < 3 ? -17.8045 : -17.7333,
  base_lng: index < 3 ? 177.4015 : 177.1833,
  drive_from_base_mins: null,
  arrival_time: null,
  departure_time: null,
  route_polyline: null,
}));

const FIJI_ACTIVITIES = [
  {
    id: 'f3000000-0000-4000-8000-000000000001',
    user_id: USER_ID,
    trip_day_id: DAY_TODAY,
    text: 'Sunset cruise from Port Denarau',
    activity_type: 'stop',
    estimate_mins: 120,
    drive_mins_to_next: 0,
    location_text: 'Port Denarau Marina, Denarau Island, Fiji',
    lat: -17.7716,
    lng: 177.3811,
    order_index: 0,
    status: 'pending',
    time_type: 'fixed',
    fixed_time: '17:00',
    route_polyline: null,
    stop_kind: 'leisure',
    presence: 'fixed',
    job_id: null,
  },
  {
    id: 'f3000000-0000-4000-8000-000000000002',
    user_id: USER_ID,
    trip_day_id: DAY_TODAY,
    text: 'Dinner at Nadina’s Kitchen',
    activity_type: 'stop',
    estimate_mins: 90,
    drive_mins_to_next: 0,
    location_text: 'Port Denarau Marina, Denarau Island',
    lat: -17.7716,
    lng: 177.3811,
    order_index: 1,
    status: 'pending',
    time_type: 'flexible',
    fixed_time: null,
    route_polyline: null,
    stop_kind: 'food',
    presence: 'duration',
    job_id: null,
  },
  {
    id: 'f3000000-0000-4000-8000-000000000003',
    user_id: USER_ID,
    trip_day_id: DAY_PLAN,
    text: 'Ferry to Malolo Island',
    activity_type: 'stop',
    estimate_mins: 45,
    drive_mins_to_next: 0,
    location_text: 'Port Denarau Marina, Denarau Island',
    lat: -17.7716,
    lng: 177.3811,
    order_index: 0,
    status: 'pending',
    time_type: 'fixed',
    fixed_time: '09:15',
    route_polyline: null,
    stop_kind: 'other',
    presence: 'fixed',
    job_id: null,
  },
  {
    id: 'f3000000-0000-4000-8000-000000000004',
    user_id: USER_ID,
    trip_day_id: DAY_PLAN,
    text: 'Check in at Six Senses Fiji',
    activity_type: 'stop',
    estimate_mins: 30,
    drive_mins_to_next: 0,
    location_text: 'Six Senses Fiji, Malolo Island, Fiji',
    lat: -17.7333,
    lng: 177.1833,
    order_index: 1,
    status: 'pending',
    time_type: 'flexible',
    fixed_time: null,
    route_polyline: null,
    stop_kind: 'stay',
    presence: 'duration',
    job_id: null,
  },
  {
    id: 'f3000000-0000-4000-8000-000000000005',
    user_id: USER_ID,
    trip_day_id: DAY_PLAN,
    text: 'Reef snorkelling trip',
    activity_type: 'stop',
    estimate_mins: 120,
    drive_mins_to_next: 0,
    location_text: 'Malolo Island, Fiji',
    lat: -17.7333,
    lng: 177.1833,
    order_index: 2,
    status: 'pending',
    time_type: 'fixed',
    fixed_time: '14:00',
    route_polyline: null,
    stop_kind: 'leisure',
    presence: 'fixed',
    job_id: null,
  },
];

const FIJI_DOCUMENTS = [
  {
    id: 'f4000000-0000-4000-8000-000000000001',
    user_id: USER_ID,
    trip_id: TRIP_ID,
    trip_day_id: DAY_IDS[0],
    doc_type: 'flight',
    record_kind: 'flight',
    booking_status: 'confirmed',
    evidence_status: 'documented',
    provider_name: 'Fiji Airways',
    status_note: null,
    title: 'Flight FJ410 Auckland to Nadi',
    body: 'Departs Auckland 06:45, arrives Nadi 11:55. PNR K8P2QD.',
    reference_code: 'K8P2QD',
    carrier: 'Fiji Airways',
    location_text: 'AKL → NNI',
    starts_at: '2026-03-01T17:45:00.000Z',
    ends_at: '2026-03-01T22:55:00.000Z',
    storage_path: 'travel-docs/demo/flight.pdf',
    original_filename: 'flight.pdf',
    activity_id: null,
    source: 'manual',
    created_at: CREATED,
    updated_at: CREATED,
  },
  {
    id: 'f4000000-0000-4000-8000-000000000002',
    user_id: USER_ID,
    trip_id: TRIP_ID,
    trip_day_id: DAY_IDS[0],
    doc_type: 'booking',
    record_kind: 'accommodation',
    booking_status: 'confirmed',
    evidence_status: 'documented',
    provider_name: 'Sofitel Fiji',
    status_note: null,
    title: 'Sofitel Fiji Resort — 3 nights',
    body: null,
    reference_code: 'SF-44821',
    carrier: null,
    location_text: 'Sofitel Fiji Resort & Spa, Denarau Island',
    starts_at: '2026-03-02T03:00:00.000Z',
    ends_at: '2026-03-05T01:00:00.000Z',
    storage_path: null,
    original_filename: null,
    activity_id: null,
    source: 'manual',
    created_at: CREATED,
    updated_at: CREATED,
  },
  {
    id: 'f4000000-0000-4000-8000-000000000003',
    user_id: USER_ID,
    trip_id: TRIP_ID,
    trip_day_id: DAY_IDS[4],
    doc_type: 'booking',
    record_kind: 'other',
    booking_status: 'confirmed',
    evidence_status: 'documented',
    provider_name: 'Six Senses Fiji',
    status_note: null,
    title: 'Six Senses Fiji — 3 nights',
    body: null,
    reference_code: 'SS-19004',
    carrier: null,
    location_text: 'Six Senses Fiji, Malolo Island',
    starts_at: '2026-03-05T01:00:00.000Z',
    ends_at: '2026-03-08T01:00:00.000Z',
    storage_path: null,
    original_filename: null,
    activity_id: null,
    source: 'manual',
    created_at: CREATED,
    updated_at: CREATED,
  },
];

const FIJI_STAYS = [
  {
    id: 'f5000000-0000-4000-8000-000000000001',
    trip_id: TRIP_ID,
    user_id: USER_ID,
    location_text: 'Sofitel Fiji Resort & Spa, Denarau Island',
    lat: -17.8045,
    lng: 177.4015,
    check_in_date: '2026-03-02',
    check_out_date: '2026-03-05',
    arrival_time: '14:00',
    departure_time: '11:00',
  },
];

const FIJI_LIBRARY = [
  {
    id: 'f6000000-0000-4000-8000-000000000001',
    trip_id: TRIP_ID,
    user_id: USER_ID,
    name: 'Book reef snorkelling trip',
    location_text: 'Malolo Island, Fiji',
    lat: -17.7333,
    lng: 177.1833,
    notes: 'Ask about the morning boat.',
    created_at: CREATED,
  },
  {
    id: 'f6000000-0000-4000-8000-000000000002',
    trip_id: TRIP_ID,
    user_id: USER_ID,
    name: 'Pack reef shoes and sunscreen',
    location_text: null,
    lat: null,
    lng: null,
    notes: null,
    created_at: CREATED,
  },
  {
    id: 'f6000000-0000-4000-8000-000000000003',
    trip_id: TRIP_ID,
    user_id: USER_ID,
    name: 'Nadina’s Kitchen, Denarau',
    location_text: 'Port Denarau Marina, Denarau Island',
    lat: -17.7716,
    lng: 177.3811,
    notes: 'Book for four.',
    created_at: CREATED,
  },
];

const FIJI_MEETINGS = [
  {
    id: 'f7000000-0000-4000-8000-000000000001',
    user_id: USER_ID,
    trip_id: TRIP_ID,
    text: 'Confirm airport transfer',
    start_time: '2026-03-03T00:00:00.000Z',
    planned_date: '2026-03-03',
    duration_mins: 15,
    status: 'scheduled',
    source: 'planned',
    created_at: CREATED,
    updated_at: CREATED,
    job_id: null,
    location_text: null,
    lat: null,
    lng: null,
    notes: null,
    summary: null,
  },
];

const FIJI_CALENDAR = [
  {
    id: 'f8000000-0000-4000-8000-000000000001',
    user_id: USER_ID,
    trip_id: TRIP_ID,
    title: 'Island dinner on Malolo',
    start_at: '2026-03-04T05:00:00.000Z',
    end_at: '2026-03-04T07:00:00.000Z',
    all_day: false,
    status: 'confirmed',
  },
];

const FIJI_FIXTURES = {
  trips: [FIJI_TRIP],
  trip_days: FIJI_DAYS,
  activities: FIJI_ACTIVITIES,
  travel_documents: FIJI_DOCUMENTS,
  accommodations: FIJI_STAYS,
  trip_library_items: FIJI_LIBRARY,
  meetings: FIJI_MEETINGS,
  calendar_events: FIJI_CALENDAR,
};

const EMPTY_FIXTURES = {
  trips: [],
  trip_days: [],
  activities: [],
  travel_documents: [],
  accommodations: [],
  trip_library_items: [],
  meetings: [],
  calendar_events: [],
};

async function stubTravelApis(page: Page) {
  await page.route('**/api/travel/*/disruptions', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ disruptions: [] }) })
  );
  await page.route('**/api/travel/*/recovery', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ options: [], counts: {} }) })
  );
}

async function shot(page: Page, name: string, fullPage = false) {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(OUT_DIR, `${phase}-${name}.png`), fullPage });
}

async function openTravel(page: Page, fixtures: Record<string, unknown[]>, theme: 'light' | 'dark' = 'light') {
  await page.setViewportSize({ width: 360, height: 800 });
  await stubBackend(page, fixtures);
  await stubTravelApis(page);
  await preparePage(page, theme);
  await gotoSurface(page, '/app/travel');
  await settleChrome(page, true);
  await settle(page);
}

async function openFijiTrip(page: Page, dayIndex = 3, theme: 'light' | 'dark' = 'light') {
  await openTravel(page, FIJI_FIXTURES, theme);
  await page.locator('a.ins-object-row[data-experience-object="trip"]').first().click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Fiji');
  await settle(page);
  const tabs = page.locator('.trip-day-strip [role="tab"]');
  if (await tabs.count() > dayIndex) {
    await tabs.nth(dayIndex).click();
    await settle(page);
  }
}

async function closeDialog(page: Page) {
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
}

for (const theme of ['light', 'dark'] as const) {
  test(`travel list empty ${theme}`, async ({ page }) => {
    await openTravel(page, EMPTY_FIXTURES, theme);
    await expect(page.getByText('No trips yet')).toBeVisible();
    await shot(page, `list-empty-${theme}`);
  });

  test(`travel list Fiji ${theme}`, async ({ page }) => {
    await openTravel(page, FIJI_FIXTURES, theme);
    await expect(page.locator('body')).toContainText('Fiji');
    await shot(page, `list-fiji-${theme}`);
  });

  test(`trip detail Fiji ${theme}`, async ({ page }) => {
    await openFijiTrip(page, 3, theme);
    await shot(page, `detail-fiji-${theme}`);
    await page.locator('.ins-detail-section--travel-day').scrollIntoViewIfNeeded();
    await page.waitForTimeout(150);
    await shot(page, `detail-fiji-day-${theme}`);
  });

  test(`trip detail empty day ${theme}`, async ({ page }) => {
    await openTravel(page, { ...FIJI_FIXTURES, activities: [], travel_documents: [], accommodations: [], trip_library_items: [], meetings: [], calendar_events: [] }, theme);
    await page.locator('a.ins-object-row[data-experience-object="trip"]').first().click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Fiji');
    await settle(page);
    await page.locator('.trip-day-strip [role="tab"]').nth(3).click();
    await settle(page);
    await page.locator('.ins-detail-section--travel-day').scrollIntoViewIfNeeded();
    await page.waitForTimeout(150);
    await shot(page, `detail-empty-day-${theme}`);
  });

  test(`plan trip sheet ${theme}`, async ({ page }) => {
    await openTravel(page, FIJI_FIXTURES, theme);
    await page.getByRole('button', { name: 'Plan trip' }).first().click();
    await expect(page.getByRole('dialog', { name: 'Plan a trip' })).toBeVisible();
    await shot(page, `plan-trip-sheet-${theme}`);
    await closeDialog(page);
  });

  test(`library and vault Fiji ${theme}`, async ({ page }) => {
    await openFijiTrip(page, 3, theme);
    await page.getByRole('button', { name: 'Library', exact: true }).click();
    await expect(page.getByRole('dialog', { name: 'Library' })).toBeVisible();
    await shot(page, `library-fiji-${theme}`);
    await closeDialog(page);
    await page.getByRole('button', { name: 'Vault', exact: true }).click();
    await expect(page.getByRole('dialog', { name: 'Trip vault' })).toBeVisible();
    await settle(page);
    await shot(page, `vault-fiji-${theme}`);
    await closeDialog(page);
  });

  test(`library and vault empty ${theme}`, async ({ page }) => {
    await openTravel(page, { ...FIJI_FIXTURES, travel_documents: [], trip_library_items: [] }, theme);
    await page.locator('a.ins-object-row[data-experience-object="trip"]').first().click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Fiji');
    await settle(page);
    await page.getByRole('button', { name: 'Library', exact: true }).click();
    await expect(page.getByRole('dialog', { name: 'Library' })).toBeVisible();
    await shot(page, `library-empty-${theme}`);
    await closeDialog(page);
    await page.getByRole('button', { name: 'Vault', exact: true }).click();
    await expect(page.getByRole('dialog', { name: 'Trip vault' })).toBeVisible();
    await settle(page);
    await shot(page, `vault-empty-${theme}`);
    await closeDialog(page);
  });

  test(`add stop and stop detail ${theme}`, async ({ page }) => {
    await openFijiTrip(page, 3, theme);
    await page.getByRole('button', { name: 'Add stop', exact: true }).first().click();
    await expect(page.getByRole('dialog', { name: 'Add a trip stop' })).toBeVisible();
    await shot(page, `add-stop-sheet-${theme}`);
    await closeDialog(page);
    await page.locator('.ins-travel-stop-row__body').first().click();
    const stop = page.getByRole('dialog', { name: /Edit stop:/ });
    await expect(stop).toBeVisible();
    await shot(page, `stop-detail-sheet-${theme}`);
    await closeDialog(page);
  });

  test(`today trip banner Fiji ${theme}`, async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await stubBackend(page, FIJI_FIXTURES);
    await stubTravelApis(page);
    await preparePage(page, theme);
    await gotoSurface(page, '/app');
    await settleChrome(page, true);
    await settle(page);
    await expect(page.locator('body')).toContainText('Fiji');
    await shot(page, `today-trip-banner-${theme}`);
  });
}
