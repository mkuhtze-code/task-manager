import { test, expect } from '@playwright/test';
import { preparePage, TEST_USER_ID } from './support/session';
import { stubBackend, gotoSurface } from './support/app';

/**
 * Today layer evidence.
 *
 * The day must answer four questions at both widths: which day is this, how
 * much time is committed and left, what fixed commitments occupy the day, and
 * what work comes next. Capture stays the frame's single entry.
 */

const TODAY_MEETINGS = [
  {
    id: 'm1000000-0000-4000-8000-000000000010',
    user_id: TEST_USER_ID,
    text: 'Survey with the Bramble builder',
    kind: 'meeting',
    status: 'planned',
    duration_mins: 45,
    start_time: '2026-03-02T09:30:00.000Z',
    source: 'planned',
    job_id: 'a1000000-0000-4000-8000-000000000001',
    location_text: 'Bramble Close, Bath',
    lat: 51.3811,
    lng: -2.359,
    notes: null,
    updated_at: '2026-03-01T09:00:00.000Z',
  },
  {
    id: 'm1000000-0000-4000-8000-000000000011',
    user_id: TEST_USER_ID,
    text: 'Quote review — Ashworth',
    kind: 'meeting',
    status: 'planned',
    duration_mins: 30,
    start_time: '2026-03-02T14:00:00.000Z',
    source: 'planned',
    job_id: 'a1000000-0000-4000-8000-000000000002',
    location_text: 'Ashworth Road, Bath',
    lat: 51.3851,
    lng: -2.3645,
    notes: null,
    updated_at: '2026-03-01T09:00:00.000Z',
  },
];

test.beforeEach(async ({ page }) => {
  await stubBackend(page, { meetings: TODAY_MEETINGS, calendar_events: [] });
  await preparePage(page, 'light');
});

async function boxY(page: import('@playwright/test').Page, text: string | RegExp) {
  const box = await page.getByText(text).first().boundingBox();
  expect(box, `no box for ${String(text)}`).not.toBeNull();
  return box!.y;
}

test('phone: day identity, capacity, fixed commitments, next work', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await gotoSurface(page, '/app');

  // Which day.
  await expect(page.getByRole('heading', { name: 'Today' }).first()).toBeVisible();
  await expect(page.getByText('Monday, 2 Mar').first()).toBeVisible();

  // How much time is committed and left.
  const header = page.getByTestId('today-instrument');
  await expect(header).toBeVisible();
  await expect(header.getByTestId('today-capacity-gauge')).toBeVisible();
  await expect(header.getByText(/^COMMITTED$/i)).toBeVisible();
  await expect(header.getByText(/^WORK LEFT$/i)).toBeVisible();

  // Fixed commitments appear on the timeline at their time.
  const commitment = page.getByText('Survey with the Bramble builder').first();
  await expect(commitment).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText('Quote review — Ashworth').first()).toBeVisible();

  // Work is present, and the morning commitment sits after the 9a task but
  // before the midday task: fixed time orders the day.
  const firstTask = page.getByText('Site visit — Bramble Close bathroom').first();
  await expect(firstTask).toBeVisible();
  const midday = page.getByText('Collect tiles from the yard').first();
  await expect(midday).toBeVisible();
  expect(await boxY(page, 'Site visit — Bramble Close bathroom')).toBeLessThan(
    await boxY(page, 'Survey with the Bramble builder')
  );
  expect(await boxY(page, 'Survey with the Bramble builder')).toBeLessThan(
    await boxY(page, 'Collect tiles from the yard')
  );

  // One capture entry, owned by the frame.
  await expect(page.locator('[data-testid="surface-capture-primary"]')).toHaveCount(1);
});

