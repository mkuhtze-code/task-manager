import { test, expect, type Page } from '@playwright/test';
import { preparePage, AUTH_STORAGE_KEY, TEST_USER_ID } from './support/session';
import { stubBackend, gotoSurface } from './support/app';
import { ANALYTICS_FIXTURES } from './fixtures/data';

const TEAM_ID = 'team-1';

const DASHBOARD = {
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
          userId: 'member-1',
          role: 'member',
          isOwner: false,
          isViewer: false,
          joinedAt: null,
          email: 'jamie@example.com',
          displayName: 'Jamie',
        },
      ],
      work: [
        {
          id: 'assignment-1',
          kind: 'job',
          title: 'Riverside roof',
          status: 'open',
          statusLabel: 'Open',
          createdAt: '2026-03-01T09:00:00.000Z',
          createdById: 'member-1',
          createdByName: 'Visual Baseline',
          targetUserId: 'member-1',
          targetName: 'Jamie',
          progress: { total: 2, done: 1 },
          scheduledDate: '2026-03-20',
          startsAt: null,
          resultId: null,
        },
      ],
      offers: [],
      reports: [],
    },
  ],
  myWork: null,
};

const MEMBER_HOME = {
  mode: 'member',
  teams: [{ teamId: TEAM_ID, teamName: 'Ashworth crew', role: 'member' }],
  boards: [],
  myWork: {
    assignments: [
      {
        id: 'assignment-1',
        teamId: TEAM_ID,
        teamName: 'Ashworth crew',
        kind: 'job',
        title: 'Riverside roof',
        status: 'open',
        statusLabel: 'Open',
        createdAt: '2026-03-01T09:00:00.000Z',
        createdById: 'owner-1',
        createdByName: 'Owner',
        targetUserId: TEST_USER_ID,
        targetName: 'Visual Baseline',
        progress: { total: 2, done: 0 },
        scheduledDate: '2026-03-20',
        startsAt: null,
        resultId: null,
      },
    ],
    offers: [
      {
        id: 'offer-1',
        teamId: TEAM_ID,
        teamName: 'Ashworth crew',
        title: 'Order tiles',
        notes: 'Get 20 boxes from the yard.',
        suggestedMins: 20,
        status: 'pending',
        createdAt: '2026-03-01T09:10:00.000Z',
        createdById: 'owner-1',
        createdByName: 'Owner',
        targetUserId: TEST_USER_ID,
        targetName: 'Visual Baseline',
        statusLabel: 'Waiting',
        taskId: null,
      },
    ],
    reports: [],
  },
};

const TEAM = {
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
  activity: [
    {
      id: 'a1',
      action: 'team_created',
      role: null,
      actorId: TEST_USER_ID,
      actorEmail: null,
      actorName: 'Visual Baseline',
      targetId: null,
      targetEmail: null,
      targetName: null,
      createdAt: '2026-03-01T10:00:00.000Z',
    },
  ],
};

const CONSENT_DETAILS = {
  authorization_id: 'auth-1',
  client: { name: 'Claude', uri: 'https://claude.ai' },
  scope: 'openid',
};

type TeamHomeMode = 'dashboard' | 'member' | 'none' | 'error';

async function signOut(page: Page) {
  await page.addInitScript((key) => {
    try {
      window.localStorage.removeItem(key);
    } catch {
      /* storage unavailable */
    }
  }, AUTH_STORAGE_KEY);
}

async function installFixtures(page: Page) {
  let teamHomeMode: TeamHomeMode = 'member';
  let oauthError = false;
  let consentRedirect = '/app/welcome';

  await stubBackend(page, ANALYTICS_FIXTURES);

  await page.route('**/api/teams**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/api/teams/dashboard')) {
      if (teamHomeMode === 'error') {
        await route.fulfill({
          status: 500,
          contentType: 'application/json',
          body: JSON.stringify({ error: 'Could not load your teams.' }),
        });
        return;
      }
      const body =
        teamHomeMode === 'dashboard'
          ? DASHBOARD
          : teamHomeMode === 'member'
            ? MEMBER_HOME
            : { mode: 'none', teams: [], boards: [], myWork: null };
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
      return;
    }
    if (path.endsWith(`/api/teams/${TEAM_ID}`)) {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ team: TEAM }) });
      return;
    }
    if (path.endsWith('/api/teams/invites')) {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ invites: [] }) });
      return;
    }
    if (path.endsWith('/api/teams')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ teams: [{ teamId: TEAM_ID, teamName: 'Ashworth crew', role: 'owner' }] }),
      });
      return;
    }
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({}) });
  });

  await page.route('**/auth/v1/oauth/authorizations/**', async (route) => {
    const method = route.request().method();
    if (method === 'POST') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ redirect_url: consentRedirect }),
      });
      return;
    }
    if (oauthError) {
      await route.fulfill({
        status: 400,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'invalid_request', error_description: 'Could not load the authorization request.' }),
      });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(CONSENT_DETAILS),
    });
  });

  return {
    setTeamHomeMode(mode: TeamHomeMode) {
      teamHomeMode = mode;
    },
    setOauthError(value: boolean) {
      oauthError = value;
    },
    setConsentRedirect(value: string) {
      consentRedirect = value;
    },
  };
}

