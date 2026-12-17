import { test, expect, type Page, type Route } from '@playwright/test';
import { preparePage, TEST_USER_ID } from './support/session';
import { stubBackend, gotoSurface, settle, settleChrome, REST_FIXTURES } from './support/app';
import { JOB_ASHWORTH, JOB_BRAMBLE } from './fixtures/data';

/**
 * Batch 6 — Meetings audit.
 *
 * Covers the Meetings list, detail More sheets, the calendar panel under
 * Connections & files, the Calendar connections UI that touches meetings, and
 * the export review dialog at 360 × 800, 360 × 640 and 1440 × 900 in light and
 * dark.
 */

const DETAIL_ID = 'm2000000-0000-4000-8000-000000000001';
const USER_ID = TEST_USER_ID;
const CREATED = '2026-02-24T09:00:00.000Z';
const UPDATED = '2026-03-02T09:05:00.000Z';
const CONNECTION_ID = 'c2000000-0000-4000-8000-000000000001';

const baseMeetings = (REST_FIXTURES as unknown as Record<string, Array<Record<string, unknown>>>).meetings;
const LIST_MEETINGS = baseMeetings.map((row, index) => ({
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

const CALENDAR_EVENTS = [
  {
    id: 'e2000000-0000-4000-8000-000000000001',
    user_id: USER_ID,
    connection_id: CONNECTION_ID,
    provider: 'google',
    calendar_id: 'cal-work',
    provider_event_id: 'e1',
    title: 'Supplier call',
    start_at: '2026-03-02T10:00:00.000Z',
    end_at: '2026-03-02T11:00:00.000Z',
    all_day: false,
    location: 'Bristol depot',
    description: null,
    status: 'confirmed',
    source_url: null,
    last_modified: null,
    created_at: CREATED,
    updated_at: CREATED,
  },
];

const CALL_MEETING = {
  id: DETAIL_ID,
  user_id: USER_ID,
  text: 'Supplier call — oak worktops',
  duration_mins: 30,
  start_time: '2026-03-02T09:30:00.000Z',
  source: 'manual',
  created_at: CREATED,
  job_id: JOB_ASHWORTH,
  location_text: null,
  lat: null,
  lng: null,
  notes: 'Free-form note: confirm the finish before ordering.',
  summary: null,
  kind: 'call',
  status: 'scheduled',
  details: {
    brief: 'Confirm the oak worktop lead time and the delivery slot.',
    phone: '+44 7700 900123',
    joinUrl: 'https://meet.example.com/oak-worktops',
  },
  updated_at: CREATED,
};

const APPOINTMENT_MEETING = {
  ...CALL_MEETING,
  text: 'Dentist check-up',
  kind: 'appointment',
  duration_mins: 30,
  location_text: '12 Milsom Street, Bath',
  job_id: JOB_BRAMBLE,
  details: {
    brief: 'Ask about the crown and the sensitivity on the left side.',
    arrivalWindow: '09:20–09:30',
    travelNote: 'Leave by 08:55; metered parking on Milsom Street.',
    accessNote: 'Ring the bell for the first-floor surgery.',
  },
};

function detailTables(meeting: Record<string, unknown>) {
  return {
    meetings: [meeting],
    meeting_participants: [
      { id: 'pp1000000-0000-4000-8000-000000000001', user_id: USER_ID, meeting_id: DETAIL_ID, name: 'Jamie', created_at: CREATED },
    ],
    meeting_observations: [
      { id: 'oo1000000-0000-4000-8000-000000000001', user_id: USER_ID, meeting_id: DETAIL_ID, text: 'Jamie confirmed the oak worktop arrives Friday morning.', captured_at: '2026-03-02T09:01:00.000Z', created_at: '2026-03-02T09:01:00.000Z' },
    ],
    meeting_decisions: [
      { id: 'dd1000000-0000-4000-8000-000000000001', user_id: USER_ID, meeting_id: DETAIL_ID, text: 'Use the satin finish on the worktops.', created_at: '2026-03-02T09:02:00.000Z' },
    ],
    meeting_actions: [
      { id: 'aa1000000-0000-4000-8000-000000000001', user_id: USER_ID, meeting_id: DETAIL_ID, text: 'Send the revised quote to Jamie.', task_id: null, created_at: '2026-03-02T09:03:00.000Z' },
    ],
    meeting_media: [],
    job_folders: [],
    job_media: [],
  };
}

async function audit(page: Page) {
  await page.waitForTimeout(250);
  return page.evaluate(() => {
    const roots = new Set<HTMLElement>();
    const visibleDialogs = Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"]')).filter((el) => {
      const style = window.getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0;
    });
    if (visibleDialogs.length) visibleDialogs.forEach((el) => roots.add(el));
    else document.querySelectorAll<HTMLElement>('#main-content, .desk-workspace').forEach((el) => roots.add(el));
    if (!roots.size) roots.add(document.body);
    const seenEls = new Set<Element>();
    const all: Element[] = [];
    roots.forEach((root) => root.querySelectorAll('*').forEach((el) => { if (!seenEls.has(el)) { seenEls.add(el); all.push(el); } }));
    const visible = (el: Element) => {
      const style = window.getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      return style.display !== 'none' && style.visibility !== 'hidden' && parseFloat(style.opacity || '1') > 0 && rect.width > 0 && rect.height > 0;
    };
    const describe = (el: Element) => {
      const r = el.getBoundingClientRect();
      return {
        tag: el.tagName.toLowerCase(),
        cls: typeof el.className === 'string' ? el.className : '',
        name: (el.getAttribute('aria-label') || el.textContent?.trim().replace(/\s+/g, ' ').slice(0, 60) || el.getAttribute('placeholder') || el.getAttribute('type') || ''),
        w: Math.round(r.width * 10) / 10,
        h: Math.round(r.height * 10) / 10,
        x: Math.round(r.left * 10) / 10,
        y: Math.round(r.top * 10) / 10,
      };
    };
    const targets = Array.from(new Set(all.flatMap((el) => Array.from(el.querySelectorAll<HTMLElement>('a[href], button, input:not([type="hidden"]), select, textarea, summary, [role="button"], [role="menuitem"], [role="option"]')))))
      .filter((el) => !el.closest('.app-sidebar, .desk-sidebar, .desk-product-nav, .instrument-dock, [data-instrument-dock]'))
      .filter(visible);
    const withPseudo = (el: Element) => {
      const isCheck = el.matches('input[type="checkbox"], input[type="radio"]');
      const label = isCheck ? el.closest('label') : null;
      const rect = (label ?? el).getBoundingClientRect();
      const pseudo = window.getComputedStyle(el, '::after');
      const pw = pseudo.content && pseudo.content !== 'none' ? Math.max(parseFloat(pseudo.width) || 0, parseFloat(pseudo.minWidth) || 0) : 0;
      const ph = pseudo.content && pseudo.content !== 'none' ? Math.max(parseFloat(pseudo.height) || 0, parseFloat(pseudo.minHeight) || 0) : 0;
      return { w: Math.max(rect.width, pw), h: Math.max(rect.height, ph) };
    };
    const short = targets
      .map((el) => {
        const desc = describe(el);
        const hit = withPseudo(el);
        return { ...desc, hitW: Math.round(hit.w), hitH: Math.round(hit.h) };
      })
      .filter((item) => item.hitW < 43.5 || item.hitH < 43.5);

    const edgeTargets = targets
      .filter((el) => !el.closest('.surface-date-carousel, .calendar-week__scroll'))
      .map((el) => describe(el))
      .filter((item) => item.tag !== 'select' && (item.x < 0 || item.x + item.w > window.innerWidth + 0.5));

    const clipped = all
      .filter((el) => ['H1', 'H2', 'H3', 'P', 'SPAN', 'DD', 'DT', 'STRONG', 'A', 'BUTTON', 'LABEL', 'SMALL', 'CODE', 'LI', 'TIME'].includes(el.tagName))
      .filter(visible)
      .filter((el) => {
        const rect = el.getBoundingClientRect();
        if (rect.width <= 1 || rect.height <= 1) return false;
        const style = window.getComputedStyle(el);
        const hiddenX = ['hidden', 'clip', 'auto', 'scroll'].includes(style.overflowX);
        return hiddenX && el.scrollWidth > el.clientWidth + 1 && el.textContent?.trim();
      })
      .map((el) => {
        const d = describe(el);
        return { ...d, clientW: el.clientWidth, scrollW: el.scrollWidth, textOverflow: getComputedStyle(el).textOverflow, whiteSpace: getComputedStyle(el).whiteSpace };
      });

    const fields = Array.from(new Set(all.flatMap((el) => Array.from(el.querySelectorAll<HTMLElement>('input:not([type="hidden"]), select, textarea')))))
      .filter(visible)
      .map((el) => {
        const style = window.getComputedStyle(el);
        const control = el as HTMLInputElement;
        const label = control.labels?.[0]?.textContent?.trim().replace(/\s+/g, ' ').slice(0, 70) || el.getAttribute('aria-label') || '';
        const isCheck = el.matches('input[type="checkbox"], input[type="radio"]');
        return {
          ...describe(el),
          label,
          border: isCheck || (style.borderTopStyle !== 'none' && parseFloat(style.borderTopWidth) >= 1) || (style.borderRightStyle !== 'none' && parseFloat(style.borderRightWidth) >= 1) || (style.borderBottomStyle !== 'none' && parseFloat(style.borderBottomWidth) >= 1) || (style.borderLeftStyle !== 'none' && parseFloat(style.borderLeftWidth) >= 1),
          bg: style.backgroundColor,
        };
      });

    const unstyledButtons = targets
      .filter((el) => el.tagName === 'BUTTON')
      .filter((el) => {
        const s = window.getComputedStyle(el);
        if (el.matches('.btn-text, .meeting-export-history-toggle, .export-save-files, .desk-meetings-register__filters button, .desk-meetings-register__date > button, .desk-meeting-navigator__sections button, .desk-meeting-inspector__tabs button, .commitment-more-row, .commitment-outcome-row, .calendar-connections__toggle, .export-select-row, .export-chip, .segmented-btn, .meeting-calendar-panel__row select')) return false;
        const hasBorder = (s.borderTopStyle !== 'none' && parseFloat(s.borderTopWidth) >= 1) || (s.borderRightStyle !== 'none' && parseFloat(s.borderRightWidth) >= 1) || (s.borderBottomStyle !== 'none' && parseFloat(s.borderBottomWidth) >= 1) || (s.borderLeftStyle !== 'none' && parseFloat(s.borderLeftWidth) >= 1);
        return !hasBorder && s.backgroundColor === 'rgba(0, 0, 0, 0)';
      })
      .map(describe);

    const dialogs = Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"]')).filter(visible).map((el) => {
      const r = el.getBoundingClientRect();
      return { name: el.getAttribute('aria-label') || el.getAttribute('aria-labelledby'), left: Math.round(r.left), top: Math.round(r.top), right: Math.round(r.right), bottom: Math.round(r.bottom), iw: window.innerWidth, ih: window.innerHeight };
    });

    return {
      innerWidth: window.innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
      targetCount: targets.length,
      short,
      edgeTargets,
      clipped,
      unlabeled: fields.filter((f) => !f.label),
      borderless: fields.filter((f) => !f.border),
      unstyledButtons,
      dialogs,
    };
  });
}

