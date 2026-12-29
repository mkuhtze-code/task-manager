import { test, expect } from '@playwright/test';
import { preparePage, TEST_USER_ID } from './support/session';
import { stubBackend, gotoSurface, settle } from './support/app';

/**
 * Interaction coverage: a screenshot can show a surface looking right while it is
 * completely unusable. These tests exercise the flows instead of the pixels.
 *
 * Every test starts from deterministic auth + frozen clock (see support/session.ts).
 */
test.beforeEach(async ({ page }) => {
  await stubBackend(page);
  await preparePage(page, 'light');
});

test.describe('navigation', () => {
  test('moves between workspace sections and keeps the chrome mounted', async ({ page }) => {
    await gotoSurface(page, '/');
    const nav = page.locator('nav[aria-label="Products"]');
    await expect(nav).toBeVisible();

    // Jobs, Meetings and Travel are plan-gated actions for this fixture account,
    // so section navigation goes through the links the product always offers.
    for (const path of ['/app/analytics', '/app/preferences', '/app/incoming', '/app']) {
      await page.locator(`nav a[href$="${path}"]`).first().click();
      await page.waitForURL((url) => url.pathname === path);
      await expect(nav).toBeVisible();
    }
  });

  // Plan-gated affordances ("Jobs (plan)" and friends) are deliberately not
  // asserted here: the fixtures pin the account to a paid plan, so those upsell
  // states never render. Covering them needs a free-plan fixture variant.
});

test.describe('theming', () => {
  test('switching theme repaints the document and persists the choice', async ({ page }) => {
    await gotoSurface(page, '/app/preferences');

    const themeButtons = page.locator('.segmented-btn');
    await expect(themeButtons.filter({ hasText: 'Dark' })).toBeVisible();

    await themeButtons.filter({ hasText: 'Dark' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    expect(await page.evaluate(() => window.localStorage.getItem('dokkit-theme'))).toBe('dark');

    await themeButtons.filter({ hasText: 'Light' }).click();
    await expect(page.locator('html')).not.toHaveAttribute('data-theme', 'dark');
  });

  test('shows an error when saving the theme fails', async ({ page }) => {
    await page.route('**/rest/v1/user_settings**', async (route) => {
      if (route.request().method() === 'GET') return route.fallback();
      await route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: JSON.stringify({ message: 'write failed' }),
      });
    });
    await gotoSurface(page, '/app/preferences');

    await page.locator('.segmented-btn').filter({ hasText: 'Dark' }).click();
    await expect(page.locator('html')).not.toHaveAttribute('data-theme', 'dark');
    await expect(page.locator('.settings-status[role="alert"]')).toContainText(/could not save\. check your connection/i, { timeout: 5_000 });
  });
});

test.describe('teams phone', () => {
  test('uses readable labels and 44px targets on the team screen', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.route('**/api/teams/**', async (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path.endsWith('/api/teams/team-1')) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            team: {
              id: 'team-1',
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
            },
          }),
        });
        return;
      }
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ incoming: [], sent: [] }) });
    });
    await gotoSurface(page, '/app/teams/team-1');
    await expect(page.getByRole('heading', { name: 'Ashworth crew' })).toBeVisible({ timeout: 10_000 });

    const readable = await page.evaluate(() => {
      const selectors = ['.team-you', '.team-field > span', '.team-offer-heading', '.team-action', '.team-activity-time'];
      return Array.from(document.querySelectorAll<HTMLElement>(selectors.join(','))).map((el) => ({
        text: el.textContent?.trim(),
        size: parseFloat(window.getComputedStyle(el).fontSize),
      }));
    });
    expect(readable.length).toBeGreaterThan(0);
    for (const item of readable) {
      expect(item.size, `${item.text} font size`).toBeGreaterThanOrEqual(11);
    }

    const targets = await page.evaluate(() =>
      Array.from(
        document.querySelectorAll<HTMLElement>('.team-portal .team-action, .team-portal .team-input, .team-portal .team-invite-form .btn')
      ).map((el) => ({ text: el.textContent?.trim() || el.getAttribute('placeholder') || el.tagName, height: el.getBoundingClientRect().height }))
    );
    expect(targets.length).toBeGreaterThan(0);
    for (const target of targets) {
      expect(target.height, `${target.text} target height`).toBeGreaterThanOrEqual(44);
    }
  });
});

