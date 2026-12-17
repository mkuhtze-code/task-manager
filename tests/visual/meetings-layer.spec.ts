import { test, expect, type Page } from '@playwright/test';
import { preparePage } from './support/session';
import { stubBackend, gotoSurface, settle, settleChrome } from './support/app';
import {
  REST_FIXTURES,
  JOB_ASHWORTH,
  JOB_BRAMBLE,
  JOB_HOLLOWAY,
  JOB_TURNER,
} from './fixtures/data';

/**
 * Meetings layer — list rows, one commitment frame for all seven kinds,
 * clock states, phone sheets and the desktop inspector.
 */

const LIST_MEETING = 'm1000000-0000-4000-8000-000000000001';
const DETAIL_ID = 'm2000000-0000-4000-8000-000000000001';
const USER_ID = '00000000-0000-4000-8000-000000000001';
const CREATED = '2026-02-24T09:00:00.000Z';
const UPDATED = '2026-03-02T09:05:00.000Z';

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

type KindFixture = {
  kind: 'appointment' | 'meeting' | 'call' | 'inspection' | 'event' | 'booking' | 'other';
  title: string;
  start_time: string;
  duration_mins: number;
  status?: string;
  location_text: string | null;
  lat: number | null;
  lng: number | null;
  job_id: string | null;
  details: Record<string, string>;
  notes?: string;
  participants?: string[];
  observations?: string[];
  decisions?: string[];
  actions?: Array<{ text: string; task_id?: string | null }>;
  captureLabel: string;
};

const KIND_FIXTURES: KindFixture[] = [
  {
    kind: 'appointment',
    title: 'Dentist check-up',
    start_time: '2026-03-02T09:30:00.000Z',
    duration_mins: 30,
    location_text: '12 Milsom Street, Bath',
    lat: 51.3818,
    lng: -2.361,
    job_id: JOB_BRAMBLE,
    details: {
      brief: 'Ask about the crown and the sensitivity on the left side.',
      arrivalWindow: '09:20–09:30',
      travelNote: 'Leave by 08:55; metered parking on Milsom Street.',
      accessNote: 'Ring the bell for the first-floor surgery.',
    },
    observations: ['Reception confirmed the appointment time.'],
    captureLabel: 'Add photo or note',
  },
  {
    kind: 'meeting',
    title: 'Survey with the Bramble builder',
    start_time: '2026-03-02T09:30:00.000Z',
    duration_mins: 45,
    location_text: 'Bramble Close, Bath',
    lat: 51.3811,
    lng: -2.359,
    job_id: JOB_BRAMBLE,
    details: {
      brief: 'Walk the bathroom and confirm the soil pipe run before first fix.',
    },
    notes: 'Agreed to move the soil pipe run under the floor.',
    participants: ['Jamie', 'Sam'],
    observations: ['The soil pipe run needs moving under the floor before first fix.'],
    decisions: ['Move the soil pipe run under the floor.', 'Keep the oak floor and re-oil after first fix.'],
    actions: [
      { text: 'Send the revised quote to Jamie.' },
      { text: 'Order the oak skirting.', task_id: 'task-placed-1' },
    ],
    captureLabel: 'Add notes',
  },
  {
    kind: 'call',
    title: 'Supplier call — oak worktops',
    start_time: '2026-03-02T09:30:00.000Z',
    duration_mins: 30,
    location_text: null,
    lat: null,
    lng: null,
    job_id: JOB_ASHWORTH,
    details: {
      brief: 'Confirm the oak worktop lead time and the delivery slot.',
      phone: '+44 7700 900123',
      joinUrl: 'https://meet.example.com/oak-worktops',
    },
    participants: ['Jamie'],
    observations: ['Jamie confirmed the oak worktop arrives Friday morning.'],
    decisions: ['Use the satin finish on the worktops.'],
    actions: [{ text: 'Send the revised quote to Jamie.' }],
    captureLabel: 'Log what was said',
  },
  {
    kind: 'inspection',
    title: 'Site inspection — Holloway extension',
    start_time: '2026-03-02T09:30:00.000Z',
    duration_mins: 60,
    location_text: '14 Elm Lane, Keynsham',
    lat: 51.4135,
    lng: -2.4973,
    job_id: JOB_HOLLOWAY,
    details: {
      brief: 'Check the steel beam seating and the first-fix openings.',
      arrivalWindow: '09:15–09:30',
      travelNote: 'Park on the drive; the van fits by the skip.',
      accessNote: 'Side gate code 4412. Hard hat in the porch.',
    },
    observations: ['Steel beam seating looks correct; one opening needs checking.'],
    actions: [{ text: 'Ask the builder to widen the loft hatch opening.' }],
    captureLabel: 'Log finding',
  },
  {
    kind: 'event',
    title: 'Bath builders breakfast',
    start_time: '2026-03-02T09:30:00.000Z',
    duration_mins: 90,
    location_text: 'The Guildhall, Bath',
    lat: 51.3816,
    lng: -2.359,
    job_id: null,
    details: {
      brief: 'Short talk on retrofit insulation; meet Sam at the door.',
    },
    participants: ['Sam', 'Alex'],
    observations: ['Sam will introduce you to the retrofit installer.'],
    captureLabel: 'Add note or photo',
  },
  {
    kind: 'booking',
    title: 'Van service — Ford Transit',
    start_time: '2026-03-02T10:00:00.000Z',
    duration_mins: 120,
    location_text: 'Bath Van Centre, Lower Bristol Road',
    lat: 51.379,
    lng: -2.386,
    job_id: null,
    details: {
      reference: 'BVC-48217',
      provider: 'Bath Van Centre',
      cost: '£240',
      bookingUrl: 'https://book.example.com/bvc-48217',
      brief: 'Drop the van at 10:00; keys through the night hatch.',
    },
    captureLabel: 'Add a note',
  },
  {
    kind: 'other',
    title: 'Collect the reordered loft hatch',
    start_time: '2026-03-02T09:30:00.000Z',
    duration_mins: 30,
    location_text: 'Tileyard, Bristol',
    lat: 51.4545,
    lng: -2.5879,
    job_id: JOB_TURNER,
    details: {
      brief: 'Bring the van and the delivery note.',
    },
    observations: ['Delivery note is in the glovebox.'],
    actions: [{ text: 'Check the loft hatch size before leaving.' }],
    captureLabel: 'Add a note',
  },
];