async function expectAuditRules(page: Page, label: string) {
  const report = await audit(page);
  expect(report.scrollWidth, `${label} horizontal overflow`).toBeLessThanOrEqual(report.innerWidth + 1);
  expect(report.short, `${label} short targets`).toEqual([]);
  expect(report.edgeTargets, `${label} offscreen targets`).toEqual([]);
  expect(report.clipped, `${label} clipped text`).toEqual([]);
  expect(report.unlabeled, `${label} fields without labels`).toEqual([]);
  expect(report.borderless, `${label} fields without borders`).toEqual([]);
  expect(report.unstyledButtons, `${label} unstyled buttons`).toEqual([]);
  expect(
    report.dialogs.filter((d) => d.left < 0 || d.top < 0 || d.right > d.iw || d.bottom > d.ih),
    `${label} dialogs outside screen`
  ).toEqual([]);
  return report;
}

async function focusAudit(page: Page, label: string) {
  await page.evaluate(() => {
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]');
    const root = dialog || document.querySelector<HTMLElement>('.desk-workspace') || document.querySelector<HTMLElement>('#main-content') || document.body;
    if (!root.hasAttribute('tabindex')) root.setAttribute('tabindex', '-1');
    root.focus();
  });
  const seen = new Set<string>();
  const failures: unknown[] = [];
  for (let i = 0; i < 30; i += 1) {
    await page.keyboard.press('Tab');
    const info = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      if (!el || el === document.body || !el.closest('#main-content, .desk-workspace, [role="dialog"]')) return null;
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return null;
      const style = window.getComputedStyle(el);
      const pseudoIndicator = ['::before', '::after'].some((pseudo) => {
        const p = window.getComputedStyle(el, pseudo);
        if (!p.content || p.content === 'none') return false;
        const hasOutline = p.outlineStyle !== 'none' && parseFloat(p.outlineWidth) > 0;
        const hasShadow = p.boxShadow !== 'none';
        const hasBg = p.backgroundColor !== 'rgba(0, 0, 0, 0)' && p.backgroundColor !== 'transparent';
        return hasOutline || hasShadow || hasBg;
      });
      return {
        key: `${el.tagName}:${typeof el.className === 'string' ? el.className : ''}:${el.getAttribute('aria-label') || el.textContent?.trim().slice(0, 30)}`,
        name: el.getAttribute('aria-label') || el.textContent?.trim().slice(0, 40) || el.tagName,
        cls: typeof el.className === 'string' ? el.className : '',
        focusVisible: el.matches(':focus-visible'),
        outlineStyle: style.outlineStyle,
        outlineWidth: style.outlineWidth,
        boxShadow: style.boxShadow,
        pseudoIndicator,
      };
    });
    if (!info) continue;
    if (seen.has(info.key)) break;
    seen.add(info.key);
    if (!info.focusVisible || (info.outlineStyle === 'none' && info.boxShadow === 'none' && !info.pseudoIndicator)) failures.push(info);
  }
  await page.evaluate(() => window.scrollTo(0, 0));
  expect(seen.size, `${label} keyboard focus reach`).toBeGreaterThan(0);
  expect(failures, `${label} focus indicator`).toEqual([]);
}