test.describe('preferences phone', () => {
  test('uses readable labels and 44px targets on the settings screen', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await gotoSurface(page, '/app/preferences');
    await expect(page.getByRole('heading', { name: 'Make the day fit you.' })).toBeVisible();

    const eyebrow = await page.locator('.prefs-hero__eyebrow').evaluate((el) => parseFloat(window.getComputedStyle(el).fontSize));
    expect(eyebrow, 'hero eyebrow font size').toBeGreaterThanOrEqual(11);

    const shortTargets = await page.evaluate(() =>
      Array.from(document.querySelectorAll<HTMLElement>('.prefs-page button, .prefs-page nav a[href], .prefs-page input, .prefs-page select, .prefs-page textarea'))
        .filter((el) => {
          const rect = el.getBoundingClientRect();
          return rect.width > 0 && rect.height > 0;
        })
        .map((el) => ({
          label: el.textContent?.trim() || el.getAttribute('aria-label') || el.getAttribute('placeholder') || el.tagName,
          height: Math.round(el.getBoundingClientRect().height * 100) / 100,
          cls: el.className,
        }))
        .filter((item) => item.height < 44)
    );
    expect(shortTargets, JSON.stringify(shortTargets)).toEqual([]);
  });
});

test.describe('settings gear phone', () => {
  test('sits in one place and keeps its menu inside a 360px screen', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    const positions: Array<{ x: number; y: number }> = [];

    for (const path of ['/app/preferences', '/app/account', '/app']) {
      await gotoSurface(page, path);
      const gear = page.locator('[aria-label="Settings and tools"]:visible');
      await expect(gear, `one visible gear on ${path}`).toHaveCount(1);
      const box = await gear.boundingBox();
      expect(box, `gear box on ${path}`).toBeTruthy();
      positions.push({ x: box!.x, y: box!.y });

      await gear.click();
      const menu = page.getByRole('menu');
      await expect(menu).toBeVisible();
      const menuBox = await menu.boundingBox();
      expect(menuBox, `menu box on ${path}`).toBeTruthy();
      expect(menuBox!.x, `left edge on ${path}`).toBeGreaterThanOrEqual(8);
      expect(menuBox!.x + menuBox!.width, `right edge on ${path}`).toBeLessThanOrEqual(352);
      expect(menuBox!.y, `top edge on ${path}`).toBeGreaterThanOrEqual(8);
      expect(menuBox!.y + menuBox!.height, `bottom edge on ${path}`).toBeLessThanOrEqual(792);
      await page.keyboard.press('Escape');
      await expect(menu).toBeHidden();
    }

    for (const position of positions.slice(1)) {
      expect(Math.abs(position.x - positions[0].x), 'gear x position is the same').toBeLessThanOrEqual(1);
      expect(Math.abs(position.y - positions[0].y), `gear y position is the same: ${JSON.stringify(positions)}`).toBeLessThanOrEqual(1);
    }
  });

  test('opens fully on screen at 360x640 with 44px targets and closes by outside tap, Escape and Back', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 640 });
    await gotoSurface(page, '/app');
    const gear = page.locator('[aria-label="Settings and tools"]:visible');
    await expect(gear).toHaveCount(1);
    const gearBox = await gear.boundingBox();
    expect(gearBox!.width).toBeGreaterThanOrEqual(44);
    expect(gearBox!.height).toBeGreaterThanOrEqual(44);
    await gear.click();

    const menu = page.getByRole('menu');
    await expect(menu).toBeVisible();
    const menuBox = await menu.boundingBox();
    expect(menuBox).toBeTruthy();
    expect(menuBox!.x, 'menu left').toBeGreaterThanOrEqual(8);
    expect(menuBox!.x + menuBox!.width, 'menu right').toBeLessThanOrEqual(352);
    expect(menuBox!.y, 'menu top').toBeGreaterThanOrEqual(8);
    expect(menuBox!.y + menuBox!.height, 'menu bottom').toBeLessThanOrEqual(632);

    // Wait for the menu's open transform to settle before measuring targets.
    await expect.poll(async () => menu.locator('.gear-dropdown-item').evaluateAll((items) =>
      Math.min(...items.map((el) => el.getBoundingClientRect().height))
    )).toBeGreaterThanOrEqual(44);

    const shortItems = await menu.locator('.gear-dropdown-item').evaluateAll((items) =>
      items.map((el) => {
        const rect = el.getBoundingClientRect();
        return {
          label: el.textContent?.trim() ?? '',
          width: Math.round(rect.width * 10) / 10,
          height: Math.round(rect.height * 10) / 10,
        };
      }).filter((item) => item.width < 44 || item.height < 44)
    );
    expect(shortItems, 'settings menu targets under 44px').toEqual([]);

    // Tap outside closes the menu.
    await page.mouse.click(8, 300);
    await expect(menu).toBeHidden();

    // Escape closes the menu.
    await gear.click();
    await expect(menu).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();

    // Browser/Android Back closes the menu without leaving the screen.
    await gear.click();
    await expect(menu).toBeVisible();
    const before = page.url();
    await page.goBack();
    await expect(menu).toBeHidden();
    await expect(gear).toBeVisible();
    expect(new URL(page.url()).pathname).toBe(new URL(before).pathname);
  });
});