function auditRootScript() {
  return `document.querySelector('#main-content') || document.querySelector('.auth-standalone') || document.body`;
}

async function audit(page: Page) {
  return page.evaluate((rootExpr) => {
    const root = eval(rootExpr) as HTMLElement;
    const visible = (el: Element) => {
      const style = window.getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      return (
        style.display !== 'none' &&
        style.visibility !== 'hidden' &&
        parseFloat(style.opacity || '1') > 0 &&
        rect.width > 0 &&
        rect.height > 0
      );
    };
    const describe = (el: Element) => {
      const rect = el.getBoundingClientRect();
      return {
        name:
          el.getAttribute('aria-label') ||
          el.textContent?.trim().replace(/\s+/g, ' ').slice(0, 50) ||
          el.getAttribute('placeholder') ||
          el.getAttribute('type') ||
          el.tagName,
        cls: typeof el.className === 'string' ? el.className : '',
        tag: el.tagName.toLowerCase(),
        w: Math.round(rect.width * 10) / 10,
        h: Math.round(rect.height * 10) / 10,
        left: Math.round(rect.left * 10) / 10,
        right: Math.round(rect.right * 10) / 10,
      };
    };
    const targets = Array.from(
      root.querySelectorAll(
        'a[href], button, input:not([type="hidden"]), select, textarea, summary, [role="button"], [role="menuitem"]'
      )
    ).filter(visible);

    const withHit = (el: Element) => {
      const isCheck = el.matches('input[type="checkbox"], input[type="radio"]');
      const label = isCheck ? el.closest('label') : null;
      const rect = (label ?? el).getBoundingClientRect();
      return { w: rect.width, h: rect.height };
    };

    const short = targets
      .map((el) => {
        const item = describe(el);
        const hit = withHit(el);
        return { ...item, hitW: Math.round(hit.w * 10) / 10, hitH: Math.round(hit.h * 10) / 10 };
      })
      .filter((item) => item.hitW < 43.5 || item.hitH < 43.5);

    const offscreen = targets
      .map(describe)
      .filter((item) => item.left < -0.5 || item.right > window.innerWidth + 0.5);

    const clipped = Array.from(
      root.querySelectorAll('h1, h2, h3, p, span, dd, strong, a, button, label, summary')
    )
      .filter(visible)
      .filter((el) => {
        const style = window.getComputedStyle(el);
        return style.overflowX !== 'visible' && el.scrollWidth > el.clientWidth + 1;
      })
      .map((el) => ({
        text: el.textContent?.trim().replace(/\s+/g, ' ').slice(0, 80),
        cls: typeof el.className === 'string' ? el.className : '',
      }));

    const fields = Array.from(
      root.querySelectorAll<HTMLElement>('input:not([type="hidden"]), select, textarea')
    )
      .filter(visible)
      .map((el) => {
        const style = window.getComputedStyle(el);
        const control = el as HTMLInputElement;
        const label = control.labels?.[0]?.textContent?.trim().replace(/\s+/g, ' ').slice(0, 70) || '';
        const isCheck = el.matches('input[type="checkbox"], input[type="radio"]');
        const borderEl = isCheck ? control.labels?.[0] ?? el : el;
        const borderStyle = window.getComputedStyle(borderEl);
        return {
          name: label || el.getAttribute('placeholder') || el.tagName,
          label,
          border: borderStyle.borderTopStyle !== 'none' && parseFloat(borderStyle.borderTopWidth) >= 1,
        };
      });

    const unstyledButtons = targets
      .filter((el) => el.tagName === 'BUTTON')
      .filter((el) => {
        const s = window.getComputedStyle(el);
        return s.borderTopStyle === 'none' && s.backgroundColor === 'rgba(0, 0, 0, 0)';
      })
      .map(describe);

    return {
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      targetCount: targets.length,
      short,
      offscreen,
      clipped,
      unlabeled: fields.filter((field) => !field.label),
      borderless: fields.filter((field) => !field.border),
      unstyledButtons,
    };
  }, auditRootScript());
}

