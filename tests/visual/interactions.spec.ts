import { test, expect } from '@playwright/test';
import { preparePage } from './support/session';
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