test('phone: content fills the screen under capture and the last card scrolls clear', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await gotoSurface(page, '/app');

  const capture = page.locator('[data-testid="surface-capture-primary"]');
  await expect(capture).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('.today-period-board__task-row').first()).toBeVisible({ timeout: 20_000 });

  const layout = await page.evaluate(() => {
    const workspace = document.querySelector('.experience-mobile-frame__workspace') as HTMLElement;
    const dock = document.querySelector('[data-instrument-dock]') as HTMLElement;
    const pill = document.querySelector('[data-testid="surface-capture-primary"]') as HTMLElement;
    const ws = workspace.getBoundingClientRect();
    const dockBox = dock.getBoundingClientRect();
    const pillBox = pill.getBoundingClientRect();
    return {
      viewportHeight: window.innerHeight,
      workspaceBottom: ws.bottom,
      workspaceScrolls: workspace.scrollHeight > workspace.clientHeight,
      dockTop: dockBox.top,
      pillTop: pillBox.top,
      pillBottom: pillBox.bottom,
      pillPosition: getComputedStyle(pill).position,
    };
  });
  // The workspace runs to the bottom of the screen; the capture pill floats on top.
  expect(Math.abs(layout.workspaceBottom - layout.viewportHeight)).toBeLessThanOrEqual(1.5);
  expect(layout.workspaceScrolls).toBe(true);
  expect(layout.pillPosition).toBe('fixed');
  expect(layout.pillBottom).toBeLessThanOrEqual(layout.dockTop + 1);

  // At the end of the scroll, the last card clears both the pill and the dock.
  await page.evaluate(() => {
    const workspace = document.querySelector('.experience-mobile-frame__workspace') as HTMLElement;
    workspace.scrollTop = workspace.scrollHeight;
  });
  await page.waitForTimeout(200);
  const end = await page.evaluate(() => {
    const cards = Array.from(
      document.querySelectorAll<HTMLElement>('.today-period-board__period, .today-future-reminders, .today-placement-review'),
    ).filter((node) => node.getBoundingClientRect().width > 0);
    const last = cards.reduce((lowest, node) =>
      node.getBoundingClientRect().bottom > lowest.getBoundingClientRect().bottom ? node : lowest,
    );
    const lastBox = last.getBoundingClientRect();
    const pill = document.querySelector('[data-testid="surface-capture-primary"]') as HTMLElement;
    const dock = document.querySelector('[data-instrument-dock]') as HTMLElement;
    return {
      lastTop: lastBox.top,
      lastBottom: lastBox.bottom,
      pillTop: pill.getBoundingClientRect().top,
      dockTop: dock.getBoundingClientRect().top,
    };
  });
  expect(end.lastTop).toBeGreaterThan(0);
  expect(end.lastBottom).toBeLessThanOrEqual(end.pillTop - 8);
  expect(end.lastBottom).toBeLessThanOrEqual(end.dockTop - 8);
});

test('wide: the day header states the same read and numbers', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await gotoSurface(page, '/app');

  const header = page.getByRole('banner', { name: 'Today context' });
  await expect(header).toBeVisible({ timeout: 20_000 });
  await expect(header.getByRole('heading', { name: 'Today' })).toBeVisible();
  await expect(header.getByText('Monday, 2 Mar')).toBeVisible();

  // Committed and remaining time are stated, not only drawn.
  await expect(header.getByLabel('Committed demand and remaining workday time')).toBeVisible();
  const text = await header.innerText();
  expect(text).toMatch(/committed/i);
  expect(text).toMatch(/work left/i);
  expect(text).toMatch(/room|clear|on track|tight/i);

  // The same fixed commitment is on the day board, with work after it.
  await expect(page.getByText('Survey with the Bramble builder').first()).toBeVisible({
    timeout: 20_000,
  });
  await expect(page.getByText('Site visit — Bramble Close bathroom').first()).toBeVisible();
  await expect(page.locator('[data-testid="surface-capture-primary"]')).toHaveCount(1);
});