function rowsFor(fixture: KindFixture, meetingOverrides: Record<string, unknown> = {}) {
  const meeting = {
    id: DETAIL_ID,
    user_id: USER_ID,
    text: fixture.title,
    duration_mins: fixture.duration_mins,
    start_time: fixture.start_time,
    source: 'manual',
    created_at: CREATED,
    job_id: fixture.job_id,
    location_text: fixture.location_text,
    lat: fixture.lat,
    lng: fixture.lng,
    notes: fixture.notes ?? 'Free-form note: confirm the finish before ordering.',
    summary: null,
    kind: fixture.kind,
    status: fixture.status ?? 'scheduled',
    details: fixture.details,
    updated_at: CREATED,
    ...meetingOverrides,
  };
  return {
    meeting,
    tables: {
      meetings: [meeting],
      meeting_participants: (fixture.participants ?? []).map((name, index) => ({
        id: `pp1000000-0000-4000-8000-00000000000${index + 1}`,
        user_id: USER_ID,
        meeting_id: DETAIL_ID,
        name,
        created_at: CREATED,
      })),
      meeting_observations: (fixture.observations ?? []).map((text, index) => ({
        id: `oo1000000-0000-4000-8000-00000000000${index + 1}`,
        user_id: USER_ID,
        meeting_id: DETAIL_ID,
        text,
        captured_at: '2026-03-02T09:01:00.000Z',
        created_at: '2026-03-02T09:01:00.000Z',
      })),
      meeting_decisions: (fixture.decisions ?? []).map((text, index) => ({
        id: `dd1000000-0000-4000-8000-00000000000${index + 1}`,
        user_id: USER_ID,
        meeting_id: DETAIL_ID,
        text,
        created_at: '2026-03-02T09:02:00.000Z',
      })),
      meeting_actions: (fixture.actions ?? []).map((item, index) => ({
        id: `aa1000000-0000-4000-8000-00000000000${index + 1}`,
        user_id: USER_ID,
        meeting_id: DETAIL_ID,
        text: item.text,
        task_id: item.task_id ?? null,
        created_at: '2026-03-02T09:03:00.000Z',
      })),
      meeting_media: [],
      job_folders: [],
      job_media: [],
    },
  };
}

function kindFixture(kind: KindFixture['kind']): KindFixture {
  const found = KIND_FIXTURES.find((fixture) => fixture.kind === kind);
  if (!found) throw new Error(`Missing fixture for ${kind}`);
  return found;
}

async function openDetail(
  page: Page,
  rows: ReturnType<typeof rowsFor>['tables'],
  options: {
    width?: number;
    height?: number;
    theme?: 'light' | 'dark';
    title?: string;
    beforeGoto?: (page: Page) => Promise<void>;
  } = {},
) {
  const { width = 360, height = 800, theme = 'light', title, beforeGoto } = options;
  await page.setViewportSize({ width, height });
  await stubBackend(page, rows);
  await preparePage(page, theme);
  if (beforeGoto) await beforeGoto(page);
  await gotoSurface(page, `/app/meetings/${DETAIL_ID}`);
  await expect(page.locator('.commitment-brief')).toBeVisible({ timeout: 20_000 });
  if (title) {
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(title);
  }
  await settleChrome(page, true);
  await settle(page);
}

async function expectNoOverflow(page: Page) {
  const sizes = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(sizes.scrollWidth).toBeLessThanOrEqual(sizes.innerWidth + 1);
}

async function expectTargets(page: Page, selector: string) {
  const short = await page.evaluate((rootsSelector) => {
    const roots = Array.from(document.querySelectorAll(rootsSelector));
    const seen = new Set<Element>();
    const out: Array<{ tag: string; label: string; w: number; h: number; cls: string }> = [];
    for (const root of roots) {
      const nodes = root.querySelectorAll(
        'button, a[href], input:not([type="file"]):not([type="hidden"]), select, textarea, [role="tab"]',
      );
      for (const el of Array.from(nodes)) {
        if (seen.has(el)) continue;
        seen.add(el);
        if (el.closest('[aria-hidden="true"]') || el.hasAttribute('hidden')) continue;
        const style = getComputedStyle(el);
        if (style.display === 'none' || style.visibility === 'hidden') continue;
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) continue;
        if (rect.width < 43.5 || rect.height < 43.5) {
          out.push({
            tag: el.tagName,
            label: (el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 48),
            w: Math.round(rect.width * 10) / 10,
            h: Math.round(rect.height * 10) / 10,
            cls: String((el as HTMLElement).className || ''),
          });
        }
      }
    }
    return out;
  }, selector);
  expect(short, `targets under 44px inside ${selector}`).toEqual([]);
}

const MAIN_AND_CHROME =
  '.commitment-main, .commitment-topbar, .commitment-more, .desk-meeting-inspector, .desk-meeting-navigator';
const DIALOG_AND_SHEETS = '[role="dialog"], .sheet-backdrop, .ins-depth-sheet, .commitment-edit-sheet';

async function expectSheetFits(page: Page) {
  const dialog = page.getByRole('dialog').last();
  await expect(dialog).toBeVisible();
  const box = await dialog.boundingBox();
  const viewport = page.viewportSize();
  expect(box).not.toBeNull();
  expect(viewport).not.toBeNull();
  expect(box!.x).toBeGreaterThanOrEqual(-1);
  expect(box!.y).toBeGreaterThanOrEqual(-1);
  expect(box!.x + box!.width).toBeLessThanOrEqual(viewport!.width + 1);
  expect(box!.y + box!.height).toBeLessThanOrEqual(viewport!.height + 1);
  await expectNoOverflow(page);
  await expectTargets(page, DIALOG_AND_SHEETS);
}

async function topCheck(page: Page, title: string) {
  await page.setViewportSize({ width: 360, height: 640 });
  await settle(page);
  await expectNoOverflow(page);
  await expectTargets(page, MAIN_AND_CHROME);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(title);
  const geometry = await page.evaluate(() => {
    const brief = document.querySelector('#meeting-brief')?.getBoundingClientRect();
    const next = document
      .querySelector('#meeting-brief .commitment-next-step__actions button, #meeting-brief .commitment-next-step__actions a')
      ?.getBoundingClientRect();
    const edit = document
      .querySelector('#meeting-brief .commitment-btn')
      ?.getBoundingClientRect();
    return {
      briefTop: brief?.top ?? -999,
      nextTop: next?.top ?? -999,
      nextBottom: next?.bottom ?? 9999,
      editBottom: edit?.bottom ?? 9999,
      innerWidth: window.innerWidth,
    };
  });
  expect(geometry.briefTop).toBeGreaterThanOrEqual(0);
  expect(geometry.nextTop).toBeGreaterThanOrEqual(0);
  expect(geometry.nextBottom).toBeLessThanOrEqual(640);
  expect(geometry.editBottom).toBeLessThanOrEqual(640);
}

async function openMoreRow(page: Page, label: string) {
  await page.locator('.commitment-more-row', { hasText: label }).click();
  const dialog = page.getByRole('dialog').last();
  await expect(dialog).toBeVisible();
  return dialog;
}

async function closeDialog(page: Page) {
  const dialog = page.getByRole('dialog').last();
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
}

/* ------------------------------------------------------------------ */
/* List baselines stay as they were.                                  */
/* ------------------------------------------------------------------ */