async function openDetail(page: Page, meeting: Record<string, unknown>, options: { width?: number; height?: number; theme?: 'light' | 'dark'; beforeGoto?: (page: Page) => Promise<void> } = {}) {
  const { width = 360, height = 800, theme = 'light', beforeGoto } = options;
  await page.setViewportSize({ width, height });
  await stubBackend(page, detailTables(meeting));
  await preparePage(page, theme);
  if (beforeGoto) await beforeGoto(page);
  await gotoSurface(page, `/app/meetings/${DETAIL_ID}`);
  await expect(page.locator('.commitment-brief')).toBeVisible({ timeout: 20_000 });
  await settleChrome(page, true);
  await settle(page);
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
/* Meetings list                                                      */
/* ------------------------------------------------------------------ */

for (const theme of ['light', 'dark'] as const) {
  for (const viewport of [
    { name: '360x800', width: 360, height: 800 },
    { name: '360x640', width: 360, height: 640 },
    { name: '1440x900', width: 1440, height: 900 },
  ]) {
    test(`list audit ${viewport.name} ${theme}`, async ({ page }) => {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await stubBackend(page, { meetings: LIST_MEETINGS, calendar_events: CALENDAR_EVENTS });
      await preparePage(page, theme);
      await gotoSurface(page, '/app/meetings');
      await expect(page.locator('body')).toContainText('Survey with the Bramble builder');
      await settleChrome(page, true);
      await expectAuditRules(page, `Meetings list ${viewport.name} ${theme}`);
      await focusAudit(page, `Meetings list ${viewport.name} ${theme}`);
      await expect(page).toHaveScreenshot(`meetings-list-${viewport.name}-${theme}.png`);
    });
  }
}

test('list filters, search, date and external calendar stay usable', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await stubBackend(page, { meetings: LIST_MEETINGS, calendar_events: CALENDAR_EVENTS });
  await preparePage(page, 'light');
  await gotoSurface(page, '/app/meetings');
  await expect(page.locator('body')).toContainText('Survey with the Bramble builder');
  await settleChrome(page, true);

  await expect(page.getByRole('region', { name: 'External calendar commitments' })).toContainText('Supplier call');
  await page.getByRole('tab', { name: /Past/ }).click();
  await expect(page.getByRole('region', { name: 'External calendar commitments' })).toHaveCount(0);
  await page.getByRole('tab', { name: /All/ }).click();

  await page.getByLabel('Search meetings').fill('nothing matches this');
  await expect(page.getByText('Nothing in this view')).toBeVisible();
  await expectAuditRules(page, 'Meetings filtered empty');
  await page.getByLabel('Search meetings').fill('');
  await expect(page.locator('body')).toContainText('Survey with the Bramble builder');
});

