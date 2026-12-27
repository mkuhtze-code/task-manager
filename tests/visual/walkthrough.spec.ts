import { test, expect, type Page } from '@playwright/test';
import { preparePage, TEST_USER_ID } from './support/session';
import { installStatefulBackend } from './support/statefulBackend';
import { gotoSurface, settleChrome } from './support/app';

/**
 * Guided walkthrough on real screens.
 *
 * Every run checks the same contract on a phone-sized viewport:
 * - the step opens the screen it names (navigation really happened),
 * - the target is in view and its spotlight rect matches the real element,
 * - the popover never covers the target and stays inside the viewport,
 * - the dim layer and spotlight let taps and scrolling through,
 * - no step was dropped because its target was missing.
 *
 * Each tutorial that the owner checked (capture, day, calendar, meetings) gets
 * its own run with real navigation.
 */
const USER_SETTINGS = {
  user_id: TEST_USER_ID,
  work_start: '08:00',
  work_end: '16:00',
  work_days: [1, 2, 3, 4, 5],
  timezone: 'Pacific/Auckland',
  sort_mode: 'capacity_first',
  account_tier: 'premium',
  billing_status: 'active',
  onboarded: true,
  role: 'owner',
  work_type: 'trade',
};

const DAY = '2026-03-02';

function makeTask(index: number, text: string, overrides: Record<string, unknown> = {}) {
  return {
    id: `t1000000-0000-4000-8000-00000000000${index}`,
    user_id: TEST_USER_ID,
    text,
    status: 'pending',
    source: 'starter',
    estimate_mins: 25,
    logged_mins: 0,
    started_at: null,
    due_today: true,
    order_index: index,
    created_at: '2026-03-01T09:00:00.000Z',
    surface_date: DAY,
    due_date: null,
    intended_time: null,
    location_text: null,
    lat: null,
    lng: null,
    requires_visit: null,
    drive_mins_to_next: 0,
    route_polyline: null,
    info: '',
    job_id: null,
    original_input: null,
    time_role: null,
    trigger_condition: null,
    team_offer_id: null,
    team_offer_acknowledged_at: null,
    ...overrides,
  };
}

const TASKS = [
  makeTask(1, 'Order 6 sheets of ply'),
  makeTask(2, 'Call Henderson about the roof quote'),
  makeTask(3, 'Pick up flashing from the merchant'),
  makeTask(4, 'Invoice the Taylor job'),
  makeTask(5, 'Measure the Rata Street kitchen'),
  makeTask(6, 'Book the sparky for Thursday'),
  makeTask(7, 'Send the bathroom quote'),
  makeTask(8, 'Check scaffold hire dates'),
];

function makeMeeting(index: number, overrides: Record<string, unknown> = {}) {
  const hour = 10 + index;
  return {
    id: `m1000000-0000-4000-8000-00000000000${index}`,
    user_id: TEST_USER_ID,
    text: `Site call ${index}`,
    kind: index % 2 === 0 ? 'call' : 'meeting',
    status: 'scheduled',
    duration_mins: 30,
    start_time: `${DAY}T${String(hour).padStart(2, '0')}:00:00.000Z`,
    planned_date: null,
    source: 'manual',
    job_id: null,
    trip_id: null,
    location_text: null,
    lat: null,
    lng: null,
    notes: null,
    details: {},
    created_at: '2026-03-01T20:00:00.000Z',
    updated_at: '2026-03-01T20:00:00.000Z',
    ...overrides,
  };
}

const MEETINGS = [1, 2, 3, 4, 5, 6].map((index) => makeMeeting(index));

type Tables = Record<string, Record<string, unknown>[]>;

function baseTables(extra: Tables = {}): Tables {
  return {
    user_settings: [USER_SETTINGS],
    tutorial_progress: [],
    tasks: [],
    jobs: [],
    meetings: [],
    meeting_participants: [],
    meeting_observations: [],
    meeting_decisions: [],
    meeting_actions: [],
    meeting_media: [],
    calendar_events: [],
    trips: [],
    trip_days: [],
    activities: [],
    ...extra,
  };
}

async function openWalkthrough(page: Page, path: string, tables: Tables = {}) {
  await preparePage(page, 'light');
  await page.addInitScript(() => {
    const missing: unknown[] = [];
    (window as unknown as { __walkthroughMissing?: unknown[] }).__walkthroughMissing = missing;
    window.addEventListener('dokkit:walkthrough-missing', (event) => {
      missing.push((event as CustomEvent).detail);
    });
  });
  const backend = await installStatefulBackend(page, baseTables(tables));
  await gotoSurface(page, path);
  await settleChrome(page, false);
  return backend;
}

