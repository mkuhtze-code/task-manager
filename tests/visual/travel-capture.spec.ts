import { test, expect, type Page } from '@playwright/test';
import { preparePage, TEST_USER_ID } from './support/session';
import { stubBackend, gotoSurface, settle, settleChrome, REST_FIXTURES } from './support/app';

/**
 * Batch 7 — Travel audit.
 *
 * Covers the Travel list, trip detail, days, stops, bookings, documents,
 * capture/travel sheets, travel banner and empty/error/loading states at
 * 360 × 800, 360 × 640 and 1440 × 900 in light and dark.
 */

const TRIP_ID = 'p1000000-0000-4000-8000-000000000001';
const DAY_ONE = 'p2000000-0000-4000-8000-000000000001';
const DAY_TWO = 'p2000000-0000-4000-8000-000000000002';
const USER_ID = TEST_USER_ID;
const CREATED = '2026-02-24T09:00:00.000Z';

const base = REST_FIXTURES as unknown as Record<string, Array<Record<string, unknown>>>;

const TRIPS = base.trips.map((trip) => ({
  ...trip,
  intent: 'work',
  time_zone: 'Europe/London',
  updated_at: '2026-02-24T09:00:00.000Z',
}));

const TRIP_DAYS = base.trip_days.map((day) => ({
  ...day,
  day_start: '08:00',
  day_end: '18:00',
  notes: null,
  base_location_text: 'Bristol depot',
  base_lat: 51.4545,
  base_lng: -2.5879,
  arrival_time: null,
  departure_time: null,
  route_polyline: null,
  drive_from_base_mins: null,
}));

const ACTIVITIES = base.activities.map((activity) => ({
  ...activity,
  lat: 51.3811,
  lng: -2.359,
  route_polyline: null,
  presence: 'fixed',
}));

const TRAVEL_DOCUMENTS = [
  {
    id: 'd1000000-0000-4000-8000-000000000001',
    user_id: USER_ID,
    trip_id: TRIP_ID,
    trip_day_id: DAY_ONE,
    doc_type: 'flight',
    record_kind: 'flight',
    booking_status: 'confirmed',
    evidence_status: 'documented',
    provider_name: 'Air New Zealand',
    status_note: null,
    title: 'Flight NZ512 Auckland to Wellington',
    body: 'Departs 07:00, arrives 08:05. PNR ABC123.',
    reference_code: 'ABC123',
    carrier: 'Air New Zealand',
    location_text: 'AKL → WLG',
    starts_at: '2026-03-02T07:00:00.000Z',
    ends_at: '2026-03-02T08:05:00.000Z',
    storage_path: 'travel-docs/demo/ticket.pdf',
    original_filename: 'ticket.pdf',
    activity_id: 'c1000000-0000-4000-8000-000000000001',
    source: 'manual',
    created_at: CREATED,
    updated_at: CREATED,
  },
  {
    id: 'd1000000-0000-4000-8000-000000000002',
    user_id: USER_ID,
    trip_id: TRIP_ID,
    trip_day_id: DAY_TWO,
    doc_type: 'booking',
    record_kind: 'accommodation',
    booking_status: 'unconfirmed',
    evidence_status: 'unverified',
    provider_name: null,
    status_note: null,
    title: 'Bristol Harbour Hotel',
    body: null,
    reference_code: null,
    carrier: null,
    location_text: 'Bristol Harbour Hotel, Bristol',
    starts_at: '2026-03-02T15:00:00.000Z',
    ends_at: '2026-03-03T11:00:00.000Z',
    storage_path: null,
    original_filename: null,
    activity_id: null,
    source: 'paste',
    created_at: CREATED,
    updated_at: CREATED,
  },
];

const ACCOMMODATIONS = [
  {
    id: 'h1000000-0000-4000-8000-000000000001',
    trip_id: TRIP_ID,
    user_id: USER_ID,
    location_text: 'Bristol Harbour Hotel, Bristol',
    lat: 51.4479,
    lng: -2.5956,
    check_in_date: '2026-03-02',
    check_out_date: '2026-03-03',
    arrival_time: '15:00',
    departure_time: '11:00',
  },
];

