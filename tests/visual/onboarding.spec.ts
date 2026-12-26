import { test, expect, type Page } from '@playwright/test';
import { preparePage, TEST_USER_ID } from './support/session';
import { stubBackend, gotoSurface } from './support/app';

/**
 * Onboarding: full welcome-to-Today path on phone and desktop, light and dark.
 *
 * The backend is stateful here: completing setup writes the answers into the
 * user_settings row the app reads back. That proves each answer is saved and
 * actually drives Today, not just that the button navigates.
 */

type StarterTask = {
  id: string;
  user_id: string;
  text: string;
  status: string;
  source: string;
  estimate_mins: number;
  logged_mins: number;
  started_at: null;
  due_today: boolean;
  order_index: number;
  created_at: string;
  surface_date: string;
  due_date: null;
  intended_time: null;
  location_text: null;
  lat: null;
  lng: null;
  requires_visit: null;
  drive_mins_to_next: number;
  route_polyline: null;
  info: string;
  job_id: null;
  original_input: string;
  time_role: null;
  trigger_condition: null;
  team_offer_id: null;
  team_offer_acknowledged_at: null;
};

function starterTask(index: number, text: string): StarterTask {
  return {
    id: `s1000000-0000-4000-8000-00000000000${index}`,
    user_id: TEST_USER_ID,
    text,
    status: 'pending',
    source: 'starter',
    estimate_mins: 20,
    logged_mins: 0,
    started_at: null,
    due_today: true,
    order_index: index,
    created_at: '2026-03-01T09:00:00.000Z',
    surface_date: '2026-03-02',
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
    original_input: '__dokkit_starter__',
    time_role: null,
    trigger_condition: null,
    team_offer_id: null,
    team_offer_acknowledged_at: null,
  };
}

async function installStatefulBackend(page: Page, options: { failCompletion?: 'abort' | null } = {}) {
  const state: {
    settings: Record<string, unknown>;
    tasks: StarterTask[];
    failCompletion: 'abort' | null;
  } = {
    settings: {
      user_id: TEST_USER_ID,
      work_start: '08:00',
      work_end: '16:00',
      work_days: [1, 2, 3, 4, 5],
      timezone: 'Europe/London',
      onboarded: false,
      // The visual matrix uses a paid account so all product surfaces stay visible
      // under the billing gate; onboarding itself does not change entitlement.
      account_tier: 'premium',
      billing_status: 'active',
    },
    tasks: [],
    failCompletion: options.failCompletion ?? null,
  };

  await stubBackend(page, { user_settings: [state.settings], tasks: [] });

  await page.route('**/rest/v1/user_settings**', async (route) => {
    const request = route.request();
    const method = request.method();
    const accept = request.headers()['accept'] ?? '';
    const wantsObject = accept.includes('vnd.pgrst.object');
    if (method === 'GET' || method === 'HEAD') {
      if (method === 'HEAD') return route.fulfill({ status: 200, headers: { 'content-range': '0-0/1' }, body: '' });
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(wantsObject ? state.settings : [state.settings]),
      });
      return;
    }
    const sent = request.postDataJSON?.();
    if (sent && typeof sent === 'object' && !Array.isArray(sent)) {
      state.settings = { ...state.settings, ...sent };
    }
    await route.fulfill({
      status: 201,
      contentType: 'application/json',
      body: JSON.stringify(wantsObject ? state.settings : [state.settings]),
    });
  });

  await page.route('**/rest/v1/tasks**', async (route) => {
    const request = route.request();
    const method = request.method();
    const url = new URL(request.url());
    if (method === 'GET' || method === 'HEAD') {
      const doneFilter = url.searchParams.get('status');
      const historyOnly = url.searchParams.get('source') === 'neq.starter';
      const rows = doneFilter === 'eq.done' || historyOnly ? [] : state.tasks;
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: { 'content-range': `0-${Math.max(rows.length - 1, 0)}/${rows.length}` },
        body: method === 'HEAD' ? '' : JSON.stringify(rows),
      });
      return;
    }
    if (method === 'DELETE') {
      state.tasks = [];
      await route.fulfill({ status: 204, body: '' });
      return;
    }
    const sent = request.postDataJSON?.();
    if (method === 'POST' && Array.isArray(sent)) {
      state.tasks = [...state.tasks, ...sent];
    }
    await route.fulfill({
      status: 201,
      contentType: 'application/json',
      body: JSON.stringify(Array.isArray(sent) ? sent : sent ?? {}),
    });
  });

  await page.route('**/api/account/complete-onboarding', async (route) => {
    if (state.failCompletion === 'abort') {
      await route.abort('internetdisconnected');
      return;
    }
    const body = route.request().postDataJSON() as Record<string, unknown>;
    state.settings = { ...state.settings, ...body, onboarded: true };
    const answers = body.onboarding_answers as { role?: string; workType?: string } | undefined;
    if (state.tasks.length === 0) {
      const texts =
        answers?.role === 'professional' && answers?.workType === 'trades_field'
          ? ['Measure up on site', 'Order materials', 'Call back supplier']
          : ['Example task one', 'Example task two'];
      state.tasks = texts.map((text, index) => starterTask(index, text));
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ ok: true, onboarded: true, profileSaved: true, starterTaskCount: state.tasks.length }),
    });
  });

  return state;
}