test('phone: Meetings lists ordered rows and keeps the list baseline', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await stubBackend(page, { meetings: withIsoTimes });
  await preparePage(page, 'light');
  await gotoSurface(page, '/app/meetings');
  await expect(page.locator('body')).toContainText('Survey with the Bramble builder');
  await settleChrome(page, true);

  const sections = page.locator('.meeting-section');
  await expect(sections).toHaveCount(2);
  await expect(sections.nth(0).getByRole('heading', { level: 2 })).toHaveText('Today');
  await expect(sections.nth(1).getByRole('heading', { level: 2 })).toHaveText('Ahead');

  const rows = page.locator('a.ins-object-row[data-experience-object="meeting"]');
  await expect(rows).toHaveCount(3);
  const first = rows.first();
  await expect(first).toHaveAttribute('href', new RegExp('/meetings/' + LIST_MEETING + '$'));
  await expect(first).toHaveAttribute('data-object-state', 'soon');
  await expect(first.locator('.meeting-row__marker')).toHaveCount(1);
  await expect(first.locator('.ins-object-row__identity')).toHaveText('Survey with the Bramble builder');
  await expect(first).toContainText('Bramble Close bathroom · Bramble Close, Bath');
  await expectNoOverflow(page);
  await expect(page).toHaveScreenshot('meetings-phone-list.png');

  await first.click();
  await expect(page).toHaveURL(new RegExp('/app/meetings/' + LIST_MEETING + '$'));
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Survey with the Bramble builder');
  await expect(page.locator('#meeting-brief')).toBeVisible();
  await expect(page.locator('.commitment-more')).toBeVisible();
});

test('wide: Meetings keeps the register, list baseline and opens the desktop inspector', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await stubBackend(page, { meetings: withIsoTimes });
  await preparePage(page, 'light');
  await gotoSurface(page, '/app/meetings');
  await expect(page.locator('body')).toContainText('Survey with the Bramble builder');
  await settleChrome(page, true);

  await expect(page.getByRole('navigation', { name: 'Meeting records' })).toBeVisible();
  const rows = page.locator('a.ins-object-row[data-experience-object="meeting"]');
  await expect(rows).toHaveCount(3);
  await expect(rows.first().locator('.ins-object-row__identity')).toHaveText('Survey with the Bramble builder');
  await expectNoOverflow(page);
  await expect(page).toHaveScreenshot('meetings-wide-list.png');

  await rows.first().click();
  await expect(page).toHaveURL(new RegExp('/app/meetings/' + LIST_MEETING + '$'));
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Survey with the Bramble builder');
  await expect(page.locator('.commitment-inspector')).toBeVisible();
  await expect(page.getByRole('tablist')).toBeVisible();
  await expect(page.locator('.commitment-more')).toHaveCount(0);
});

/* ------------------------------------------------------------------ */
/* All seven kinds — phone/wide, light/dark, plus 360×640 top check.  */
/* ------------------------------------------------------------------ */

for (const fixture of KIND_FIXTURES) {
  test(`kind baselines: ${fixture.kind}`, async ({ page }) => {
    const rows = rowsFor(fixture);
    for (const theme of ['light', 'dark'] as const) {
      await openDetail(page, rows.tables, {
        width: 360,
        height: 800,
        theme,
        title: fixture.title,
      });
      await expectNoOverflow(page);
      await expectTargets(page, MAIN_AND_CHROME);
      await expect(page.locator('.commitment-mobile-next')).toHaveCount(0);
      await expect(page).toHaveScreenshot(`commitment-${fixture.kind}-phone-${theme}.png`);
      await topCheck(page, fixture.title);
      await expect(page.locator('.commitment-mobile-next')).toHaveCount(0);

      await openDetail(page, rows.tables, {
        width: 1440,
        height: 900,
        theme,
        title: fixture.title,
      });
      await expectNoOverflow(page);
      await expectTargets(page, MAIN_AND_CHROME);
      await expect(page.locator('.commitment-inspector')).toBeVisible();
      await expect(page.locator('.commitment-navigator')).toBeVisible();
      await expect(page).toHaveScreenshot(`commitment-${fixture.kind}-wide-${theme}.png`);
    }
  });
}

/* ------------------------------------------------------------------ */
/* Five clock states for Call and Appointment, phone light.           */
/* ------------------------------------------------------------------ */

const CLOCK_STATES = [
  { id: 'upcoming', overrides: { status: 'scheduled', start_time: '2026-03-02T09:30:00.000Z' } },
  { id: 'now', overrides: { status: 'scheduled', start_time: '2026-03-02T08:50:00.000Z' } },
  { id: 'past', overrides: { status: 'scheduled', start_time: '2026-03-02T08:00:00.000Z' } },
  { id: 'done', overrides: { status: 'completed', start_time: '2026-03-02T08:00:00.000Z' } },
  { id: 'no-show', overrides: { status: 'no_show', start_time: '2026-03-02T08:00:00.000Z' } },
] as const;

for (const kind of ['call', 'appointment'] as const) {
  test(`clock state baselines: ${kind}`, async ({ page }) => {
    const fixture = kindFixture(kind);
    for (const state of CLOCK_STATES) {
      const rows = rowsFor(fixture, state.overrides);
      await openDetail(page, rows.tables, {
        width: 360,
        height: 800,
        theme: 'light',
        title: fixture.title,
      });
      await expectNoOverflow(page);
      await expectTargets(page, MAIN_AND_CHROME);
      await expect(page).toHaveScreenshot(`commitment-state-${kind}-${state.id}-phone-light.png`);
    }
  });
}

test('clock states: tentative, unscheduled and cancelled stay reachable on phone', async ({ page }) => {
  const fixture = kindFixture('call');
  for (const overrides of [
    { status: 'tentative', start_time: '2026-03-02T09:30:00.000Z', expected: 'Tentative' },
    { status: 'scheduled', start_time: null, expected: 'No fixed time' },
    { status: 'cancelled', start_time: '2026-03-02T09:30:00.000Z', expected: 'Cancelled' },
  ]) {
    const rows = rowsFor(fixture, { status: overrides.status, start_time: overrides.start_time });
    await openDetail(page, rows.tables, { width: 360, height: 640, theme: 'light' });
    const brief = page.locator('#meeting-brief');
    await expect(brief).toContainText(overrides.expected);
    if (overrides.expected === 'Tentative') {
      await expect(brief.getByRole('button', { name: 'Confirm time' })).toBeVisible();
    }
    if (overrides.expected === 'No fixed time') {
      await expect(brief.getByRole('button', { name: 'Add a time' })).toBeVisible();
    }
    if (overrides.expected === 'Cancelled') {
      await expect(brief.locator('.commitment-next-step__actions')).toHaveCount(0);
      await expect(brief.getByRole('button', { name: 'Edit' })).toBeVisible();
    }
    await expectNoOverflow(page);
    await expectTargets(page, MAIN_AND_CHROME);
  }
});