test('list empty and error states fit and offer recovery', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await stubBackend(page, { meetings: [], calendar_events: [] });
  await preparePage(page, 'light');
  await gotoSurface(page, '/app/meetings');
  await expect(page.getByText('No conversations yet')).toBeVisible();
  await expectAuditRules(page, 'Meetings empty');

  await page.route('**/rest/v1/meetings**', async (route) => {
    if (route.request().method() === 'GET') {
      return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ message: 'failed' }) });
    }
    return route.fallback();
  });
  await gotoSurface(page, '/app/meetings');
  const retry = page.getByRole('button', { name: /Meetings couldn't load/ });
  await expect(retry).toBeVisible();
  await expectAuditRules(page, 'Meetings error');
});

/* ------------------------------------------------------------------ */
/* Detail More sheets and calendar panel                              */
/* ------------------------------------------------------------------ */

for (const theme of ['light', 'dark'] as const) {
  test(`detail More sheets audit ${theme}`, async ({ page }) => {
    test.setTimeout(180_000);
    for (const viewport of [
      { name: '360x800', width: 360, height: 800 },
      { name: '360x640', width: 360, height: 640 },
    ]) {
      await openDetail(page, CALL_MEETING, { width: viewport.width, height: viewport.height, theme });
      await expectAuditRules(page, `Detail ${viewport.name} ${theme}`);
      await focusAudit(page, `Detail ${viewport.name} ${theme}`);

      for (const row of ['Call notes', 'Follow-ups', 'Connections & files', 'Free notes', 'Share & export', 'Delete commitment']) {
        const dialog = await openMoreRow(page, row);
        await expectAuditRules(page, `${row} sheet ${viewport.name} ${theme}`);
        await expect(dialog.getByRole('button', { name: 'Close' })).toBeVisible();
        await closeDialog(page);
      }
    }
  });
}

test('detail appointment People row and desktop inspector More audit', async ({ page }) => {
  await openDetail(page, APPOINTMENT_MEETING, { width: 360, height: 640, theme: 'dark' });
  const dialog = await openMoreRow(page, 'People');
  await expectAuditRules(page, 'People sheet');
  await closeDialog(page);

  await openDetail(page, CALL_MEETING, { width: 1440, height: 900, theme: 'dark' });
  await page.getByRole('tab', { name: 'More' }).click();
  await expect(page.locator('#commitment-inspector-panel')).toContainText('Connections & files');
  await expectAuditRules(page, 'Desktop inspector More');
  await focusAudit(page, 'Desktop inspector More');
});

