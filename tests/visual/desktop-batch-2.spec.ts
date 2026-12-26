import { test, expect, type Page } from '@playwright/test';
import { preparePage, TEST_USER_ID } from './support/session';
import { stubBackend, gotoSurface } from './support/app';

/**
 * Desktop batch 2 regressions.
 *
 * Covers the second desktop audit pass: Today uses the wide content width,
 * the workspace inspector stays beside the canvas at 1280, Teams, Preferences
 * and Connections use two columns, sheets fit their content and the timer and
 * travel bars stay compact on desktop. Phone layout stays unchanged.
 */

const TEAM_ID = 'team-1';

const TEAM_DASHBOARD = {
  mode: 'dashboard',
  teams: [{ teamId: TEAM_ID, teamName: 'Ashworth crew', role: 'owner' }],
  boards: [
    {
      teamId: TEAM_ID,
      teamName: 'Ashworth crew',
      viewerRole: 'owner',
      canManage: true,
      members: [
        {
          userId: TEST_USER_ID,
          role: 'owner',
          isOwner: true,
          isViewer: true,
          joinedAt: null,
          email: 'visual@dokkit.test',
          displayName: 'Visual Baseline',
        },
        {
          userId: '22222222-2222-4222-8222-222222222222',
          role: 'member',
          isOwner: false,
          isViewer: false,
          joinedAt: null,
          email: 'sam@example.com',
          displayName: 'Sam',
        },
      ],
      work: [
        {
          id: 'assignment-1',
          kind: 'job',
          title: 'Riverside roof',
          status: 'open',
          statusLabel: 'Open',
          createdAt: '2026-12-15T09:00:00.000Z',
          createdById: '22222222-2222-4222-8222-222222222222',
          createdByName: 'Visual Baseline',
          targetUserId: '22222222-2222-4222-8222-222222222222',
          targetName: 'Sam',
          progress: { total: 2, done: 1 },
          scheduledDate: '2026-12-20',
          startsAt: null,
          resultId: null,
        },
      ],
      offers: [],
      reports: [
        {
          id: 'report-1',
          teamId: TEAM_ID,
          assignmentId: 'assignment-1',
          assignmentTitle: 'Riverside roof',
          assignmentKind: 'job',
          targetUserId: '22222222-2222-4222-8222-222222222222',
          reporterId: '22222222-2222-4222-8222-222222222222',
          reporterName: 'Sam',
          status: 'on_track',
          statusLabel: 'On track',
          note: 'Scaffold is up.',
          photoUrl: null,
          createdAt: '2026-12-15T10:00:00.000Z',
        },
      ],
    },
  ],
  myWork: null,
};

const TEAM_DETAIL = {
  id: TEAM_ID,
  name: 'Ashworth crew',
  ownerId: TEST_USER_ID,
  viewerRole: 'owner',
  isOwner: true,
  canInvite: true,
  canManageMembers: true,
  canDeleteTeam: true,
  activeSeats: 2,
  seatLimit: 5,
  members: [
    {
      userId: TEST_USER_ID,
      role: 'admin',
      isOwner: true,
      isViewer: true,
      joinedAt: null,
      email: 'visual@dokkit.test',
      displayName: 'Visual Baseline',
    },
    {
      userId: 'member-1',
      role: 'member',
      isOwner: false,
      isViewer: false,
      joinedAt: null,
      email: 'jamie@example.com',
      displayName: 'Jamie',
    },
  ],
  pendingInvites: [
    {
      userId: 'invitee-1',
      role: 'member',
      email: 'sam@example.com',
      displayName: 'Sam',
    },
  ],
  activity: [],
};

async function stubTeamRoutes(page: Page) {
  await page.route('**/api/teams**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/api/teams/dashboard')) {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(TEAM_DASHBOARD) });
      return;
    }
    if (path.endsWith(`/api/teams/${TEAM_ID}`)) {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ team: TEAM_DETAIL }) });
      return;
    }
    if (path.endsWith('/api/teams/invites')) {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ invites: [] }) });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ teams: [{ teamId: TEAM_ID, teamName: 'Ashworth crew', role: 'owner' }] }),
    });
  });
}

async function stubConnectionRoutes(page: Page) {
  await page.route('**/api/calendar/connections**', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        connections: [],
        google: { configured: false, redirectUri: 'https://www.dokkit.space/app/api/auth/google-calendar/callback' },
      }),
    });
  });
  await page.route('**/api/integrations/email/mailbox**', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        mailbox: {
          address: 'ashworth.jobs@inbox.dokkit.space',
          local_part: 'ashworth.jobs',
          allow_from: null,
          created_at: '2026-03-01T09:00:00.000Z',
        },
      }),
    });
  });
  await page.route('**/api/auth/google-drive/**', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        redirectUri: 'https://www.dokkit.space/app/api/auth/google-drive/callback',
        redirectUriPinned: false,
        connections: [],
      }),
    });
  });
}

async function openToday(page: Page) {
  await gotoSurface(page, '/app');
  await page.locator('.today-period-board__task-row').first().waitFor({ timeout: 20_000 });
}