const LIBRARY_ITEMS = [
  {
    id: 'l1000000-0000-4000-8000-000000000001',
    trip_id: TRIP_ID,
    user_id: USER_ID,
    name: "Tony's Italian",
    location_text: '1 Harbour Road, Bristol',
    lat: 51.449,
    lng: -2.597,
    notes: 'Book for four.',
    created_at: CREATED,
  },
  {
    id: 'l1000000-0000-4000-8000-000000000002',
    trip_id: TRIP_ID,
    user_id: USER_ID,
    name: 'Clifton Suspension Bridge',
    location_text: null,
    lat: null,
    lng: null,
    notes: null,
    created_at: CREATED,
  },
];

const DISRUPTIONS = [
  {
    id: 'x1000000-0000-4000-8000-000000000001',
    kind: 'delay',
    title: 'Flight delayed by 90 minutes',
    details: 'Airline text at 06:10.',
    status: 'open',
    updated_at: '2026-03-02T06:15:00.000Z',
    evidence_status: 'documented',
    observed_at: '2026-03-02T06:15:00.000Z',
    impact_snapshot: {
      status: 'at_risk_tight',
      severity: 'high',
      explanation: 'Arrival at the next fixed stop is tight against the booking window.',
      timingShiftMins: 90,
      projectedWindowMins: 30,
      nextFixedActivityTitle: 'Drop samples at the Bristol depot',
    },
  },
];

const RECOVERY = {
  options: [
    {
      id: 'option-1',
      label: 'Alternative 1',
      availableWindowMins: 120,
      estimatedMarginMins: 45,
      status: 'feasible',
      explanation: 'Leaves 45 minutes after the transfer estimate.',
      bookingUrl: 'https://example.com/flight',
    },
  ],
  downstreamCommitment: {
    title: 'Drop samples at the Bristol depot',
    tripDate: '2026-03-02',
    tripLocalTime: '10:30',
    timeZone: 'Europe/London',
  },
  counts: { feasible: 1 },
  note: 'Transfer estimates are user-supplied and remain unverified.',
};