async function expectAuditRules(page: Page, label: string, options: { allowZeroTargets?: boolean } = {}) {
  const report = await audit(page);
  expect(report.scrollWidth, `${label} horizontal overflow`).toBeLessThanOrEqual(report.innerWidth + 1);
  expect(report.short, `${label} short targets`).toEqual([]);
  expect(report.offscreen, `${label} offscreen targets`).toEqual([]);
  expect(report.clipped, `${label} clipped text`).toEqual([]);
  expect(report.unlabeled, `${label} fields without labels`).toEqual([]);
  expect(report.borderless, `${label} fields without borders`).toEqual([]);
  expect(report.unstyledButtons, `${label} unstyled buttons`).toEqual([]);
  if (!options.allowZeroTargets) {
    expect(report.targetCount, `${label} interactive targets`).toBeGreaterThan(0);
  }
}

async function expectKeyboardFocusVisible(page: Page, label: string, maxTabs = 24) {
  await page.evaluate((rootExpr) => {
    const active = document.activeElement as HTMLElement | null;
    active?.blur();
    if (!document.body.hasAttribute('tabindex')) {
      document.body.setAttribute('tabindex', '-1');
    }
    document.body.focus();
    void eval(rootExpr);
  }, auditRootScript());
  const seen = new Set<string>();
  const failures: unknown[] = [];
  for (let i = 0; i < maxTabs; i += 1) {
    await page.keyboard.press('Tab');
    const info = await page.evaluate((rootExpr) => {
      const root = eval(rootExpr) as HTMLElement;
      const el = document.activeElement as HTMLElement | null;
      if (!el || el === document.body || !root.contains(el)) return null;
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return null;
      const style = window.getComputedStyle(el);
      return {
        key: `${el.tagName}:${typeof el.className === 'string' ? el.className : ''}:${
          el.getAttribute('aria-label') || el.textContent?.trim().slice(0, 30) || el.getAttribute('placeholder')
        }`,
        name: el.getAttribute('aria-label') || el.textContent?.trim().slice(0, 40) || el.getAttribute('placeholder') || el.tagName,
        focusVisible: el.matches(':focus-visible'),
        outlineStyle: style.outlineStyle,
        outlineWidth: style.outlineWidth,
        boxShadow: style.boxShadow,
      };
    }, auditRootScript());
    if (!info) continue;
    if (seen.has(info.key)) break;
    seen.add(info.key);
    if (!info.focusVisible || (info.outlineStyle === 'none' && info.boxShadow === 'none')) {
      failures.push(info);
    }
  }
  await page.evaluate(() => window.scrollTo(0, 0));
  expect(seen.size, `${label} keyboard focus reach`).toBeGreaterThan(0);
  expect(failures, `${label} focus indicator`).toEqual([]);
}

async function expectDisabledStyle(page: Page, selector: string) {
  const target = page.locator(selector).first();
  const read = () =>
    target.evaluate((el) => {
      const style = window.getComputedStyle(el);
      return {
        background: style.backgroundColor,
        color: style.color,
        opacity: style.opacity,
        cursor: style.cursor,
      };
    });
  const before = await read();
  await target.evaluate((el) => {
    (el as HTMLInputElement).disabled = true;
  });
  const after = await read();
  await target.evaluate((el) => {
    (el as HTMLInputElement).disabled = false;
  });
  expect(after.cursor).toBe('not-allowed');
  expect(
    after.background !== before.background ||
      after.color !== before.color ||
      parseFloat(after.opacity) < parseFloat(before.opacity)
  ).toBe(true);
}

async function dangerColor(page: Page): Promise<string> {
  return page.evaluate(() => {
    const probe = document.createElement('span');
    probe.style.color = 'var(--danger)';
    document.body.appendChild(probe);
    const color = window.getComputedStyle(probe).color;
    probe.remove();
    return color;
  });
}

async function revealWelcome(page: Page) {
  await page.evaluate(async () => {
    const step = Math.max(220, Math.floor(window.innerHeight * 0.7));
    for (let y = 0; y <= document.documentElement.scrollHeight + step; y += step) {
      window.scrollTo(0, y);
      await new Promise((resolve) => setTimeout(resolve, 90));
    }
    window.scrollTo(0, 0);
  });
  await page.waitForTimeout(500);
}

async function expectStandalonePublicPage(page: Page, label: string) {
  await expect(page.locator('.auth-standalone'), `${label} standalone`).toBeVisible();
  await expect(page.locator('.desk-sidebar'), `${label} no sidebar`).toHaveCount(0);
  await expect(page.locator('.desk-shell'), `${label} no desk shell`).toHaveCount(0);
  await expect(page.locator('[data-mobile-gear]'), `${label} no mobile gear`).toHaveCount(0);
  await expect(page.locator('[data-instrument-dock]'), `${label} no mobile dock`).toHaveCount(0);
}