async function stubCalendarPanel(page: Page, state: {
  calendars?: Array<{ id: string; name: string; is_default: boolean }>;
  link?: { provider_event_id?: string; provider_calendar_id: string; link_state: string; last_pushed_hash: string } | null;
  pendingReview?: { id: string; state: string; kind: string; remote_snapshot: { title: string; start: string; end: string; status: string } } | null;
  failLoad?: boolean;
  failPush?: boolean;
}) {
  let link = state.link ?? null;
  let pendingReview = state.pendingReview ?? null;
  await page.route('**/api/calendar/meetings/*', async (route) => {
    const req = route.request();
    if (req.method() === 'GET') {
      if (state.failLoad) {
        return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'Could not load calendar status.' }) });
      }
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          calendars: state.calendars ?? [{ id: 'cal-work', name: 'Work', is_default: true }],
          link,
          pendingReview,
        }),
      });
    }
    if (state.failPush) {
      return route.fulfill({ status: 502, contentType: 'application/json', body: JSON.stringify({ error: 'Google Calendar did not answer. Try again.' }) });
    }
    const body = req.postDataJSON?.() as { action?: string } | undefined;
    if (body?.action === 'push') {
      link = { provider_event_id: 'evt-1', provider_calendar_id: 'cal-work', link_state: 'linked', last_pushed_hash: 'hash-1' };
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, status: 'linked', message: 'Sent to Google Calendar. Later Dokkit edits stay local until you choose Update Google.' }) });
    }
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, status: 'updated', message: 'Google Calendar updated.' }) });
  });
  await page.route('**/api/calendar/reviews', async (route) => {
    if (route.request().method() === 'POST') {
      pendingReview = null;
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, status: 'applied' }) });
    }
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ reviews: [] }) });
  });
}

test('calendar panel: no calendars, preview and send, linked update, review and error', async ({ page }) => {
  // No calendars.
  await openDetail(page, CALL_MEETING, {
    width: 360,
    height: 800,
    theme: 'light',
    beforeGoto: async (target) => stubCalendarPanel(target, { calendars: [] }),
  });
  let dialog = await openMoreRow(page, 'Connections & files');
  await expect(dialog).toContainText('Connect Google Calendar in Settings → Connections first.');
  await expectAuditRules(page, 'Calendar panel no calendars');
  await closeDialog(page);

  // Preview and send, then linked state and update.
  await openDetail(page, CALL_MEETING, {
    width: 360,
    height: 800,
    theme: 'light',
    beforeGoto: async (target) => stubCalendarPanel(target, {}),
  });
  dialog = await openMoreRow(page, 'Connections & files');
  await expect(dialog.getByLabel('Google calendar')).toBeVisible();
  await dialog.getByRole('button', { name: 'Preview and send' }).click();
  await expect(dialog.getByRole('group', { name: 'Confirm calendar change' })).toContainText('Send this meeting to Google');
  await expectAuditRules(page, 'Calendar panel preview');
  await dialog.getByRole('button', { name: 'Confirm' }).click();
  await expect(dialog.locator('.meeting-calendar-panel').getByRole('status')).toContainText('Sent to Google Calendar.');
  await expect(dialog.getByRole('button', { name: 'Preview and update Google' })).toBeVisible();
  await expectAuditRules(page, 'Calendar panel linked');
  await dialog.getByRole('button', { name: 'Preview and update Google' }).click();
  await expect(dialog.getByRole('group', { name: 'Confirm calendar change' })).toContainText('Update the Google event');
  await dialog.getByRole('button', { name: 'Confirm' }).click();
  await expect(dialog.locator('.meeting-calendar-panel').getByRole('status')).toContainText('Google Calendar updated.');
  await closeDialog(page);

  // Pending review with confirm.
  await openDetail(page, CALL_MEETING, {
    width: 360,
    height: 800,
    theme: 'dark',
    beforeGoto: async (target) => stubCalendarPanel(target, {
      link: { provider_event_id: 'evt-1', provider_calendar_id: 'cal-work', link_state: 'linked', last_pushed_hash: 'hash-1' },
      pendingReview: { id: 'rev-1', state: 'pending', kind: 'remote_changed', remote_snapshot: { title: 'Supplier call — moved', start: '2026-03-02T11:00:00.000Z', end: '2026-03-02T11:30:00.000Z', status: 'confirmed' } },
    }),
  });
  dialog = await openMoreRow(page, 'Connections & files');
  await expect(dialog.getByRole('group', { name: 'Google change review' })).toContainText('Google changed this event');
  await expectAuditRules(page, 'Calendar panel review');
  page.once('dialog', (prompt) => void prompt.dismiss());
  await dialog.getByRole('button', { name: 'Use Google version' }).click();
  await expect(dialog.getByRole('group', { name: 'Google change review' })).toBeVisible();
  page.once('dialog', (prompt) => void prompt.accept());
  await dialog.getByRole('button', { name: 'Keep Dokkit' }).click();
  await expect(dialog.locator('.meeting-calendar-panel').getByRole('status')).toContainText('Google updated to match Dokkit.');
  await closeDialog(page);

  // Load error must be visible, not silent.
  await openDetail(page, CALL_MEETING, {
    width: 360,
    height: 800,
    theme: 'light',
    beforeGoto: async (target) => stubCalendarPanel(target, { failLoad: true }),
  });
  dialog = await openMoreRow(page, 'Connections & files');
  await expect(dialog.getByRole('alert')).toContainText('Could not load calendar status.');
  await expectAuditRules(page, 'Calendar panel load error');
  await closeDialog(page);

  // Push error.
  await openDetail(page, CALL_MEETING, {
    width: 360,
    height: 800,
    theme: 'light',
    beforeGoto: async (target) => stubCalendarPanel(target, { failPush: true }),
  });
  dialog = await openMoreRow(page, 'Connections & files');
  await dialog.getByRole('button', { name: 'Preview and send' }).click();
  await dialog.getByRole('button', { name: 'Confirm' }).click();
  await expect(dialog.getByRole('alert')).toContainText('Google Calendar did not answer.');
  await expectAuditRules(page, 'Calendar panel push error');
});

