import { test, expect, type Page } from '@playwright/test';
import { preparePage, TEST_USER_ID } from './support/session';
import { stubBackend, gotoSurface, settle } from './support/app';

const TEAM_ID = 'team-1';
const ASSIGNMENT_ID = 'assignment-1';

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
          id: ASSIGNMENT_ID,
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
          assignmentId: ASSIGNMENT_ID,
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

const MEMBER_HOME = {
  mode: 'member',
  teams: [{ teamId: TEAM_ID, teamName: 'Ashworth crew', role: 'member' }],
  boards: [],
  myWork: {
    assignments: [
      {
        id: ASSIGNMENT_ID,
        teamId: TEAM_ID,
        teamName: 'Ashworth crew',
        kind: 'job',
        title: 'Riverside roof',
        status: 'open',
        statusLabel: 'Open',
        createdAt: '2026-12-15T09:00:00.000Z',
        createdById: '22222222-2222-4222-8222-222222222222',
        createdByName: 'Owner',
        targetUserId: TEST_USER_ID,
        targetName: 'Visual Baseline',
        progress: { total: 2, done: 0 },
        scheduledDate: '2026-12-20',
        startsAt: null,
        resultId: '77777777-7777-4777-8777-777777777777',
      },
    ],
    offers: [
      {
        id: 'offer-1',
        teamId: TEAM_ID,
        teamName: 'Ashworth crew',
        title: 'Order tiles',
        notes: null,
        suggestedMins: 20,
        status: 'pending',
        createdAt: '2026-12-15T09:10:00.000Z',
        createdById: '22222222-2222-4222-8222-222222222222',
        createdByName: 'Owner',
        targetUserId: TEST_USER_ID,
        targetName: 'Visual Baseline',
        statusLabel: 'Waiting',
        taskId: 'task-1',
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

const PORTAL_SUMMARY = {
  email: 'visual@dokkit.test',
  tier: 'premium',
  planName: 'Dokkit Plan',
  planSummary: 'Jobs, Meetings, Travel and Calendar.',
  isPro: true,
  billingStatus: 'active',
  subscriptionStatus: 'active',
  cancelAtPeriodEnd: false,
  currentPeriodEnd: '2027-03-02T00:00:00.000Z',
  priceId: 'price_visual',
  priceDisplay: '£6.00',
  interval: 'month',
  currency: 'gbp',
  hasStripeCustomer: true,
  stripeConfigured: true,
  paymentMethod: { brand: 'Visa', last4: '4242', expMonth: 12, expYear: 2028 },
  storageUsedBytes: 1024,
  storageLimitBytes: 30000000000,
};

const FREE_SUMMARY = {
  email: 'visual@dokkit.test',
  tier: 'free',
  planName: 'Free',
  planSummary: 'Today, tasks and Reality Check.',
  isPro: false,
  billingStatus: 'inactive',
  subscriptionStatus: null,
  cancelAtPeriodEnd: false,
  currentPeriodEnd: null,
  priceDisplay: '£0',
  interval: 'month',
  currency: 'gbp',
  hasStripeCustomer: false,
  stripeConfigured: true,
  storageUsedBytes: 1024,
  storageLimitBytes: 30000000000,
};

const INVOICES = {
  invoices: [
    {
      id: 'in_1',
      number: 'DK-1042',
      status: 'paid',
      amountPaid: 600,
      currency: 'gbp',
      created: 1770000000,
      pdfUrl: 'https://example.com/invoice.pdf',
      hostedUrl: null,
    },
  ],
};

type TeamHomeMode = 'dashboard' | 'member' | 'none' | 'error';
type BillingMode = 'portal' | 'free';

async function installAccountFixtures(page: Page) {
  let billingMode: BillingMode = 'portal';
  let teamHomeMode: TeamHomeMode = 'dashboard';

  await page.route('**/api/billing/summary', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(billingMode === 'portal' ? PORTAL_SUMMARY : FREE_SUMMARY),
    });
  });
  await page.route('**/api/billing/invoices', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(INVOICES),
    });
  });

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
    if (path.endsWith('/api/teams/invites')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          invites: [{ teamId: 'team-2', teamName: 'Studio', role: 'admin' }],
        }),
      });
      return;
    }
    if (path.endsWith(`/api/teams/${TEAM_ID}`)) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ team: TEAM }),
      });
      return;
    }
    if (path.endsWith('/api/teams')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          teams: [{ teamId: TEAM_ID, teamName: 'Ashworth crew', role: 'owner' }],
        }),
      });
      return;
    }
    await route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
  });

  return {
    setBillingMode(mode: BillingMode) {
      billingMode = mode;
    },
    setTeamHomeMode(mode: TeamHomeMode) {
      teamHomeMode = mode;
    },
  };
}