/* ------------------------------------------------------------------ */
/* Log and Edit sheets for Call and Booking, phone light/dark.        */
/* ------------------------------------------------------------------ */

for (const kind of ['call', 'booking'] as const) {
  test(`sheet baselines: ${kind} Log and Edit`, async ({ page }) => {
    const fixture = kindFixture(kind);
    const rows = rowsFor(fixture);
    for (const theme of ['light', 'dark'] as const) {
      await openDetail(page, rows.tables, {
        width: 360,
        height: 800,
        theme,
        title: fixture.title,
      });

      const capture = page
        .locator('.commitment-outcomes')
        .getByRole('button', { name: fixture.captureLabel })
        .first();
      await capture.click();
      const logDialog = page.getByRole('dialog', { name: fixture.captureLabel });
      await expect(logDialog).toBeVisible();
      await expect(logDialog.getByRole('button', { name: 'Site' })).toBeVisible();
      await expect(logDialog.getByRole('button', { name: 'Table' })).toBeVisible();
      const expectedMode = kind === 'call' ? 'Table' : 'Site';
      await expect(logDialog.getByRole('button', { name: expectedMode })).toHaveAttribute('aria-pressed', 'true');
      await expectSheetFits(page);
      await expect(page).toHaveScreenshot(`commitment-log-sheet-${kind}-phone-${theme}.png`);

      await page.setViewportSize({ width: 360, height: 640 });
      await settle(page);
      await expectSheetFits(page);

      await closeDialog(page);
      await page.setViewportSize({ width: 360, height: 800 });
      await page.locator('#meeting-brief').getByRole('button', { name: 'Edit' }).click();
      const editDialog = page.getByRole('dialog', { name: 'Edit commitment' });
      await expect(editDialog).toBeVisible();
      if (kind === 'call') {
        await expect(editDialog.getByLabel('Phone number')).toBeVisible();
        await expect(editDialog.getByLabel('Join link')).toBeVisible();
        await expect(editDialog.getByLabel('Agenda')).toBeVisible();
      } else {
        await expect(editDialog.getByLabel('Booking reference')).toHaveValue('BVC-48217');
        await expect(editDialog.getByLabel('Provider')).toHaveValue('Bath Van Centre');
        await expect(editDialog.getByLabel('Cost')).toHaveValue('£240');
        await expect(editDialog.getByLabel('Booking link')).toHaveValue('https://book.example.com/bvc-48217');
      }
      await expectSheetFits(page);
      await expect(page).toHaveScreenshot(`commitment-edit-sheet-${kind}-phone-${theme}.png`);

      await page.setViewportSize({ width: 360, height: 640 });
      await settle(page);
      await expectSheetFits(page);
      await closeDialog(page);
    }
  });
}

/* ------------------------------------------------------------------ */
/* Capability reachability on phone and desktop.                      */
/* ------------------------------------------------------------------ */

