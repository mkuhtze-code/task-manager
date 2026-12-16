import { test, expect } from '@playwright/test';
import { preparePage, TEST_USER_ID } from './support/session';
import { REST_FIXTURES, stubBackend, gotoSurface, settle } from './support/app';

const PUSHED_TASK_ID = 'p3000000-0000-4000-8000-000000000001';
const PUSHED_TEXT = 'Fit the new lock at Bramble Close';
const TEAM_ID = 'team-1';
const MEMBER_ID = '44444444-4444-4444-8444-444444444444';

function receiverTasks() {
  const base = (REST_FIXTURES.tasks as Record<string, unknown>[]).map((task) => ({
    ...task,
  }));
  return [
    ...base,
    {
      id: PUSHED_TASK_ID,
      user_id: TEST_USER_ID,
      text: PUSHED_TEXT,
      status: 'pending',
      source: 'came_up',
      estimate_mins: 20,
      logged_mins: 0,
      started_at: null,
      due_today: true,
      due_date: null,
      surface_date: '2026-03-02',
      intended_time: '10:45',
      order_index: 9,
      created_at: '2026-03-02T08:55:00.000Z',
      actual_mins: null,
      completed_at: null,
      location_text: null,
      lat: null,
      lng: null,
      requires_visit: null,
      drive_mins_to_next: 0,
      route_polyline: null,
      original_input: null,
      time_role: null,
      trigger_condition: null,
      job_id: null,
      info: 'Gate code 4821.',
      team_offer_id: 'offer-1',
      team_offer_acknowledged_at: null,
    },
  ];
}

test('390px: pushed task lands in Today marked new and waiting, then accept clears the mark', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await stubBackend(page, { tasks: receiverTasks() });
  await page.route('**/api/teams/offers/acknowledge', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        taskId: PUSHED_TASK_ID,
        acknowledgedAt: '2026-03-02T09:05:00.000Z',
        offer: {
          id: 'offer-1',
          title: PUSHED_TEXT,
          status: 'accepted',
          statusLabel: 'Accepted',
          taskId: PUSHED_TASK_ID,
        },
      }),
    });
  });
  await preparePage(page, 'light');

  await gotoSurface(page, '/app');
  const row = page.locator(`[data-task-id="${PUSHED_TASK_ID}"]`);
  await expect(row).toBeVisible({ timeout: 20_000 });
  await expect(row).toContainText('NEW');
  await expect(row).toContainText('Waiting for accept');
  const accept = row.getByTestId('today-accept-pushed-task');
  await expect(accept).toBeVisible();
  await expect(accept).toHaveText('Accept');

  await row.scrollIntoViewIfNeeded();
  await settle(page);
  await page.screenshot({
    path: 'docs/screenshots/teams/teams-11-today-new-pushed-task.png',
  });

  await accept.click();
  await expect(row.getByTestId('today-accept-pushed-task')).toHaveCount(0);
  await expect(row).not.toContainText('NEW');
  await expect(row).not.toContainText('Waiting for accept');
  await expect(row).toBeVisible();
  await row.scrollIntoViewIfNeeded();
  await settle(page);
  await page.screenshot({
    path: 'docs/screenshots/teams/teams-12-today-after-accept.png',
  });
});

test('390px: the email link opens Today with the pushed task visible and focused', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await stubBackend(page, { tasks: receiverTasks() });
  await preparePage(page, 'light');

  await gotoSurface(page, `/app/?task=${PUSHED_TASK_ID}`);
  const row = page.locator(`[data-task-id="${PUSHED_TASK_ID}"]`);
  await expect(row).toBeVisible({ timeout: 20_000 });
  await expect(row).toHaveClass(/is-focused/);
  await expect(row).toContainText('NEW');
  await expect(row).toContainText('Waiting for accept');
  await expect(page).toHaveURL(new RegExp(`/app\\??\\?task=${PUSHED_TASK_ID}$`));
  await row.scrollIntoViewIfNeeded();
  await settle(page);
  await page.screenshot({
    path: 'docs/screenshots/teams/teams-14-email-link-opens-today.png',
  });
});

test('390px: pushing a task removes it from the owner Today at once', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await stubBackend(page);
  await page.route('**/api/teams', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        teams: [{ teamId: TEAM_ID, teamName: 'Ashworth crew', role: 'owner' }],
      }),
    });
  });
  await page.route(`**/api/teams/${TEAM_ID}`, async (route) => {
    if (route.request().method() !== 'GET') {
      await route.fallback();
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        team: {
          id: TEAM_ID,
          name: 'Ashworth crew',
          ownerId: TEST_USER_ID,
          viewerRole: 'owner',
          members: [
            {
              userId: TEST_USER_ID,
              role: 'admin',
              isOwner: true,
              isViewer: true,
              joinedAt: null,
              email: 'owner@example.com',
              displayName: 'Owner',
            },
            {
              userId: MEMBER_ID,
              role: 'member',
              isOwner: false,
              isViewer: false,
              joinedAt: null,
              email: 'sam@example.com',
              displayName: 'Sam',
            },
          ],
        },
      }),
    });
  });
  await page.route(`**/api/teams/${TEAM_ID}/offers`, async (route) => {
    await route.fulfill({
      status: 201,
      contentType: 'application/json',
      body: JSON.stringify({
        offer: { id: 'offer-1', status: 'pending', statusLabel: 'Waiting' },
      }),
    });
  });
  await preparePage(page, 'light');

  await gotoSurface(page, '/app');
  const targetTask = 'Order oak skirting — 12 metres';
  // Match the task heading itself: the previous task's "Next: …" line also
  // names this task, so a plain row text filter would open the wrong task.
  const targetTitle = page
    .locator('.today-period-board__task-copy > strong')
    .filter({ hasText: targetTask });
  const row = page
    .locator('.today-period-board__task-row')
    .filter({
      has: page.locator('.today-period-board__task-copy > strong', { hasText: targetTask }),
    })
    .first();
  await expect(row).toBeVisible({ timeout: 20_000 });
  await row.scrollIntoViewIfNeeded();
  await row.click();

  const sheet = page.getByTestId('today-task-action-sheet');
  await expect(sheet).toBeVisible();
  await sheet.getByTestId('task-sheet-team-action').click();

  const teamSheet = page.getByTestId('team-action-sheet');
  await expect(teamSheet).toBeVisible();
  const select = teamSheet.getByLabel('Teammate');
  await expect(select.locator('option')).toHaveCount(2);
  await select.selectOption(MEMBER_ID);
  await teamSheet.getByRole('button', { name: 'Send task' }).click();
  await expect(
    teamSheet.getByText('Task sent to Sam. It is in their Today now and has left your plate.')
  ).toBeVisible();
  await teamSheet.getByRole('button', { name: 'Close', exact: true }).click();

  await expect(targetTitle).toHaveCount(0);
  await settle(page);
  await page.screenshot({
    path: 'docs/screenshots/teams/teams-13-owner-today-after-push.png',
  });
});