async function audit(page: Page) {
  await page.waitForTimeout(200);
  return page.evaluate(() => {
    const roots = new Set<HTMLElement>();
    const visibleDialogs = Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"]')).filter((el) => {
      const style = window.getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0;
    });
    if (visibleDialogs.length) visibleDialogs.forEach((el) => roots.add(el));
    else document.querySelectorAll<HTMLElement>('#main-content, .desk-workspace').forEach((el) => roots.add(el));
    if (!roots.size) roots.add(document.body);
    const seenEls = new Set<Element>();
    const all: Element[] = [];
    roots.forEach((root) => root.querySelectorAll('*').forEach((el) => { if (!seenEls.has(el)) { seenEls.add(el); all.push(el); } }));
    const visible = (el: Element) => {
      const style = window.getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      return style.display !== 'none' && style.visibility !== 'hidden' && parseFloat(style.opacity || '1') > 0 && rect.width > 0 && rect.height > 0;
    };
    const describe = (el: Element) => {
      const r = el.getBoundingClientRect();
      return {
        tag: el.tagName.toLowerCase(),
        cls: typeof el.className === 'string' ? el.className.slice(0, 80) : '',
        name: (el.getAttribute('aria-label') || el.textContent?.trim().replace(/\s+/g, ' ').slice(0, 70) || el.getAttribute('placeholder') || el.getAttribute('type') || ''),
        w: Math.round(r.width * 10) / 10,
        h: Math.round(r.height * 10) / 10,
        x: Math.round(r.left * 10) / 10,
        y: Math.round(r.top * 10) / 10,
      };
    };
    const targets = Array.from(new Set(all.flatMap((el) => Array.from(el.querySelectorAll<HTMLElement>('a[href], button, input:not([type="hidden"]), select, textarea, summary, [role="button"], [role="menuitem"], [role="option"], [role="tab"]')))))
      .filter((el) => !el.closest('.app-sidebar, .desk-sidebar, .desk-product-nav, .instrument-dock, [data-instrument-dock]'))
      .filter(visible);
    const withPseudo = (el: Element) => {
      const isCheck = el.matches('input[type="checkbox"], input[type="radio"]');
      const label = isCheck ? el.closest('label') : null;
      const rect = (label ?? el).getBoundingClientRect();
      const pseudo = window.getComputedStyle(el, '::after');
      const pw = pseudo.content && pseudo.content !== 'none' ? Math.max(parseFloat(pseudo.width) || 0, parseFloat(pseudo.minWidth) || 0) : 0;
      const ph = pseudo.content && pseudo.content !== 'none' ? Math.max(parseFloat(pseudo.height) || 0, parseFloat(pseudo.minHeight) || 0) : 0;
      return { w: Math.max(rect.width, pw), h: Math.max(rect.height, ph) };
    };
    const short = targets
      .map((el) => {
        const desc = describe(el);
        const hit = withPseudo(el);
        return { ...desc, hitW: Math.round(hit.w), hitH: Math.round(hit.h) };
      })
      .filter((item) => item.hitW < 43.5 || item.hitH < 43.5);

    const edgeTargets = targets
      .filter((el) => !el.closest('.surface-date-carousel, .calendar-week__scroll, .trip-day-strip, .day-toggle-row'))
      .map((el) => describe(el))
      .filter((item) => item.tag !== 'select' && (item.x < -0.5 || item.x + item.w > window.innerWidth + 0.5));

    const clipped = all
      .filter((el) => ['H1', 'H2', 'H3', 'P', 'SPAN', 'DD', 'DT', 'STRONG', 'A', 'BUTTON', 'LABEL', 'SMALL', 'CODE', 'LI', 'TIME'].includes(el.tagName))
      .filter(visible)
      .filter((el) => {
        const rect = el.getBoundingClientRect();
        if (rect.width <= 1 || rect.height <= 1) return false;
        const style = window.getComputedStyle(el);
        const hiddenX = ['hidden', 'clip', 'auto', 'scroll'].includes(style.overflowX);
        return hiddenX && el.scrollWidth > el.clientWidth + 1 && el.textContent?.trim();
      })
      .map((el) => {
        const d = describe(el);
        return { ...d, clientW: el.clientWidth, scrollW: el.scrollWidth, textOverflow: getComputedStyle(el).textOverflow, whiteSpace: getComputedStyle(el).whiteSpace };
      });

    const fields = Array.from(new Set(all.flatMap((el) => Array.from(el.querySelectorAll<HTMLElement>('input:not([type="hidden"]), select, textarea')))))
      .filter(visible)
      .map((el) => {
        const style = window.getComputedStyle(el);
        const control = el as HTMLInputElement;
        const label = control.labels?.[0]?.textContent?.trim().replace(/\s+/g, ' ').slice(0, 70) || el.getAttribute('aria-label') || '';
        const isCheck = el.matches('input[type="checkbox"], input[type="radio"]');
        return {
          ...describe(el),
          label,
          border: isCheck || (style.borderTopStyle !== 'none' && parseFloat(style.borderTopWidth) >= 1) || (style.borderRightStyle !== 'none' && parseFloat(style.borderRightWidth) >= 1) || (style.borderBottomStyle !== 'none' && parseFloat(style.borderBottomWidth) >= 1) || (style.borderLeftStyle !== 'none' && parseFloat(style.borderLeftWidth) >= 1),
          bg: style.backgroundColor,
        };
      });

    const unstyledButtons = targets
      .filter((el) => el.tagName === 'BUTTON')
      .filter((el) => {
        const s = window.getComputedStyle(el);
        const hasBorder = (s.borderTopStyle !== 'none' && parseFloat(s.borderTopWidth) >= 1) || (s.borderRightStyle !== 'none' && parseFloat(s.borderRightWidth) >= 1) || (s.borderBottomStyle !== 'none' && parseFloat(s.borderBottomWidth) >= 1) || (s.borderLeftStyle !== 'none' && parseFloat(s.borderLeftWidth) >= 1);
        return !hasBorder && s.backgroundColor === 'rgba(0, 0, 0, 0)';
      })
      .map(describe);

    const dialogs = Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"]')).filter(visible).map((el) => {
      const r = el.getBoundingClientRect();
      return { name: el.getAttribute('aria-label') || el.getAttribute('aria-labelledby'), left: Math.round(r.left), top: Math.round(r.top), right: Math.round(r.right), bottom: Math.round(r.bottom), iw: window.innerWidth, ih: window.innerHeight };
    });

    return {
      innerWidth: window.innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
      targetCount: targets.length,
      short,
      edgeTargets,
      clipped,
      unlabeled: fields.filter((f) => !f.label),
      borderless: fields.filter((f) => !f.border),
      unstyledButtons,
      dialogs,
    };
  });
}

