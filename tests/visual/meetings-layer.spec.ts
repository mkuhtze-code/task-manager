import { test, expect, type Page } from '@playwright/test';
import { preparePage } from './support/session';
import { stubBackend, gotoSurface, settle, settleChrome } from './support/app';
import { REST_FIXTURES } from './fixtures/data';

/**
 * PR 5 — the Meetings layer.
 *
 * A Meeting must read as the same object as a task, Job or trip: one identity,
 * one quiet context, one state cue, and a record that is ruled rather than
 * boxed. The fixture times are ISO here so the day buckets are real.
 */

const MEETING = 'm1000000-0000-4000-8000-000000000001';
const CREATED = '2026-02-24T09:00:00.000Z';

const base = (REST_FIXTURES as unknown as Record<string, Array<Record<string, unknown>>>)
  .meetings;
const withIsoTimes = base.map((row, index) => ({
  ...row,
  start_time:
    index === 0
      ? '2026-03-02T09:30:00.000Z'
      : index === 1
        ? '2026-03-02T14:00:00.000Z'
        : '2026-03-06T11:00:00.000Z',
  source: 'planned',
  updated_at: CREATED,
}));

async function openMeetings(page: Page, width: number, height: number) {
  await page.setViewportSize({ width, height });
  await stubBackend(page, { meetings: withIsoTimes });
  await preparePage(page, 'light');
  await gotoSurface(page, '/app/meetings');
  await expect(page.locator('body')).toContainText('Survey with the Bramble builder');
  await settleChrome(page, true);
}

async function expectNoOverflow(page: Page) {
  const sizes = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(sizes.scrollWidth).toBeLessThanOrEqual(sizes.innerWidth + 1);
}

test('phone: Meetings lists ordered rows, then opens one ruled record', async ({ page }) => {
  await openMeetings(page, 390, 844);

  const sections = page.locator('.meeting-section');
  await expect(sections).toHaveCount(2);
  await expect(sections.nth(0).getByRole('heading', { level: 2 })).toHaveText('Today');
  await expect(sections.nth(1).getByRole('heading', { level: 2 })).toHaveText('Ahead');

  const rows = page.locator('a.ins-object-row[data-experience-object="meeting"]');
  await expect(rows).toHaveCount(3);

  const first = rows.first();
  await expect(first).toHaveAttribute('href', new RegExp('/meetings/' + MEETING + '$'));
  await expect(first).toHaveAttribute('data-object-state', 'soon');
  await expect(first.locator('.meeting-row__marker')).toHaveCount(1);
  await expect(first.locator('.ins-object-row__identity')).toHaveText(
    'Survey with the Bramble builder'
  );
  await expect(first.locator('.ins-object-row__glance')).toContainText(/30m/i);
  await expect(first).toContainText('Bramble Close bathroom · Bramble Close, Bath');

  // The row is ruled, not a card around each item.
  const rowShape = await first.evaluate((node) => {
    const style = getComputedStyle(node);
    return { radius: style.borderRadius, bottom: style.borderBottomWidth, shadow: style.boxShadow };
  });
  expect(rowShape.radius).toBe('0px');
  expect(rowShape.bottom).toBe('1px');
  expect(rowShape.shadow).toBe('none');

  const fonts = await rows.evaluateAll((nodes) =>
    nodes.map((node) => getComputedStyle(node.querySelector('.ins-object-row__identity')!).fontSize)
  );
  expect(new Set(fonts).size).toBe(1);

  await expectNoOverflow(page);
  await expect(page).toHaveScreenshot('meetings-phone-list.png');

  await first.click();
  await expect(page).toHaveURL(new RegExp('/app/meetings/' + MEETING + '$'));

  // The page title is the meeting identity, in the shared detail header.
  const title = page.getByRole('heading', { level: 1 });
  await expect(title).toHaveText('Survey with the Bramble builder');

  const panel = page.locator('.meeting-record-hero.ins-detail-identity-panel');
  await expect(panel).toBeVisible();
  await expect(panel).toContainText('Conversation record');
  await expect(panel).toContainText('Bramble Close, Bath');
  await expect(panel.locator('a', { hasText: 'Bramble Close bathroom' })).toBeVisible();
  await expect(panel.locator('.meeting-record-hero__metrics > div')).toHaveCount(4);
  await expect(panel.getByRole('button', { name: 'Edit commitment' })).toBeVisible();

  // The old duplicate record card is gone; sections follow as ruled blocks.
  await expect(page.locator('.meeting-follow-through')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: /In the room/ })).toBeVisible();

  const sectionShape = await page
    .locator('.meeting-record-card')
    .first()
    .evaluate((node) => {
      const style = getComputedStyle(node);
      return { radius: style.borderRadius, top: style.borderTopWidth, shadow: style.boxShadow };
    });
  expect(sectionShape.radius).toBe('0px');
  expect(sectionShape.top).toBe('1px');
  expect(sectionShape.shadow).toBe('none');

  await expectNoOverflow(page);
  await expect(page).toHaveScreenshot('meetings-phone-detail.png');
});