test.describe('preferences controls phone', () => {
  test('shows Close as a button and switches with clear subject states', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await gotoSurface(page, '/app/preferences');

    const done = page.getByRole('link', { name: 'Close', exact: true });
    await expect(done).toBeVisible();
    const doneBox = await done.boundingBox();
    expect(doneBox!.height).toBeGreaterThanOrEqual(44);
    const doneStyle = await done.evaluate((el) => {
      const style = window.getComputedStyle(el);
      return { border: style.borderTopWidth, radius: style.borderTopLeftRadius, background: style.backgroundColor };
    });
    expect(doneStyle.border).not.toBe('0px');
    expect(doneStyle.radius).not.toBe('0px');
    expect(doneStyle.background).not.toBe('rgba(0, 0, 0, 0)');

    await expect(page.getByText('Export defaults')).toBeVisible({ timeout: 10_000 });
    const firstSwitch = page.getByRole('switch').first();
    const before = await firstSwitch.getAttribute('aria-checked');
    await expect(firstSwitch.locator('.prefs-switch-state')).toHaveText(before === 'true' ? 'In exports' : 'Not in exports');
    const track = firstSwitch.locator('.prefs-switch');
    const trackBox = await track.boundingBox();
    expect(trackBox!.width).toBeGreaterThanOrEqual(44);
    expect(trackBox!.height).toBeGreaterThanOrEqual(24);

    await firstSwitch.click();
    await expect(firstSwitch).toHaveAttribute('aria-checked', before === 'true' ? 'false' : 'true');
    await expect(firstSwitch.locator('.prefs-switch-state')).toHaveText(before === 'true' ? 'Not in exports' : 'In exports');

    const day = page.getByRole('button', { name: 'Monday' });
    const dayBox = await day.boundingBox();
    expect(dayBox!.height).toBeGreaterThanOrEqual(44);
    expect(dayBox!.width).toBeGreaterThanOrEqual(44);
  });
});

test.describe('notifications', () => {
  test('shows a connection error when a test notification cannot be sent', async ({ page }) => {
    await page.route('**/api/send-test-notification', (route) => route.abort('failed'));
    await gotoSurface(page, '/app/preferences');

    await page.getByRole('button', { name: 'Send test' }).click();
    await expect(page.locator('.settings-status')).toContainText(
      /couldn.t send the test notification.*connection/i,
      { timeout: 5_000 }
    );
  });
});