async function dump(page: Page, label: string) {
  const report = await audit(page);
  // eslint-disable-next-line no-console
  console.log(`\n=== ${label} ===\n` + JSON.stringify(report, null, 1));
}

async function openTravel(page: Page, options: { width?: number; height?: number; theme?: 'light' | 'dark'; rest?: Record<string, unknown[]>; beforeGoto?: (page: Page) => Promise<void> } = {}) {
  const { width = 360, height = 800, theme = 'light', rest = {}, beforeGoto } = options;
  await page.setViewportSize({ width, height });
  await stubBackend(page, {
    trips: TRIPS,
    trip_days: TRIP_DAYS,
    activities: ACTIVITIES,
    travel_documents: TRAVEL_DOCUMENTS,
    accommodations: ACCOMMODATIONS,
    trip_library_items: LIBRARY_ITEMS,
    ...rest,
  });
  await preparePage(page, theme);
  if (beforeGoto) await beforeGoto(page);
  await gotoSurface(page, '/app/travel');
  await expect(page.locator('body')).toContainText('Bristol site week');
  await settleChrome(page, true);
  await settle(page);
}

async function openTrip(page: Page, options: { width?: number; height?: number; theme?: 'light' | 'dark'; rest?: Record<string, unknown[]>; beforeGoto?: (page: Page) => Promise<void> } = {}) {
  await openTravel(page, options);
  await page.locator('a.ins-object-row[data-experience-object="trip"]').first().click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Bristol site week');
  await settle(page);
}

async function expectAuditRules(page: Page, label: string) {
  const report = await audit(page);
  expect(report.scrollWidth, `${label} horizontal overflow`).toBeLessThanOrEqual(report.innerWidth + 1);
  expect(report.short, `${label} short targets`).toEqual([]);
  expect(report.edgeTargets, `${label} offscreen targets`).toEqual([]);
  expect(report.clipped, `${label} clipped text`).toEqual([]);
  expect(report.unlabeled, `${label} fields without labels`).toEqual([]);
  expect(report.borderless, `${label} fields without borders`).toEqual([]);
  expect(report.unstyledButtons, `${label} unstyled buttons`).toEqual([]);
  expect(
    report.dialogs.filter((d) => d.left < 0 || d.top < 0 || d.right > d.iw || d.bottom > d.ih),
    `${label} dialogs outside screen`
  ).toEqual([]);
  return report;
}

async function focusAudit(page: Page, label: string) {
  await page.evaluate(() => {
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]');
    const root = dialog || document.querySelector<HTMLElement>('.desk-workspace') || document.querySelector<HTMLElement>('#main-content') || document.body;
    if (!root.hasAttribute('tabindex')) root.setAttribute('tabindex', '-1');
    root.focus();
  });
  const seen = new Set<string>();
  const failures: unknown[] = [];
  for (let i = 0; i < 30; i += 1) {
    await page.keyboard.press('Tab');
    const info = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      if (!el || el === document.body || !el.closest('#main-content, .desk-workspace, [role="dialog"]')) return null;
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return null;
      const style = window.getComputedStyle(el);
      const pseudoIndicator = ['::before', '::after'].some((pseudo) => {
        const p = window.getComputedStyle(el, pseudo);
        if (!p.content || p.content === 'none') return false;
        const hasOutline = p.outlineStyle !== 'none' && parseFloat(p.outlineWidth) > 0;
        const hasShadow = p.boxShadow !== 'none';
        const hasBg = p.backgroundColor !== 'rgba(0, 0, 0, 0)' && p.backgroundColor !== 'transparent';
        return hasOutline || hasShadow || hasBg;
      });
      return {
        key: `${el.tagName}:${typeof el.className === 'string' ? el.className : ''}:${el.getAttribute('aria-label') || el.textContent?.trim().slice(0, 30)}`,
        name: el.getAttribute('aria-label') || el.textContent?.trim().slice(0, 40) || el.tagName,
        cls: typeof el.className === 'string' ? el.className : '',
        focusVisible: el.matches(':focus-visible'),
        outlineStyle: style.outlineStyle,
        outlineWidth: style.outlineWidth,
        boxShadow: style.boxShadow,
        pseudoIndicator,
      };
    });
    if (!info) continue;
    if (seen.has(info.key)) break;
    seen.add(info.key);
    if (!info.focusVisible || (info.outlineStyle === 'none' && info.boxShadow === 'none' && !info.pseudoIndicator)) failures.push(info);
  }
  await page.evaluate(() => window.scrollTo(0, 0));
  expect(seen.size, `${label} keyboard focus reach`).toBeGreaterThan(0);
  expect(failures, `${label} focus indicator`).toEqual([]);
}