/* ------------------------------------------------------------------ */
/* All kinds and clock states across the remaining sizes and themes   */
/* ------------------------------------------------------------------ */

const KIND_CASES: Array<{ name: string; meeting: Record<string, unknown> }> = [
  { name: 'appointment', meeting: APPOINTMENT_MEETING },
  { name: 'meeting', meeting: { ...CALL_MEETING, kind: 'meeting', text: 'Survey with the Bramble builder', details: { brief: 'Walk the bathroom and confirm the soil pipe run.' } } },
  { name: 'call', meeting: CALL_MEETING },
  { name: 'inspection', meeting: { ...CALL_MEETING, kind: 'inspection', text: 'Site inspection — Holloway extension', location_text: '14 Elm Lane, Keynsham', details: { brief: 'Check the steel beam seating.', arrivalWindow: '09:15–09:30', accessNote: 'Side gate code 4412.' } } },
  { name: 'event', meeting: { ...CALL_MEETING, kind: 'event', text: 'Bath builders breakfast', job_id: null, details: { brief: 'Short talk on retrofit insulation.' } } },
  { name: 'booking', meeting: { ...CALL_MEETING, kind: 'booking', text: 'Van service — Ford Transit', job_id: null, details: { reference: 'BVC-48217', provider: 'Bath Van Centre', cost: '£240', bookingUrl: 'https://book.example.com/bvc-48217' } } },
  { name: 'other', meeting: { ...CALL_MEETING, kind: 'other', text: 'Collect the reordered loft hatch', details: { brief: 'Bring the van and the delivery note.' } } },
];

test('detail kinds audit at 360x640 and 1440 dark', async ({ page }) => {
  test.setTimeout(240_000);
  for (const item of KIND_CASES) {
    for (const options of [
      { width: 360, height: 640, theme: 'light' as const },
      { width: 360, height: 640, theme: 'dark' as const },
      { width: 1440, height: 900, theme: 'dark' as const },
    ]) {
      await openDetail(page, item.meeting, options);
      await expectAuditRules(page, `Detail kind ${item.name} ${options.width}x${options.height} ${options.theme}`);
    }
  }
});

const CLOCK_CASES: Array<{ name: string; overrides: Record<string, unknown> }> = [
  { name: 'upcoming', overrides: { status: 'scheduled', start_time: '2026-03-02T09:30:00.000Z' } },
  { name: 'now', overrides: { status: 'scheduled', start_time: '2026-03-02T08:50:00.000Z' } },
  { name: 'past', overrides: { status: 'scheduled', start_time: '2026-03-02T08:00:00.000Z' } },
  { name: 'done', overrides: { status: 'completed', start_time: '2026-03-02T08:00:00.000Z' } },
  { name: 'no-show', overrides: { status: 'no_show', start_time: '2026-03-02T08:00:00.000Z' } },
  { name: 'tentative', overrides: { status: 'tentative', start_time: '2026-03-02T09:30:00.000Z' } },
  { name: 'unscheduled', overrides: { status: 'scheduled', start_time: null } },
  { name: 'cancelled', overrides: { status: 'cancelled', start_time: '2026-03-02T09:30:00.000Z' } },
];

test('detail clock states audit at 360x640 and 1440 in both themes', async ({ page }) => {
  test.setTimeout(240_000);
  for (const item of CLOCK_CASES) {
    for (const options of [
      { width: 360, height: 640, theme: 'light' as const },
      { width: 360, height: 640, theme: 'dark' as const },
      { width: 1440, height: 900, theme: 'light' as const },
      { width: 1440, height: 900, theme: 'dark' as const },
    ]) {
      await openDetail(page, { ...CALL_MEETING, ...item.overrides }, options);
      await expectAuditRules(page, `Clock state ${item.name} ${options.width}x${options.height} ${options.theme}`);
    }
  }
});

/* ------------------------------------------------------------------ */
/* New meeting and Edit sheets                                        */
/* ------------------------------------------------------------------ */