async function expectAuditRules(page: Page, label: string) {
  const report = await page.evaluate(() => {
    const root = document.querySelector<HTMLElement>('#main-content');
    if (!root) {
      return { error: 'missing #main-content' };
    }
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
    const targets = Array.from(
      root.querySelectorAll(
        'a[href], button, input:not([type="hidden"]), select, textarea, summary, [role="button"], [role="menuitem"]'
      )
    ).filter(visible);

    const short = targets
      .map((el) => {
        const rect = el.getBoundingClientRect();
        return {
          name:
            el.getAttribute('aria-label') ||
            el.textContent?.trim().replace(/\s+/g, ' ').slice(0, 50) ||
            el.getAttribute('placeholder') ||
            el.getAttribute('type') ||
            el.tagName,
          cls: typeof el.className === 'string' ? el.className : '',
          width: Math.round(rect.width * 10) / 10,
          height: Math.round(rect.height * 10) / 10,
        };
      })
      .filter((item) => item.width < 44 || item.height < 44);

    const offscreen = targets
      .filter((el) => !el.closest('.account-subnav'))
      .map((el) => {
        const rect = el.getBoundingClientRect();
        return {
          name:
            el.getAttribute('aria-label') ||
            el.textContent?.trim().replace(/\s+/g, ' ').slice(0, 50) ||
            el.tagName,
          left: Math.round(rect.left * 10) / 10,
          right: Math.round(rect.right * 10) / 10,
        };
      })
      .filter((item) => item.left < -0.5 || item.right > window.innerWidth + 0.5);

    const clipped = Array.from(root.querySelectorAll('h1, h2, h3, p, span, dd, strong, a, button, label'))
      .filter(visible)
      .filter((el) => {
        const style = window.getComputedStyle(el);
        return style.overflowX !== 'visible' && el.scrollWidth > el.clientWidth + 1;
      })
      .map((el) => ({
        text: el.textContent?.trim().replace(/\s+/g, ' ').slice(0, 80),
        cls: typeof el.className === 'string' ? el.className : '',
        clientWidth: el.clientWidth,
        scrollWidth: el.scrollWidth,
      }));

    const fields = Array.from(
      root.querySelectorAll<HTMLElement>('input:not([type="hidden"]), select, textarea')
    )
      .filter(visible)
      .map((el) => {
        const style = window.getComputedStyle(el);
        const control = el as HTMLInputElement;
        const label =
          control.labels?.[0]?.textContent?.trim() ||
          el.getAttribute('aria-label') ||
          el.getAttribute('aria-labelledby') ||
          '';
        return {
          name: label || el.getAttribute('placeholder') || el.tagName,
          label,
          border:
            style.borderTopStyle !== 'none' && parseFloat(style.borderTopWidth) >= 1,
        };
      });

    return {
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      targetCount: targets.length,
      short,
      offscreen,
      clipped,
      unlabeled: fields.filter((field) => !field.label),
      borderless: fields.filter((field) => !field.border),
    };
  });

  if ('error' in report) {
    throw new Error(`${label}: ${report.error}`);
  }
  expect(report.scrollWidth, `${label} horizontal overflow`).toBeLessThanOrEqual(
    report.innerWidth + 1
  );
  expect(report.short, `${label} short targets`).toEqual([]);
  expect(report.offscreen, `${label} offscreen targets`).toEqual([]);
  expect(report.clipped, `${label} clipped text`).toEqual([]);
  expect(report.unlabeled, `${label} fields without labels`).toEqual([]);
  expect(report.borderless, `${label} fields without borders`).toEqual([]);
}