async function completeSetup(page: Page) {
  await expect(page.getByRole('heading', { name: 'What best describes your day?' })).toBeVisible({ timeout: 20_000 });
  const choiceBox = await page.getByRole('button', { name: 'Professional, self-employed or field work' }).boundingBox();
  expect(choiceBox?.height ?? 0).toBeGreaterThanOrEqual(44);

  await page.getByRole('button', { name: 'Professional, self-employed or field work' }).click();
  await expect(page.getByRole('heading', { name: 'Start with defaults?' })).toBeVisible();
  await page.getByRole('button', { name: 'Answer a few questions' }).click();

  await expect(page.getByRole('heading', { name: 'What kind of work?' })).toBeVisible();
  await page.getByRole('button', { name: 'Trades, building or field service' }).click();

  await expect(page.getByRole('heading', { name: 'How do your days run?' })).toBeVisible();
  await page.getByRole('button', { name: 'Mostly on the move' }).click();

  await expect(page.getByRole('heading', { name: 'What takes the most time?' })).toBeVisible();
  await page.getByRole('button', { name: 'Travel between places' }).click();
  await page.getByRole('button', { name: 'Unexpected jobs' }).click();
  await page.getByRole('button', { name: 'Continue' }).click();

  await expect(page.getByRole('heading', { name: 'When work does not finish, what happens?' })).toBeVisible();
  await page.getByRole('button', { name: 'Some moves, some must finish today' }).click();

  await expect(page.getByRole('heading', { name: 'When does your day fit work?' })).toBeVisible();
  await page.getByLabel('Day starts').fill('09:00');
  await page.getByLabel('Saturday').click();

  // Back works before committing the step.
  await page.locator('.onboard-back').click();
  await expect(page.getByRole('heading', { name: 'When work does not finish, what happens?' })).toBeVisible();
  await page.getByRole('button', { name: 'Some moves, some must finish today' }).click();
  await expect(page.getByRole('heading', { name: 'When does your day fit work?' })).toBeVisible();

  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('heading', { name: 'Your setup is ready for work' })).toBeVisible();
  await expect(page.locator('.onboard-summary')).toContainText('Jobs are front and centre');
  await expect(page.locator('.onboard-summary')).toContainText('Hours: 09:00–16:00');
  await expect(page.locator('.onboard-summary')).toContainText('Saturday');
}

const MATRIX = [
  { name: 'phone', width: 360, height: 800 },
  { name: 'desktop', width: 1440, height: 900 },
] as const;
const THEMES = ['light', 'dark'] as const;