test('New meeting and Edit sheets audit at 360x640 and 1440 dark', async ({ page }) => {
  test.setTimeout(180_000);
  for (const options of [
    { width: 360, height: 640, theme: 'light' as const },
    { width: 360, height: 640, theme: 'dark' as const },
    { width: 1440, height: 900, theme: 'dark' as const },
  ]) {
    await page.setViewportSize({ width: options.width, height: options.height });
    await stubBackend(page, { meetings: LIST_MEETINGS, calendar_events: CALENDAR_EVENTS });
    await preparePage(page, options.theme);
    await gotoSurface(page, '/app/meetings');
    await expect(page.locator('body')).toContainText('Survey with the Bramble builder');
    await settleChrome(page, true);
    if (options.width < 900) await page.locator('[data-testid="surface-capture-primary"]').click();
    else await page.locator('[data-testid="meetings-add-primary"]').click();
    const create = page.getByRole('dialog', { name: 'New meeting' });
    await expect(create).toBeVisible();
    await expectAuditRules(page, `New meeting ${options.width}x${options.height} ${options.theme}`);
    await create.getByRole('button', { name: 'Add meeting' }).click();
    await expect(create.getByRole('alert')).toContainText('Add a description');
    await expectAuditRules(page, `New meeting validation ${options.width}x${options.height} ${options.theme}`);
    await create.getByRole('button', { name: 'Close' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);

    await openDetail(page, CALL_MEETING, options);
    await page.locator('#meeting-brief').getByRole('button', { name: 'Edit' }).click();
    const edit = page.getByRole('dialog', { name: 'Edit commitment' });
    await expect(edit).toBeVisible();
    await expectAuditRules(page, `Edit commitment ${options.width}x${options.height} ${options.theme}`);
    await expect(edit.getByRole('button', { name: 'Save commitment' })).toBeVisible();
    await edit.getByRole('button', { name: 'Close' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  }
});

/* ------------------------------------------------------------------ */
/* Calendar connections UI touching meetings                          */
/* ------------------------------------------------------------------ */

function connectionsBackend() {
  const connection = {
    connection_id: CONNECTION_ID,
    provider: 'google',
    auth_kind: 'oauth',
    label: null,
    connected_email: 'owner@dokkit.test',
    sync: { state: 'synced', label: 'Synced', detail: 'Last synced less than a minute ago.', canRetry: false },
    calendars: [
      { id: 'cal-work', provider_calendar_id: 'work', name: 'Work', is_default: true, selected: true },
      { id: 'cal-family', provider_calendar_id: 'family', name: 'Family', is_default: false, selected: false },
    ],
  };
  const reviews = [
    {
      id: 'rev-1',
      meeting_id: DETAIL_ID,
      kind: 'remote_changed',
      state: 'pending',
      local_snapshot: { text: 'Supplier call — oak worktops', start_time: '2026-03-02T09:30:00.000Z', location_text: null },
      remote_snapshot: { title: 'Supplier call — moved', start: '2026-03-02T11:00:00.000Z', end: '2026-03-02T11:30:00.000Z', location: null, status: 'confirmed' },
    },
    {
      id: 'rev-2',
      meeting_id: DETAIL_ID,
      kind: 'remote_changed',
      state: 'applied',
      local_snapshot: { text: 'Dentist check-up', start_time: '2026-03-02T09:30:00.000Z', location_text: null },
      remote_snapshot: { title: 'Dentist check-up', start: '2026-03-02T09:30:00.000Z', end: '2026-03-02T10:00:00.000Z', location: null, status: 'confirmed' },
    },
  ];
  return { connection, reviews };
}

async function stubConnections(page: Page, backend = connectionsBackend(), options: { failLoad?: boolean } = {}) {
  await page.route(/\/api\/calendar\/connections(\?.*)?$/, async (route: Route) => {
    const req = route.request();
    if (req.method() === 'GET') {
      if (options.failLoad) {
        return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'Could not load calendar connections.' }) });
      }
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          connections: [backend.connection],
          google: { configured: true, redirectUri: 'https://www.dokkit.space/app/api/auth/google-calendar/callback' },
        }),
      });
    }
    if (req.method() === 'DELETE') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, message: 'Calendar disconnected.' }) });
    }
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, syncStatus: 'ok', synced: 1 }) });
  });
  await page.route(/\/api\/calendar\/reviews(\?.*)?$/, async (route: Route) => {
    if (route.request().method() === 'POST') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, status: 'applied' }) });
    }
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ reviews: backend.reviews }) });
  });
  await page.route(/\/api\/calendar\/calendars(\?.*)?$/, async (route: Route) => {
    if (route.request().method() === 'POST') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, syncStatus: 'ok', calendar: { id: 'cal-family', name: 'Family', is_default: false, selected: true } }) });
    }
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ connections: [{ connection_id: CONNECTION_ID, provider: 'google', connected_email: 'owner@dokkit.test', calendars: backend.connection.calendars }] }) });
  });
  await page.route(/\/api\/calendar\/feeds(\?.*)?$/, async (route: Route) => {
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true }) });
  });
  await page.route(/\/api\/calendar\/sync-now(\?.*)?$/, async (route: Route) => {
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, syncStatus: 'ok', synced: 1 }) });
  });
}

async function openConnections(page: Page, options: { width?: number; height?: number; theme?: 'light' | 'dark'; failLoad?: boolean } = {}) {
  const { width = 360, height = 800, theme = 'light', failLoad } = options;
  await page.setViewportSize({ width, height });
  await stubBackend(page, { meetings: LIST_MEETINGS, calendar_events: CALENDAR_EVENTS });
  await stubConnections(page, connectionsBackend(), { failLoad });
  await preparePage(page, theme);
  await gotoSurface(page, '/app/connections');
  await expect(page.locator('#calendar')).toBeVisible({ timeout: 20_000 });
  await settle(page);
}

