import { test, expect, type Page } from '@playwright/test';
import { preparePage } from './support/session';
import { stubBackend, gotoSurface, settle, settleChrome } from './support/app';
import { JOB_HOLLOWAY } from './fixtures/data';

/**
 * PR 4 — the Jobs layer.
 *
 * A Job must read as the same kind of object as a task, meeting or trip: one
 * identity, one quiet context, one state cue, and the next piece of work. The
 * list and the detail are captured at a phone and a wide width.
 */

async function openJobs(page: Page, width: number, height: number) {
  await page.setViewportSize({ width, height });
  await stubBackend(page);
  await preparePage(page, 'light');
  await gotoSurface(page, '/app/jobs');
  await expect(page.locator('body')).toContainText('Every job');
  await expect(page.locator('body')).toContainText('Holloway extension');
  await settleChrome(page, true);
}

async function expectNoOverflow(page: Page) {
  const sizes = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(sizes.scrollWidth).toBeLessThanOrEqual(sizes.innerWidth + 1);
}

test('phone: Jobs lists rows with state, place and next work, then opens the detail', async ({ page }) => {
  await openJobs(page, 390, 844);

  // The instrument still answers the lens question.
  const instrument = page.getByTestId('jobs-instrument');
  await expect(instrument).toBeVisible();
  await expect(page.getByTestId('jobs-pulse')).toContainText('3');
  await expect(page.getByTestId('jobs-create-primary')).toBeVisible();

  // The register is one shared object list, not a card grid.
  await expect(page.locator('.jobs-card')).toHaveCount(0);
  const rows = page.locator('a.ins-object-row[data-experience-object="job"]');
  await expect(rows).toHaveCount(3);

  const first = rows.first();
  await expect(first).toHaveAttribute('href', new RegExp('/jobs/' + JOB_HOLLOWAY + '$'));
  await expect(first.locator('.ins-object-row__identity')).toHaveText('Holloway extension');
  await expect(first).toContainText('Holloway · 14 Elm Lane, Keynsham');
  await expect(first).toContainText('Next · Call plumber about the leak at 14 Elm');
  await expect(first.locator('.ins-object-row__glance')).toHaveText('3 today');
  await expect(first).toHaveAttribute('data-object-state', 'active');

  // Every row keeps the same identity scale and touch height.
  const fonts = await rows.evaluateAll((nodes) =>
    nodes.map((node) => getComputedStyle(node.querySelector('.ins-object-row__identity')!).fontSize)
  );
  expect(new Set(fonts).size).toBe(1);

  await expectNoOverflow(page);
  await expect(page).toHaveScreenshot('jobs-phone-list.png');

  await first.click();
  await expect(page).toHaveURL(new RegExp('/app/jobs/' + JOB_HOLLOWAY + '$'));
  await expect(page.locator('body')).toContainText('Holloway extension');

  // Detail grammar: the shared identity panel, the numbers, the way in.
  const head = page.locator('.job-detail-surface .job-head');
  await expect(head).toBeVisible();
  await expect(head).toContainText('ACTIVE WORKSPACE');
  await expect(head).toContainText('Holloway');
  await expect(head).toContainText('14 Elm Lane, Keynsham');
  await expect(page.locator('.job-head__metrics')).toContainText('REMAINING');

  // The title is also the job picker and reads at title scale.
  const trigger = page.locator('.job-switcher-trigger');
  await expect(trigger).toContainText('Holloway extension');
  const triggerSize = await trigger.evaluate((node) => parseFloat(getComputedStyle(node).fontSize));
  const bodySize = await page.evaluate(() => parseFloat(getComputedStyle(document.body).fontSize));
  expect(triggerSize).toBeGreaterThan(bodySize);

  // The next action and the task plan stay attached to the workspace.
  await expect(page.getByText('NEXT IN THIS JOB')).toBeVisible();
  await expect(page.getByRole('tab', { name: /^Tasks/ })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('tab', { name: 'Evidence' })).toBeVisible();
  await expect(page.getByText('Call plumber about the leak at 14 Elm').first()).toBeVisible();

  await expectNoOverflow(page);
  await expect(page).toHaveScreenshot('jobs-phone-detail.png');
});