test('phone: a failed note save shows the error next to the Notes field', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await stubBackend(page, { meetings: withIsoTimes });
  await page.route('**/api/meetings/*', async (route) => {
    if (route.request().method() !== 'PATCH') return route.fallback();
    await route.fulfill({
      status: 500,
      contentType: 'application/json',
      body: JSON.stringify({ error: 'The note could not be saved.' }),
    });
  });
  await preparePage(page, 'light');
  await gotoSurface(page, `/app/meetings/${MEETING}`);
  await expect(page.getByRole('heading', { level: 1 })).toContainText(
    'Survey with the Bramble builder',
    { timeout: 20_000 }
  );

  const notesButton = page.getByRole('button', { name: 'Edit notes' });
  await notesButton.scrollIntoViewIfNeeded();
  await notesButton.click();
  const card = page.locator('#meeting-freeform-notes');
  const textarea = card.getByPlaceholder('Free-form notes for this meeting');
  await textarea.fill('Agreed to recheck the leak on Thursday.');
  await textarea.press('Tab');

  const alert = card.getByRole('alert');
  await expect(alert).toContainText('The note could not be saved.');
  await expect(textarea).toHaveValue('Agreed to recheck the leak on Thursday.');
  await expect(alert).toBeInViewport();
  const alertBox = await alert.boundingBox();
  const textareaBox = await textarea.boundingBox();
  expect(alertBox).not.toBeNull();
  expect(textareaBox).not.toBeNull();
  const gap = alertBox!.y - (textareaBox!.y + textareaBox!.height);
  expect(gap).toBeGreaterThanOrEqual(0);
  expect(gap).toBeLessThan(120);
});

test('phone: saved meeting notes show inline with an edit action and stay open while editing', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await stubBackend(page, { meetings: withIsoTimes });
  await preparePage(page, 'light');
  await gotoSurface(page, `/app/meetings/${MEETING}`);
  await expect(page.getByRole('heading', { level: 1 })).toContainText(
    'Survey with the Bramble builder',
    { timeout: 20_000 }
  );

  const card = page.locator('#meeting-freeform-notes');
  await card.scrollIntoViewIfNeeded();
  await expect(card).toContainText('Agreed to move the soil pipe run under the floor.');
  const edit = card.getByRole('button', { name: 'Edit notes' });
  await expect(edit).toBeVisible();
  await edit.click();
  const textarea = card.getByPlaceholder('Free-form notes for this meeting');
  await expect(textarea).toBeVisible();
  await expect(textarea).toHaveValue('Agreed to move the soil pipe run under the floor.');
  await textarea.fill('Agreed to move the soil pipe run under the floor. Check the leak at 9.');
  await textarea.press('Tab');
  await expect(textarea).toBeVisible();
});

test('wide: Meetings keeps the register and opens the same record grammar', async ({ page }) => {
  await openMeetings(page, 1440, 900);

  await expect(page.getByRole('navigation', { name: 'Meeting records' })).toBeVisible();
  const rows = page.locator('a.ins-object-row[data-experience-object="meeting"]');
  await expect(rows).toHaveCount(3);
  await expect(rows.first().locator('.ins-object-row__identity')).toHaveText(
    'Survey with the Bramble builder'
  );

  await expectNoOverflow(page);
  await expect(page).toHaveScreenshot('meetings-wide-list.png');

  await rows.first().click();
  await expect(page).toHaveURL(new RegExp('/app/meetings/' + MEETING + '$'));
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'Survey with the Bramble builder'
  );
  await expect(page.locator('.meeting-record-hero__metrics > div')).toHaveCount(4);
  await expect(page.getByRole('tab', { name: 'Outcomes' })).toBeVisible();
  await expect(page.locator('.desk-meeting-inspector')).toContainText('Meeting record');

  await expectNoOverflow(page);
  await expect(page).toHaveScreenshot('meetings-wide-detail.png');
});

test('phone: meeting kickers and next step label are at least 11px', async ({ page }) => {
  await openMeetings(page, 390, 844);
  await page.locator('a.ins-object-row[data-experience-object="meeting"]').first().click();
  await expect(page).toHaveURL(new RegExp('/app/meetings/' + MEETING + '$'));
  await expect(page.locator('.meeting-next-step__label').first()).toBeVisible();
  await expect(page.locator('.meeting-record-card__kicker').first()).toBeVisible();
  const sizes = await page.evaluate(() =>
    ['.meeting-next-step__label', '.meeting-record-card__kicker'].map((selector) =>
      Number.parseFloat(getComputedStyle(document.querySelector(selector)!).fontSize)
    )
  );
  for (const size of sizes) expect(size).toBeGreaterThanOrEqual(11);
});