async function missingSteps(page: Page): Promise<unknown[]> {
  return page.evaluate(
    () => (window as unknown as { __walkthroughMissing?: unknown[] }).__walkthroughMissing ?? [],
  );
}

function pathname(page: Page): string {
  return new URL(page.url()).pathname;
}

/** Waits for the step's real target, then checks rect, view, popover and glow. */
async function expectStepTarget(page: Page) {
  const popover = page.locator('[data-walkthrough-popover]');
  await expect(popover).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('[data-walkthrough-spotlight]')).toBeVisible({ timeout: 30_000 });
  const viewport = page.viewportSize()!;
  let selector = '';
  await expect
    .poll(
      async () => {
        if (!(await popover.isVisible().catch(() => false))) return 'popover hidden';
        const sel = await popover.getAttribute('data-walkthrough-target').catch(() => null);
        if (!sel) return 'no target selector';
        selector = sel;
        const target = page.locator(`${sel}:visible`).first();
        const spot = page.locator('[data-walkthrough-spotlight]');
        const [tb, sb, pb] = await Promise.all([
          target.boundingBox().catch(() => null),
          spot.boundingBox().catch(() => null),
          popover.boundingBox().catch(() => null),
        ]);
        if (!tb || !sb || !pb) return 'missing boxes';
        const rectMatch =
          Math.abs(tb.x - sb.x) <= 2 &&
          Math.abs(tb.y - sb.y) <= 2 &&
          Math.abs(tb.width - sb.width) <= 2 &&
          Math.abs(tb.height - sb.height) <= 2;
        if (!rectMatch) {
          return `spotlight rect ${JSON.stringify(sb)} does not match target ${JSON.stringify(tb)}`;
        }
        const fits = tb.height <= viewport.height - 24;
        const inView =
          tb.y >= -1 &&
          tb.y < viewport.height - 40 &&
          tb.y + tb.height > 0 &&
          tb.x >= -1 &&
          tb.x + tb.width <= viewport.width + 1 &&
          (!fits || tb.y + tb.height <= viewport.height + 1);
        if (!inView) return `target not in view ${JSON.stringify(tb)}`;
        const overlap =
          pb.x < tb.x + tb.width &&
          pb.x + pb.width > tb.x &&
          pb.y < tb.y + tb.height &&
          pb.y + pb.height > tb.y;
        if (overlap) {
          if (fits) return `popover overlaps target ${JSON.stringify({ tb, pb })}`;
          // A target taller than the screen cannot fit beside the popover.
          // It must use the compact edge bar and keep its top in view.
          const placement = await popover.getAttribute('data-placement');
          if (placement !== 'dock-bottom' && placement !== 'dock-top') {
            return `oversized target used placement ${placement}`;
          }
          if (tb.y < -1 || tb.y > viewport.height - 60) {
            return `oversized target top not in view ${JSON.stringify(tb)}`;
          }
        }
        const inside =
          pb.x >= 7 &&
          pb.y >= 7 &&
          pb.x + pb.width <= viewport.width - 7 &&
          pb.y + pb.height <= viewport.height - 7;
        if (!inside) return `popover outside viewport ${JSON.stringify(pb)}`;
        // A clear highlight ring/glow sits above the dim layer.
        const shadow = await spot.evaluate((node) => getComputedStyle(node).boxShadow);
        if (!/var\(--steel\)|rgb|rgba/.test(shadow) || shadow.split(',').length < 4) {
          return `spotlight has no clear ring ${shadow}`;
        }
        return 'ok';
      },
      { timeout: 20_000, intervals: [100, 150, 250, 400] },
    )
    .toBe('ok');
  return { popover, selector, target: page.locator(`${selector}:visible`).first() };
}

async function scrollSnapshot(page: Page): Promise<string> {
  return page.evaluate(() => {
    const values = [String(window.scrollY)];
    document.querySelectorAll('*').forEach((node) => {
      if (node.scrollHeight > node.clientHeight + 4) values.push(String(node.scrollTop));
    });
    return values.join(',');
  });
}

