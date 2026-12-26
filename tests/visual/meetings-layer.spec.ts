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

/** The voice source chooser must be visible inside the viewport and above any open sheet. */
async function expectVoiceChooserTopmost(page: Page) {
  const chooser = page.getByRole('dialog', { name: 'Choose a voice source' });
  await expect(chooser).toBeVisible();
  const info = await chooser.evaluate((el) => {
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const hit = document.elementFromPoint(cx, cy);
    return {
      hitInside: hit !== null && el.contains(hit),
      hitName: hit instanceof HTMLElement ? hit.className || hit.tagName : String(hit),
      left: rect.left,
      top: rect.top,
      right: rect.right,
      bottom: rect.bottom,
      vw: window.innerWidth,
      vh: window.innerHeight,
    };
  });
  expect(info.hitInside, `topmost element at chooser centre was: ${info.hitName}`).toBe(true);
  expect(info.left).toBeGreaterThanOrEqual(0);
  expect(info.top).toBeGreaterThanOrEqual(0);
  expect(info.right).toBeLessThanOrEqual(info.vw + 1);
  expect(info.bottom).toBeLessThanOrEqual(info.vh + 1);
  return chooser;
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

test('voice source chooser opens above the Notes & media sheet and its actions work', async ({ page }) => {
  test.setTimeout(120_000);
  const fixture = kindFixture('meeting');
  const rows = rowsFor(fixture);
  const beforeGoto = async (target: Page) => {
    await target.addInitScript(() => {
      const host = window as unknown as {
        __voiceStarts?: string[];
        DokkitVoiceSources?: { list: () => unknown; start: (sourceId: string) => unknown };
      };
      host.__voiceStarts = [];
      host.DokkitVoiceSources = {
        list: () => [
          {
            id: 'granola',
            label: 'Granola',
            kind: 'app',
            packageName: 'ai.granola',
            returnsText: false,
            hint: 'Opens Granola. Copy the note text back into this note.',
          },
        ],
        start: (sourceId: string) => {
          host.__voiceStarts!.push(sourceId);
          return { opened: true, message: `${sourceId} opened.` };
        },
      };
    });
  };
  const voiceStarts = () =>
    page.evaluate(
      () => (window as unknown as { __voiceStarts?: string[] }).__voiceStarts ?? [],
    );
  const storedChoice = () =>
    page.evaluate(() =>
      JSON.parse(window.localStorage.getItem('dokkit-meeting-voice-source:v1') ?? 'null'),
    );

  // Phone 360: the chooser opens from inside the open Notes & media sheet.
  await openDetail(page, rows.tables, {
    width: 360,
    height: 800,
    theme: 'light',
    title: fixture.title,
    beforeGoto,
  });
  await page.locator('.commitment-more-row', { hasText: 'Notes & media' }).click();
  const sheet = page.getByRole('dialog', { name: 'Notes & media' });
  await expect(sheet).toBeVisible();
  await sheet.getByRole('button', { name: '+ Note' }).click();
  const phoneCapture = sheet.locator('.observation-capture');
  await expect(phoneCapture.getByRole('button', { name: '+ Voice' })).toBeVisible();
  await expect(phoneCapture.getByRole('button', { name: 'Change' })).toBeVisible();

  // + Voice opens the chooser above the open sheet; Cancel closes only the chooser.
  await phoneCapture.getByRole('button', { name: '+ Voice' }).click();
  let chooser = await expectVoiceChooserTopmost(page);
  await chooser.getByRole('button', { name: 'Cancel' }).click();
  await expect(chooser).toHaveCount(0);
  await expect(sheet).toBeVisible();
  expect(await voiceStarts()).toEqual([]);

  // Change opens it again. "Just once" starts the source and does not remember it.
  await phoneCapture.getByRole('button', { name: 'Change' }).click();
  chooser = await expectVoiceChooserTopmost(page);
  await chooser.getByRole('radio', { name: /Granola/ }).click();
  await expect(chooser.getByRole('radio', { name: /Granola/ })).toHaveAttribute('aria-checked', 'true');
  await chooser.getByRole('button', { name: 'Just once' }).click();
  await expect(chooser).toHaveCount(0);
  await expect(sheet).toBeVisible();
  await expect.poll(voiceStarts).toEqual(['granola']);
  expect(await storedChoice()).toBeNull();

  // "Always" remembers the choice on this device.
  await phoneCapture.getByRole('button', { name: 'Change' }).click();
  chooser = await expectVoiceChooserTopmost(page);
  await chooser.getByRole('radio', { name: /Granola/ }).click();
  await chooser.getByRole('button', { name: 'Always' }).click();
  await expect(chooser).toHaveCount(0);
  await expect(sheet).toBeVisible();
  await expect.poll(voiceStarts).toEqual(['granola', 'granola']);
  expect(await storedChoice()).toEqual({ id: 'granola', label: 'Granola' });

  // With a remembered choice, + Voice starts it directly without the chooser.
  await phoneCapture.getByRole('button', { name: '+ Voice' }).click();
  await expect.poll(voiceStarts).toEqual(['granola', 'granola', 'granola']);
  await expect(page.getByRole('dialog', { name: 'Choose a voice source' })).toHaveCount(0);
  await closeDialog(page);
});

test('desktop: voice source chooser opens from the Notes & media panel and its actions work', async ({ page }) => {
  test.setTimeout(120_000);
  const fixture = kindFixture('meeting');
  const rows = rowsFor(fixture);
  await openDetail(page, rows.tables, {
    width: 1440,
    height: 900,
    theme: 'light',
    title: fixture.title,
    beforeGoto: async (target) => {
      await target.addInitScript(() => {
        const host = window as unknown as {
          __voiceStarts?: string[];
          DokkitVoiceSources?: { list: () => unknown; start: (sourceId: string) => unknown };
        };
        host.__voiceStarts = [];
        host.DokkitVoiceSources = {
          list: () => [
            {
              id: 'granola',
              label: 'Granola',
              kind: 'app',
              packageName: 'ai.granola',
              returnsText: false,
              hint: 'Opens Granola. Copy the note text back into this note.',
            },
          ],
          start: (sourceId: string) => {
            host.__voiceStarts!.push(sourceId);
            return { opened: true, message: `${sourceId} opened.` };
          },
        };
      });
    },
  });
  const voiceStarts = () =>
    page.evaluate(
      () => (window as unknown as { __voiceStarts?: string[] }).__voiceStarts ?? [],
    );
  const storedChoice = () =>
    page.evaluate(() =>
      JSON.parse(window.localStorage.getItem('dokkit-meeting-voice-source:v1') ?? 'null'),
    );
  await page.getByRole('tab', { name: 'Notes & media' }).click();
  const panel = page.locator('#commitment-inspector-panel');
  await panel.getByRole('button', { name: '+ Note' }).click();
  const desktopCapture = panel.locator('.observation-capture');
  await expect(desktopCapture.getByRole('button', { name: '+ Voice' })).toBeVisible();

  await desktopCapture.getByRole('button', { name: 'Change' }).click();
  let chooser = await expectVoiceChooserTopmost(page);
  await chooser.getByRole('button', { name: 'Cancel' }).click();
  await expect(chooser).toHaveCount(0);

  await desktopCapture.getByRole('button', { name: '+ Voice' }).click();
  chooser = await expectVoiceChooserTopmost(page);
  await chooser.getByRole('radio', { name: /Granola/ }).click();
  await chooser.getByRole('button', { name: 'Just once' }).click();
  await expect(chooser).toHaveCount(0);
  await expect.poll(voiceStarts).toEqual(['granola']);

  await desktopCapture.getByRole('button', { name: 'Change' }).click();
  chooser = await expectVoiceChooserTopmost(page);
  await chooser.getByRole('radio', { name: /Granola/ }).click();
  await chooser.getByRole('button', { name: 'Always' }).click();
  await expect(chooser).toHaveCount(0);
  await expect.poll(voiceStarts).toEqual(['granola', 'granola']);
  expect(await storedChoice()).toEqual({ id: 'granola', label: 'Granola' });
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

test('wide: Add meeting opens the form with today preset and Capture on Today links to Today capture', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const dayOnly = {
    ...withIsoTimes[0],
    id: 'm3000000-0000-4000-8000-000000000001',
    text: 'Call Sam',
    kind: 'call',
    start_time: null,
    planned_date: '2026-03-02',
    duration_mins: 30,
    details: { brief: 'the fence' },
    notes: null,
  };
  await stubBackend(page, { meetings: [dayOnly] });
  await preparePage(page, 'light');
  await gotoSurface(page, '/app/meetings');
  await expect(page.locator('body')).toContainText('Call Sam');
  await expect(page.locator('body')).toContainText('No fixed time');
  const add = page.locator('[data-testid="meetings-add-primary"]');
  await expect(add).toBeVisible();
  await expect(add).toContainText('Add meeting');
  const capture = page.locator('[data-testid="meetings-capture-link"]');
  await expect(capture).toBeVisible();
  await expect(capture).toHaveText('Capture on Today');
  await settleChrome(page, true);
  await expect(page).toHaveScreenshot('meetings-day-only-wide.png');

  await add.click();
  const dialog = page.getByRole('dialog', { name: 'New meeting' });
  await expect(dialog).toBeVisible();
  await expect(page).toHaveURL(/\/app\/meetings$/);
  await expect(dialog.getByLabel('Title')).toBeVisible();
  await expect(dialog.getByLabel('Time')).toBeVisible();
  await expect(dialog.getByLabel('Duration')).toBeVisible();
  await expect(dialog.getByLabel('Place')).toBeVisible();
  await expect(dialog.getByLabel('Notes')).toBeVisible();
  await expect(dialog.getByLabel('Date')).toHaveValue('2026-03-02');
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await capture.click();
  await expect(page).toHaveURL(/\/app\?capture=1$/);
  await expect(page.locator('.capture-sheet')).toBeVisible();
});

test('phone: the Add meeting control opens the meeting form on Meetings with the selected day', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await stubBackend(page, { meetings: withIsoTimes });
  await preparePage(page, 'light');
  await gotoSurface(page, '/app/meetings');
  await expect(page.locator('body')).toContainText('Survey with the Bramble builder');
  await settleChrome(page, true);

  await page.getByRole('button', { name: 'Select date' }).click();
  await page.getByLabel('Jump to date').fill('2026-03-05');
  await expect(page.getByRole('dialog', { name: 'Choose a date' })).toHaveCount(0);

  const add = page.locator('[data-testid="meetings-add-primary"]');
  await expect(add).toBeVisible();
  await expect(add).toContainText('Add meeting');
  await add.click();

  await expect(page).toHaveURL(/\/app\/meetings$/);
  const dialog = page.getByRole('dialog', { name: 'New meeting' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel('Title')).toBeVisible();
  await expect(dialog.getByLabel('Date')).toHaveValue('2026-03-05');

  let posted: Record<string, unknown> | null = null;
  await page.route('**/api/meetings', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    posted = route.request().postDataJSON() as Record<string, unknown>;
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        id: 'm4000000-0000-4000-8000-000000000001',
        text: 'Call Sam', kind: 'call', status: 'scheduled', duration_mins: 30,
        start_time: null, planned_date: '2026-03-05', source: 'manual',
        updated_at: '2026-03-02T09:00:00.000Z',
      }),
    });
  });
  let deletedId: string | null = null;
  await page.route('**/api/meetings/*', async (route) => {
    if (route.request().method() !== 'DELETE') return route.fallback();
    deletedId = route.request().url().split('/').pop() ?? null;
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ deleted: true }) });
  });
  await dialog.getByLabel('Title').fill('Call Sam');
  await dialog.getByLabel('Type').selectOption('call');
  await page.getByRole('dialog').getByRole('button', { name: 'Add call' }).click();
  await expect.poll(() => posted).not.toBeNull();
  expect(posted).toMatchObject({
    text: 'Call Sam', kind: 'call', durationMins: 30,
    startTime: null, plannedDate: '2026-03-05',
  });
  await expect(page).toHaveURL(/\/app\/meetings$/);
  await expect(page.getByText('Meeting added.')).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect.poll(() => deletedId).toBe('m4000000-0000-4000-8000-000000000001');
  await expect(page.getByText('Meeting removed.')).toBeVisible();
});