for (const theme of ['light', 'dark'] as const) {
  test.describe(`analytics, teams and public pages (${theme})`, () => {
    test('every control passes at 360x800, 360x640 and 1440x900', async ({ page }) => {
      test.setTimeout(240_000);
      await installFixtures(page);
      await preparePage(page, theme);

      const anon = await page.context().newPage();
      await stubBackend(anon, ANALYTICS_FIXTURES);
      await preparePage(anon, theme);
      await signOut(anon);

      for (const size of [
        { width: 360, height: 800, label: '360x800' },
        { width: 360, height: 640, label: '360x640' },
        { width: 1440, height: 900, label: '1440x900' },
      ]) {
        const prefix = `${theme} ${size.label}`;
        const phoneCheck = size.width === 360 && size.height === 800;

        // Welcome: public page, signed out, all sections revealed.
        await anon.setViewportSize({ width: size.width, height: size.height });
        await gotoSurface(anon, '/app/welcome');
        await expect(anon.locator('.w-hero')).toBeVisible();
        await revealWelcome(anon);
        await expectAuditRules(anon, `${prefix} welcome`);
        if (size.width === 360) {
          expect(await anon.locator('.w-nav-signin').boundingBox()).toMatchObject({ height: 44 });
        }
        if (phoneCheck) {
          await expectKeyboardFocusVisible(anon, `${prefix} welcome`);
        }

        // Sign in: public page, signed out.
        await gotoSurface(anon, '/app');
        await expect(anon.getByRole('heading', { name: 'Welcome back' })).toBeVisible({ timeout: 15_000 });
        await expectAuditRules(anon, `${prefix} sign in`);
        await expect(anon.getByLabel('Email')).toBeVisible();
        await expect(anon.getByLabel('Password')).toBeVisible();
        if (phoneCheck) {
          await expectKeyboardFocusVisible(anon, `${prefix} sign in`);
        }
        await anon.getByRole('button', { name: 'Forgot password?' }).click();
        await expect(anon.getByRole('heading', { name: 'Reset password' })).toBeVisible();
        await expectAuditRules(anon, `${prefix} forgot password`);
        await anon.getByRole('button', { name: 'Back to sign in' }).click();
        await expect(anon.getByRole('heading', { name: 'Welcome back' })).toBeVisible();

        // Reset password with an invalid link (signed out).
        await gotoSurface(anon, '/app/reset-password');
        await expect(anon.getByText('This reset link is invalid or has expired.')).toBeVisible({ timeout: 15_000 });
        await expectStandalonePublicPage(anon, `${prefix} reset invalid`);
        await expectAuditRules(anon, `${prefix} reset invalid`);

        // Analytics with seeded history.
        await page.setViewportSize({ width: size.width, height: size.height });
        await gotoSurface(page, '/app/analytics');
        await expect(page.locator('.an-body')).toBeVisible({ timeout: 15_000 });
        await expect(page.locator('.an-card').first()).toBeVisible();
        await expectAuditRules(page, `${prefix} analytics`);
        await page.getByRole('button', { name: /^Show \d+ finished tasks in the last/ }).first().click();
        await expect(page.locator('.an-drill')).toBeVisible();
        await expectAuditRules(page, `${prefix} analytics drilldown`);
        await page.getByRole('button', { name: 'Close', exact: true }).click();
        await expect(page.locator('.an-drill')).toHaveCount(0);
        if (phoneCheck) {
          await expectKeyboardFocusVisible(page, `${prefix} analytics`, 30);
        }

        // Reset password form (valid recovery session) is a standalone page.
        await gotoSurface(page, '/app/reset-password');
        await expect(page.getByRole('heading', { name: 'Reset your password' })).toBeVisible({ timeout: 15_000 });
        await expectStandalonePublicPage(page, `${prefix} reset ready`);
        await expect(page.getByLabel('New password', { exact: true })).toBeVisible();
        await expect(page.getByLabel('Confirm new password', { exact: true })).toBeVisible();
        await expectAuditRules(page, `${prefix} reset ready`);
        if (phoneCheck) {
          await expectKeyboardFocusVisible(page, `${prefix} reset ready`);
        }

        // Assistant consent is a standalone page even with a session.
        await gotoSurface(page, '/app/oauth/consent?authorization_id=auth-1');
        await expect(page.getByRole('heading', { name: 'Connect an assistant to Dokkit' })).toBeVisible({ timeout: 15_000 });
        await expect(page.getByRole('button', { name: 'Approve connection' })).toBeVisible();
        await expectStandalonePublicPage(page, `${prefix} oauth consent`);
        const consentCard = await page.locator('.auth-card').boundingBox();
        expect(consentCard).not.toBeNull();
        expect(consentCard!.x).toBeGreaterThanOrEqual(-0.5);
        expect(consentCard!.x + consentCard!.width).toBeLessThanOrEqual(size.width + 0.5);
        expect(consentCard!.y).toBeGreaterThanOrEqual(-0.5);
        expect(consentCard!.y + consentCard!.height).toBeLessThanOrEqual(size.height + 0.5);
        await expectAuditRules(page, `${prefix} oauth consent`);
        if (phoneCheck) {
          await expectKeyboardFocusVisible(page, `${prefix} oauth consent`);
        }
      }

      await anon.close();
    });

    test('interactions, disabled states and confirmations work', async ({ page }) => {
      test.setTimeout(240_000);
      const fixtures = await installFixtures(page);
      await preparePage(page, theme);
      await page.setViewportSize({ width: 360, height: 800 });

      // Sign in: error, disabled style, forgot sent state.
      const anon = await page.context().newPage();
      await stubBackend(anon, ANALYTICS_FIXTURES);
      await preparePage(anon, theme);
      await signOut(anon);
      await anon.route('**/auth/v1/token**', (route) =>
        route.fulfill({
          status: 400,
          contentType: 'application/json',
          body: JSON.stringify({
            error: 'invalid_grant',
            error_description: 'Invalid login credentials',
            msg: 'Invalid login credentials',
          }),
        })
      );
      await anon.route('**/auth/v1/recover**', (route) =>
        route.fulfill({ status: 200, contentType: 'application/json', body: '{}' })
      );
      await anon.goto('/app', { waitUntil: 'load' });
      await expect(anon.getByRole('heading', { name: 'Welcome back' })).toBeVisible({ timeout: 15_000 });
      await expectDisabledStyle(anon, '.auth-card input');
      await anon.getByLabel('Email').fill('visual@dokkit.test');
      await anon.getByLabel('Password').fill('wrong password');
      await anon.getByRole('button', { name: 'Sign in', exact: true }).click();
      await expect(anon.locator('.auth-error')).toContainText('Email or password is not correct.');
      await expectAuditRules(anon, `${theme} sign in error`);
      await anon.getByRole('button', { name: 'Forgot password?' }).click();
      await anon.getByLabel('Email').fill('visual@dokkit.test');
      await anon.getByRole('button', { name: 'Send reset link' }).click();
      await expect(anon.locator('.auth-sent')).toContainText('Check your email for a password reset link.');
      await anon.getByRole('button', { name: 'Back to sign in' }).click();
      await expect(anon.getByRole('heading', { name: 'Welcome back' })).toBeVisible();

      // Reset password: invalid link state.
      const reset = await page.context().newPage();
      await stubBackend(reset, ANALYTICS_FIXTURES);
      await preparePage(reset, theme);
      await signOut(reset);
      await reset.route('**/auth/v1/user**', (route) =>
        route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: TEST_USER_ID }) })
      );
      await reset.route('**/auth/v1/recover**', (route) =>
        route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({}) })
      );
      await reset.goto('/app/reset-password', { waitUntil: 'load' });
      await expect(reset.getByText('This reset link is invalid or has expired.')).toBeVisible({ timeout: 15_000 });
      await expectAuditRules(reset, `${theme} reset invalid`);
      await reset.close();

      await page.goto('/app/reset-password', { waitUntil: 'load' });
      await expect(page.getByRole('heading', { name: 'Reset your password' })).toBeVisible({ timeout: 15_000 });
      await expectDisabledStyle(page, '.auth-card input');
      await page.getByRole('button', { name: 'Set new password' }).click();
      await expect(page.locator('.auth-error')).toContainText('New password is required');
      await page.getByLabel('New password', { exact: true }).fill('12345');
      await page.getByLabel('Confirm new password', { exact: true }).fill('12345');
      await page.getByRole('button', { name: 'Set new password' }).click();
      await expect(page.locator('.auth-error')).toContainText('Password must be at least 6 characters');
      await page.getByLabel('New password', { exact: true }).fill('correct-horse');
      await page.getByLabel('Confirm new password', { exact: true }).fill('different-horse');
      await page.getByRole('button', { name: 'Set new password' }).click();
      await expect(page.locator('.auth-error')).toContainText('Passwords do not match');
      await page.getByLabel('Confirm new password', { exact: true }).fill('correct-horse');
      await page.route('**/auth/v1/user**', (route) =>
        route.fulfill({
          status: 400,
          contentType: 'application/json',
          body: JSON.stringify({ error: 'weak_password', msg: 'Password is too weak.' }),
        })
      );
      await page.getByRole('button', { name: 'Set new password' }).click();
      await expect(page.locator('.auth-error')).toContainText('Password is too weak.');
      await page.unroute('**/auth/v1/user**');
      await page.route('**/auth/v1/user**', (route) =>
        route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: TEST_USER_ID }) })
      );
      await page.getByRole('button', { name: 'Set new password' }).click();
      await expect(page.locator('.auth-sent')).toContainText('Password updated — taking you to sign in…');

      // Welcome request-access form: labels, disabled style, error and success.
      const welcome = await page.context().newPage();
      await stubBackend(welcome, ANALYTICS_FIXTURES);
      await preparePage(welcome, theme);
      await signOut(welcome);
      await welcome.setViewportSize({ width: 360, height: 800 });
      let requestStatus = 500;
      await welcome.route('**/api/request-access', async (route) => {
        if (requestStatus === 500) {
          await route.fulfill({
            status: 500,
            contentType: 'application/json',
            body: JSON.stringify({ error: 'Could not send your request.' }),
          });
          return;
        }
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true }) });
      });
      await welcome.goto('/app/welcome', { waitUntil: 'load' });
      await expect(welcome.locator('.w-hero')).toBeVisible();
      await revealWelcome(welcome);
      await welcome.getByLabel('Your name').scrollIntoViewIfNeeded();
      await expectDisabledStyle(welcome, '.w-request-form input[type="text"]');
      await welcome.getByLabel('Your name').fill('Visual Baseline');
      await welcome.getByLabel('Email').fill('visual@dokkit.test');
      await welcome.getByRole('button', { name: 'Request access' }).click();
      await expect(welcome.locator('.w-form-error')).toContainText('Could not send your request.');
      await expectAuditRules(welcome, `${theme} welcome request error`);
      requestStatus = 200;
      await welcome.getByRole('button', { name: 'Request access' }).click();
      await expect(welcome.locator('.w-form-sent')).toContainText("Thanks, Visual — you're on the list.");
      await welcome.close();

      // OAuth consent: missing identifier, details error, and deny redirect.
      const consent = await page.context().newPage();
      await stubBackend(consent, ANALYTICS_FIXTURES);
      await preparePage(consent, theme);
      await consent.route('**/auth/v1/oauth/authorizations/**', async (route) => {
        if (route.request().method() === 'POST') {
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({ redirect_url: '#denied' }),
          });
          return;
        }
        await route.fulfill({
          status: 400,
          contentType: 'application/json',
          body: JSON.stringify({ error: 'invalid_request', error_description: 'Could not load the authorization request.' }),
        });
      });
      await consent.setViewportSize({ width: 360, height: 640 });
      await consent.goto('/app/oauth/consent', { waitUntil: 'load' });
      await expect(consent.locator('.auth-error')).toContainText('missing its identifier');
      await expectAuditRules(consent, `${theme} oauth missing id`, { allowZeroTargets: true });
      await consent.goto('/app/oauth/consent?authorization_id=auth-1', { waitUntil: 'load' });
      await expect(consent.locator('.auth-error')).toContainText('Could not load the authorization request.');
      await expectAuditRules(consent, `${theme} oauth load error`, { allowZeroTargets: true });
      await consent.route('**/auth/v1/oauth/authorizations/**', async (route) => {
        if (route.request().method() === 'POST') {
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({ redirect_url: '#denied' }),
          });
          return;
        }
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(CONSENT_DETAILS),
        });
      });
      await consent.goto('/app/oauth/consent?authorization_id=auth-1', { waitUntil: 'load' });
      await expect(consent.getByRole('button', { name: 'Deny' })).toBeVisible({ timeout: 15_000 });
      await consent.getByRole('button', { name: 'Deny' }).click();
      await expect(consent).toHaveURL(/#denied/, { timeout: 10_000 });
      await consent.close();

      // Analytics empty and error states.
      const analyticsEmpty = await page.context().newPage();
      await stubBackend(analyticsEmpty, {}, {});
      await analyticsEmpty.route('**/rest/v1/tasks**', (route) =>
        route.fulfill({ status: 200, contentType: 'application/json', body: '[]' })
      );
      await analyticsEmpty.route('**/rest/v1/prediction_log**', (route) =>
        route.fulfill({ status: 200, contentType: 'application/json', body: '[]' })
      );
      await preparePage(analyticsEmpty, theme);
      await analyticsEmpty.setViewportSize({ width: 360, height: 800 });
      await analyticsEmpty.goto('/app/analytics', { waitUntil: 'load' });
      await expect(analyticsEmpty.locator('.an-body')).toBeVisible({ timeout: 15_000 });
      await expect(analyticsEmpty.getByText('No finished tasks in the last 30 days.').first()).toBeVisible();
      await expect(analyticsEmpty.locator('.an-vchart-wrap, .an-hchart')).toHaveCount(0);
      await expectAuditRules(analyticsEmpty, `${theme} analytics empty`);
      await analyticsEmpty.close();

      await page.route('**/rest/v1/tasks**', (route) =>
        route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ message: 'fail' }) })
      );
      await page.setViewportSize({ width: 360, height: 800 });
      await page.goto('/app/analytics', { waitUntil: 'load' });
      const retry = page.locator('.recalc-error');
      await expect(retry).toContainText("Couldn't load — tap to retry", { timeout: 15_000 });
      expect(await retry.evaluate((el) => getComputedStyle(el).borderTopStyle)).toBe('solid');
      await expectAuditRules(page, `${theme} analytics error`);
      await page.unroute('**/rest/v1/tasks**');
      await page.reload({ waitUntil: 'load' });
      await expect(page.locator('.an-body')).toBeVisible({ timeout: 15_000 });

      // Analytics filters and drilldown with real history.
      await page.getByRole('button', { name: '90 days', exact: true }).click();
      await expect(page.getByRole('button', { name: '90 days', exact: true })).toHaveAttribute('aria-pressed', 'true');
      await expectAuditRules(page, `${theme} analytics 90 days`);
      await page.getByRole('button', { name: '12 months', exact: true }).click();
      await expect(page.getByRole('button', { name: '12 months', exact: true })).toHaveAttribute('aria-pressed', 'true');
      await expectAuditRules(page, `${theme} analytics 12 months`);
      await page.getByRole('button', { name: '30 days', exact: true }).click();
      const kindSelect = page.getByLabel('Kind of work');
      await kindSelect.selectOption({ index: 1 });
      await expectAuditRules(page, `${theme} analytics kind filter`);
      await page.locator('.an-card', { hasText: 'Where your time goes' }).locator('.an-brow').first().click();
      await expect(page.locator('.an-drill')).toBeVisible();
      await expectAuditRules(page, `${theme} analytics breakdown drilldown`);
      await page.getByRole('button', { name: 'Close', exact: true }).click();
      await kindSelect.selectOption('');
      await page.getByRole('button', { name: 'Place' }).click();
      await expect(page.getByRole('button', { name: 'Place' })).toHaveAttribute('aria-pressed', 'true');
      await expectAuditRules(page, `${theme} analytics place breakdown`);

      // Teams: member offers, report form, error/empty states and detail confirmations.
      // Teams member view.
      fixtures.setTeamHomeMode('member');
      await page.goto('/app/teams', { waitUntil: 'load' });
      await expect(page.getByRole('heading', { name: 'Ashworth crew' })).toBeVisible({ timeout: 15_000 });
      await expect(page.getByRole('button', { name: 'Accept' })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Decline' })).toBeVisible();
      await expectAuditRules(page, `${theme} teams member`);
      await page.getByRole('button', { name: 'Report back' }).click();
      await expect(page.locator('.teams-home__report-form')).toBeVisible();
      await expect(page.getByRole('button', { name: 'Close report' })).toHaveAttribute('aria-expanded', 'true');
      await expectDisabledStyle(page, '.teams-home__report-form .teams-home__input');
      await expectAuditRules(page, `${theme} teams member report open`);

      // Teams empty and error states.
      fixtures.setTeamHomeMode('none');
      await page.reload({ waitUntil: 'load' });
      await expect(page.getByRole('heading', { name: 'No team yet' })).toBeVisible({ timeout: 15_000 });
      await expectAuditRules(page, `${theme} teams none`);
      fixtures.setTeamHomeMode('error');
      await page.reload({ waitUntil: 'load' });
      await expect(page.locator('.teams-home__error')).toContainText('Could not load your teams.', { timeout: 15_000 });
      await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
      await expectAuditRules(page, `${theme} teams error`);

      // Team detail: invite form disabled style, remove and cancel invite confirmations.
      await page.goto(`/app/teams/${TEAM_ID}`, { waitUntil: 'load' });
      await expect(page.getByRole('heading', { name: 'Ashworth crew' })).toBeVisible({ timeout: 15_000 });
      const openTab = page.getByRole('link', { name: 'Open the Teams tab' });
      expect(await openTab.evaluate((el) => getComputedStyle(el).textDecorationLine)).toContain('underline');
      const sendInvite = page.getByRole('button', { name: 'Send invite', exact: true });
      expect(await sendInvite.isDisabled()).toBe(true);
      expect(awaitDisabledLook(await sendInvite.evaluate((el) => {
        const style = window.getComputedStyle(el);
        return { cursor: style.cursor, opacity: style.opacity, background: style.backgroundColor };
      }))).toBe(true);
      const remove = page.getByRole('button', { name: 'Remove Jamie' });
      expect(await remove.evaluate((el) => getComputedStyle(el).color)).toBe(await dangerColor(page));
      await remove.click();
      await expect(page.getByRole('button', { name: 'Confirm remove Jamie' })).toBeVisible();
      await expectAuditRules(page, `${theme} team remove confirm`);
      await page.getByRole('button', { name: 'Cancel', exact: true }).click();
      const cancelInvite = page.getByRole('button', { name: 'Cancel invite to Sam' });
      expect(await cancelInvite.evaluate((el) => getComputedStyle(el).color)).toBe(await dangerColor(page));
      await cancelInvite.click();
      await expect(page.getByRole('button', { name: 'Confirm cancel invite to Sam' })).toBeVisible();
      await expectAuditRules(page, `${theme} team cancel invite confirm`);
      await page.getByRole('button', { name: 'Back', exact: true }).click();
      await expect(page.getByRole('button', { name: 'Cancel invite to Sam' })).toBeVisible();
      await anon.close();
    });

    test('visual baselines', async ({ page }) => {
      test.setTimeout(240_000);
      await installFixtures(page);
      await preparePage(page, theme);

      const anon = await page.context().newPage();
      await stubBackend(anon, ANALYTICS_FIXTURES);
      await preparePage(anon, theme);
      await signOut(anon);

      for (const viewport of [
        { name: '360', width: 360, height: 800 },
        { name: '1440', width: 1440, height: 900 },
      ]) {
        await page.setViewportSize({ width: viewport.width, height: viewport.height });
        await anon.setViewportSize({ width: viewport.width, height: viewport.height });

        await gotoSurface(page, '/app/analytics');
        await expect(page.locator('.an-body')).toBeVisible({ timeout: 15_000 });
        await expect(page).toHaveScreenshot(`analytics-${theme}-${viewport.name}.png`);

        await gotoSurface(anon, '/app/welcome');
        await expect(anon.locator('.w-hero')).toBeVisible();
        await expect(anon).toHaveScreenshot(`welcome-${theme}-${viewport.name}.png`);

        await revealWelcome(anon);
        await anon.locator('#request-access').evaluate((el) => el.scrollIntoView({ block: 'center' }));
        await anon.waitForTimeout(300);
        await expect(anon).toHaveScreenshot(`welcome-request-${theme}-${viewport.name}.png`);

        await gotoSurface(anon, '/app');
        await expect(anon.getByRole('heading', { name: 'Welcome back' })).toBeVisible({ timeout: 15_000 });
        await expect(anon).toHaveScreenshot(`signin-${theme}-${viewport.name}.png`);

        await gotoSurface(page, '/app/reset-password');
        await expect(page.getByRole('heading', { name: 'Reset your password' })).toBeVisible({ timeout: 15_000 });
        await expect(page).toHaveScreenshot(`reset-password-${theme}-${viewport.name}.png`);

        await gotoSurface(page, '/app/oauth/consent?authorization_id=auth-1');
        await expect(page.getByRole('button', { name: 'Approve connection' })).toBeVisible({ timeout: 15_000 });
        await expect(page).toHaveScreenshot(`oauth-consent-${theme}-${viewport.name}.png`);
      }

      // Teams member view with the report form open at phone width.
      await page.setViewportSize({ width: 360, height: 800 });
      await page.goto('/app/teams', { waitUntil: 'load' });
      await expect(page.getByRole('heading', { name: 'Ashworth crew' })).toBeVisible({ timeout: 15_000 });
      await page.getByRole('button', { name: 'Report back' }).click();
      const workCard = page.locator('[data-testid="member-team-work"]').first();
      await workCard.scrollIntoViewIfNeeded();
      await expect(workCard).toHaveScreenshot(`teams-member-report-${theme}-360.png`);

      await anon.close();
    });
  });
}

function awaitDisabledLook(style: { cursor: string; opacity: string; background: string }) {
  return style.cursor === 'not-allowed' && (parseFloat(style.opacity) < 1 || style.background !== 'rgba(0, 0, 0, 0)');
}