/** Wheel over the spotlight itself; the page (or inner list) must scroll. */
async function expectScrollPassThrough(page: Page) {
  const spot = await page.locator('[data-walkthrough-spotlight]').boundingBox();
  expect(spot).not.toBeNull();
  await page.mouse.move(spot!.x + spot!.width / 2, spot!.y + spot!.height / 2);
  const before = await scrollSnapshot(page);
  await page.mouse.wheel(0, -260);
  await page.waitForTimeout(220);
  let after = await scrollSnapshot(page);
  if (after === before) {
    await page.mouse.wheel(0, 360);
    await page.waitForTimeout(220);
    after = await scrollSnapshot(page);
  }
  // A control pinned in a fixed dock (for example Capture) sits outside the
  // scroll container, so the wheel over it has nothing to scroll. Try the
  // scrim above the popover: the overlay must still let that scroll through.
  if (after === before) {
    const viewport = page.viewportSize()!;
    const pb = await page.locator('[data-walkthrough-popover]').boundingBox();
    const scrimX = viewport.width / 2;
    const scrimY = Math.max(40, Math.min((pb?.y ?? viewport.height) - 48, viewport.height - 80));
    await page.mouse.move(scrimX, scrimY);
    await page.mouse.wheel(0, -260);
    await page.waitForTimeout(220);
    after = await scrollSnapshot(page);
    if (after === before) {
      await page.mouse.wheel(0, 360);
      await page.waitForTimeout(220);
      after = await scrollSnapshot(page);
    }
  }
  expect(after, 'the walkthrough blocked scrolling under the overlay').not.toBe(before);
}

async function startFromHelp(page: Page, slug: string, stepId: string) {
  await page.locator(`#step-${stepId}`).getByRole('button', { name: 'Try it' }).click();
  await page.waitForURL(new RegExp(`walkthrough=${slug}`));
}

test('phone capture tutorial: navigates to Today, highlights Capture, and runs the real capture', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  const backend = await openWalkthrough(page, '/app/help/tutorials/capture-anything', { tasks: TASKS });
  expect(pathname(page)).toContain('/help/tutorials/capture-anything');

  await startFromHelp(page, 'capture-anything', 'open');
  // Real navigation: from Help to Today, with Capture closed so the bar can be tapped.
  await expect.poll(() => pathname(page)).toMatch(/\/app\/?$/);
  const popover = page.locator('[data-walkthrough-popover]');
  await expect(popover).toContainText('1 of 4');
  let step = await expectStepTarget(page);
  expect(step.selector).toContain('data-walkthrough="capture"');
  await expectScrollPassThrough(page);
  // Re-measure the spotlight after the scroll.
  step = await expectStepTarget(page);
  expect(step.selector).toContain('data-walkthrough="capture"');

  // Tapping the highlighted control goes through the overlay.
  await step.target.click();
  await expect(popover).toContainText('2 of 4', { timeout: 15_000 });
  step = await expectStepTarget(page);
  expect(step.selector).toBe('[data-walkthrough="capture-input"]');

  await page.getByLabel('Capture your thoughts').fill('call Julian');
  await expect(popover).toContainText('3 of 4', { timeout: 15_000 });
  step = await expectStepTarget(page);
  expect(step.selector).toBe('[data-walkthrough="capture-review"]');

  await popover.getByRole('button', { name: 'Next' }).click();
  await expect(popover).toContainText('4 of 4', { timeout: 15_000 });
  step = await expectStepTarget(page);
  expect(step.selector).toBe('[data-walkthrough="capture-commit"]');
  await expect(step.target).toBeEnabled({ timeout: 15_000 });
  await step.target.click();

  await expect(page.locator('[data-walkthrough-done]')).toBeVisible({ timeout: 20_000 });
  await expect.poll(() => backend.rows('tutorial_progress').length).toBe(4);
  expect(backend.rows('tutorial_progress').map((row) => row.step_id).sort()).toEqual([
    'add',
    'open',
    'review',
    'type',
  ]);
  expect(await missingSteps(page)).toEqual([]);
  await page.locator('[data-walkthrough-done]').getByRole('button', { name: 'Done' }).click();
  await expect(page.locator('[data-walkthrough-overlay]')).toHaveCount(0);
});

test('phone day tutorial: highlights the ring, NEXT task and Close the day on Today', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  const backend = await openWalkthrough(page, '/app/help/tutorials/shape-your-day', { tasks: TASKS });

  await startFromHelp(page, 'shape-your-day', 'start');
  await expect.poll(() => pathname(page)).toMatch(/\/app\/?$/);
  const popover = page.locator('[data-walkthrough-popover]');
  await expect(popover).toContainText('1 of 5');

  // Real tap on the highlighted day ring opens the dial and advances the step.
  let step = await expectStepTarget(page);
  expect(step.selector).toBe('[data-walkthrough="day-dial"]');
  await step.target.click();
  await expect(popover).toContainText('2 of 5', { timeout: 15_000 });

  // Step 2 closes the dial by itself and points at the NEXT task row.
  step = await expectStepTarget(page);
  expect(step.selector).toMatch(/data-next-task|data-task-id/);
  await expectScrollPassThrough(page);

  const counters = ['3 of 5', '4 of 5', '5 of 5'];
  for (const counter of counters) {
    step = await expectStepTarget(page);
    await popover.getByRole('button', { name: 'Next' }).click();
    await expect(popover).toContainText(counter, { timeout: 15_000 });
  }
  step = await expectStepTarget(page);
  expect(step.selector).toBe('[data-walkthrough="close-day"]');
  await popover.getByRole('button', { name: 'Next' }).click();

  await expect(page.locator('[data-walkthrough-done]')).toBeVisible({ timeout: 15_000 });
  await expect.poll(() => backend.rows('tutorial_progress').length).toBe(5);
  expect(await missingSteps(page)).toEqual([]);
});