for (const theme of ['light', 'dark'] as const) {
  for (const viewport of [
    { name: '360x800', width: 360, height: 800 },
    { name: '360x640', width: 360, height: 640 },
    { name: '1440x900', width: 1440, height: 900 },
  ]) {
    test(`calendar connections audit ${viewport.name} ${theme}`, async ({ page }) => {
      await openConnections(page, { width: viewport.width, height: viewport.height, theme });
      const section = page.locator('#calendar');
      await expect(section).toContainText('Google Calendar');
      await expect(section).toContainText('Changes to review');
      await expectAuditRules(page, `Calendar connections ${viewport.name} ${theme}`);
      await focusAudit(page, `Calendar connections ${viewport.name} ${theme}`);
      await section.scrollIntoViewIfNeeded();
      await expect(section).toHaveScreenshot(`calendar-connections-${viewport.name}-${theme}.png`);
    });
  }
}

test('calendar connections: toggles, feed validation, confirmations and error', async ({ page }) => {
  await openConnections(page, { width: 360, height: 800, theme: 'light' });
  const section = page.locator('#calendar');

  const family = section.getByRole('button', { name: /Family/ });
  await expect(family).toHaveAttribute('aria-pressed', 'false');
  await family.click();
  await expect(section.getByRole('status')).toContainText('Calendar selection saved and synced.');

  const addFeed = section.getByRole('button', { name: 'Add read-only feed' });
  await expect(addFeed).toBeDisabled();
  await section.getByLabel('Feed name').fill('iCloud family');
  await section.getByLabel('Feed address (HTTPS)').fill('https://example.com/family.ics');
  await expect(addFeed).toBeEnabled();
  await addFeed.click();
  await expect(section.getByRole('status')).toContainText('Calendar feed added.');

  page.once('dialog', (prompt) => void prompt.dismiss());
  await section.getByRole('button', { name: 'Disconnect' }).click();
  await expect(section.getByRole('button', { name: 'Disconnect' })).toBeVisible();
  page.once('dialog', (prompt) => void prompt.accept());
  await section.getByRole('button', { name: 'Disconnect' }).click();
  await expect(section.getByRole('status')).toContainText('Calendar disconnected.');

  page.once('dialog', (prompt) => void prompt.accept());
  await section.getByRole('button', { name: 'Use Google version' }).click();
  await expect(section.getByRole('status')).toContainText('Google version applied to the Dokkit meeting.');

  await openConnections(page, { width: 360, height: 640, theme: 'dark', failLoad: true });
  await expect(page.locator('#calendar').getByRole('alert')).toContainText('Could not load calendar connections.');
  await expectAuditRules(page, 'Calendar connections error');
});

/* ------------------------------------------------------------------ */
/* Export review dialog                                               */
/* ------------------------------------------------------------------ */

for (const theme of ['light', 'dark'] as const) {
  for (const viewport of [
    { name: '360x800', width: 360, height: 800 },
    { name: '360x640', width: 360, height: 640 },
    { name: '1440x900', width: 1440, height: 900 },
  ]) {
    test(`export review audit ${viewport.name} ${theme}`, async ({ page }) => {
      await openDetail(page, CALL_MEETING, { width: viewport.width, height: viewport.height, theme });
      if (viewport.width < 900) {
        const dialog = await openMoreRow(page, 'Share & export');
        await dialog.getByRole('button', { name: 'Export' }).click();
      } else {
        await page.getByRole('tab', { name: 'More' }).click();
        await page.locator('#commitment-inspector-panel').getByRole('button', { name: 'Export' }).click();
      }
      const review = page.getByRole('dialog', { name: 'Review export' });
      await expect(review).toBeVisible();
      await expectAuditRules(page, `Export review ${viewport.name} ${theme}`);
      await focusAudit(page, `Export review ${viewport.name} ${theme}`);
      await expect(review).toHaveScreenshot(`export-review-${viewport.name}-${theme}.png`);
    });
  }
}

test('export review can be closed and disables Generate with nothing selected', async ({ page }) => {
  await openDetail(page, CALL_MEETING, { width: 360, height: 640, theme: 'light' });
  const dialog = await openMoreRow(page, 'Share & export');
  await dialog.getByRole('button', { name: 'Export' }).click();
  const review = page.getByRole('dialog', { name: 'Review export' });
  await expect(review).toBeVisible();

  const generate = review.getByRole('button', { name: 'Generate export' });
  await expect(generate).toBeEnabled();
  for (const label of ['Participants', 'Notes', 'Observations', 'Decisions', 'Actions']) {
    await review.getByRole('button', { name: new RegExp(label) }).click();
  }
  await expect(review.getByText('Nothing selected yet')).toBeVisible();
  await expect(generate).toBeDisabled();
  const state = await generate.evaluate((el) => {
    const style = window.getComputedStyle(el);
    return { cursor: style.cursor, opacity: parseFloat(style.opacity) };
  });
  expect(state.cursor).toBe('not-allowed');
  expect(state.opacity).toBeLessThan(1);

  await review.getByRole('button', { name: 'Cancel' }).click();
  await expect(review).toHaveCount(0);
});