test('wide: Jobs keeps the register and opens the detail at the same grammar', async ({ page }) => {
  await openJobs(page, 1440, 900);

  // The desktop keeps its register in the navigator and one row list in the middle.
  await expect(page.getByRole('navigation', { name: 'Job register' })).toBeVisible();
  await expect(page.locator('.jobs-card')).toHaveCount(0);
  const rows = page.locator('a.ins-object-row[data-experience-object="job"]');
  await expect(rows).toHaveCount(3);
  await expect(rows.first().locator('.ins-object-row__identity')).toHaveText('Holloway extension');

  await expectNoOverflow(page);
  await expect(page).toHaveScreenshot('jobs-wide-list.png');

  await rows.first().click();
  await expect(page).toHaveURL(new RegExp('/app/jobs/' + JOB_HOLLOWAY + '$'));
  await expect(page.getByRole('heading', { level: 1, name: 'Holloway extension' })).toBeVisible();
  await expect(page.locator('.job-head__metrics')).toBeVisible();
  await expect(page.locator('.job-head__metrics > div')).toHaveCount(4);
  await expect(page.getByRole('tab', { name: 'Connections' })).toBeVisible();
  await expect(page.locator('.desk-job-inspector')).toContainText('Holloway extension');

  await expectNoOverflow(page);
  await expect(page).toHaveScreenshot('jobs-wide-detail.png');
});

test('phone: job task completion has a 44px tap area', async ({ page }) => {
  await openJobs(page, 390, 844);
  await page.locator('a.ins-object-row[data-experience-object="job"]').first().click();
  await expect(page).toHaveURL(new RegExp('/app/jobs/' + JOB_HOLLOWAY + '$'));
  await expect(page.locator('.check-btn').first()).toBeVisible();
  const area = await page.evaluate(() => {
    const node = document.querySelector('.check-btn');
    if (!node) return null;
    const style = getComputedStyle(node, '::after');
    return {
      content: style.content,
      width: Math.max(Number.parseFloat(style.width) || 0, Number.parseFloat(style.minWidth) || 0),
      height: Math.max(Number.parseFloat(style.height) || 0, Number.parseFloat(style.minHeight) || 0),
      pointerEvents: style.pointerEvents,
    };
  });
  expect(area).not.toBeNull();
  expect(area!.content).not.toBe('none');
  expect(area!.width).toBeGreaterThanOrEqual(44);
  expect(area!.height).toBeGreaterThanOrEqual(44);
  expect(area!.pointerEvents).not.toBe('none');
});

test('phone: job header metric labels are at least 11px', async ({ page }) => {
  await openJobs(page, 390, 844);
  await page.locator('a.ins-object-row[data-experience-object="job"]').first().click();
  await expect(page).toHaveURL(new RegExp('/app/jobs/' + JOB_HOLLOWAY + '$'));
  const label = page.locator('.job-detail-surface .job-head__metrics span').first();
  await expect(label).toBeVisible();
  const size = await label.evaluate((node) => Number.parseFloat(getComputedStyle(node).fontSize));
  expect(size).toBeGreaterThanOrEqual(11);
});

test('phone: job Travel pill separates its count and opens a positioned popover', async ({ page }) => {
  await openJobs(page, 390, 844);
  await page.locator('a.ins-object-row[data-experience-object="job"]').first().click();
  await expect(page).toHaveURL(new RegExp('/app/jobs/' + JOB_HOLLOWAY + '$'));
  const wrap = page.locator('.pill-reveal').filter({ hasText: 'Travel' }).first();
  const trigger = wrap.getByRole('button', { name: /Travel/ });
  const count = wrap.locator('.pill-reveal-count');
  await expect(trigger).toBeVisible();
  await expect(count).toBeVisible();
  const margin = await count.evaluate((node) => parseFloat(getComputedStyle(node).marginLeft));
  expect(margin).toBeGreaterThanOrEqual(4);
  await trigger.click();
  const panel = wrap.getByRole('dialog');
  await expect(panel).toBeVisible();
  const positioning = await panel.evaluate((node) => {
    const style = getComputedStyle(node);
    return { position: style.position, zIndex: Number(style.zIndex) || 0 };
  });
  expect(positioning.position).toBe('absolute');
  expect(positioning.zIndex).toBeGreaterThan(0);
});