test('phone calendar tutorial: navigates Calendar to Connections, back to a Day view, then Preferences', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  const backend = await openWalkthrough(page, '/app/help/tutorials/keep-calendar-honest');

  await startFromHelp(page, 'keep-calendar-honest', 'open');
  await expect.poll(() => pathname(page)).toContain('/calendar');
  const popover = page.locator('[data-walkthrough-popover]');
  await expect(popover).toContainText('1 of 5');
  let step = await expectStepTarget(page);
  expect(step.selector).toBe('.calendar-views');

  // Step 2 opens Connections and points at the calendar connect control.
  await popover.getByRole('button', { name: 'Next' }).click();
  await expect.poll(() => pathname(page)).toContain('/connections');
  await expect(popover).toContainText('2 of 5', { timeout: 15_000 });
  step = await expectStepTarget(page);
  expect(step.selector).toBe('[data-walkthrough="calendar-connect"]');

  // Step 3 returns to Calendar and points at the day rail.
  await popover.getByRole('button', { name: 'Next' }).click();
  await expect.poll(() => pathname(page)).toContain('/calendar');
  await expect(popover).toContainText('3 of 5', { timeout: 15_000 });
  step = await expectStepTarget(page);
  expect(step.selector).toBe('.calendar-day-rail');

  // Step 4 switches to the Day view itself and points at Add.
  await popover.getByRole('button', { name: 'Next' }).click();
  await expect(popover).toContainText('4 of 5', { timeout: 15_000 });
  step = await expectStepTarget(page);
  expect(step.selector).toBe('.calendar-day__add');
  await expect(page.locator('[data-calendar-view="day"]')).toHaveCount(1);

  // Step 5 opens Preferences, scrolls to Notifications and highlights it.
  await popover.getByRole('button', { name: 'Next' }).click();
  await expect.poll(() => pathname(page)).toContain('/preferences');
  await expect(popover).toContainText('5 of 5', { timeout: 15_000 });
  step = await expectStepTarget(page);
  expect(step.selector).toBe('#prefs-alerts');
  await expectScrollPassThrough(page);

  await popover.getByRole('button', { name: 'Next' }).click();
  await expect(page.locator('[data-walkthrough-done]')).toBeVisible({ timeout: 15_000 });
  await expect.poll(() => backend.rows('tutorial_progress').length).toBe(5);
  expect(await missingSteps(page)).toEqual([]);
});

test('phone meeting tutorial: opens the add sheet, the meeting record and back to Meetings', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  const backend = await openWalkthrough(page, '/app/help/tutorials/client-call-site-meeting', {
    meetings: MEETINGS,
  });

  await startFromHelp(page, 'client-call-site-meeting', 'add');
  await expect.poll(() => pathname(page)).toContain('/meetings');
  const popover = page.locator('[data-walkthrough-popover]');
  await expect(popover).toContainText('1 of 5');
  let step = await expectStepTarget(page);
  expect(step.selector).toBe('[data-walkthrough="meeting-add"]');

  // Saving the meeting is the real action for step 1.
  await step.target.click();
  await expect(popover).toContainText('2 of 5', { timeout: 20_000 });
  step = await expectStepTarget(page);
  expect(step.selector).toBe('[data-walkthrough="meeting-row"]');
  await expectScrollPassThrough(page);

  // Step 3 opens the first meeting record, opens Notes and points at the note box.
  await popover.getByRole('button', { name: 'Next' }).click();
  await expect.poll(() => pathname(page)).toMatch(/\/meetings\/[^/]+$/);
  await expect(popover).toContainText('3 of 5', { timeout: 20_000 });
  step = await expectStepTarget(page);
  expect(step.selector).toBe('[data-walkthrough="meeting-log-input"]');

  // Typing one line advances to follow-ups on the same record.
  await step.target.fill('Sarah will send the roof quote by Friday');
  await expect(popover).toContainText('4 of 5', { timeout: 15_000 });
  step = await expectStepTarget(page);
  expect(step.selector).toMatch(/meeting-followups|commitment-tab-outcomes/);

  // Step 5 returns to Meetings and points at the open-actions pulse.
  await popover.getByRole('button', { name: 'Next' }).click();
  await expect.poll(() => pathname(page)).toContain('/meetings');
  await expect(popover).toContainText('5 of 5', { timeout: 15_000 });
  step = await expectStepTarget(page);
  expect(step.selector).toMatch(/meeting-pulse|desk-meetings-overview/);

  await popover.getByRole('button', { name: 'Next' }).click();
  await expect(page.locator('[data-walkthrough-done]')).toBeVisible({ timeout: 15_000 });
  await expect.poll(() => backend.rows('tutorial_progress').length).toBe(5);
  expect(await missingSteps(page)).toEqual([]);
});