test('desktop: Today uses the shared wide width at 1920 and phone keeps the ring and controls', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await stubBackend(page);
  await preparePage(page, 'light');
  await openToday(page);

  const board = page.locator('.today-period-board');
  const boardBox = await board.boundingBox();
  expect(boardBox).not.toBeNull();
  expect(boardBox!.width).toBeGreaterThan(1100);
  expect(boardBox!.x).toBeGreaterThan(208);
  // The shared sheet spans the wide layout, with the context pane beside the timeline.
  const paneBox = await page.getByTestId('today-context-pane').boundingBox();
  expect(paneBox).not.toBeNull();
  expect(paneBox!.x).toBeGreaterThanOrEqual(boardBox!.x + boardBox!.width - 1);
  expect(paneBox!.x + paneBox!.width).toBeLessThanOrEqual(1920 - 16);
  expect(paneBox!.x + paneBox!.width - boardBox!.x).toBeGreaterThanOrEqual(1600);
  expect(paneBox!.x + paneBox!.width - boardBox!.x).toBeLessThanOrEqual(1681);

  const headerBox = await page.locator('.persistent-today-header-shell > *').first().boundingBox();
  expect(headerBox).not.toBeNull();
  expect(headerBox!.width).toBeLessThanOrEqual(1681);

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);

  await page.setViewportSize({ width: 390, height: 844 });
  await openToday(page);
  const gauge = page.locator('.today-capacity-gauge').first();
  await expect(gauge).toBeVisible();
  const gaugeBox = await gauge.boundingBox();
  expect(gaugeBox).not.toBeNull();
  expect(gaugeBox!.x).toBeGreaterThanOrEqual(0);
  expect(gaugeBox!.x + gaugeBox!.width).toBeLessThanOrEqual(391);
  await expect(page.locator('[data-testid="today-header-utility-row"]')).toBeVisible();
  const phoneBoard = await board.boundingBox();
  expect(phoneBoard).not.toBeNull();
  expect(phoneBoard!.width).toBeLessThanOrEqual(390);
});

test('desktop: workspace inspector stays beside the canvas at 1280', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await stubBackend(page);
  await preparePage(page, 'light');
  await gotoSurface(page, '/app/jobs');

  const rows = page.locator('a.ins-object-row[data-experience-object="job"]');
  await expect(rows.first()).toBeVisible({ timeout: 20_000 });
  await rows.first().click();
  await expect(page.locator('.desk-job-inspector')).toBeVisible({ timeout: 20_000 });

  const main = await page.locator('.desk-workspace__main').boundingBox();
  const inspector = await page.locator('.desk-workspace__inspector').boundingBox();
  expect(main).not.toBeNull();
  expect(inspector).not.toBeNull();
  expect(inspector!.x).toBeGreaterThanOrEqual(main!.x + main!.width - 1);
  expect(Math.abs(inspector!.y - main!.y)).toBeLessThanOrEqual(40);
  expect(inspector!.width).toBeGreaterThanOrEqual(280);
  expect(inspector!.x + inspector!.width).toBeLessThanOrEqual(1281);

  const shell = await page.locator('.desk-shell').evaluate((node) => ({
    height: node.clientHeight,
    overflow: getComputedStyle(node).overflow,
  }));
  expect(shell.height).toBeLessThanOrEqual(801);
  expect(shell.overflow).toBe('hidden');
});