async function expectKeyboardFocusVisible(page: Page, label: string) {
  await page.evaluate(() => {
    const active = document.activeElement as HTMLElement | null;
    active?.blur();
    if (!document.body.hasAttribute('tabindex')) {
      document.body.setAttribute('tabindex', '-1');
    }
    document.body.focus();
  });
  const seen = new Set<string>();
  const failures: unknown[] = [];
  for (let i = 0; i < 18; i += 1) {
    await page.keyboard.press('Tab');
    const info = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      if (!el || el === document.body || !el.closest('#main-content')) return null;
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return null;
      const style = window.getComputedStyle(el);
      return {
        key: `${el.tagName}:${typeof el.className === 'string' ? el.className : ''}:${
          el.getAttribute('aria-label') || el.textContent?.trim().slice(0, 30)
        }`,
        name: el.getAttribute('aria-label') || el.textContent?.trim().slice(0, 40) || el.tagName,
        cls: typeof el.className === 'string' ? el.className : '',
        focusVisible: el.matches(':focus-visible'),
        outlineStyle: style.outlineStyle,
        outlineWidth: style.outlineWidth,
        boxShadow: style.boxShadow,
      };
    });
    if (!info) continue;
    if (seen.has(info.key)) break;
    seen.add(info.key);
    if (
      !info.focusVisible ||
      (info.outlineStyle === 'none' && info.boxShadow === 'none')
    ) {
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

for (const theme of ['light', 'dark'] as const) {
  test.describe(`account and security rules (${theme})`, () => {
    test('every control passes at 360x800, 360x640 and 1440x900', async ({ page }) => {
      test.setTimeout(180_000);
      await stubBackend(page);
      const fixtures = await installAccountFixtures(page);
      await preparePage(page, theme);

      for (const size of [
        { width: 360, height: 800, label: '360x800' },
        { width: 360, height: 640, label: '360x640' },
        { width: 1440, height: 900, label: '1440x900' },
      ]) {
        await page.setViewportSize({ width: size.width, height: size.height });
        const prefix = `${theme} ${size.label}`;
        const phoneCheck = size.width === 360 && size.height === 800;

        // Account: every section and the delete-confirm state.
        await gotoSurface(page, '/app/account');
        await expect(page.locator('#main-content')).toContainText('Signed in as');
        await expectAuditRules(page, `${prefix} account profile`);

        const done = page.locator('#main-content .ins-nav-done');
        const doneStyle = await done.evaluate((el) => {
          const style = window.getComputedStyle(el);
          const rect = el.getBoundingClientRect();
          return {
            width: rect.width,
            height: rect.height,
            borderStyle: style.borderTopStyle,
            background: style.backgroundColor,
          };
        });
        expect(doneStyle.width).toBeGreaterThanOrEqual(44);
        expect(doneStyle.height).toBeGreaterThanOrEqual(44);
        expect(doneStyle.borderStyle).toBe('solid');
        expect(doneStyle.background).not.toBe('rgba(0, 0, 0, 0)');

        if (size.width === 360) {
          const longEmail = await page.evaluate(() => {
            const el = document.querySelector<HTMLElement>('.account-hero h1');
            if (!el) return null;
            const original = el.textContent;
            el.textContent = 'a.very.long.account.address.for.testing@example-company-domain.test';
            const fits = el.scrollWidth <= el.clientWidth + 1;
            const style = window.getComputedStyle(el);
            const result = { fits, overflowWrap: style.overflowWrap, whiteSpace: style.whiteSpace };
            el.textContent = original;
            return result;
          });
          expect(longEmail).not.toBeNull();
          expect(longEmail!.fits).toBe(true);
          expect(longEmail!.overflowWrap).toBe('anywhere');
          if (phoneCheck) {
            await expectKeyboardFocusVisible(page, `${prefix} account profile`);
          }
        }

        for (const section of ['Teams', 'Plan & billing', 'Security', 'Storage', 'Data']) {
          await page.getByRole('button', { name: section, exact: true }).click();
          await settle(page);
          if (section === 'Teams') {
            await expect(page.locator('#main-content')).toContainText('Your teams');
            await expectDisabledStyle(page, '.account-input');
            if (phoneCheck) {
              await expectKeyboardFocusVisible(page, `${prefix} account teams`);
            }
          }
          if (section === 'Security') {
            await page.getByRole('button', { name: 'Security', exact: true }).click();
            const active = page.getByRole('button', { name: 'Security', exact: true });
            expect(await active.getAttribute('aria-current')).toBe('page');
            expect(await active.evaluate((el) => getComputedStyle(el).boxShadow)).toContain('inset');
            if (phoneCheck) {
              await expectKeyboardFocusVisible(page, `${prefix} account security`);
            }
          }
          if (section === 'Data') {
            await page.getByRole('button', { name: /Delete account/ }).click();
            const deleteButton = page.locator('#main-content .btn.btn-danger').last();
            expect(await deleteButton.evaluate((el) => getComputedStyle(el).color)).toBe(
              await dangerColor(page)
            );
            await expectDisabledStyle(page, '#delete-confirm');
            if (phoneCheck) {
              await expectKeyboardFocusVisible(page, `${prefix} account delete confirm`);
            }
            await page.getByRole('button', { name: 'Cancel', exact: true }).click();
            await expect(page.getByRole('button', { name: /Delete account/ })).toBeVisible();
          }
          await expectAuditRules(page, `${prefix} account ${section}`);
        }

        // Account teams invite confirmation shows danger styling and works.
        await page.getByRole('button', { name: 'Teams', exact: true }).click();
        await page.getByRole('button', { name: 'Decline invite to Studio' }).click();
        const confirmDecline = page.getByRole('button', { name: 'Confirm decline invite to Studio' });
        expect(await confirmDecline.evaluate((el) => getComputedStyle(el).color)).toBe(
          await dangerColor(page)
        );
        await page.getByRole('button', { name: 'Keep invite to Studio' }).click();

        // Billing: portal actions and invoices.
        fixtures.setBillingMode('portal');
        await gotoSurface(page, '/app/account/billing');
        await expect(page.locator('#main-content')).toContainText('Payment method');
        const updatePayment = page.getByRole('button', { name: 'Update payment method' });
        expect(
          await updatePayment.evaluate((el) => {
            const style = window.getComputedStyle(el);
            return { border: style.borderTopStyle, cls: el.className };
          })
        ).toEqual({ border: 'solid', cls: 'btn btn-ghost' });
        expect(
          await page.getByRole('link', { name: 'View', exact: true }).evaluate((el) => {
            const style = window.getComputedStyle(el);
            return style.textDecorationLine;
          })
        ).toContain('underline');
        await expectAuditRules(page, `${prefix} billing portal`);
        if (phoneCheck) {
          await expectKeyboardFocusVisible(page, `${prefix} billing portal`);
        }

        // Billing: free upgrade state and highlighted feature.
        fixtures.setBillingMode('free');
        await gotoSurface(page, '/app/account/billing?feature=jobs');
        await expect(page.getByRole('button', { name: 'Upgrade to Dokkit' })).toBeVisible();
        expect(
          await page
            .locator('.billing-feature-item.is-highlight')
            .evaluate((el) => getComputedStyle(el).borderLeftWidth)
        ).toBe('3px');
        expect(
          await page.getByRole('link', { name: /Learn more/ }).evaluate((el) => {
            const style = window.getComputedStyle(el);
            return style.textDecorationLine;
          })
        ).toContain('underline');
        await expectAuditRules(page, `${prefix} billing free`);
        if (phoneCheck) {
          await expectKeyboardFocusVisible(page, `${prefix} billing free`);
        }

        // Change password: labels, borders and disabled state.
        await gotoSurface(page, '/app/account/change-password');
        await expect(page.locator('#main-content')).toContainText('Change your password');
        await expectAuditRules(page, `${prefix} change-password`);
        if (phoneCheck) {
          await expectKeyboardFocusVisible(page, `${prefix} change-password`);
        }
        await expectDisabledStyle(page, '.account-input');
        await page.getByRole('button', { name: 'Update Password' }).click();
        await expect(page.locator('.account-error')).toContainText('New password is required');

        // Teams dashboard: fold control shows its open state and danger remove asks first.
        fixtures.setTeamHomeMode('dashboard');
        await gotoSurface(page, '/app/teams');
        await expect(page.locator('#main-content')).toContainText('Team dashboard');
        await expectAuditRules(page, `${prefix} teams dashboard`);
        if (phoneCheck) {
          await expectKeyboardFocusVisible(page, `${prefix} teams dashboard`);
        }
        const summary = page.locator('.teams-home__fold-summary').first();
        await summary.click();
        await expect(page.locator('details.teams-home__fold').first()).toHaveAttribute('open', '');
        expect(
          await page.locator('.teams-home__fold-chevron').first().evaluate((el) => getComputedStyle(el).transform)
        ).not.toBe('none');
        await summary.click();

        fixtures.setTeamHomeMode('member');
        await gotoSurface(page, '/app/teams');
        await expect(page.locator('#main-content')).toContainText('Your team work');
        await page.getByRole('button', { name: 'Report back' }).click();
        await expect(page.locator('select.teams-home__input')).toBeVisible();
        await expectDisabledStyle(page, '.teams-home__input');
        await expectAuditRules(page, `${prefix} teams member`);
        if (phoneCheck) {
          await expectKeyboardFocusVisible(page, `${prefix} teams member`);
        }

        fixtures.setTeamHomeMode('none');
        await gotoSurface(page, '/app/teams');
        await expect(page.locator('#main-content')).toContainText('No team yet');
        await expectAuditRules(page, `${prefix} teams none`);
        if (phoneCheck) {
          await expectKeyboardFocusVisible(page, `${prefix} teams none`);
        }

        fixtures.setTeamHomeMode('error');
        await gotoSurface(page, '/app/teams');
        await expect(page.locator('.teams-home__error')).toContainText('Could not load your teams.');
        await expectAuditRules(page, `${prefix} teams error`);
        if (phoneCheck) {
          await expectKeyboardFocusVisible(page, `${prefix} teams error`);
        }

        // Team detail: remove/invite confirmations and danger styling.
        await gotoSurface(page, `/app/teams/${TEAM_ID}`);
        await expect(page.getByRole('heading', { name: 'Ashworth crew' })).toBeVisible();
        if (phoneCheck) {
          const longMember = await page.evaluate(() => {
            const names = document.querySelectorAll<HTMLElement>('.team-member-name');
            const emails = document.querySelectorAll<HTMLElement>('.team-member-email');
            const name = names[1];
            const email = emails[1];
            if (!name || !email) return null;
            const oldName = name.textContent;
            const oldEmail = email.textContent;
            name.textContent = 'Alexandra-Margaret Featherstonehaugh-Winterbourne';
            email.textContent = 'alexandra.featherstonehaugh.winterbourne@example-company-domain.test';
            const card = name.closest<HTMLElement>('.team-member');
            const cardRight = card?.getBoundingClientRect().right ?? window.innerWidth;
            const result = {
              fits:
                name.getBoundingClientRect().right <= cardRight + 1 &&
                email.getBoundingClientRect().right <= cardRight + 1 &&
                document.documentElement.scrollWidth <= window.innerWidth + 1,
              cardOverflow: card ? card.scrollWidth <= card.clientWidth + 1 : true,
            };
            name.textContent = oldName;
            email.textContent = oldEmail;
            return result;
          });
          expect(longMember).not.toBeNull();
          expect(longMember!.fits).toBe(true);
          expect(longMember!.cardOverflow).toBe(true);
        }
        const remove = page.getByRole('button', { name: 'Remove Jamie' });
        expect(await remove.evaluate((el) => getComputedStyle(el).color)).toBe(
          await dangerColor(page)
        );
        await remove.click();
        await expect(
          page.getByRole('button', { name: 'Confirm remove Jamie' })
        ).toBeVisible();
        await page.getByRole('button', { name: 'Cancel', exact: true }).click();
        await expect(page.getByRole('button', { name: 'Remove Jamie' })).toBeVisible();
        await expectAuditRules(page, `${prefix} team detail`);

        if (phoneCheck) {
          await expectKeyboardFocusVisible(page, `${prefix} team detail`);
        }
      }
    });
  });
}

for (const theme of ['light', 'dark'] as const) {
  test(`account and security visual baselines (${theme})`, async ({ page }) => {
    test.setTimeout(180_000);
    await stubBackend(page);
    const fixtures = await installAccountFixtures(page);
    await preparePage(page, theme);

    for (const viewport of [
      { name: '360', width: 360, height: 800 },
      { name: '1440', width: 1440, height: 900 },
    ]) {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });

      await gotoSurface(page, '/app/account');
      await expect(page.locator('#main-content')).toContainText('Signed in as');
      await expect(page).toHaveScreenshot(`account-profile-${theme}-${viewport.name}.png`);

      await page.getByRole('button', { name: 'Data', exact: true }).click();
      await page.getByRole('button', { name: /Delete account/ }).click();
      await page.locator('.account-card-danger').evaluate((el) => {
        el.scrollIntoView({ block: 'center' });
      });
      await settle(page);
      await expect(page).toHaveScreenshot(`account-data-${theme}-${viewport.name}.png`);

      fixtures.setBillingMode('portal');
      await gotoSurface(page, '/app/account/billing');
      await expect(page.locator('#main-content')).toContainText('Payment method');
      await expect(page).toHaveScreenshot(`billing-portal-${theme}-${viewport.name}.png`);

      await gotoSurface(page, '/app/account/change-password');
      await expect(page.locator('#main-content')).toContainText('Change your password');
      await page.locator('.account-security-card').evaluate((el) => {
        el.scrollIntoView({ block: 'center' });
      });
      await settle(page);
      await expect(page).toHaveScreenshot(`change-password-${theme}-${viewport.name}.png`);

      fixtures.setTeamHomeMode('dashboard');
      await gotoSurface(page, '/app/teams');
      await expect(page.locator('#main-content')).toContainText('Team dashboard');
      await expect(page).toHaveScreenshot(`teams-home-${theme}-${viewport.name}.png`);

      await gotoSurface(page, `/app/teams/${TEAM_ID}`);
      await expect(page.getByRole('heading', { name: 'Ashworth crew' })).toBeVisible();
      await expect(page).toHaveScreenshot(`team-detail-${theme}-${viewport.name}.png`);
    }
  });
}