test('desktop: guided day walkthrough turns the dial and finishes all five steps', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const backend = await openWalkthrough(page, '/app/help/tutorials/shape-your-day', { tasks: TASKS });

  await startFromHelp(page, 'shape-your-day', 'start');
  await expect.poll(() => pathname(page)).toMatch(/\/app\/?$/);

  const popover = page.locator('[data-walkthrough-popover]');
  await expect(popover).toContainText('1 of 5');
  let step = await expectStepTarget(page);

  // Tapping the real ring is the dial action and advances by itself.
  await step.target.click();
  await expect(popover).toContainText('2 of 5', { timeout: 15_000 });

  for (const counter of ['3 of 5', '4 of 5', '5 of 5']) {
    step = await expectStepTarget(page);
    await popover.getByRole('button', { name: 'Next' }).click();
    await expect(popover).toContainText(counter, { timeout: 15_000 });
  }
  await expectStepTarget(page);
  await popover.getByRole('button', { name: 'Next' }).click();

  await expect(page.locator('[data-walkthrough-done]')).toBeVisible({ timeout: 15_000 });
  await expect.poll(() => backend.rows('tutorial_progress').length).toBe(5);
  expect(backend.rows('tutorial_progress').map((row) => row.step_id).sort()).toEqual([
    'close',
    'next',
    'rain',
    'start',
    'work',
  ]);
  expect(await missingSteps(page)).toEqual([]);
});

test('phone: keyboard arrows move, Esc closes and focus returns', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await openWalkthrough(page, '/app/help/tutorials/shape-your-day', { tasks: TASKS });

  const tryIt = page.locator('#step-start').getByRole('button', { name: 'Try it' });
  await tryIt.focus();
  await tryIt.click();
  await page.waitForURL(/walkthrough=shape-your-day/);
  await expect.poll(() => pathname(page)).toMatch(/\/app\/?$/);
  const popover = page.locator('[data-walkthrough-popover]');
  await expect(popover).toContainText('1 of 5');
  await expect(popover).toHaveAttribute('data-walkthrough-target', '[data-walkthrough="day-dial"]');

  await page.keyboard.press('ArrowRight');
  await expect(popover).toContainText('2 of 5', { timeout: 15_000 });
  await expectStepTarget(page);
  await page.keyboard.press('ArrowLeft');
  await expect(popover).toContainText('1 of 5', { timeout: 15_000 });

  await page.keyboard.press('Escape');
  await expect(page.locator('[data-walkthrough-overlay]')).toHaveCount(0);
  await expect(page.locator('[data-walkthrough="day-dial"]')).toBeFocused();
});

test('first-run offer starts the walkthrough on the real Today screen', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await preparePage(page, 'light');
  await page.addInitScript(() => {
    window.localStorage.setItem('dokkit:walkthrough-offer-v1', 'pending');
  });
  await installStatefulBackend(page, baseTables({ tasks: TASKS }));
  await gotoSurface(page, '/app');
  await settleChrome(page, false);

  const offer = page.locator('[data-walkthrough-offer]');
  await expect(offer).toBeVisible({ timeout: 10_000 });
  await offer.getByRole('button', { name: 'Show me' }).click();

  const popover = page.locator('[data-walkthrough-popover]');
  await expect(popover).toContainText('1 of 4', { timeout: 20_000 });
  await expect(popover).toContainText('Tap the Capture bar');
  await expectStepTarget(page);
  expect(
    await page.evaluate(() => window.localStorage.getItem('dokkit:walkthrough-offer-v1')),
  ).toBe('started');

  await popover.getByRole('button', { name: 'Skip' }).click();
  await expect(page.locator('[data-walkthrough-overlay]')).toHaveCount(0);
  await expect(offer).toHaveCount(0);
});