test('phone: every capability is reachable through Brief, facts, preview and More rows', async ({ page }) => {
  const fixture = kindFixture('call');
  const rows = rowsFor(fixture);
  await openDetail(page, rows.tables, { width: 360, height: 800, theme: 'light', title: fixture.title });

  // Brief
  const brief = page.locator('#meeting-brief');
  await expect(brief).toContainText('Call');
  await expect(brief).toContainText('In 30 min');
  await expect(brief.getByRole('link', { name: 'Join call' })).toHaveAttribute(
    'href',
    'https://meet.example.com/oak-worktops',
  );
  await expect(brief.getByRole('button', { name: 'Edit' })).toBeVisible();

  // Kind facts
  const facts = page.locator('#commitment-facts');
  await expect(facts).toContainText('On the call');
  await expect(facts).toContainText('Jamie');
  await expect(facts.getByRole('link', { name: 'Call', exact: true })).toHaveAttribute('href', 'tel:+447700900123');
  await expect(facts.getByRole('link', { name: 'Join call' })).toHaveAttribute('target', '_blank');
  await expect(facts.getByRole('button', { name: 'Manage people' })).toBeVisible();

  // Outcome preview is capped at two rows.
  await expect(page.locator('.commitment-outcome-row')).toHaveCount(2);
  await expect(page.locator('.commitment-outcomes')).toContainText('View all outcomes');

  // More rows: all parts of the record except people, which is in the kind block.
  const moreLabels = page.locator('.commitment-more-row__copy strong');
  await expect(moreLabels).toHaveText([
    'Call notes',
    'Follow-ups',
    'Connections & files',
    'Free notes',
    'Share & export',
    'Delete commitment',
  ]);

  await expectNoOverflow(page);
  await expectTargets(page, MAIN_AND_CHROME);

  // Manage people opens the full people sheet.
  await facts.getByRole('button', { name: 'Manage people' }).click();
  let dialog = page.getByRole('dialog', { name: 'On the call' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Add person' })).toBeVisible();
  await expectSheetFits(page);
  await closeDialog(page);

  // Log opens with the call preset inside a full sheet.
  await page.locator('.commitment-outcomes').getByRole('button', { name: 'Log what was said' }).click();
  dialog = page.getByRole('dialog', { name: 'Log what was said' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Table' })).toHaveAttribute('aria-pressed', 'true');
  await expect(dialog.getByRole('button', { name: 'What was said' })).toHaveAttribute('aria-pressed', 'true');
  await expect(dialog.getByRole('button', { name: 'Site' })).toBeVisible();
  await expectSheetFits(page);
  await closeDialog(page);

  // Call notes sheet
  dialog = await openMoreRow(page, 'Call notes');
  await expect(dialog).toContainText('Jamie confirmed the oak worktop arrives Friday morning.');
  await expect(dialog.getByRole('button', { name: '+ Note' })).toBeVisible();
  await expectSheetFits(page);
  await closeDialog(page);

  // Follow-ups sheet
  dialog = await openMoreRow(page, 'Follow-ups');
  await expect(dialog.getByRole('heading', { name: /Decisions/ })).toBeVisible();
  await expect(dialog.getByRole('heading', { name: /Actions/ })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Add decision' })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Add action' })).toBeVisible();
  await expectSheetFits(page);
  await closeDialog(page);

  // Connections & files sheet
  dialog = await openMoreRow(page, 'Connections & files');
  await expect(dialog).toContainText('Ashworth kitchen refit');
  await expect(dialog.getByRole('heading', { name: 'Connections & files', level: 3 })).toBeVisible();
  await expect(dialog).toContainText('Job files');
  await expectSheetFits(page);
  await closeDialog(page);

  // Free notes sheet
  dialog = await openMoreRow(page, 'Free notes');
  await expect(dialog.getByRole('textbox', { name: 'Free notes' })).toHaveValue(
    'Free-form note: confirm the finish before ordering.',
  );
  await expect(dialog.getByRole('button', { name: 'Save notes' })).toBeVisible();
  await expectSheetFits(page);
  await closeDialog(page);

  // Share & export sheet
  dialog = await openMoreRow(page, 'Share & export');
  await expect(dialog.getByRole('heading', { name: 'Share & export', level: 3 })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Export' })).toBeVisible();
  await expectSheetFits(page);
  await closeDialog(page);

  // Delete confirms with danger styling.
  dialog = await openMoreRow(page, 'Delete commitment');
  const deleteTrigger = dialog.getByRole('button', { name: 'Delete commitment' });
  await expect(deleteTrigger).toHaveClass(/commitment-btn--danger/);
  await deleteTrigger.click();
  const confirmDelete = dialog.getByRole('button', { name: 'Delete permanently' });
  await expect(confirmDelete).toHaveClass(/commitment-btn--danger/);
  await expect(dialog.getByText('Delete this call permanently?')).toBeVisible();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(confirmDelete).toHaveCount(0);
  await expect(deleteTrigger).toBeVisible();
  await expectSheetFits(page);
  await closeDialog(page);

  // Edit sheet opens from Brief.
  await page.locator('#meeting-brief').getByRole('button', { name: 'Edit' }).click();
  dialog = page.getByRole('dialog', { name: 'Edit commitment' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel('Phone number')).toHaveValue('+44 7700 900123');
  await expectSheetFits(page);
  await closeDialog(page);

  // The phone next-step bar appears only after scrolling past the Brief and sits above the dock.
  await settle(page);
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await settle(page);
  const sticky = page.locator('.commitment-mobile-next');
  await expect(sticky).toBeVisible();
  await expectNoOverflow(page);
  const stickyBox = await sticky.boundingBox();
  const dockBox = await page.locator('[data-instrument-dock]').boundingBox();
  expect(stickyBox).not.toBeNull();
  expect(dockBox).not.toBeNull();
  expect(stickyBox!.y + stickyBox!.height).toBeLessThanOrEqual(dockBox!.y - 4);
  await page.evaluate(() => window.scrollTo(0, 0));
  await settle(page);
  await expect(sticky).toHaveCount(0);
});

test('phone: an appointment puts People in More rows and keeps the people sheet reachable', async ({ page }) => {
  const fixture = kindFixture('appointment');
  await openDetail(page, rowsFor(fixture).tables, {
    width: 360,
    height: 800,
    theme: 'light',
    title: fixture.title,
  });
  await expect(page.locator('.commitment-more-row__copy strong')).toHaveText([
    'Photos & notes',
    'Decisions & actions',
    'People',
    'Connections & files',
    'Free notes',
    'Share & export',
    'Delete commitment',
  ]);
  const dialog = await openMoreRow(page, 'People');
  await expect(dialog.getByRole('button', { name: 'Add person' })).toBeVisible();
  await closeDialog(page);
});

test('phone: saved free notes show inline and a failed save stays next to the field', async ({ page }) => {
  const fixture = kindFixture('call');
  const rows = rowsFor(fixture);
  await openDetail(page, rows.tables, {
    width: 360,
    height: 800,
    theme: 'light',
    title: fixture.title,
  });

  // Failed save: error stays close to the textarea and the text is kept.
  let fail = true;
  let seenNotes: string | null = null;
  await page.route('**/api/meetings/*', async (route) => {
    if (route.request().method() !== 'PATCH') return route.fallback();
    const body = route.request().postDataJSON() as { notes?: string | null };
    if (typeof body.notes === 'string') seenNotes = body.notes;
    if (fail) {
      await route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'The note could not be saved.' }),
      });
      return;
    }
    const meeting = {
      ...rows.meeting,
      notes: body.notes ?? null,
      updated_at: UPDATED,
    };
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ meeting, verified: true, alreadyApplied: false }),
    });
  });

  let dialog = await openMoreRow(page, 'Free notes');
  let textarea = dialog.getByRole('textbox', { name: 'Free notes' });
  await textarea.fill('Agreed to recheck the leak on Thursday.');
  await dialog.getByRole('button', { name: 'Save notes' }).click();
  const alert = dialog.getByRole('alert');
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
  await expectSheetFits(page);
  await closeDialog(page);

  // Saved save: inline status appears and the PATCH carries the notes.
  fail = false;
  dialog = await openMoreRow(page, 'Free notes');
  textarea = dialog.getByRole('textbox', { name: 'Free notes' });
  await textarea.fill('Agreed to recheck the leak on Thursday.');
  await dialog.getByRole('button', { name: 'Save notes' }).click();
  await expect(dialog.getByRole('status')).toHaveText('Notes saved.');
  expect(seenNotes).toBe('Agreed to recheck the leak on Thursday.');
  await expect(alert).toHaveCount(0);
  await closeDialog(page);
});

test('phone: booking Copy copies the reference and links stay safe', async ({ page }) => {
  const fixture = kindFixture('booking');
  await openDetail(page, rowsFor(fixture).tables, {
    width: 360,
    height: 800,
    theme: 'light',
    title: fixture.title,
    beforeGoto: async (target) => {
      await target.addInitScript(() => {
        Object.defineProperty(navigator, 'clipboard', {
          configurable: true,
          value: {
            writeText: async (text: string) => {
              (window as unknown as { __copied?: string }).__copied = text;
            },
          },
        });
      });
    },
  });

  const bookingLink = page.locator('#commitment-facts').getByRole('link', { name: 'Open booking' });
  await expect(bookingLink).toHaveAttribute('href', 'https://book.example.com/bvc-48217');
  await expect(bookingLink).toHaveAttribute('target', '_blank');
  await page.locator('#commitment-facts').getByRole('button', { name: 'Copy' }).click();
  await expect(page.locator('.commitment-copied')).toHaveText('Reference copied.');
  expect(await page.evaluate(() => (window as unknown as { __copied?: string }).__copied)).toBe('BVC-48217');
});