async function closeDialog(page: Page) {
  const dialog = page.getByRole('dialog').last();
  const close = dialog.getByRole('button', { name: 'Close', exact: true }).first();
  await close.click({ force: true });
  await expect(page.getByRole('dialog')).toHaveCount(0);
}

async function closeAllDialogs(page: Page) {
  for (let i = 0; i < 5; i += 1) {
    const dialog = page.locator('[role="dialog"]:visible').last();
    if (!(await dialog.count())) break;
    const dismiss = dialog.getByRole('button', { name: /^(Close|Return to editing|Keep editing)$/ }).first();
    if (await dismiss.count()) await dismiss.click({ force: true, timeout: 3000 }).catch(() => {});
    else await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
  }
  await expect(page.getByRole('dialog')).toHaveCount(0);
}

async function stubTravelApis(page: Page, disruptions: unknown[] = DISRUPTIONS) {
  await page.route('**/api/travel/*/disruptions', (route) => {
    if (route.request().method() === 'GET') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ disruptions }) });
    }
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ disruption: disruptions[0] }) });
  });
  await page.route('**/api/travel/*/recovery', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(RECOVERY) })
  );
}

async function stubAutocomplete(page: Page, error = false) {
  await page.route('**/api/travel/autocomplete**', (route) => {
    if (error) return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'unavailable' }) });
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        predictions: [{
          placeId: 'p1',
          text: 'Bristol Harbour Hotel, Bristol',
          mainText: 'Bristol Harbour Hotel',
          secondaryText: 'Bristol BS1',
          distanceMeters: 420,
        }],
      }),
    });
  });
}

/* ------------------------------------------------------------------ */
/* Travel list                                                        */
/* ------------------------------------------------------------------ */

for (const theme of ['light', 'dark'] as const) {
  for (const viewport of [
    { name: '360x800', width: 360, height: 800 },
    { name: '360x640', width: 360, height: 640 },
    { name: '1440x900', width: 1440, height: 900 },
  ]) {
    test(`list audit ${viewport.name} ${theme}`, async ({ page }) => {
      await openTravel(page, { width: viewport.width, height: viewport.height, theme });
      await expectAuditRules(page, `Travel list ${viewport.name} ${theme}`);
      await focusAudit(page, `Travel list ${viewport.name} ${theme}`);
      await expect(page).toHaveScreenshot(`travel-list-${viewport.name}-${theme}.png`);
    });
  }
}