test.describe('sheets', () => {
  test('opens and closes the capture sheet', async ({ page }) => {
    await gotoSurface(page, '/app');

    const trigger = page.locator('[data-testid="surface-capture-primary"]');
    await expect(trigger).toBeVisible();
    await trigger.click();

    const sheet = page.getByRole('dialog', { name: /capture your thoughts/i }).or(
      page.locator('.capture-sheet').first()
    );
    await expect(sheet).toBeVisible();

    // Escape is the contract every sheet must honour (useDialogA11y).
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
  });

  test('keeps an open sheet stacked above the navigation chrome', async ({ page }) => {
    await gotoSurface(page, '/app');
    await page.locator('[data-testid="surface-capture-primary"]').click();

    const sheet = page.locator('.capture-sheet').first();
    await expect(sheet).toBeVisible();

    const stacking = await page.evaluate(() => {
      const z = (el: Element | null) => (el ? Number(window.getComputedStyle(el).zIndex) || 0 : 0);
      const sheetEl = document.querySelector('.capture-sheet');
      const navEl =
        document.querySelector('nav[aria-label="Products"]')?.closest('[class*="nav"]') ??
        document.querySelector('nav[aria-label="Products"]');
      return { sheet: z(sheetEl), nav: z(navEl) };
    });

    expect(stacking.sheet, 'sheet must paint above the nav').toBeGreaterThanOrEqual(stacking.nav);
  });
});

test.describe('responsive shell', () => {
  test('never overflows horizontally across the breakpoint bands', async ({ page }) => {
    await gotoSurface(page, '/app');

    for (const width of [1440, 1100, 900, 768, 480, 360]) {
      await page.setViewportSize({ width, height: 900 });
      await settle(page);
      const { scrollWidth, innerWidth } = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }));
      expect(scrollWidth, `horizontal overflow at ${width}px`).toBeLessThanOrEqual(innerWidth + 1);
    }
  });

  test('bounds the desktop workspace to the viewport instead of growing the document', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await gotoSurface(page, '/app');

    const shell = await page.evaluate(() => {
      const deskShell = document.querySelector('.desk-shell');
      if (!deskShell) return null;
      const rect = deskShell.getBoundingClientRect();
      return { height: rect.height, innerHeight: window.innerHeight };
    });

    // The >=1440 rule exists so panes scroll internally. If this fails the
    // document is scrolling again and the inspector lifecycle regressed.
    if (shell) {
      expect(shell.height).toBeLessThanOrEqual(shell.innerHeight + 1);
    }
  });
});

test.describe('scrolling', () => {
  test('scrolls an inner panel without moving the document', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await gotoSurface(page, '/app');

    const scrolled = await page.evaluate(() => {
      const candidates = Array.from(document.querySelectorAll<HTMLElement>('*')).filter((el) => {
        const style = window.getComputedStyle(el);
        return (
          /auto|scroll/.test(style.overflowY) && el.scrollHeight > el.clientHeight + 40 && el.clientHeight > 120
        );
      });
      const target = candidates[0];
      if (!target) return null;
      const before = window.scrollY;
      target.scrollTop = target.scrollHeight;
      return { before, after: window.scrollY, moved: target.scrollTop > 0 };
    });

    // Empty fixture data gives some surfaces nothing tall enough to scroll; the
    // guarantee is only meaningful where an inner pane exists at all.
    test.skip(scrolled === null, 'no inner scroll container on this surface');
    expect(scrolled!.moved, 'inner panel should scroll').toBe(true);
    expect(scrolled!.after, 'inner scroll must not move the document').toBe(scrolled!.before);
  });
});

test.describe('quick search', () => {
  test('shows clock-only meeting times without an invalid date', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await gotoSurface(page, '/app');

    await page.getByRole('button', { name: /Jump to/ }).click();
    await page.getByRole('combobox', { name: 'Search Dokkit' }).fill('Bramble');
    const meeting = page.getByRole('option', { name: /Survey with the Bramble builder/ });
    await expect(meeting).toBeVisible({ timeout: 10_000 });
    await expect(meeting).toContainText('09:30');
    await expect(meeting).not.toContainText('Invalid Date');
  });
});

test.describe('chrome', () => {
  test('keeps the product navigation pinned while the page scrolls', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await gotoSurface(page, '/app');

    const nav = page.locator('nav[aria-label="Products"]');
    await expect(nav).toBeVisible();
    const before = await nav.boundingBox();

    await page.evaluate(() => window.scrollTo(0, 600));
    await settle(page);
    const after = await nav.boundingBox();

    expect(before && after).toBeTruthy();
    // A sticky/fixed nav keeps its viewport position; a static one scrolls away.
    expect(Math.abs((after?.y ?? 0) - (before?.y ?? 0))).toBeLessThanOrEqual(2);
  });
});