test('wide: desktop inspector tabs expose people, record, outcomes and More', async ({ page }) => {
  const fixture = kindFixture('call');
  const rows = rowsFor(fixture);
  await openDetail(page, rows.tables, {
    width: 1440,
    height: 900,
    theme: 'light',
    title: fixture.title,
  });

  const tabs = page.getByRole('tab');
  await expect(tabs).toHaveText(['On the call', 'Call notes', 'Follow-ups', 'More']);
  await expect(tabs.nth(0)).toHaveAttribute('aria-selected', 'true');
  const panel = page.locator('#commitment-inspector-panel');
  await expect(panel).toContainText('Jamie');
  await expect(panel.getByRole('button', { name: 'Add person' })).toBeVisible();

  await tabs.filter({ hasText: 'Call notes' }).click();
  await expect(tabs.filter({ hasText: 'Call notes' })).toHaveAttribute('aria-selected', 'true');
  await expect(panel).toContainText('Jamie confirmed the oak worktop arrives Friday morning.');
  await expect(panel.getByRole('button', { name: '+ Note' })).toBeVisible();

  await tabs.filter({ hasText: 'Follow-ups' }).click();
  await expect(panel.getByRole('heading', { name: /Decisions/ })).toBeVisible();
  await expect(panel.getByRole('heading', { name: /Actions/ })).toBeVisible();

  await tabs.filter({ hasText: 'More' }).click();
  await expect(panel.getByRole('heading', { name: 'Connections & files' })).toBeVisible();
  await expect(panel.getByRole('heading', { name: 'Free notes' })).toBeVisible();
  await expect(panel.getByRole('heading', { name: 'Share & export' })).toBeVisible();
  await expect(panel.getByRole('heading', { name: 'Delete commitment' })).toBeVisible();

  const nav = page.locator('.commitment-navigator');
  await expect(nav.getByRole('link', { name: 'Brief' })).toBeVisible();
  await expect(nav.getByRole('button', { name: 'Call notes' })).toBeVisible();
  await nav.getByRole('button', { name: 'On the call' }).click();
  await expect(tabs.filter({ hasText: 'On the call' })).toHaveAttribute('aria-selected', 'true');

  await page.locator('#meeting-brief').getByRole('button', { name: 'Edit' }).click();
  const edit = page.getByRole('dialog', { name: 'Edit commitment' });
  await expect(edit).toBeVisible();
  await expect(edit.getByLabel('Phone number')).toHaveValue('+44 7700 900123');
  await closeDialog(page);

  await page.locator('.commitment-outcomes').getByRole('button', { name: 'Log what was said' }).click();
  const log = page.getByRole('dialog', { name: 'Log what was said' });
  await expect(log).toBeVisible();
  await expect(log.getByRole('button', { name: 'Table' })).toHaveAttribute('aria-pressed', 'true');
  await closeDialog(page);

  await expectNoOverflow(page);
  await expectTargets(page, MAIN_AND_CHROME);
});

test('wide: a finished call opens on the record tab and keeps its people tab', async ({ page }) => {
  const fixture = kindFixture('call');
  const rows = rowsFor(fixture, { status: 'completed', start_time: '2026-03-02T08:00:00.000Z' });
  await openDetail(page, rows.tables, {
    width: 1440,
    height: 900,
    theme: 'light',
    title: fixture.title,
  });
  const tabs = page.getByRole('tab');
  await expect(tabs).toHaveText(['Call notes', 'Follow-ups', 'On the call', 'More']);
  await expect(tabs.nth(0)).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#commitment-inspector-panel')).toContainText('Jamie confirmed the oak worktop');
});

/* ------------------------------------------------------------------ */
/* Audit rules on phone detail.                                       */
/* ------------------------------------------------------------------ */

test('phone: detail kickers and field labels stay at least 11px', async ({ page }) => {
  const fixture = kindFixture('call');
  await openDetail(page, rowsFor(fixture).tables, {
    width: 360,
    height: 800,
    theme: 'light',
    title: fixture.title,
  });
  const sizes = await page.evaluate(() => {
    const selectors = [
      '.commitment-kicker',
      '.commitment-brief__fact dt',
      '.commitment-fact__label',
      '.commitment-more-row__copy small',
    ];
    return selectors.map((selector) => {
      const el = document.querySelector(selector);
      return el ? Number.parseFloat(getComputedStyle(el).fontSize) : 0;
    });
  });
  for (const size of sizes) expect(size).toBeGreaterThanOrEqual(11);
});

test('phone: focus rings are visible on the detail controls in light and dark', async ({ page }) => {
  const fixture = kindFixture('call');
  for (const theme of ['light', 'dark'] as const) {
    await openDetail(page, rowsFor(fixture).tables, {
      width: 360,
      height: 800,
      theme,
      title: fixture.title,
    });
    await page.locator('#meeting-brief').getByRole('button', { name: 'Edit' }).focus();
    const outline = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement;
      const style = getComputedStyle(el);
      return { width: style.outlineWidth, style: style.outlineStyle, color: style.outlineColor };
    });
    expect(outline.style).not.toBe('none');
    expect(Number.parseFloat(outline.width)).toBeGreaterThanOrEqual(2);
    expect(outline.color).not.toBe('rgba(0, 0, 0, 0)');
  }
});

/* ------------------------------------------------------------------ */
/* Record sheet — New appointment / New call on phone, light + dark. */
/* ------------------------------------------------------------------ */

async function openRecordSheet(page: Page, theme: 'light' | 'dark' = 'light', height = 800) {
  await page.setViewportSize({ width: 360, height });
  await stubBackend(page, { meetings: withIsoTimes });
  await preparePage(page, theme);
  await gotoSurface(page, '/app/meetings');
  const trigger = page.locator('[data-testid="surface-capture-primary"]');
  await expect(trigger).toContainText('Record', { timeout: 20_000 });
  await settleChrome(page, true);
  await settle(page);
  await trigger.click();
  const dialog = page.locator('.meeting-create-sheet');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('heading', { level: 2, name: 'New meeting' })).toBeVisible();
  await expect(dialog.locator('#new-meeting-text')).toBeFocused();
  return dialog;
}

for (const kind of ['appointment', 'call'] as const) {
  test(`record sheet baselines: ${kind} light and dark`, async ({ page }) => {
    for (const theme of ['light', 'dark'] as const) {
      const dialog = await openRecordSheet(page, theme);
      await dialog.getByLabel('Type').selectOption(kind);
      await expect(dialog.getByRole('heading', { level: 2 })).toHaveText(`New ${kind}`);
      await expect(dialog.getByRole('button', { name: `Add ${kind}`, exact: true })).toBeVisible();
      await dialog.locator('#new-meeting-text').focus();
      await page.mouse.move(2, 2);
      await expectSheetFits(page);
      await expect(dialog).toHaveScreenshot(`record-sheet-${kind}-phone-${theme}.png`);
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
    }
  });
}