test('list filters, search, empty and error states', async ({ page }) => {
  await openTravel(page, { width: 360, height: 800 });
  await page.getByRole('tab', { name: /Past/ }).click();
  await expect(page.getByText('Nothing in this view').or(page.getByText('No trips yet'))).toBeVisible();
  await expectAuditRules(page, 'Travel list filtered empty');
  await page.getByRole('tab', { name: /All/ }).click();
  await page.getByLabel('Search trips').fill('nothing matches this');
  await expect(page.getByText('Nothing in this view')).toBeVisible();
  await expectAuditRules(page, 'Travel list search empty');
  await page.getByLabel('Search trips').fill('');
  await expect(page.locator('body')).toContainText('Bristol site week');

  await page.setViewportSize({ width: 360, height: 640 });
  await stubBackend(page, { trips: [], trip_days: [], activities: [] });
  await preparePage(page, 'light');
  await gotoSurface(page, '/app/travel');
  await expect(page.getByText('No trips yet')).toBeVisible();
  await expectAuditRules(page, 'Travel list empty');

  await stubBackend(page, { trips: TRIPS, trip_days: TRIP_DAYS, activities: ACTIVITIES });
  await page.route('**/rest/v1/trips**', async (route) => {
    if (route.request().method() === 'GET') {
      return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ message: 'failed' }) });
    }
    return route.fallback();
  });
  await gotoSurface(page, '/app/travel');
  await expect(page.getByRole('button', { name: /Trips couldn't load/ })).toBeVisible();
  await expectAuditRules(page, 'Travel list error');
});

/* ------------------------------------------------------------------ */
/* Trip detail and desktop trip workspace                             */
/* ------------------------------------------------------------------ */

for (const theme of ['light', 'dark'] as const) {
  for (const viewport of [
    { name: '360x800', width: 360, height: 800 },
    { name: '360x640', width: 360, height: 640 },
    { name: '1440x900', width: 1440, height: 900 },
  ]) {
    test(`detail audit ${viewport.name} ${theme}`, async ({ page }) => {
      await openTrip(page, { width: viewport.width, height: viewport.height, theme });
      await expectAuditRules(page, `Trip detail ${viewport.name} ${theme}`);
      await focusAudit(page, `Trip detail ${viewport.name} ${theme}`);
      await expect(page).toHaveScreenshot(`travel-detail-${viewport.name}-${theme}.png`);
    });
  }
}

test('detail date editor, timezone editor, day sheet and map', async ({ page }) => {
  await openTrip(page, { width: 360, height: 640 });
  await page.getByRole('button', { name: 'Edit dates' }).click();
  await expectAuditRules(page, 'Trip date editor');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button', { name: 'Cancel' }).click();

  await page.locator('.trip-timezone-trigger').click();
  await expectAuditRules(page, 'Trip timezone editor');
  await focusAudit(page, 'Trip timezone editor');
  await expect(page.getByRole('group', { name: 'Trip timezone' })).toHaveScreenshot('travel-timezone-360x640-light.png');
  await page.getByRole('button', { name: 'Cancel' }).click();

  await page.getByRole('button', { name: /Day details/ }).click();
  const dayDialog = page.getByRole('dialog', { name: 'Day shape' });
  await expect(dayDialog).toBeVisible();
  await expectAuditRules(page, 'Day sheet');
  await focusAudit(page, 'Day sheet');
  await expect(dayDialog).toHaveScreenshot('travel-day-sheet-360x640-light.png');
  await closeDialog(page);

  await page.getByRole('button', { name: 'Map', exact: true }).click();
  await expectAuditRules(page, 'Trip map dialog');
  await closeDialog(page);

  await page.getByRole('button', { name: 'Add stop', exact: true }).first().click();
  await expectAuditRules(page, 'Capture sheet');
  await page.getByRole('button', { name: /More options/ }).click();
  await expectAuditRules(page, 'Capture sheet more options');
  await focusAudit(page, 'Capture sheet more options');
  await expect(page.getByRole('dialog', { name: 'Add a trip stop' })).toHaveScreenshot('travel-capture-more-360x640-light.png');
  await closeDialog(page);
});

test('plan trip sheet at phone and desktop dark', async ({ page }) => {
  for (const theme of ['light', 'dark'] as const) {
    await openTravel(page, { width: 360, height: 640, theme });
    await page.getByRole('button', { name: 'Plan trip' }).first().click();
    const dialog = page.getByRole('dialog', { name: 'Plan a trip' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByLabel('Trip clock')).toBeVisible();
    await expectAuditRules(page, `Plan trip sheet 360x640 ${theme}`);
    await focusAudit(page, `Plan trip sheet ${theme}`);
    await expect(dialog).toHaveScreenshot(`travel-plan-sheet-360x640-${theme}.png`);
    await page.getByLabel('Name').fill('Bristol site week');
    await expect(page.getByLabel('Start date')).toBeVisible();
    await expect(page.getByLabel('End date')).toBeVisible();
    await closeDialog(page);
  }
  await openTravel(page, { width: 1440, height: 900, theme: 'dark' });
  await page.getByRole('button', { name: 'Plan trip' }).first().click();
  await expect(page.getByRole('dialog', { name: 'Plan a trip' }).getByLabel('Trip clock')).toBeHidden();
  await expectAuditRules(page, 'Plan trip sheet 1440x900 dark');
  await closeDialog(page);
});

test('activity detail, stay sheet and library flows', async ({ page }) => {
  await openTrip(page, { width: 360, height: 640 });
  await page.locator('.ins-travel-stop-row__body').first().click();
  const activity = page.getByRole('dialog', { name: /Edit stop:/ });
  await expect(activity).toBeVisible();
  await expectAuditRules(page, 'Activity detail');
  await focusAudit(page, 'Activity detail');
  await expect(activity).toHaveScreenshot('travel-activity-detail-360x640-light.png');
  await closeAllDialogs(page);

  await page.getByRole('button', { name: 'Stay', exact: true }).click();
  const stay = page.getByRole('dialog', { name: 'Stay' });
  await expect(stay).toBeVisible();
  await expectAuditRules(page, 'Stay sheet');
  await page.getByRole('button', { name: '+ Add accommodation' }).click();
  await expectAuditRules(page, 'Stay add sheet');
  await focusAudit(page, 'Stay add sheet');
  await expect(page.getByLabel('Check-in date')).toBeVisible();
  await expect(page.getByLabel('Check-out date')).toBeVisible();
  await page.getByRole('button', { name: /Set arrival/ }).click();
  await expectAuditRules(page, 'Stay add times');
  await closeDialog(page);

  await page.getByRole('button', { name: 'Library', exact: true }).click();
  const library = page.getByRole('dialog', { name: 'Library' });
  await expect(library).toBeVisible();
  await expectAuditRules(page, 'Library list');
  await expect(library).toHaveScreenshot('travel-library-list-360x640-light.png');
  await page.locator('.library-row-open').first().click();
  await expectAuditRules(page, 'Library edit');
  await focusAudit(page, 'Library edit');
  await expect(page.getByLabel('Name')).toBeVisible();
  await expect(page.getByLabel('Notes')).toBeVisible();
  await closeDialog(page);

  await page.getByRole('button', { name: 'Library', exact: true }).click();
  await page.locator('.library-row .btn-text').first().click();
  await expectAuditRules(page, 'Library schedule');
  await closeDialog(page);

  await page.getByRole('button', { name: 'Library', exact: true }).click();
  await page.getByRole('button', { name: '+ Add to library' }).click();
  await expectAuditRules(page, 'Library add');
  await closeDialog(page);

  await page.getByRole('button', { name: 'Library', exact: true }).click();
  await page.getByRole('button', { name: 'Search places' }).click();
  await expectAuditRules(page, 'Library places');
  await expect(page.getByLabel('Search places')).toBeVisible();
  await closeDialog(page);
});

test('find place empty, results and error states', async ({ page }) => {
  await openTrip(page, {
    width: 360,
    height: 640,
    beforeGoto: (p) => stubAutocomplete(p, false),
  });
  await page.getByRole('button', { name: 'Find place' }).click();
  const findPlace = page.getByRole('dialog', { name: 'Find a place' });
  await expect(findPlace).toBeVisible();
  await expectAuditRules(page, 'Find place empty');
  await expect(findPlace.getByRole('button', { name: 'Here' })).toBeDisabled();
  await page.getByLabel('Place or address').fill('Bristol Harbour');
  await expect(findPlace.getByText('Bristol Harbour Hotel', { exact: true })).toBeVisible();
  await expectAuditRules(page, 'Find place results');
  await focusAudit(page, 'Find place results');
  await expect(findPlace).toHaveScreenshot('travel-find-place-360x640-light.png');
  await closeDialog(page);

  await openTrip(page, {
    width: 360,
    height: 640,
    theme: 'dark',
    beforeGoto: (p) => stubAutocomplete(p, true),
  });
  await page.getByRole('button', { name: 'Find place' }).click();
  await page.getByLabel('Place or address').fill('Bristol Harbour');
  await expect(page.getByRole('dialog', { name: 'Find a place' }).getByRole('alert')).toContainText('Place search unavailable');
  await expectAuditRules(page, 'Find place error');
  await closeDialog(page);
});

test('vault empty, adding, booking, flight, expanded docs, disruption and recovery', async ({ page }) => {
  await openTrip(page, {
    width: 360,
    height: 640,
    beforeGoto: async (p) => {
      await stubTravelApis(p);
      await stubAutocomplete(p, false);
    },
  });
  await page.getByRole('button', { name: 'Vault', exact: true }).click();
  const vault = page.getByRole('dialog', { name: 'Trip vault' });
  await expect(vault).toBeVisible();
  await expectAuditRules(page, 'Vault list');
  await expect(vault).toContainText('Flight NZ512');
  await vault.locator('.vault-doc-toggle').first().click();
  await expect(vault.locator('.vault-doc-toggle').first()).toHaveAttribute('aria-expanded', 'true');
  await expectAuditRules(page, 'Vault expanded doc');
  await focusAudit(page, 'Vault expanded doc');
  await expect(vault).toContainText('Booking status');

  await vault.getByRole('button', { name: /Report disruption/ }).click();
  await expectAuditRules(page, 'Vault disruption form');
  await vault.getByRole('button', { name: 'Cancel' }).click();
  await vault.getByRole('button', { name: 'Compare recovery options' }).click();
  await expectAuditRules(page, 'Vault recovery panel');
  await focusAudit(page, 'Vault recovery panel');
  await vault.getByRole('button', { name: 'Hide recovery comparison' }).click();

  await vault.getByRole('button', { name: /Add to vault/ }).click();
  await expectAuditRules(page, 'Vault adding');
  await vault.getByRole('button', { name: 'Booking', exact: true }).click();
  await expectAuditRules(page, 'Vault adding booking');
  await expect(vault.getByLabel('Place / accommodation')).toBeVisible();
  await expect(vault.locator('.vault-check-row')).toHaveCount(1);
  await vault.getByRole('button', { name: 'Flight', exact: true }).click();
  await expectAuditRules(page, 'Vault adding flight');
  await expect(vault.getByLabel('Title')).toBeVisible();
  await expect(vault.getByLabel('Reference')).toBeVisible();
  await focusAudit(page, 'Vault adding flight');
  await expect(vault).toHaveScreenshot('travel-vault-add-360x640-light.png');
  await vault.getByRole('button', { name: 'Cancel' }).click();
  await closeDialog(page);

  await openTrip(page, {
    width: 1440,
    height: 900,
    theme: 'dark',
    beforeGoto: (p) => stubTravelApis(p),
  });
  await page.getByRole('button', { name: 'Vault', exact: true }).first().click();
  await expectAuditRules(page, 'Vault desktop dark');
  await closeDialog(page);
});

test('vault empty state and dark sheets', async ({ page }) => {
  await openTrip(page, {
    width: 360,
    height: 640,
    theme: 'dark',
    rest: { travel_documents: [], trip_library_items: [] },
    beforeGoto: (p) => stubTravelApis(p, []),
  });
  await expectAuditRules(page, 'Trip detail 360x640 dark');
  await page.getByRole('button', { name: 'Vault', exact: true }).click();
  const vault = page.getByRole('dialog', { name: 'Trip vault' });
  await expect(vault).toContainText('Nothing stored yet');
  await expectAuditRules(page, 'Vault empty dark');
  await expect(vault).toHaveScreenshot('travel-vault-empty-360x640-dark.png');
  await closeDialog(page);

  await page.getByRole('button', { name: 'Add stop', exact: true }).first().click();
  await expectAuditRules(page, 'Capture sheet dark');
  await expect(page.getByRole('dialog', { name: 'Add a trip stop' })).toHaveScreenshot('travel-capture-360x640-dark.png');
  await closeDialog(page);

  await page.getByRole('button', { name: 'Library', exact: true }).click();
  await expectAuditRules(page, 'Library empty dark');
  await expect(page.getByRole('dialog', { name: 'Library' })).toContainText('Save places and things');
  await closeDialog(page);
});

test('travel banner stays compact on desktop and fits on phone', async ({ page }) => {
  for (const viewport of [{ width: 360, height: 800 }, { width: 1440, height: 900 }]) {
    await page.setViewportSize(viewport);
    await stubBackend(page, { trips: TRIPS, trip_days: TRIP_DAYS, activities: ACTIVITIES, travel_documents: TRAVEL_DOCUMENTS });
    await preparePage(page, 'light');
    // On Today a phone shows the compact travel regime row instead of this
    // banner, so the phone banner is checked on the Jobs list.
    await gotoSurface(page, viewport.width === 1440 ? '/app' : '/app/jobs');
    const banner = page.locator('.travel-aware-banner').first();
    await banner.waitFor({ timeout: 15_000 });
    await settleChrome(page, true);
    await expectAuditRules(page, `Travel banner ${viewport.width}`);
    const box = await banner.boundingBox();
    expect(box, 'banner box').not.toBeNull();
    if (viewport.width === 1440) {
      expect(box!.height, 'desktop banner height stays compact').toBeLessThanOrEqual(44);
      expect(box!.width, 'desktop banner spans the workspace').toBeGreaterThan(900);
      await expect(banner).toHaveScreenshot('travel-banner-1440x900-light.png');
    } else {
      await expect(banner).toHaveScreenshot('travel-banner-360x800-light.png');
    }
  }
});