test('phone: Today commitment edit has at least a 44px tap area', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await stubBackend(page, { meetings: TODAY_MEETINGS, calendar_events: [] });
  await preparePage(page, 'light');
  await gotoSurface(page, '/app');
  const edit = page.locator('.today-period-board__commitment-edit').first();
  await expect(edit).toBeAttached({ timeout: 20_000 });
  await edit.scrollIntoViewIfNeeded();
  await expect(edit).toBeVisible();
  const area = await edit.evaluate((node) => {
    const style = getComputedStyle(node, '::after');
    return {
      content: style.content,
      width: Math.max(Number.parseFloat(style.width) || 0, Number.parseFloat(style.minWidth) || 0),
      height: Math.max(Number.parseFloat(style.height) || 0, Number.parseFloat(style.minHeight) || 0),
      pointerEvents: style.pointerEvents,
    };
  });
  expect(area.content).not.toBe('none');
  expect(area.width).toBeGreaterThanOrEqual(44);
  expect(area.height).toBeGreaterThanOrEqual(44);
  expect(area.pointerEvents).not.toBe('none');
});

test('phone: the active timer title shows in full without an ellipsis', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await stubBackend(page);
  await preparePage(page, 'light');
  await gotoSurface(page, '/app');

  const title = page.locator('.dokkit-player-title').first();
  await expect(title).toBeVisible({ timeout: 20_000 });
  await expect(title).toHaveText('Site visit — Bramble Close bathroom');
  const metrics = await title.evaluate((node) => {
    const style = getComputedStyle(node);
    return {
      scrollWidth: node.scrollWidth,
      clientWidth: node.clientWidth,
      textOverflow: style.textOverflow,
    };
  });
  expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.clientWidth + 1);
  expect(metrics.textOverflow).not.toBe('ellipsis');
});

test('phone: Today information labels are at least 11px', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await stubBackend(page);
  await preparePage(page, 'light');
  await gotoSurface(page, '/app');
  await expect(page.locator('.today-next-commitment__label').first()).toBeVisible({ timeout: 20_000 });
  const sizes = await page.evaluate(() =>
    ['.today-next-commitment__label', '.today-period-board__commitment-kind']
      .map((selector) => document.querySelector(selector))
      .filter((node): node is Element => node !== null)
      .map((node) => Number.parseFloat(getComputedStyle(node).fontSize))
  );
  expect(sizes.length).toBeGreaterThan(0);
  for (const size of sizes) expect(size).toBeGreaterThanOrEqual(11);
});

test('phone 430: next work is the one clear focus and nothing overflows', async ({ page }) => {
  await page.setViewportSize({ width: 430, height: 900 });
  await gotoSurface(page, '/app');

  const next = page.locator('.today-period-board__task-line.is-next').first();
  await expect(next).toBeVisible({ timeout: 20_000 });
  const state = await page.evaluate(() => {
    const row = document.querySelector<HTMLElement>('.today-period-board__task-line.is-next .today-period-board__task-row');
    const title = document.querySelector<HTMLElement>('.today-period-board__task-line.is-next .today-period-board__task-copy strong');
    const other = Array.from(document.querySelectorAll<HTMLElement>('.today-period-board__task-line:not(.is-next)'))
      .find((node) => node.getClientRects().length > 0);
    const hero = document.querySelector<HTMLElement>('.today-hero');
    return {
      overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
      titleSize: title ? Number.parseFloat(getComputedStyle(title).fontSize) : 0,
      border: row ? Number.parseFloat(getComputedStyle(row).borderTopWidth) : 0,
      otherOpacity: other ? Number.parseFloat(getComputedStyle(other).opacity) : 1,
      heroShadow: hero ? getComputedStyle(hero).boxShadow : 'none',
      sharedHeader: Boolean(document.querySelector('.page-header--unified[data-header-surface="today"]')),
    };
  });
  expect(state.overflow).toBe(false);
  expect(state.titleSize).toBeGreaterThanOrEqual(16);
  expect(state.border).toBeGreaterThanOrEqual(2);
  expect(state.otherOpacity).toBeLessThanOrEqual(0.8);
  // The old standalone Today hero is gone; its shadow now belongs to the one
  // shared header card across Today, Jobs, Meetings and Travel.
  expect(state.sharedHeader).toBe(true);
  expect(state.heroShadow).not.toBe('none');
});