for (const theme of THEMES) {
  for (const viewport of MATRIX) {
    test(`welcome to Today (${theme}, ${viewport.name})`, async ({ page }) => {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      const state = await installStatefulBackend(page);
      await preparePage(page, theme);
      await gotoSurface(page, '/app');

      await expect(page.getByRole('heading', { name: 'What best describes your day?' })).toBeVisible({ timeout: 20_000 });
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
      expect(overflow).toBe(true);
      await expect(page).toHaveScreenshot(`onboarding-role-${theme}-${viewport.name}.png`);

      await completeSetup(page);
      await expect(page).toHaveScreenshot(`onboarding-summary-${theme}-${viewport.name}.png`);

      await page.getByRole('button', { name: 'Go to Today' }).click();

      const firstRun = page.getByTestId('today-first-run');
      await expect(firstRun).toBeVisible({ timeout: 20_000 });
      await expect(page.getByRole('heading', { name: 'What best describes your day?' })).toHaveCount(0);
      await expect(page.getByText('Measure up on site')).toBeVisible({ timeout: 20_000 });
      await expect(firstRun).toContainText('First day');

      // Every answer was saved and every derived prior was read back.
      expect(state.settings.onboarded).toBe(true);
      expect(state.settings.role).toBe('professional');
      expect(state.settings.work_type).toBe('trades_field');
      expect(state.settings.carry_style).toBe('mixed');
      expect(state.settings.day_shape).toBe('mostly_on_the_move');
      expect(state.settings.jobs_emphasis).toBe('heavy');
      expect(state.settings.travel_emphasis).toBe(true);
      expect(state.settings.sort_mode).toBe('geo_aware');
      expect(state.settings.work_start).toBe('09:00');
      expect(state.settings.work_days).toContain(6);
      const saved = state.settings.onboarding_answers as Record<string, unknown>;
      expect(saved.role).toBe('professional');
      expect(saved.workType).toBe('trades_field');
      expect(saved.dayShape).toBe('mostly_on_the_move');
      expect(saved.dayEaters).toEqual(['travel', 'unexpected_jobs']);
      expect(saved.carryStyle).toBe('mixed');

      // No pending payload remains after a successful save.
      const pendingLeft = await page.evaluate(() => {
        const key = `dokkit-onboarding-pending:${'00000000-0000-4000-8000-000000000001'}`;
        return window.localStorage.getItem(key);
      });
      expect(pendingLeft).toBeNull();

      await expect(page).toHaveScreenshot(`onboarding-today-${theme}-${viewport.name}.png`);

      // Removing examples is one tap and stays removed.
      await page.getByRole('button', { name: 'Remove examples' }).click();
      await expect(page.getByText('Measure up on site')).toHaveCount(0);
      expect(state.tasks).toEqual([]);
    });
  }
}

test('dropped connection completes setup and reaches Today', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  const state = await installStatefulBackend(page, { failCompletion: 'abort' });
  await preparePage(page, 'light');
  await gotoSurface(page, '/app');

  await completeSetup(page);
  await page.getByRole('button', { name: 'Go to Today' }).click();

  // Even with the request dropped, the person lands on Today with their setup.
  const firstRun = page.getByTestId('today-first-run');
  await expect(firstRun).toBeVisible({ timeout: 20_000 });
  await expect(firstRun).toContainText('Saved on this phone');
  await expect(page.getByRole('heading', { name: 'What best describes your day?' })).toHaveCount(0);

  const pendingKey = 'dokkit-onboarding-pending:00000000-0000-4000-8000-000000000001';
  const pending = await page.evaluate((key) => window.localStorage.getItem(key), pendingKey);
  expect(pending).not.toBeNull();

  // Reloading while offline must not send the person back into setup.
  await page.reload({ waitUntil: 'load' });
  await expect(page.getByTestId('today-first-run')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('heading', { name: 'What best describes your day?' })).toHaveCount(0);

  // Connection returns: the saved setup syncs and the pending copy clears.
  state.failCompletion = null;
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect.poll(async () =>
    page.evaluate((key) => window.localStorage.getItem(key), pendingKey)
  ).toBeNull();
  expect(state.settings.onboarded).toBe(true);
  expect(state.settings.role).toBe('professional');
  expect(state.settings.jobs_emphasis).toBe('heavy');
});