/* ------------------------------------------------------------------ */
/* Phone row layout safety: long titles wrap by word, meta on its own */
/* line, title and meta never overlap.                                */
/* ------------------------------------------------------------------ */

test('360: meeting rows wrap long titles by word and keep the meta line below the title', async ({ page }) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 360, height: 800 });
  const longTitle = 'Quarterly site walkthrough with the Bramble Close builder and surveyor';
  const makeMeeting = (overrides: Record<string, unknown>) => ({
    user_id: USER_ID,
    source: 'manual',
    created_at: CREATED,
    updated_at: CREATED,
    duration_mins: 45,
    job_id: null,
    location_text: null,
    notes: null,
    summary: null,
    details: {},
    kind: 'meeting',
    status: 'scheduled',
    ...overrides,
  });
  const meetings = [
    makeMeeting({
      id: 'm5000000-0000-4000-8000-000000000001',
      text: longTitle,
      start_time: null,
      planned_date: '2026-03-01',
      job_id: JOB_BRAMBLE,
      location_text: 'Bramble Close, Bath',
    }),
    makeMeeting({
      id: 'm5000000-0000-4000-8000-000000000002',
      text: 'Test meeting',
      start_time: null,
      planned_date: '2026-03-01',
    }),
    makeMeeting({
      id: 'm5000000-0000-4000-8000-000000000003',
      text: 'Completed roof survey',
      kind: 'inspection',
      status: 'completed',
      start_time: '2026-03-01T09:00:00.000Z',
      duration_mins: 60,
    }),
    makeMeeting({
      id: 'm5000000-0000-4000-8000-000000000004',
      text: 'Zelo Roller Door',
      kind: 'appointment',
      start_time: '2026-03-04T10:00:00.000Z',
      location_text: 'Bath Van Centre',
    }),
  ];
  await stubBackend(page, { meetings, calendar_events: [] });
  await preparePage(page, 'light');
  await gotoSurface(page, '/app/meetings');
  await expect(page.locator('body')).toContainText(longTitle);
  await settleChrome(page, true);
  await settle(page);

  const rows = page.locator('.meeting-list .ins-object-row[data-experience-object="meeting"]');
  await expect(rows).toHaveCount(4);
  const report = await page.evaluate(() => {
    const list = Array.from(document.querySelectorAll<HTMLElement>('.meeting-list .ins-object-row[data-experience-object="meeting"]'));
    return {
      innerWidth: window.innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
      rows: list.map((row) => {
        const identity = row.querySelector<HTMLElement>('.ins-object-row__identity')!;
        const glance = row.querySelector<HTMLElement>('.ins-object-row__glance')!;
        const iR = identity.getBoundingClientRect();
        const gR = glance.getBoundingClientRect();
        const style = getComputedStyle(identity);
        const lineHeight = Number.parseFloat(style.lineHeight) || Number.parseFloat(style.fontSize) * 1.28;
        const overlapY = Math.min(iR.bottom, gR.bottom) - Math.max(iR.top, gR.top);
        const overlapX = Math.min(iR.right, gR.right) - Math.max(iR.left, gR.left);
        return {
          title: identity.textContent ?? '',
          titleWidth: iR.width,
          titleHeight: iR.height,
          lines: Math.round(iR.height / lineHeight),
          titleBottom: iR.bottom,
          glanceTop: gR.top,
          glanceWidth: gR.width,
          overlapX,
          overlapY,
          overflowWrap: style.overflowWrap,
          wordBreak: style.wordBreak,
          whiteSpace: style.whiteSpace,
          rowOverflow: row.scrollWidth - row.clientWidth,
          metaText: glance.textContent ?? '',
          openPill: row.querySelector<HTMLElement>('.meeting-row__pill--open')?.textContent ?? null,
          donePill: row.querySelector<HTMLElement>('.meeting-row__pill--done')?.textContent ?? null,
        };
      }),
    };
  });

  expect(report.scrollWidth).toBeLessThanOrEqual(report.innerWidth + 1);
  expect(report.rows).toHaveLength(4);

  const byTitle = new Map(report.rows.map((row) => [row.title, row]));
  const long = byTitle.get(longTitle)!;
  const testMeeting = byTitle.get('Test meeting')!;
  const done = byTitle.get('Completed roof survey')!;
  const upcoming = byTitle.get('Zelo Roller Door')!;

  for (const row of report.rows) {
    // The title owns a real column and never wraps per character.
    expect(row.titleWidth, row.title).toBeGreaterThanOrEqual(180);
    expect(row.lines, row.title).toBeLessThanOrEqual(3);
    expect(row.titleWidth, row.title).toBeGreaterThan(row.titleHeight);
    expect(row.overflowWrap, row.title).not.toBe('anywhere');
    expect(row.wordBreak, row.title).toBe('normal');
    expect(row.whiteSpace, row.title).toBe('normal');
    // The meta line sits under the title, on its own row, with no overlap.
    expect(row.overlapY, row.title).toBeLessThanOrEqual(0.5);
    if (row.overlapY > 0.5) expect(row.overlapX, row.title).toBeLessThanOrEqual(0);
    expect(row.glanceTop, row.title).toBeGreaterThanOrEqual(row.titleBottom - 0.5);
    expect(row.glanceWidth, row.title).toBeGreaterThanOrEqual(180);
    expect(row.rowOverflow, row.title).toBeLessThanOrEqual(1);
  }

  // A short title stays a single line with room to spare.
  expect(testMeeting.lines).toBe(1);
  expect(testMeeting.metaText).toContain('Yesterday · No fixed time');
  expect(testMeeting.metaText).toContain('Not marked done');
  expect(testMeeting.openPill).toBe('Not marked done');

  // A long title wraps across lines, not into a one-character column.
  expect(long.lines).toBeGreaterThanOrEqual(2);
  expect(long.lines).toBeLessThanOrEqual(3);
  expect(long.titleWidth).toBeGreaterThan(200);

  // Done records read as done; upcoming ones carry no status pill.
  expect(done.donePill).toBe('Done');
  expect(done.openPill).toBeNull();
  expect(upcoming.donePill).toBeNull();
  expect(upcoming.openPill).toBeNull();
  expect(upcoming.metaText).toContain('Wed · 10:00');
});
