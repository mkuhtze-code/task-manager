import { test, expect } from '@playwright/test';
import { preparePage } from './support/session';
import { installGate2Backend } from './support/gate2Backend';
import { gotoSurface, settle } from './support/app';

/**
 * Gate 2: the seven-step vertical slice, at page level.
 *
 * Each step is the blueprint journey rather than an engine unit:
 *   1. open Today and understand the day;
 *   2. capture a multi-item dump;
 *   3. review and edit one item;
 *   4. follow a job relationship;
 *   5. return to the exact previous state;
 *   6. force a controlled save failure;
 *   7. recover with no loss and no duplicate.
 *
 * This runs against the production build, mocked auth and mocked Supabase,
 * so a failure here is a product-path gap, not a service outage.
 */

// Titles deliberately do not resemble the visual fixtures: a near-match turns a
// create proposal into an update of the seeded row, which tests a different path.
const DUMP =
  'Phone the plumber about the Kilmore leak. Pick up the tiles from Tileyard at 2pm.';
const EDITED_TITLE = 'Phone the plumber about the Kilmore leak';
const RETRY_TITLE = 'Ring the Kilmore surveyor about the boundary line';

test('Gate 2 seven-step slice', async ({ page }) => {
  // Today's save path uses an alert for a non-transient write error. Accept it
  // so the controlled failure can reach the review card's retry state.
  page.on('dialog', (dialog) => void dialog.accept());

  const backend = await installGate2Backend(page);
  await preparePage(page, 'light');

  await test.step('1. open Today and understand the day', async () => {
    await gotoSurface(page, '/app');
    // At 1440 Today renders the context banner and the capacity readout; the
    // floating capture control is only the phone entry point.
    await expect(page.getByRole('banner', { name: 'Today context' })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole('button', { name: 'Open the day dial' })).toBeVisible();
    await expect(page.locator('[data-testid="today-capacity-gauge"]:visible')).toContainText(/left|short|Clear|Day off/i);
    // The seeded task is on the board as a task row. The timer chrome can
    // repeat its title, so target the row itself.
    await expect(
      page.getByRole('button', { name: /Open task actions: Site visit — Bramble Close bathroom/ }),
    ).toBeVisible();
  });

  await test.step('2. capture a multi-item dump', async () => {
    await page.getByRole('button', { name: 'Capture', exact: true }).click();
    const dump = page.getByPlaceholder('Calls, jobs, places, timings, loose ends…');
    await expect(dump).toBeVisible();
    await dump.fill(DUMP);
    const review = page.getByRole('button', { name: 'Review' });
    await expect(review).toBeEnabled({ timeout: 20_000 });
    await review.click();
    await expect(page.getByRole('heading', { name: /proposed actions?/i })).toBeVisible({
      timeout: 20_000,
    });
    const rows = page.getByRole('textbox', { name: /^Edit action:/ });
    await expect(rows.first()).toBeVisible();
    expect(await rows.count()).toBeGreaterThanOrEqual(2);
  });

  await test.step('3. review and edit one item', async () => {
    const first = page.getByRole('textbox', { name: /^Edit action:/ }).first();
    await first.fill(EDITED_TITLE);
    // Link the item to a real job while it is still a proposal.
    const job = page.getByRole('combobox', { name: new RegExp(`^Job for ${EDITED_TITLE}`) });
    await job.selectOption({ label: 'Holloway extension' });
    // A batch with an update-shaped row says "Apply selected"; a pure create
    // batch says "Add selected to Today". Both are the same commit action.
    await page.getByRole('button', { name: /(?:Add selected to Today|Apply selected) \(\d+\)/ }).click();
    await expect(page.locator('.capture-commit-confirmation')).toContainText(/items? added\./, {
      timeout: 20_000,
    });
    await page.getByRole('button', { name: 'Back to Today' }).click();
    await expect(
      page.getByRole('button', { name: new RegExp(`Open task actions?.*${EDITED_TITLE}`) }),
    ).toBeVisible({ timeout: 20_000 });
  });

  await test.step('4. follow a job relationship', async () => {
    await page.getByRole('button', { name: new RegExp(`^Open task actions: ${EDITED_TITLE}\\.`) }).click();
    const actions = page.getByRole('dialog', { name: new RegExp(`Actions for ${EDITED_TITLE}`) });
    await expect(actions).toBeVisible();
    await actions.getByRole('button', { name: 'Edit task details' }).click();
    // Desktop shows the task detail as a workspace pane, not a modal dialog.
    const detail = page.getByLabel('Task detail');
    await expect(detail).toBeVisible();
    await detail.getByRole('link', { name: 'Holloway extension' }).first().click();
    await expect(page).toHaveURL(/\/app\/jobs\/a1000000-0000-4000-8000-000000000003/);
    await expect(page.getByText(EDITED_TITLE)).toBeVisible({ timeout: 20_000 });
  });

  await test.step('5. return to the exact previous state', async () => {
    await page.goBack();
    // The task detail was open when we followed the job. Returning must restore
    // that same detail, not just the Today page.
    const detail = page.getByLabel('Task detail');
    await expect(detail).toBeVisible({ timeout: 20_000 });
    await expect(detail.getByRole('link', { name: 'Holloway extension' }).first()).toBeVisible();
    await detail.getByRole('button', { name: 'Close' }).click();
  });

  await test.step('6. force a controlled save failure', async () => {
    await page.getByRole('button', { name: 'Capture', exact: true }).click();
    const dump = page.getByPlaceholder('Calls, jobs, places, timings, loose ends…');
    await dump.fill(RETRY_TITLE);
    const review = page.getByRole('button', { name: 'Review' });
    await expect(review).toBeEnabled({ timeout: 20_000 });
    await review.click();
    await expect(page.getByRole('textbox', { name: new RegExp(`^Edit action: ${RETRY_TITLE}`) })).toBeVisible();

    backend.failNextInsert('tasks');
    await page.getByRole('button', { name: /(?:Add selected to Today|Apply selected) \(\d+\)/ }).click();
    // Local-first: the capture is saved and shown at once; the failed server
    // write stays in the queue with a retry control and no lost capture.
    await expect(page.locator('.capture-commit-confirmation')).toContainText('1 item added.', {
      timeout: 20_000,
    });
    await page.getByRole('button', { name: 'Back to Today' }).click();
    await expect(
      page.getByRole('button', { name: new RegExp(`Open task actions: ${RETRY_TITLE}\\.`) }),
    ).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('.offline-status-bar')).toContainText(/Couldn.t sync 1 change/, {
      timeout: 20_000,
    });
    await expect(page.getByRole('button', { name: 'Retry sync' })).toBeVisible();
  });

  await test.step('7. recover with no loss and no duplicate', async () => {
    await page.getByRole('button', { name: 'Retry sync' }).click();
    await expect(page.locator('.offline-status-bar')).toBeHidden({ timeout: 20_000 });

    await page.reload();
    // The task title can also appear in the previous task's "Next: …" line,
    // so count the task card headings themselves, not every text match.
    await expect(
      page.locator('.today-period-board__task-copy > strong').filter({ hasText: RETRY_TITLE }),
    ).toHaveCount(1, { timeout: 20_000 });
    const saved = backend.rows('tasks').filter((row) => row.text === RETRY_TITLE);
    expect(saved).toHaveLength(1);
    expect(backend.inserts('tasks').filter((row) => row.text === RETRY_TITLE)).toHaveLength(1);
  });
});