test('desktop: Teams, Preferences and Connections use two columns and the shared width', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await stubBackend(page);
  await stubTeamRoutes(page);
  await stubConnectionRoutes(page);
  await preparePage(page, 'light');

  // Teams home.
  await gotoSurface(page, '/app/teams');
  await expect(page.locator('.teams-home__board')).toBeVisible({ timeout: 20_000 });
  const teamsHome = await page.locator('.teams-home').boundingBox();
  expect(teamsHome).not.toBeNull();
  expect(teamsHome!.width).toBeGreaterThan(1000);
  const teamSections = page.locator('.teams-home__board > .teams-home__section');
  const teamBoxes = await teamSections.evaluateAll((nodes) =>
    nodes.slice(0, 2).map((node) => {
      const rect = node.getBoundingClientRect();
      return { x: rect.x, y: rect.y, width: rect.width };
    })
  );
  expect(teamBoxes).toHaveLength(2);
  expect(Math.abs(teamBoxes[0].y - teamBoxes[1].y)).toBeLessThanOrEqual(24);
  expect(teamBoxes[1].x).toBeGreaterThan(teamBoxes[0].x + 100);

  // Team detail.
  await gotoSurface(page, `/app/teams/${TEAM_ID}`);
  await expect(page.getByRole('heading', { name: 'Ashworth crew' })).toBeVisible({ timeout: 20_000 });
  const cards = page.locator('.team-detail > .team-card');
  const cardBoxes = await cards.evaluateAll((nodes) =>
    nodes.slice(0, 2).map((node) => {
      const rect = node.getBoundingClientRect();
      return { x: rect.x, y: rect.y };
    })
  );
  expect(cardBoxes).toHaveLength(2);
  expect(Math.abs(cardBoxes[0].y - cardBoxes[1].y)).toBeLessThanOrEqual(24);
  expect(cardBoxes[1].x).toBeGreaterThan(cardBoxes[0].x + 100);

  // Preferences.
  await gotoSurface(page, '/app/preferences');
  await expect(page.locator('.prefs-content')).toBeVisible({ timeout: 20_000 });
  const prefsWidth = await page.locator('.prefs-page > .prefs-body').evaluate((node) => node.getBoundingClientRect().width);
  expect(prefsWidth).toBeLessThanOrEqual(1321);
  expect(prefsWidth).toBeGreaterThan(1000);
  const prefsXs = await page
    .locator('.prefs-content > .prefs-section')
    .evaluateAll((nodes) => nodes.map((node) => Math.round(node.getBoundingClientRect().x)));
  expect(new Set(prefsXs).size).toBeGreaterThanOrEqual(2);

  // Connections.
  await gotoSurface(page, '/app/connections');
  await expect(page.getByRole('heading', { name: 'Connections' })).toBeVisible({ timeout: 20_000 });
  const connectionsWidth = await page.locator('.connections-page').evaluate((node) => node.getBoundingClientRect().width);
  expect(connectionsWidth).toBeGreaterThan(1000);
  expect(connectionsWidth).toBeLessThanOrEqual(1321);
  const columns = await page
    .locator('.connections-page__columns')
    .evaluate((node) => getComputedStyle(node).gridTemplateColumns.split(' ').filter(Boolean).length);
  expect(columns).toBe(2);

  // Phone stays single column for each surface.
  await page.setViewportSize({ width: 390, height: 844 });
  await gotoSurface(page, '/app/preferences');
  await expect(page.locator('.prefs-content')).toBeVisible({ timeout: 20_000 });
  const phonePrefsXs = await page
    .locator('.prefs-content > .prefs-section')
    .evaluateAll((nodes) => nodes.map((node) => Math.round(node.getBoundingClientRect().x)));
  expect(new Set(phonePrefsXs).size).toBe(1);

  await gotoSurface(page, '/app/teams');
  await expect(page.locator('.teams-home__board')).toBeVisible({ timeout: 20_000 });
  const phoneSections = page.locator('.teams-home__board > .teams-home__section');
  const phoneBoxes = await phoneSections.evaluateAll((nodes) =>
    nodes.slice(0, 2).map((node) => Math.round(node.getBoundingClientRect().x))
  );
  expect(new Set(phoneBoxes).size).toBe(1);
});

test('desktop: Capture hugs its content and edit dialogs use the desktop panel size', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await stubBackend(page);
  await preparePage(page, 'light');
  await openToday(page);

  await page.locator('[data-testid="surface-capture-primary"]').click();
  const capture = page.locator('.capture-sheet');
  await expect(capture).toBeVisible({ timeout: 10_000 });
  const captureBox = await capture.boundingBox();
  expect(captureBox).not.toBeNull();
  expect(captureBox!.width).toBeLessThanOrEqual(821);
  expect(captureBox!.height).toBeLessThan(900);
  expect(captureBox!.y).toBeGreaterThanOrEqual(0);
  expect(captureBox!.y).toBeLessThan(120);
  await page.keyboard.press('Escape');
  await expect(capture).toHaveCount(0);

  await page.setViewportSize({ width: 1440, height: 900 });
  await gotoSurface(page, '/app/jobs');
  await page.getByRole('button', { name: /New job/i }).first().click();
  const newJob = page.locator('.new-job-sheet');
  await expect(newJob).toBeVisible({ timeout: 10_000 });
  const newJobBox = await newJob.boundingBox();
  expect(newJobBox).not.toBeNull();
  expect(newJobBox!.width).toBeGreaterThanOrEqual(640);
  expect(newJobBox!.width).toBeLessThanOrEqual(700);
  expect(newJobBox!.height).toBeLessThanOrEqual(880);
});

test('desktop: timer and travel bars are compact one-line strips', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await stubBackend(page);
  await preparePage(page, 'light');
  await openToday(page);

  const timerInner = page.locator('.desk-main .dokkit-player-inner');
  await expect(timerInner).toBeVisible();
  const timerBox = await timerInner.boundingBox();
  expect(timerBox).not.toBeNull();
  expect(timerBox!.height).toBeGreaterThanOrEqual(28);
  expect(timerBox!.height).toBeLessThanOrEqual(44);

  const banner = page.locator('.desk-main .travel-aware-banner');
  await expect(banner).toBeVisible();
  const bannerBox = await banner.boundingBox();
  expect(bannerBox).not.toBeNull();
  expect(bannerBox!.height).toBeLessThanOrEqual(44);
  expect(bannerBox!.width).toBeLessThan(1440);
  const bannerStyle = await banner.evaluate((node) => {
    const style = getComputedStyle(node);
    return { direction: style.flexDirection, whiteSpace: style.whiteSpace };
  });
  expect(bannerStyle.direction).toBe('row');
});