test('phone: Record sheet keeps clean rows, 44px targets, readable When and no clipped placeholders', async ({ page }) => {
  const dialog = await openRecordSheet(page, 'light');
  await expectSheetFits(page);
  await expect(
    dialog.getByText('Describe it in your own words and Dokkit fills in the date, time and place.'),
  ).toBeVisible();
  await expect(dialog.getByRole('group', { name: 'When' })).toContainText(
    '2 Mar 2026 · No fixed time · 30 min',
  );
  await expect(dialog.locator('.mic-btn')).toBeVisible();
  await expect(dialog.locator('.mic-btn')).toHaveAttribute('aria-label', /voice|dictat/i);

  type Box = { x: number; y: number; width: number; height: number; right: number; bottom: number };
  type FieldStyle = { borderWidth: number; borderStyle: string; fontSize: number };
  type PlaceholderFit = { placeholder: number; content: number };
  type RecordGeometry = {
    sheet: Box; kind: Box; kindLabel: Box; text: Box; textLabel: Box; mic: Box;
    attendees: Box; attendeesLabel: Box; whenLabel: Box; whenCard: Box; whenValue: Box;
    disclosure: Box; add: Box; cancel: Box;
    kindStyle: FieldStyle; textStyle: FieldStyle; attendeesStyle: FieldStyle; labelStyle: FieldStyle;
    descriptionPlaceholder: PlaceholderFit; attendeesPlaceholder: PlaceholderFit;
  };
  const geometry = await page.evaluate(() => {
    const rect = (selector: string) => {
      const el = document.querySelector(selector);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width, height: r.height, right: r.right, bottom: r.bottom };
    };
    const styles = (selector: string) => {
      const el = document.querySelector(selector);
      if (!el) return null;
      const s = getComputedStyle(el);
      return {
        borderWidth: Number.parseFloat(s.borderTopWidth),
        borderStyle: s.borderTopStyle,
        fontSize: Number.parseFloat(s.fontSize),
      };
    };
    const fit = (selector: string) => {
      const el = document.querySelector(selector) as HTMLInputElement | null;
      if (!el) return null;
      const s = getComputedStyle(el);
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      ctx.font = `${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
      const content = el.clientWidth - Number.parseFloat(s.paddingLeft) - Number.parseFloat(s.paddingRight);
      return { placeholder: ctx.measureText(el.placeholder).width, content };
    };
    return {
      sheet: rect('.meeting-create-sheet'),
      kind: rect('#new-meeting-kind'),
      kindLabel: rect('label[for="new-meeting-kind"]'),
      text: rect('#new-meeting-text'),
      textLabel: rect('label[for="new-meeting-text"]'),
      mic: rect('.meeting-create-sheet .mic-btn'),
      attendees: rect('#new-meeting-participants'),
      attendeesLabel: rect('label[for="new-meeting-participants"]'),
      whenLabel: rect('#new-meeting-when-label'),
      whenCard: rect('.meeting-create-when'),
      whenValue: rect('.meeting-create-when__value'),
      disclosure: rect('.meeting-create-disclosure'),
      add: rect('.meeting-create-primary'),
      cancel: rect('.meeting-create-secondary'),
      kindStyle: styles('#new-meeting-kind'),
      textStyle: styles('#new-meeting-text'),
      attendeesStyle: styles('#new-meeting-participants'),
      labelStyle: styles('.meeting-create-label'),
      descriptionPlaceholder: fit('#new-meeting-text'),
      attendeesPlaceholder: fit('#new-meeting-participants'),
    };
  });

  expect(geometry).not.toBeNull();
  const g = geometry as unknown as RecordGeometry;
  for (const key of Object.keys(g) as Array<keyof RecordGeometry>) {
    expect(g[key], key).not.toBeNull();
  }
  const sheet = g.sheet;
  const innerLeft = sheet.x + 16;
  const innerRight = sheet.right - 17;

  // One field per row, full width, label above the input.
  for (const [label, control] of [
    ['kind', 'kind'],
    ['text', 'text'],
    ['attendees', 'attendees'],
  ] as const) {
    const labelBox = g[`${label}Label`];
    expect(labelBox.bottom, `${label} label sits above its control`).toBeLessThanOrEqual(g[control].y - 4);
  }
  for (const field of ['kind', 'attendees', 'disclosure'] as const) {
    expect(Math.abs(g[field].x - innerLeft), `${field} left edge`).toBeLessThanOrEqual(1);
    expect(Math.abs(g[field].right - innerRight), `${field} right edge`).toBeLessThanOrEqual(1);
    expect(g[field].height, `${field} height`).toBeGreaterThanOrEqual(43.5);
  }
  // The mic sits beside the description input, with a clear gap and no overlap.
  expect(g.text.right + 4, 'gap between description and mic').toBeLessThanOrEqual(g.mic.x);
  expect(Math.abs(g.mic.x + g.mic.width - innerRight), 'mic right edge').toBeLessThanOrEqual(1);
  expect(Math.abs(g.text.y - g.mic.y), 'description and mic aligned').toBeLessThanOrEqual(1);
  expect(g.mic.width).toBeGreaterThanOrEqual(43.5);
  expect(g.mic.height).toBeGreaterThanOrEqual(43.5);
  expect(g.text.height).toBeGreaterThanOrEqual(43.5);

  // Labels above inputs, readable size, visible borders on every input.
  expect(g.labelStyle.fontSize).toBeGreaterThanOrEqual(11);
  for (const field of ['kindStyle', 'textStyle', 'attendeesStyle'] as const) {
    expect(g[field].borderWidth).toBeGreaterThanOrEqual(1);
    expect(g[field].borderStyle).not.toBe('none');
  }
  expect(g.descriptionPlaceholder.placeholder).toBeLessThanOrEqual(g.descriptionPlaceholder.content);
  expect(g.attendeesPlaceholder.placeholder).toBeLessThanOrEqual(g.attendeesPlaceholder.content);

  // Readable When row: label above the card, value inside, no raw ISO date.
  expect(g.whenLabel.bottom, 'When label above card').toBeLessThanOrEqual(g.whenCard.y - 4);
  expect(g.whenCard.height).toBeGreaterThanOrEqual(43.5);
  expect(Math.abs(g.whenCard.right - innerRight), 'When card right edge').toBeLessThanOrEqual(1);
  expect(g.whenValue.right, 'When value fits inside its card').toBeLessThanOrEqual(g.whenCard.right - 8);
  expect(g.whenCard.x).toBeGreaterThanOrEqual(sheet.x + 16);
  expect(g.whenCard.right).toBeLessThanOrEqual(innerRight + 1);

  // Footer actions: 48px, clear gap, comfortable padding from the sheet bottom.
  for (const button of ['add', 'cancel'] as const) {
    expect(g[button].height, `${button} height`).toBeGreaterThanOrEqual(43.5);
    expect(sheet.bottom - g[button].bottom, `${button} below clearance`).toBeGreaterThanOrEqual(12);
  }
  expect(g.cancel.x - g.add.right, 'gap between footer buttons').toBeGreaterThanOrEqual(7);
  expect(Math.abs(g.add.y - g.cancel.y), 'footer buttons aligned').toBeLessThanOrEqual(1);

  // Type language follows the chosen kind everywhere.
  const type = dialog.getByLabel('Type');
  const cases: Array<[string, string]> = [
    ['appointment', 'appointment'],
    ['meeting', 'meeting'],
    ['call', 'call'],
    ['inspection', 'inspection'],
    ['event', 'event'],
    ['booking', 'booking'],
    ['other', 'commitment'],
  ];
  for (const [value, word] of cases) {
    await type.selectOption(value);
    await expect(dialog.getByRole('heading', { level: 2 })).toHaveText(`New ${word}`);
    await expect(dialog.getByRole('button', { name: `Add ${word}`, exact: true })).toBeVisible();
    if (value !== 'other') {
      const copy = await page.evaluate(() =>
        Array.from(document.querySelectorAll('.meeting-create-sheet *'))
          .filter((el) => el.children.length === 0 && el.tagName !== 'OPTION' && el.getAttribute('aria-hidden') !== 'true')
          .map((el) => el.textContent ?? '')
          .join(' '),
      );
      expect(copy, `copy for ${value}`).not.toMatch(/commitment/i);
      expect(copy, `copy for ${value}`).not.toContain('Give this meeting');
    }
  }
});

test('phone: Record sheet keeps a blue focus ring, follows Type, and closes with Escape', async ({ page }) => {
  for (const theme of ['light', 'dark'] as const) {
    const dialog = await openRecordSheet(page, theme);
    const steel = await page.evaluate(() => {
      const probe = document.createElement('span');
      probe.style.color = 'var(--steel)';
      document.body.appendChild(probe);
      const color = getComputedStyle(probe).color;
      probe.remove();
      return color;
    });
    for (const selector of ['#new-meeting-kind', '#new-meeting-text', '#new-meeting-participants'] as const) {
      await dialog.locator(selector).focus();
      const outline = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement;
        const style = getComputedStyle(el);
        return { width: style.outlineWidth, style: style.outlineStyle, color: style.outlineColor };
      });
      expect(outline.style, `${theme} ${selector} ring style`).not.toBe('none');
      expect(Number.parseFloat(outline.width), `${theme} ${selector} ring width`).toBeGreaterThanOrEqual(2);
      expect(outline.color, `${theme} ${selector} uses the steel focus ring`).toBe(steel);
    }
    await dialog.getByLabel('Description').fill('Dentist check-up');
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
  }
});

test('phone: Record sheet shows the smart parse preview and job confirmation', async ({ page }) => {
  const dialog = await openRecordSheet(page, 'light');

  // Validation keeps the sheet open and says what is missing.
  await dialog.getByRole('button', { name: 'Add meeting', exact: true }).click();
  await expect(dialog.getByRole('alert')).toHaveText('Add a description');
  await expect(dialog).toBeVisible();
  await expectSheetFits(page);

  // Plain text parses the date and time into readable chips and the When row.
  await dialog.getByLabel('Description').fill('Dentist tomorrow at 2pm');
  const panel = dialog.locator('.unified-thought-panel');
  await expect(panel).toBeVisible();
  await expect(panel.locator('.unified-thought-intent')).toHaveText('Title: Dentist');
  await expect(panel.locator('.unified-thought-chip', { hasText: '3 Mar 2026' })).toContainText('Date');
  await expect(panel.locator('.unified-thought-chip', { hasText: '2 pm' })).toContainText('Time');
  await expect(dialog.getByRole('group', { name: 'When' })).toContainText('3 Mar 2026 · 2 pm · 30 min');
  await expectSheetFits(page);

  // A job mention asks for confirmation and then shows in the When card.
  await dialog.getByLabel('Description').fill('Meeting with Tim at Ashworth kitchen refit tomorrow at 2pm');
  await expect(panel.locator('.unified-thought-confirm')).toContainText('Ashworth kitchen refit');
  await expect(panel.locator('.unified-thought-confirm button').first()).toHaveCSS('min-height', '44px');
  await panel.getByRole('button', { name: 'Yes', exact: true }).click();
  await expect(dialog.getByRole('group', { name: 'When' })).toContainText('Job: Ashworth kitchen refit');

  // Optional details: labelled, full width, 44px targets, readable When values.
  await dialog.getByRole('button', { name: /time, place, job and notes/i }).click();
  for (const label of ['Date', 'Time (optional)', 'Duration', 'Where (optional)', 'Notes (optional)']) {
    await expect(dialog.getByLabel(label, { exact: true })).toBeVisible();
  }
  await expect(dialog.getByText('Job (optional)', { exact: true })).toBeVisible();
  for (const label of ['Date', 'Time (optional)', 'Duration', 'Where (optional)', 'Notes (optional)']) {
    const control = dialog.getByLabel(label, { exact: true });
    const box = await control.boundingBox();
    const sheetBox = await dialog.boundingBox();
    expect(box, label).not.toBeNull();
    expect(sheetBox).not.toBeNull();
    expect(box!.height, `${label} target height`).toBeGreaterThanOrEqual(43.5);
    expect(Math.abs(box!.x - (sheetBox!.x + 16)), `${label} left edge`).toBeLessThanOrEqual(1);
    expect(Math.abs(box!.x + box!.width - (sheetBox!.x + sheetBox!.width - 17)), `${label} right edge`).toBeLessThanOrEqual(1);
  }
  await dialog.getByLabel('Date', { exact: true }).fill('2026-12-17');
  await dialog.getByLabel('Time (optional)', { exact: true }).fill('14:30');
  await dialog.getByLabel('Duration', { exact: true }).fill('1h');
  await expect(dialog.getByRole('group', { name: 'When' })).toContainText('17 Dec 2026 · 2:30 pm · 1 hr');
  await expectSheetFits(page);
});

test('phone: Record sheet fits 360×640, scrolls its body and keeps the footer visible', async ({ page }) => {
  const dialog = await openRecordSheet(page, 'light', 640);
  await expectSheetFits(page);
  const sheetBox = await dialog.boundingBox();
  expect(sheetBox).not.toBeNull();
  expect(sheetBox!.y + sheetBox!.height).toBeLessThanOrEqual(641);

  const disclosure = dialog.getByRole('button', { name: /time, place, job and notes/i });
  await expect(disclosure).toBeInViewport();
  await disclosure.click();

  const body = await page.evaluate(() => {
    const el = document.querySelector('.meeting-create-body') as HTMLElement;
    const style = getComputedStyle(el);
    return { scrollHeight: el.scrollHeight, clientHeight: el.clientHeight, overflowY: style.overflowY };
  });
  expect(body.overflowY).toBe('auto');
  expect(body.scrollHeight).toBeGreaterThan(body.clientHeight);

  await dialog.getByLabel('Notes (optional)', { exact: true }).scrollIntoViewIfNeeded();
  await expect(dialog.getByLabel('Notes (optional)', { exact: true })).toBeInViewport();
  const add = dialog.getByRole('button', { name: 'Add meeting', exact: true });
  const cancel = dialog.getByRole('button', { name: 'Cancel', exact: true });
  await expect(add).toBeInViewport();
  await expect(cancel).toBeInViewport();
  await expectSheetFits(page);

  const addBox = await add.boundingBox();
  const cancelBox = await cancel.boundingBox();
  expect(addBox).not.toBeNull();
  expect(cancelBox).not.toBeNull();
  expect(cancelBox!.x - (addBox!.x + addBox!.width)).toBeGreaterThanOrEqual(7);
  expect(addBox!.y + addBox!.height).toBeLessThanOrEqual(sheetBox!.y + sheetBox!.height - 12);
});
