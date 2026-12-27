import { test, expect, type Page } from '@playwright/test';
import { preparePage, TEST_USER_ID } from './support/session';
import { stubBackend, gotoSurface, settle, type RestFixtureOverrides } from './support/app';
import { installGate2Backend } from './support/gate2Backend';

const TODAY_MEETINGS = [
  {
    id: 'm1000000-0000-4000-8000-000000000010',
    user_id: TEST_USER_ID,
    text: 'Survey with the Bramble builder',
    kind: 'meeting',
    status: 'scheduled',
    duration_mins: 45,
    start_time: '2026-03-02T09:30:00.000Z',
    source: 'planned',
    job_id: 'a1000000-0000-4000-8000-000000000001',
    location_text: 'Bramble Close, Bath',
    lat: 51.3811,
    lng: -2.359,
    notes: null,
    updated_at: '2026-03-01T09:00:00.000Z',
  },
  {
    id: 'm1000000-0000-4000-8000-000000000011',
    user_id: TEST_USER_ID,
    text: 'Quote review — Ashworth',
    kind: 'meeting',
    status: 'scheduled',
    duration_mins: 30,
    start_time: '2026-03-02T14:00:00.000Z',
    source: 'planned',
    job_id: 'a1000000-0000-4000-8000-000000000002',
    location_text: 'Ashworth Road, Bath',
    lat: 51.3851,
    lng: -2.3645,
    notes: null,
    updated_at: '2026-03-01T09:00:00.000Z',
  },
];

const TODAY_SUBTASKS = [
  {
    id: 's1000000-0000-4000-8000-000000000001',
    user_id: TEST_USER_ID,
    task_id: 't1000000-0000-4000-8000-000000000003',
    text: 'Measure the stair nosing',
    mins: 10,
    done: false,
    order_index: 0,
    created_at: '2026-03-01T09:00:00.000Z',
  },
  {
    id: 's1000000-0000-4000-8000-000000000002',
    user_id: TEST_USER_ID,
    task_id: 't1000000-0000-4000-8000-000000000003',
    text: 'Confirm delivery day',
    mins: 5,
    done: true,
    order_index: 1,
    created_at: '2026-03-01T09:00:00.000Z',
  },
];

const MOBILITY_PAYLOAD = {
  assessment: {
    home: {
      status: 'feasible',
      totalDriveMins: 42,
      stops: [
        {
          stop: { id: 'task:t1000000-0000-4000-8000-000000000003', label: 'Order oak skirting', lat: 51.38, lng: -2.36 },
          arrivalAt: '2026-03-02T10:00:00.000Z',
          driveFromPreviousMins: 18,
          waitBeforeStartMins: 5,
          slackBeforeFixedStartMins: 12,
        },
        {
          stop: { id: 'meeting:m1000000-0000-4000-8000-000000000010', label: 'Survey with the Bramble builder', lat: 51.3811, lng: -2.359, fixedStartAt: '2026-03-02T09:30:00.000Z' },
          arrivalAt: '2026-03-02T09:10:00.000Z',
          driveFromPreviousMins: 24,
          waitBeforeStartMins: 0,
          slackBeforeFixedStartMins: 20,
        },
      ],
      unlocatedStopIds: [],
      unverifiedLegs: [],
      conflicts: [],
      notes: [],
    },
    office: {
      status: 'feasible',
      totalDriveMins: 30,
      stops: [
        {
          stop: { id: 'task:t1000000-0000-4000-8000-000000000003', label: 'Order oak skirting', lat: 51.38, lng: -2.36 },
          arrivalAt: '2026-03-02T09:50:00.000Z',
          driveFromPreviousMins: 10,
          waitBeforeStartMins: 0,
          slackBeforeFixedStartMins: 25,
        },
        {
          stop: { id: 'meeting:m1000000-0000-4000-8000-000000000010', label: 'Survey with the Bramble builder', lat: 51.3811, lng: -2.359, fixedStartAt: '2026-03-02T09:30:00.000Z' },
          arrivalAt: '2026-03-02T09:05:00.000Z',
          driveFromPreviousMins: 20,
          waitBeforeStartMins: 0,
          slackBeforeFixedStartMins: 15,
        },
      ],
      unlocatedStopIds: [],
      unverifiedLegs: [],
      conflicts: [],
      notes: [],
    },
    comparison: {
      travelDifferenceMins: 12,
      lowerTravelOption: 'office_based',
      homeBased: { feasible: true },
      officeBased: { feasible: true },
    },
  },
  missingAnchors: { home: false, office: false },
  workLocation: { preference: 'home', override: null, intended: 'home', source: 'weekday_preference', requiresUserChoice: true },
  routeAssumptions: { timeZone: 'Europe/London', departureAt: '2026-03-02T08:00:00.000Z', configuredWorkStart: '08:00' },
  unresolved: [{ id: 'task:t1000000-0000-4000-8000-000000000004', title: 'Call plumber about the leak', reason: 'No confirmed location.' }],
  pinnedStopIds: [],
  routeGeometry: {
    home: { encodedPolyline: '_p~iF~ps|U_ulLnnqC_mqNvxq`@', mapImageDataUrl: null },
    office: { encodedPolyline: '_p~iF~ps|U_ulLnnqC_mqNvxq`@', mapImageDataUrl: null },
  },
};

async function installFixtures(page: Page, overrides: RestFixtureOverrides = {}) {
  await stubBackend(page, { meetings: TODAY_MEETINGS, calendar_events: [], subtasks: TODAY_SUBTASKS, ...overrides });
  await page.route('**/api/mobility/day-assessment**', async (route) => {
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(MOBILITY_PAYLOAD) });
  });
  await page.route('**/api/teams**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/api/teams')) {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ teams: [{ teamId: 'team-1', teamName: 'Ashworth crew', role: 'owner' }] }) });
    }
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({}) });
  });
  await page.route('**/api/transitions/preview', async (route) => {
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ impacts: [], sequence: [], baselineStatusCounts: {}, projectedStatusCounts: {} }),
    });
  });
  await page.route('**/api/transitions/preview-transfer**', async (route) => {
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        impacts: [{ transitionId: 'tr-1', after: { from: { id: 'day-base' }, to: { id: 'm1000000-0000-4000-8000-000000000010' }, status: 'tight', slackMins: 5 } }],
        sequence: [{ id: 'm1000000-0000-4000-8000-000000000010', title: 'Survey with the Bramble builder' }],
        baselineStatusCounts: { clear: 1, tight: 0, conflict: 0, unverifiable: 0 },
        projectedStatusCounts: { clear: 0, tight: 1, conflict: 0, unverifiable: 0 },
      }),
    });
  });
}

async function audit(page: Page) {
  await page.waitForTimeout(200);
  return page.evaluate(() => {
    const roots = new Set<HTMLElement>();
    const visibleDialogs = Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"]')).filter((el) => {
      const style = window.getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0;
    });
    if (visibleDialogs.length) visibleDialogs.forEach((el) => roots.add(el));
    else document.querySelectorAll<HTMLElement>('#main-content, .post-stop-prompt').forEach((el) => roots.add(el));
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
    const targets = Array.from(new Set(all.flatMap((el) => Array.from(el.querySelectorAll<HTMLElement>('a[href], button, input:not([type="hidden"]), select, textarea, summary, [role="button"], [role="menuitem"]')))))
      .filter((el) => !el.closest('.app-sidebar, .app-header, .instrument-dock, [data-instrument-dock]'))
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
        if (el.matches('.btn-text, .ins-nav-dismiss, .sheet-dismiss, .today-period-board__task-row, .today-period-board__all-day-work-item, .today-day-object__task-mark-button, .today-day-object__region-focus, .today-day-object__reorder-mark, .today-period-board__commitment-edit, .subtask-check, .today-task-sheet__subtask-check, .reality-outcome, .estimate-suggestion-chip, .move-day-option, .surface-date-picker-day, .capture-batch-review-choice input')) return false;
        if (el.closest('.today-period-board__task-row, .today-day-object__task-mark, .today-period-board__commitment, .today-task-sheet__subtask, .surface-date-picker-grid')) return false;
        const hasBorder = (s.borderTopStyle !== 'none' && parseFloat(s.borderTopWidth) >= 1) || (s.borderRightStyle !== 'none' && parseFloat(s.borderRightWidth) >= 1) || (s.borderBottomStyle !== 'none' && parseFloat(s.borderBottomWidth) >= 1) || (s.borderLeftStyle !== 'none' && parseFloat(s.borderLeftWidth) >= 1);
        return !hasBorder && s.backgroundColor === 'rgba(0, 0, 0, 0)';
      })
      .map(describe);

    const disabled = targets.filter((el) => (el as HTMLButtonElement).disabled).map((el) => {
      const s = window.getComputedStyle(el);
      return { ...describe(el), opacity: s.opacity, cursor: s.cursor, bg: s.backgroundColor, color: s.color };
    });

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
      disabled,
      dialogs,
    };
  });
}

async function dropEmail(page: Page, eml: string) {
  await page.evaluate((content) => {
    const transfer = new DataTransfer();
    transfer.items.add(new File([content], 'message.eml', { type: 'message/rfc822' }));
    transfer.setData('text/plain', content);
    document.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: transfer }));
  }, eml);
}

const MISSING_BODY_EML = [
  'From: Sam Builder <sam@example.com>',
  'To: Site <site@example.com>',
  'Subject: New job: kitchen refit at 14 Elm',
  'Date: Mon, 2 Mar 2026 08:30:00 +0000',
  '',
].join('\n');

const FULL_EMAIL_EML = [
  'From: Sam Builder <sam@example.com>',
  'To: Site <site@example.com>',
  'Subject: New job: kitchen refit at 14 Elm',
  'Date: Mon, 2 Mar 2026 08:30:00 +0000',
  'MIME-Version: 1.0',
  'Content-Type: text/plain; charset=utf-8',
  'Content-Transfer-Encoding: 7bit',
  '',
  'New job: replace the kitchen at 14 Elm. Meeting on site tomorrow at 10am with Sam. Please bring the damp meter.',
  '',
].join('\n');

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
    const active = document.activeElement as HTMLElement | null;
    active?.blur();
    if (!document.body.hasAttribute('tabindex')) document.body.setAttribute('tabindex', '-1');
    document.body.focus();
  });
  const seen = new Set<string>();
  const failures: unknown[] = [];
  for (let i = 0; i < 26; i += 1) {
    await page.keyboard.press('Tab');
    const info = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      if (!el || el === document.body || !el.closest('#main-content, [role="dialog"]')) return null;
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return null;
      const style = window.getComputedStyle(el);
      return {
        key: `${el.tagName}:${typeof el.className === 'string' ? el.className : ''}:${el.getAttribute('aria-label') || el.textContent?.trim().slice(0, 30)}`,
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
    if (!info.focusVisible || (info.outlineStyle === 'none' && info.boxShadow === 'none')) failures.push(info);
  }
  await page.evaluate(() => window.scrollTo(0, 0));
  expect(seen.size, `${label} keyboard focus reach`).toBeGreaterThan(0);
  expect(failures, `${label} focus indicator`).toEqual([]);
}

async function expectDisabledControl(page: Page, selector: string, label: string) {
  const target = page.locator(selector).first();
  await expect(target, `${label} exists`).toBeVisible({ timeout: 5000 });
  const state = await target.evaluate((el) => {
    const style = window.getComputedStyle(el);
    return {
      disabled: Boolean((el as HTMLButtonElement).disabled),
      opacity: parseFloat(style.opacity),
      cursor: style.cursor,
    };
  });
  expect(state.disabled, `${label} disabled`).toBe(true);
  expect(state.cursor, `${label} disabled cursor`).toBe('not-allowed');
  expect(state.opacity, `${label} disabled opacity`).toBeLessThan(1);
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

function taskRow(page: Page, text: string) {
  return page.locator('.today-period-board__task-row').filter({ has: page.locator('.today-period-board__task-copy > strong', { hasText: text }) }).first();
}

async function openTaskSheet(page: Page, text: string) {
  const row = taskRow(page, text);
  await row.scrollIntoViewIfNeeded();
  await row.click();
  const sheet = page.locator('[data-testid="today-task-action-sheet"]');
  if (!(await sheet.isVisible().catch(() => false))) {
    await page.waitForTimeout(150);
    await row.click();
  }
  await sheet.waitFor({ timeout: 5000 });
}

const DIAL_SETTINGS = {
  user_id: TEST_USER_ID,
  work_start: '08:00',
  work_end: '16:00',
  work_days: [1, 2, 3, 4, 5],
  onboarded: true,
};

function dialTask(estimateMins: number, text: string) {
  return {
    id: 'd1000000-0000-4000-8000-000000000001',
    user_id: TEST_USER_ID,
    text,
    status: 'pending',
    source: 'planned',
    estimate_mins: estimateMins,
    logged_mins: 0,
    started_at: null,
    due_today: true,
    order_index: 0,
    created_at: '2026-03-01T09:00:00.000Z',
    surface_date: '2026-03-02',
    due_date: null,
    intended_time: null,
    location_text: null,
    lat: null,
    lng: null,
    requires_visit: null,
    drive_mins_to_next: 0,
    route_polyline: null,
    info: '',
    job_id: null,
    original_input: null,
    time_role: null,
    trigger_condition: null,
    team_offer_id: null,
    team_offer_acknowledged_at: null,
  };
}

function dayDialTrigger(page: Page) {
  return page.locator('.today-hero__dial:visible, .today-day-object-header__dial:visible').first();
}

async function openDayDial(page: Page) {
  await dayDialTrigger(page).click();
  const card = page.locator('.day-dial__card');
  await card.waitFor({ timeout: 5000 });
  await expect(card).toHaveCSS('transform', 'none');
  await page.waitForTimeout(100);
}

async function expectDayDialTargets(page: Page, label: string) {
  const handle = page.getByRole('slider', { name: 'Preview time in the workday' });
  if (await handle.isVisible().catch(() => false)) {
    const box = await handle.boundingBox();
    expect(box, `${label} handle box`).not.toBeNull();
    expect(box!.width, `${label} handle width`).toBeGreaterThanOrEqual(44);
    expect(box!.height, `${label} handle height`).toBeGreaterThanOrEqual(44);
  }
  const svgBox = await page.locator('.day-dial__svg').boundingBox();
  expect(svgBox, `${label} ring box`).not.toBeNull();
  const hitBandCssPx = (svgBox!.width / 280) * 44;
  expect(hitBandCssPx, `${label} ring hit band`).toBeGreaterThanOrEqual(43.5);
}

/** Audit the Day dial plus its Committed, Room and preview panels. */
async function auditDayDialState(page: Page, tag: string) {
  await openDayDial(page);
  await expectAuditRules(page, `${tag} daydial`);
  await expectDayDialTargets(page, `${tag} daydial`);

  for (const stat of ['Committed', 'Workday left', 'Room'] as const) {
    const button = page.locator('.day-dial__stat').filter({ hasText: stat }).first();
    const failingRoom = page.locator('.day-dial__stat[data-stat="room"]');
    const target = stat === 'Room' ? failingRoom : button;
    await target.click();
    await page.waitForTimeout(80);
    await expectAuditRules(page, `${tag} daydial-${stat.toLowerCase().replace(' ', '-')}`);
    if (stat === 'Workday left') {
      const nextFixed = page.getByRole('button', { name: /Preview next fixed commitment/ });
      if (await nextFixed.isVisible().catch(() => false)) {
        await nextFixed.click();
        await page.waitForTimeout(80);
        await expectAuditRules(page, `${tag} daydial-preview`);
        await page.getByRole('button', { name: 'Back to now' }).click();
        await page.waitForTimeout(80);
      } else {
        await page.getByRole('button', { name: 'Close details', exact: true }).click();
      }
    } else {
      await page.getByRole('button', { name: 'Close details', exact: true }).click();
    }
    await page.waitForTimeout(60);
  }
  await page.locator('.day-dial__close').click();
  await page.waitForTimeout(150);
}

async function closeDialogs(page: Page) {
  for (let i = 0; i < 5; i += 1) {
    const detailPane = page.getByRole('region', { name: 'Task detail' });
    if (await detailPane.isVisible().catch(() => false)) {
      const closeDetail = detailPane.getByRole('button', { name: 'Close' }).first();
      if (await closeDetail.isVisible().catch(() => false)) {
        await closeDetail.click({ force: true, timeout: 2000 }).catch(() => {});
        await page.waitForTimeout(200);
        continue;
      }
    }
    const dialog = page.locator('[role="dialog"]:visible').first();
    if (!(await dialog.isVisible().catch(() => false))) break;
    const dismiss = dialog.locator('.ins-nav-dismiss, .sheet-dismiss, button[aria-label="Close"]').first();
    if (await dismiss.isVisible().catch(() => false)) {
      await dismiss.click({ force: true, timeout: 2000 }).catch(() => {});
    } else {
      const fallback = dialog.getByRole('button', { name: /Return to editing|Keep editing|Back to Today|Cancel|Close/i }).first();
      if (await fallback.isVisible().catch(() => false)) await fallback.click({ force: true, timeout: 2000 }).catch(() => {});
      else await page.keyboard.press('Escape');
    }
    await page.waitForTimeout(250);
  }
}

for (const theme of ['light', 'dark'] as const) {
  test.describe(`today and capture audit (${theme})`, () => {
    for (const viewport of [{ name: '360x800', width: 360, height: 800 }, { name: '360x640', width: 360, height: 640 }, { name: '1440x900', width: 1440, height: 900 }]) {
    test(`audit states ${viewport.name}`, async ({ page }) => {
      test.setTimeout(200_000);
      await installFixtures(page);
      await preparePage(page, theme);
      {
        await page.setViewportSize({ width: viewport.width, height: viewport.height });
        const tag = `${theme} ${viewport.name}`;
        await gotoSurface(page, '/app');
        await page.locator('.today-period-board__task-row').first().waitFor({ timeout: 20000 });
        await expectAuditRules(page, `${tag} today`);

        // More tools
        const more = page.locator('.today-more-btn:visible, .today-tools-btn:visible').first();
        if (await more.count()) {
          await more.click();
          await page.waitForTimeout(250);
          await expectAuditRules(page, `${tag} tools`);
          const assess = page.getByRole('button', { name: /Daily mobility/ }).first();
          if (await assess.isVisible().catch(() => false)) {
            await assess.click();
            await page.locator('.daily-mobility-mode').first().waitFor({ timeout: 5000 }).catch(() => {});
            await page.waitForTimeout(250);
            await expectAuditRules(page, `${tag} mobility`);
          }
          await more.click().catch(() => {});
        }

        // Day dial on phone and desktop, including its panels and preview.
        await auditDayDialState(page, tag);

        // Task action sheet
        await openTaskSheet(page, 'Order oak skirting');
        await expectAuditRules(page, `${tag} action-sheet`);
        await closeDialogs(page);

        // Quick actions
        const row = taskRow(page, 'Order oak skirting');
        await row.scrollIntoViewIfNeeded();
        const box = await row.boundingBox();
        if (box) {
          await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
          await page.mouse.down();
          await page.waitForTimeout(650);
          await page.mouse.up();
          if (await page.locator('[data-testid="quick-actions-menu"]').count()) {
            await expectAuditRules(page, `${tag} quick-actions`);
            await page.locator('[data-testid="quick-actions-menu"] .ins-nav-dismiss').click({ force: true });
            await page.waitForTimeout(600);
          }
        }

        // Team action sheet
        await openTaskSheet(page, 'Order oak skirting');
        const teamBtn = page.locator('[data-testid="task-sheet-team-action"]');
        if (await teamBtn.count()) {
          await teamBtn.click();
          await page.waitForTimeout(300);
          await expectAuditRules(page, `${tag} team-sheet`);
          await closeDialogs(page);
        } else {
          await closeDialogs(page);
        }

        // Capture empty
        await page.locator('[data-testid="surface-capture-primary"]').click();
        await page.locator('.capture-sheet').waitFor();
        await expectAuditRules(page, `${tag} capture-empty`);

        // Capture review
        await page.getByLabel('Capture your thoughts').fill('Call the plumber tomorrow at 9am for 30 minutes about the leak at 14 Elm');
        await page.locator('.capture-dock-btn').click();
        await page.locator('.capture-review-item').first().waitFor({ timeout: 15000 });
        await expectAuditRules(page, `${tag} capture-review`);
        let discardConfirm = false;
        const discard = page.getByRole('button', { name: 'Discard capture' });
        if (await discard.isVisible().catch(() => false)) {
          await discard.click();
          const discardSheet = page.locator('.confirm-sheet');
          await discardSheet.waitFor({ timeout: 5000 });
          discardConfirm = true;
          await discardSheet.locator('.confirm-sheet__confirm').click();
          await page.waitForTimeout(250);
        }
        expect(discardConfirm, `${tag} discard confirmation`).toBe(true);
        await closeDialogs(page);

        // Task detail sheet / pane
        await openTaskSheet(page, 'Order oak skirting');
        await page.getByRole('button', { name: 'Edit task details' }).click();
        await page.waitForTimeout(400);
        await expectAuditRules(page, `${tag} task-detail`);
        await closeDialogs(page);

        // Reality check
        const closeDay = page.locator('.today-closeout-primary:visible').first();
        if (await closeDay.count()) {
          await closeDay.click({ force: true, timeout: 3000 });
        } else {
          const more2 = page.locator('.today-more-btn:visible, .today-tools-btn:visible').first();
          if (await more2.count()) {
            await more2.click();
            await page.getByRole('button', { name: /Close the day/ }).click();
          }
        }
        await page.locator('.reality-check-sheet').waitFor({ timeout: 5000 }).catch(() => {});
        await expectAuditRules(page, `${tag} reality-check`);
        const partialButton = page.locator('.reality-outcome').filter({ hasText: 'Partial' }).first();
        if (await partialButton.isVisible().catch(() => false)) {
          await partialButton.click();
          await page.waitForTimeout(200);
          await expectAuditRules(page, `${tag} reality-check-partial`);
        }
        await closeDialogs(page);

        // Date picker
        await page.locator('.surface-date-picker-pill:visible').first().click();
        await page.locator('.surface-date-picker-sheet').waitFor({ timeout: 5000 }).catch(() => {});
        await expectAuditRules(page, `${tag} date-picker`);
        await closeDialogs(page);

        // Selected day view (tomorrow has a travel stop in fixtures)
        await page.locator('.surface-date-picker-pill:visible').first().click();
        const tomorrowChip = page.locator('.surface-date-chip').filter({ has: page.locator('.surface-date-number', { hasText: /^3$/ }) }).first();
        if (await tomorrowChip.isVisible().catch(() => false)) {
          await tomorrowChip.click();
          await page.locator('.selected-day-view').waitFor({ timeout: 5000 }).catch(() => {});
          await page.waitForTimeout(300);
          await expectAuditRules(page, `${tag} selected-day`);
          await page.locator('.surface-date-picker-pill:visible').first().click();
          const todayChip = page.locator('.surface-date-chip').filter({ has: page.locator('.surface-date-number', { hasText: /^2$/ }) }).first();
          if (await todayChip.isVisible().catch(() => false)) await todayChip.click();
          await page.locator('.today-period-board__task-row').first().waitFor({ timeout: 5000 }).catch(() => {});
        } else {
          await closeDialogs(page);
        }

        // Meeting edit
        const editCommit = page.locator('.today-period-board__commitment-edit:visible').first();
        if (await editCommit.count()) {
          await editCommit.scrollIntoViewIfNeeded();
          await editCommit.click();
          await page.locator('.new-meeting-sheet').waitFor({ timeout: 5000 }).catch(() => {});
          await expectAuditRules(page, `${tag} meeting-edit`);
          const saveCommit = page.getByRole('button', { name: 'Save commitment' });
          if (await saveCommit.isVisible().catch(() => false)) {
            await saveCommit.click();
            const dialog = page.locator('[role="dialog"]').filter({ hasText: 'Continue and save' }).first();
            await expect(dialog, `${tag} transition review`).toBeVisible({ timeout: 5000 });
            await page.waitForTimeout(200);
            await expectAuditRules(page, `${tag} transition-review`);
            await dialog.getByRole('button', { name: 'Keep editing' }).click();
            await page.waitForTimeout(200);
          }
          await closeDialogs(page);
        }

        // Post stop prompt
        await openTaskSheet(page, 'Site visit — Bramble Close bathroom');
        await page.locator('[data-testid="today-task-action-sheet"]').getByRole('button', { name: 'Stop timer' }).click();
        await page.waitForTimeout(500);
        await expectAuditRules(page, `${tag} post-stop`);
        await closeDialogs(page);

        // Completion duration prompt
        await openTaskSheet(page, 'Order oak skirting');
        await page.locator('[data-testid="today-task-action-sheet"]').getByRole('button', { name: 'Mark as done' }).click();
        await page.waitForTimeout(500);
        await expectAuditRules(page, `${tag} duration-prompt`);
        await closeDialogs(page);

        // Map (desktop tools)
        if (viewport.width >= 1440) {
          await gotoSurface(page, '/app');
          await page.locator('.today-period-board__task-row').first().waitFor({ timeout: 20000 });
          const tools = page.locator('.today-tools-btn:visible').first();
          if (await tools.count()) {
            await tools.click();
            await page.getByRole('button', { name: /Open map/ }).click();
            await page.waitForTimeout(500);
            await expectAuditRules(page, `${tag} map`);
            await closeDialogs(page);
          }
        }

        // Email drop review + email-seeded New job / New meeting sheets (drop entry is desktop-only)
        await page.evaluate(() => localStorage.setItem('dokkit-surface-mode', 'desktop'));
        await gotoSurface(page, '/app');
        await page.locator('.today-period-board__task-row').first().waitFor({ timeout: 20000 });
        await dropEmail(page, MISSING_BODY_EML);
        await page.locator('.email-drop-review').waitFor({ timeout: 5000 });
        await page.waitForTimeout(200);
        await expectAuditRules(page, `${tag} email-drop-missing`);
        await page.locator('.email-drop-review .ins-nav-dismiss').click({ force: true });
        await page.waitForTimeout(250);

        await dropEmail(page, FULL_EMAIL_EML);
        await page.locator('.email-drop-review').waitFor({ timeout: 5000 });
        await page.waitForTimeout(200);
        await expectAuditRules(page, `${tag} email-drop-choices`);
        const newJobChoice = page.locator('.email-drop-review__choice').filter({ hasText: 'New job / work order' });
        if (await newJobChoice.isVisible().catch(() => false)) {
          await newJobChoice.click();
          await page.locator('.new-job-sheet').waitFor({ timeout: 5000 }).catch(() => {});
          await page.waitForTimeout(200);
          await expectAuditRules(page, `${tag} new-job-sheet`);
          await page.locator('.new-job-sheet .ins-nav-dismiss').click({ force: true });
          await page.waitForTimeout(250);
        }

        await dropEmail(page, FULL_EMAIL_EML);
        await page.locator('.email-drop-review').waitFor({ timeout: 5000 });
        const meetingChoice = page.locator('.email-drop-review__choice').filter({ hasText: 'Meeting' });
        if (await meetingChoice.isVisible().catch(() => false)) {
          await meetingChoice.click();
          await page.locator('.new-meeting-sheet').waitFor({ timeout: 5000 }).catch(() => {});
          await page.waitForTimeout(200);
          await expectAuditRules(page, `${tag} new-meeting-sheet`);
          await page.locator('.new-meeting-sheet .ins-nav-dismiss').click({ force: true });
          await page.waitForTimeout(250);
        }
        await page.evaluate(() => localStorage.setItem('dokkit-surface-mode', 'auto'));

        // Job edit sheet (reached from Job detail)
        await page.setViewportSize({ width: viewport.width, height: viewport.height });
        await gotoSurface(page, '/app/jobs/a1000000-0000-4000-8000-000000000001');
        let jobEditTrigger = page.locator('.job-head-edit').first();
        if (viewport.width < 1440) {
          const moreTab = page.getByRole('tab', { name: /More/ }).first();
          await moreTab.waitFor({ timeout: 15000 }).catch(() => {});
          if (await moreTab.isVisible().catch(() => false)) await moreTab.click();
          jobEditTrigger = page.getByRole('button', { name: 'Edit job details' }).first();
        }
        await expect(jobEditTrigger, `${tag} job edit trigger`).toBeVisible({ timeout: 15000 });
        await jobEditTrigger.click();
        await expect(page.locator('.job-detail-sheet'), `${tag} job edit sheet`).toBeVisible({ timeout: 5000 });
        await page.waitForTimeout(200);
        await expectAuditRules(page, `${tag} job-edit`);
      }
    });
    }

    test(`day dial states and real actions (${theme})`, async ({ page }) => {
      test.setTimeout(180_000);
      await page.setViewportSize({ width: 360, height: 800 });
      await preparePage(page, theme);
      const emptyDay: RestFixtureOverrides = {
        tasks: [],
        meetings: [],
        calendar_events: [],
        subtasks: [],
        activities: [],
        trips: [],
        trip_days: [],
        user_settings: [DIAL_SETTINGS],
      };
      const openState = async (fixtures: RestFixtureOverrides, state: string, kicker: string) => {
        // Replace the previous state's fixture routes, not stack new ones on top.
        await page.unroute('**/rest/v1/**');
        await page.unroute('**/api/**');
        await installFixtures(page, fixtures);
        await gotoSurface(page, '/app');
        await dayDialTrigger(page).waitFor({ timeout: 20000 });
        await openDayDial(page);
        const card = page.locator('.day-dial__card');
        await expect(card).toHaveAttribute('data-state', state);
        await expect(card.locator('.day-dial__kicker')).toHaveText(kicker);
        return card;
      };

      // Clear: full workday as room, Add work opens Capture.
      await openState({ ...emptyDay }, 'clear', 'Day clear');
      await expect(page.locator('.day-dial__panel')).toHaveCount(0);
      await page.locator('.day-dial__stat[data-stat="committed"]').click();
      await expect(page.getByRole('button', { name: 'Close details', exact: true })).toBeVisible();
      await page.getByRole('button', { name: 'Close details', exact: true }).click();
      await page.locator('.day-dial__stat[data-stat="room"]').click();
      await expect(page.getByRole('button', { name: 'Add work' })).toBeVisible();
      await page.getByRole('button', { name: 'Add work' }).click();
      await expect(page.locator('.capture-sheet')).toBeVisible();
      await expect(page.locator('.day-dial__card')).toHaveCount(0);
      await closeDialogs(page);

      // Full: committed fills the rest of the workday and Add work is hidden.
      await openState(
        { ...emptyDay, tasks: [dialTask(420, 'Fill the whole workday')] },
        'full',
        'Day full',
      );
      await expect(page.locator('.day-dial__headline')).toHaveText('0m room');
      await page.locator('.day-dial__stat[data-stat="room"]').click();
      await expect(page.getByText(/No room left\./)).toBeVisible();
      await expect(page.getByRole('button', { name: 'Add work' })).toHaveCount(0);
      await page.locator('.day-dial__close').click();

      // Over: the third box becomes Over by and the copy stays plain.
      await openState(
        { ...emptyDay, tasks: [dialTask(500, 'A very long task')] },
        'over',
        'Over the workday',
      );
      await expect(page.locator('.day-dial__headline')).toHaveText('1h 20m');
      await expect(page.locator('.day-dial__stat[data-stat="room"]')).toContainText('Over by');
      await page.locator('.day-dial__stat[data-stat="room"]').click();
      await expect(page.getByRole('button', { name: 'Add work' })).toHaveCount(0);
      await page.locator('.day-dial__close').click();

      // Outside: a day off shows no preview and no room number.
      await openState(
        { ...emptyDay, user_settings: [{ ...DIAL_SETTINGS, work_days: [2, 3, 4, 5, 6] }] },
        'outside',
        'Outside work hours',
      );
      await expect(page.locator('.day-dial__headline')).toHaveText('Day off');
      await expect(page.getByRole('slider')).toHaveCount(0);
      await expect(page.getByText('No workday today to preview')).toBeVisible();
      await page.locator('.day-dial__stat[data-stat="room"]').click();
      await expect(page.getByText('Today is not a work day. There is no workday time to allocate.')).toBeVisible();
      await page.locator('.day-dial__close').click();

      // Ended: the workday is over, not over capacity.
      await openState(
        {
          ...emptyDay,
          tasks: [dialTask(30, 'Still open at the end of the day')],
          user_settings: [{ ...DIAL_SETTINGS, work_end: '09:00' }],
        },
        'ended',
        'Workday ended',
      );
      await expect(page.locator('.day-dial__headline')).toHaveText('Ended');
      await expect(page.getByRole('slider')).toHaveCount(0);
      await expect(page.locator('.day-dial__stat[data-stat="room"]')).toContainText('Room');
      await expect(page.locator('.day-dial__stat[data-stat="room"]')).not.toContainText('Over by');
      await page.locator('.day-dial__close').click();
    });

    test(`empty day layout reads once and has no help link (${theme})`, async ({ page }) => {
      test.setTimeout(120_000);
      await installFixtures(page, {
        tasks: [],
        meetings: [],
        calendar_events: [],
        subtasks: [],
        activities: [],
        trips: [],
        trip_days: [],
        user_settings: [{ ...DIAL_SETTINGS }],
      });
      await preparePage(page, theme);
      for (const viewport of [
        { name: '360', width: 360, height: 800 },
        { name: '1440', width: 1440, height: 900 },
      ]) {
        await page.setViewportSize({ width: viewport.width, height: viewport.height });
        await gotoSurface(page, '/app');
        const board = page.locator('.today-period-board');
        await board.waitFor({ timeout: 20_000 });
        await expect(board).toHaveAttribute('data-day-state', 'empty');
        await expect(board.locator('.today-period-board__open-day')).toContainText('Open capacity');
        await expect(board.locator('.today-period-board__open-day')).toContainText(
          'The whole day is clear for what comes up.',
        );
        await expect(board.locator('.today-period-board__period')).toHaveCount(4);
        await expect(board.locator('.today-period-board__period[data-empty="true"]')).toHaveCount(4);
        await expect(board.locator('.today-period-board__period-count')).toHaveCount(0);
        await expect(board.locator('.today-period-board__empty-period')).toHaveCount(0);
        await expect(page.getByText('Your day is clear. Keep this period open for what comes up.')).toHaveCount(0);
        await expect(page.getByRole('link', { name: 'See how Dokkit works' })).toHaveCount(0);
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - window.innerWidth,
        );
        expect(overflow).toBeLessThanOrEqual(1);
        await settle(page);
        await expect(page).toHaveScreenshot(`today-empty-${theme}-${viewport.name}.png`);
      }
    });

    test('focus, disabled, danger and confirmations pass', async ({ page }) => {
      test.setTimeout(180_000);
      await installFixtures(page);
      await preparePage(page, theme);
      let danger = '';

      for (const vp of [{ name: '360', width: 360, height: 800 }, { name: '1440', width: 1440, height: 900 }]) {
        await page.setViewportSize({ width: vp.width, height: vp.height });
        await gotoSurface(page, '/app');
        await page.locator('.today-period-board__task-row').first().waitFor({ timeout: 20000 });
        if (!danger) danger = await dangerColor(page);
        await focusAudit(page, `${theme} ${vp.name} today`);

        // Day dial: visible focus on every control, real arrow keys and a ring tap.
        await openDayDial(page);
        await focusAudit(page, `${theme} ${vp.name} day dial`);
        const slider = page.getByRole('slider', { name: 'Preview time in the workday' });
        await slider.focus();
        await page.keyboard.press('ArrowRight');
        await expect(slider).toHaveAttribute('aria-valuenow', '5');
        await page.keyboard.press('PageUp');
        await expect(slider).toHaveAttribute('aria-valuenow', '20');
        await page.keyboard.press('Home');
        await expect(slider).toHaveAttribute('aria-valuenow', '0');
        await page.keyboard.press('End');
        await expect(slider).toHaveAttribute('aria-valuetext', /end of workday/);
        await page.keyboard.press('Home');
        await expect(page.getByRole('region', { name: 'Time preview' })).toHaveCount(0);
        // The visible slider is the always-available Time preview control. A ring
        // tap now opens the booked block or free gap details instead.
        await slider.focus();
        await page.keyboard.press('ArrowRight');
        await expect(page.getByRole('region', { name: 'Time preview' })).toBeVisible();
        await page.getByRole('button', { name: 'Back to now' }).click();
        await expect(page.getByRole('region', { name: 'Time preview' })).toHaveCount(0);
        await page.locator('.day-dial__close').click();
        await page.waitForTimeout(200);
      }

      // Disabled email-drop primary choice and focus inside the drop sheet.
      await page.setViewportSize({ width: 360, height: 800 });
      await page.evaluate(() => localStorage.setItem('dokkit-surface-mode', 'desktop'));
      await gotoSurface(page, '/app');
      await page.locator('.today-period-board__task-row').first().waitFor({ timeout: 20000 });
      await dropEmail(page, MISSING_BODY_EML);
      await page.locator('.email-drop-review').waitFor({ timeout: 5000 });
      await expectDisabledControl(page, '.email-drop-review__choice--primary', `${theme} email drop task choice`);
      await focusAudit(page, `${theme} 360 email drop`);
      await page.locator('.email-drop-review .ins-nav-dismiss').click({ force: true });
      await page.evaluate(() => localStorage.setItem('dokkit-surface-mode', 'auto'));

      // Capture review: focus, checkbox toggle, danger controls and confirmations.
      await gotoSurface(page, '/app');
      await page.locator('.today-period-board__task-row').first().waitFor({ timeout: 20000 });
      await page.locator('[data-testid="surface-capture-primary"]').click();
      await page.locator('.capture-sheet').waitFor();
      await page.getByLabel('Capture your thoughts').fill('Call the plumber tomorrow at 9am for 30 minutes about the leak at 14 Elm');
      await page.locator('.capture-dock-btn').click();
      await page.locator('.capture-review-item').first().waitFor({ timeout: 15000 });
      await focusAudit(page, `${theme} 360 capture review`);
      const reviewCheck = page.locator('.capture-batch-review-check input').first();
      const reviewCheckLabel = page.locator('.capture-batch-review-check').first();
      await expect(reviewCheck).toBeChecked();
      const checkBox = await reviewCheckLabel.evaluate((el) => {
        const rect = el.getBoundingClientRect();
        return { w: rect.width, h: rect.height };
      });
      expect(checkBox.w).toBeGreaterThanOrEqual(44);
      expect(checkBox.h).toBeGreaterThanOrEqual(44);
      await reviewCheckLabel.click();
      await expect(reviewCheck).not.toBeChecked();
      await reviewCheckLabel.click();
      await expect(reviewCheck).toBeChecked();
      const removeAction = page.locator('.capture-proposal-actions .btn-danger').first();
      await expect(removeAction).toBeVisible();
      expect(await removeAction.evaluate((el) => getComputedStyle(el).color)).toBe(danger);
      await removeAction.click();
      const removeSheet = page.locator('.confirm-sheet');
      await expect(removeSheet).toBeVisible();
      const removeMessage = (await removeSheet.locator('.confirm-sheet__message').textContent()) ?? '';
      await removeSheet.locator('.confirm-sheet__cancel').click();
      expect(removeMessage.toLowerCase()).toContain('remove');
      expect(await page.locator('.capture-review-item').count()).toBeGreaterThan(0);
      const splitAction = page.locator('.capture-proposal-actions .btn.btn-ghost').first();
      await expectDisabledControl(page, '.capture-proposal-actions .btn.btn-ghost', `${theme} split action`);
      expect(await splitAction.isDisabled()).toBe(true);
      const discard = page.getByRole('button', { name: 'Discard capture' });
      expect(await discard.evaluate((el) => getComputedStyle(el).color)).toBe(danger);
      await discard.click();
      const discardSheet = page.locator('.confirm-sheet');
      await expect(discardSheet).toBeVisible();
      const discardMessage = (await discardSheet.locator('.confirm-sheet__message').textContent()) ?? '';
      await discardSheet.locator('.confirm-sheet__cancel').click();
      expect(discardMessage.toLowerCase()).toContain('discard');
      await closeDialogs(page);

      // Task detail: focus, danger subtask/task delete and confirmations.
      await openTaskSheet(page, 'Order oak skirting');
      await page.getByRole('button', { name: 'Edit task details' }).click();
      await page.waitForTimeout(400);
      await focusAudit(page, `${theme} 360 task detail`);
      const subtaskDelete = page.locator('.subtask-delete-btn').first();
      await expect(subtaskDelete).toBeVisible();
      expect(await subtaskDelete.evaluate((el) => getComputedStyle(el).color)).toBe(danger);
      await subtaskDelete.click();
      const subtaskSheet = page.locator('.confirm-sheet');
      await expect(subtaskSheet).toBeVisible();
      const subtaskMessage = (await subtaskSheet.locator('.confirm-sheet__message').textContent()) ?? '';
      await subtaskSheet.locator('.confirm-sheet__cancel').click();
      expect(subtaskMessage.toLowerCase()).toContain('delete');
      expect(await page.locator('.subtask-row').count()).toBeGreaterThan(0);
      const deleteTask = page.getByRole('button', { name: 'Delete task' }).first();
      expect(await deleteTask.evaluate((el) => getComputedStyle(el).color)).toBe(danger);
      await deleteTask.click();
      const taskSheet = page.locator('.confirm-sheet');
      await expect(taskSheet).toBeVisible();
      const taskMessage = (await taskSheet.locator('.confirm-sheet__message').textContent()) ?? '';
      await taskSheet.locator('.confirm-sheet__cancel').click();
      expect(taskMessage.toLowerCase()).toContain('delete');
      await closeDialogs(page);

      // Transition review dialog focus and close route.
      await gotoSurface(page, '/app');
      await page.locator('.today-period-board__task-row').first().waitFor({ timeout: 20000 });
      const editCommit = page.locator('.today-period-board__commitment-edit:visible').first();
      await editCommit.scrollIntoViewIfNeeded();
      await editCommit.click();
      await page.locator('.new-meeting-sheet').waitFor({ timeout: 5000 });
      await page.getByRole('button', { name: 'Save commitment' }).click();
      const reviewDialog = page.locator('[role="dialog"]').filter({ hasText: 'Continue and save' }).first();
      await reviewDialog.waitFor({ timeout: 5000 });
      await focusAudit(page, `${theme} 360 transition review`);
      await page.getByRole('button', { name: 'Keep editing' }).click();
      await closeDialogs(page);
    });

    test(`today and capture visual baselines (${theme})`, async ({ page }) => {
      test.setTimeout(300_000);
      await installFixtures(page);
      await preparePage(page, theme);
      for (const viewport of [
        { name: '360', width: 360, height: 800 },
        { name: '1440', width: 1440, height: 900 },
      ]) {
        await page.setViewportSize({ width: viewport.width, height: viewport.height });

        await gotoSurface(page, '/app');
        await page.locator('.today-period-board__task-row').first().waitFor({ timeout: 20000 });
        await settle(page);
        await expect(page).toHaveScreenshot(`today-${theme}-${viewport.name}.png`);

        await openDayDial(page);
        await settle(page);
        await expect(page).toHaveScreenshot(`day-dial-${theme}-${viewport.name}.png`);
        await page.locator('.day-dial__stat[data-stat="committed"]').click();
        await settle(page);
        await expect(page).toHaveScreenshot(`day-dial-committed-${theme}-${viewport.name}.png`);
        await page.getByRole('button', { name: 'Close details', exact: true }).click();
        await page.locator('.day-dial__stat[data-stat="workday"]').click();
        const nextFixed = page.getByRole('button', { name: /Preview next fixed commitment/ });
        if (await nextFixed.isVisible().catch(() => false)) {
          await nextFixed.click();
        } else {
          const nextSlot = page.locator('.day-dial__slot').first();
          if (await nextSlot.count()) {
            await nextSlot.click();
          } else {
            const jump = page.getByRole('button', { name: /Jump to/ }).first();
            if (await jump.count()) await jump.click();
          }
        }
        await expect(page.getByRole('region', { name: 'Time preview' })).toBeVisible();
        await settle(page);
        await expect(page).toHaveScreenshot(`day-dial-preview-${theme}-${viewport.name}.png`);
        await page.getByRole('button', { name: 'Back to now' }).click();
        await page.locator('.day-dial__close').click();
        await page.waitForTimeout(200);

        await openTaskSheet(page, 'Order oak skirting');
        await settle(page);
        await expect(page).toHaveScreenshot(`task-sheet-${theme}-${viewport.name}.png`);
        await closeDialogs(page);

        await openTaskSheet(page, 'Order oak skirting');
        await page.getByRole('button', { name: 'Edit task details' }).click();
        await page.waitForTimeout(400);
        await settle(page);
        await expect(page).toHaveScreenshot(`task-detail-${theme}-${viewport.name}.png`);
        await closeDialogs(page);

        await page.locator('[data-testid="surface-capture-primary"]').click();
        await page.locator('.capture-sheet').waitFor();
        await page.getByLabel('Capture your thoughts').fill('Call the plumber tomorrow at 9am for 30 minutes about the leak at 14 Elm');
        await page.locator('.capture-dock-btn').click();
        await page.locator('.capture-review-item').first().waitFor({ timeout: 15000 });
        await settle(page);
        await expect(page).toHaveScreenshot(`capture-review-${theme}-${viewport.name}.png`);
        const discardReview = page.getByRole('button', { name: 'Discard capture' });
        if (await discardReview.isVisible().catch(() => false)) {
          await discardReview.click();
          await page.locator('.confirm-sheet__confirm').click();
          await page.waitForTimeout(250);
        }
        await closeDialogs(page);

        await gotoSurface(page, '/app');
        await page.locator('.today-period-board__task-row').first().waitFor({ timeout: 20000 });
        const closeDay = page.locator('.today-closeout-primary:visible').first();
        if (await closeDay.count()) {
          await closeDay.click({ force: true, timeout: 3000 });
        } else {
          const tools = page.locator('.today-more-btn:visible, .today-tools-btn:visible').first();
          if (await tools.count()) {
            await tools.click();
            await page.getByRole('button', { name: /Close the day/ }).click();
          }
        }
        await page.locator('.reality-check-sheet').waitFor({ timeout: 5000 });
        await settle(page);
        await expect(page).toHaveScreenshot(`reality-check-${theme}-${viewport.name}.png`);
        await closeDialogs(page);

        await gotoSurface(page, '/app');
        await page.locator('.today-period-board__task-row').first().waitFor({ timeout: 20000 });
        await page.locator('.surface-date-picker-pill:visible').first().click();
        await page.locator('.surface-date-picker-sheet').waitFor({ timeout: 5000 });
        await settle(page);
        await expect(page).toHaveScreenshot(`date-picker-${theme}-${viewport.name}.png`);
        await closeDialogs(page);

        await page.evaluate(() => localStorage.setItem('dokkit-surface-mode', 'desktop'));
        await gotoSurface(page, '/app');
        await page.locator('.today-period-board__task-row').first().waitFor({ timeout: 20000 });
        await dropEmail(page, FULL_EMAIL_EML);
        await page.locator('.email-drop-review').waitFor({ timeout: 5000 });
        await settle(page);
        await expect(page).toHaveScreenshot(`email-drop-${theme}-${viewport.name}.png`);
        await page.locator('.email-drop-review__choice').filter({ hasText: 'Meeting' }).click();
        await page.locator('.new-meeting-sheet').waitFor({ timeout: 5000 });
        await settle(page);
        await expect(page).toHaveScreenshot(`new-meeting-${theme}-${viewport.name}.png`);
        await page.locator('.new-meeting-sheet .ins-nav-dismiss').click({ force: true });
        await page.evaluate(() => localStorage.setItem('dokkit-surface-mode', 'auto'));

        await gotoSurface(page, '/app');
        await page.locator('.today-period-board__task-row').first().waitFor({ timeout: 20000 });
        const editCommit = page.locator('.today-period-board__commitment-edit:visible').first();
        await editCommit.scrollIntoViewIfNeeded();
        await editCommit.click();
        await page.locator('.new-meeting-sheet').waitFor({ timeout: 5000 });
        await page.getByRole('button', { name: 'Save commitment' }).click();
        const reviewDialog = page.locator('[role="dialog"]').filter({ hasText: 'Continue and save' }).first();
        await reviewDialog.waitFor({ timeout: 5000 });
        await settle(page);
        await expect(page).toHaveScreenshot(`transition-review-${theme}-${viewport.name}.png`);
        await page.getByRole('button', { name: 'Keep editing' }).click();
        await closeDialogs(page);
      }
    });
  });
}

test('phone 390: a shopping list reviews as an editable list card and lands on Today with its items', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const backend = await installGate2Backend(page);
  await preparePage(page, 'light');
  await gotoSurface(page, '/app');
  await page.locator('.today-period-board').waitFor({ timeout: 20000 });

  await page.locator('[data-testid="surface-capture-primary"]').first().click();
  await page.locator('.capture-sheet').waitFor();
  // Empty draft: Review is disabled, not a live button that does nothing.
  await expect(page.getByRole('button', { name: 'Review day dump' })).toBeDisabled();

  const dump = 'Shopping list: Wet, forget, Wood stain, phone, pans, togs, sandals, sheets';
  const items = ['Wet', 'forget', 'Wood stain', 'phone', 'pans', 'togs', 'sandals', 'sheets'];
  await page.getByLabel('Capture your thoughts').fill(dump);
  const review = page.getByRole('button', { name: 'Review day dump' });
  await expect(review).toBeEnabled({ timeout: 20000 });
  await review.click();
  await page.locator('.capture-review-item').first().waitFor({ timeout: 15000 });
  await expect(page.getByRole('textbox', { name: 'Edit action: Shopping' })).toHaveValue('Shopping');
  for (const item of items) {
    await expect(page.getByLabel(new RegExp(`^List item \\d+ for Shopping$`)).nth(items.indexOf(item))).toHaveValue(item);
  }
  expect(backend.inserts('tasks').filter((row) => row.info === '__list__')).toHaveLength(0);

  await page.getByRole('button', { name: 'Add selected to Today (1)' }).click();
  await expect(page.locator('.capture-commit-confirmation')).toContainText(/item added\./, { timeout: 20000 });
  const savedList = backend.rows('tasks').find((row) => row.text === 'Shopping');
  expect(savedList).toMatchObject({ info: '__list__' });
  expect(savedList?.surface_date).toBeTruthy();
  const savedItems = backend.rows('subtasks').filter((row) => row.task_id === savedList?.id);
  expect(savedItems.map((row) => row.text)).toEqual(items);

  await page.getByRole('button', { name: 'Back to Today' }).click();
  const listRow = page.locator('.today-period-board__task-row').filter({ hasText: 'Shopping' }).first();
  await expect(listRow).toBeVisible({ timeout: 20000 });
  await page.getByRole('button', { name: /Open task actions: Shopping\./ }).click();
  const sheet = page.getByRole('dialog', { name: /Actions for Shopping/ });
  await expect(sheet).toBeVisible();
  for (const item of items) {
    await expect(sheet.getByText(item, { exact: true })).toBeVisible();
  }
});

test('phone: a clear call phrase reviews as one meeting and saves day-only with brief and person', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await installFixtures(page);
  await preparePage(page, 'light');
  let posted: Record<string, unknown> | null = null;
  await page.route('**/api/meetings', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    posted = route.request().postDataJSON() as Record<string, unknown>;
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        id: 'meeting-capture-1', text: 'Call Sam', kind: 'call', start_time: null,
        planned_date: '2026-03-03', details: { brief: 'the fence' }, updated_at: '2026-03-02T09:00:00.000Z',
      }),
    });
  });
  await gotoSurface(page, '/app');
  await page.locator('.today-period-board__task-row').first().waitFor({ timeout: 20000 });
  await page.locator('[data-testid="surface-capture-primary"]').click();
  await page.locator('.capture-sheet').waitFor();
  await page.getByLabel('Capture your thoughts').fill('remind me to call Sam tomorrow about the fence');
  await page.locator('.capture-dock-btn').click();
  await page.locator('.capture-review-item').first().waitFor({ timeout: 15000 });
  await expect(page.getByLabel(/^Kind for/)).toHaveValue('call');
  await expect(page.getByLabel(/^Meeting title for/)).toHaveValue('Call Sam');
  await expect(page.getByLabel(/^Person for/)).toHaveValue('Sam');
  await expect(page.getByLabel(/^About for/)).toHaveValue('the fence');
  await expect(page.getByLabel(/^Day for/)).toHaveValue('2026-03-03');
  await expect(page.getByLabel(/^Time for/)).toHaveValue('');
  await expect(page.getByText('No fixed time')).toBeVisible();
  await settle(page);
  await expect(page).toHaveScreenshot('capture-meeting-review-phone-light.png');
  await page.getByRole('button', { name: 'Add selected to Today (1)' }).click();
  await expect.poll(() => posted).not.toBeNull();
  expect(posted).toMatchObject({
    text: 'Call Sam', kind: 'call', durationMins: 30, startTime: null,
    plannedDate: '2026-03-03', details: { brief: 'the fence' }, participants: ['Sam'],
  });
});

/* ------------------------------------------------------------------ */
/* Scheduled calls appear on Today on the right day                    */
/* ------------------------------------------------------------------ */

const CALL_FIXTURES = [
  {
    id: 'm1000000-0000-4000-8000-000000000101',
    user_id: TEST_USER_ID,
    text: 'Call Julian',
    kind: 'call',
    status: 'scheduled',
    duration_mins: 30,
    start_time: '2026-03-02T10:00:00.000Z',
    planned_date: null,
    source: 'manual',
    job_id: null,
    location_text: null,
    lat: null,
    lng: null,
    notes: null,
    details: {},
    updated_at: '2026-03-01T09:00:00.000Z',
  },
  {
    id: 'm1000000-0000-4000-8000-000000000102',
    user_id: TEST_USER_ID,
    text: 'Call the dentist',
    kind: 'call',
    status: 'scheduled',
    duration_mins: 30,
    start_time: null,
    planned_date: '2026-03-02',
    source: 'manual',
    job_id: null,
    location_text: null,
    lat: null,
    lng: null,
    notes: null,
    details: {},
    updated_at: '2026-03-01T09:00:00.000Z',
  },
  {
    id: 'm1000000-0000-4000-8000-000000000103',
    user_id: TEST_USER_ID,
    text: 'Call Priya',
    kind: 'call',
    status: 'scheduled',
    duration_mins: 30,
    start_time: null,
    planned_date: null,
    source: 'manual',
    job_id: null,
    location_text: null,
    lat: null,
    lng: null,
    notes: null,
    details: {},
    updated_at: '2026-03-01T09:00:00.000Z',
  },
];

async function installCallFixtures(page: Page) {
  await stubBackend(page, { meetings: CALL_FIXTURES, calendar_events: [], subtasks: [] });
  await page.route('**/api/mobility/day-assessment**', async (route) => {
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(MOBILITY_PAYLOAD) });
  });
  await page.route('**/api/teams**', async (route) => {
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ teams: [] }) });
  });
  await page.route('**/api/transitions/preview', async (route) => {
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ impacts: [], sequence: [], baselineStatusCounts: {}, projectedStatusCounts: {} }),
    });
  });
}

for (const viewport of [
  { name: 'phone portrait', width: 360, height: 800 },
  { name: 'phone landscape', width: 844, height: 390 },
  { name: 'desktop', width: 1440, height: 900 },
] as const) {
  test(`Today shows timed, no-fixed-time and undated calls on ${viewport.name}`, async ({ page }) => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await installCallFixtures(page);
    await preparePage(page, 'light');
    await gotoSurface(page, '/app');
    await page.locator('.today-period-board').waitFor({ timeout: 20_000 });

    const timed = page.locator('.today-period-board__commitment').filter({ hasText: 'Call Julian' }).first();
    await timed.scrollIntoViewIfNeeded();
    await expect(timed).toBeVisible({ timeout: 10_000 });
    await expect(timed).toContainText('10a');
    await expect(page.locator('.today-period-board__period[data-period="morning"] .today-period-board__commitment').filter({ hasText: 'Call Julian' }).first()).toBeVisible();

    const dayOnly = page.locator('.today-period-board__commitment').filter({ hasText: 'Call the dentist' }).first();
    await dayOnly.scrollIntoViewIfNeeded();
    await expect(dayOnly).toBeVisible();
    await expect(dayOnly).toContainText('No fixed time');

    const undated = page.locator('.today-period-board__commitment').filter({ hasText: 'Call Priya' }).first();
    await undated.scrollIntoViewIfNeeded();
    await expect(undated).toBeVisible();
    await expect(undated).toContainText('No fixed time');
    await expect(page.locator('.today-period-board__commitment-entry').filter({ hasText: 'Call Priya' }).getByRole('button', { name: 'Edit' })).toBeVisible();

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    expect(overflow).toBe(false);
  });
}

test('phone: moving an undated call to another day removes it from Today', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await installCallFixtures(page);
  await preparePage(page, 'light');
  const undated = CALL_FIXTURES[2];
  let patchedBody: Record<string, unknown> | null = null;
  await page.route('**/api/meetings/*', async (route) => {
    if (route.request().method() !== 'PATCH') return route.fallback();
    patchedBody = route.request().postDataJSON() as Record<string, unknown>;
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        verified: true,
        alreadyApplied: false,
        meeting: {
          ...undated,
          planned_date: patchedBody?.plannedDate ?? '2026-03-03',
          start_time: patchedBody?.startTime ?? null,
          updated_at: '2026-03-02T09:30:00.000Z',
        },
      }),
    });
  });
  await gotoSurface(page, '/app');
  const entry = page.locator('.today-period-board__commitment-entry').filter({ hasText: 'Call Priya' }).first();
  await entry.scrollIntoViewIfNeeded();
  await expect(entry).toBeVisible({ timeout: 20_000 });
  await entry.getByRole('button', { name: 'Edit' }).click();
  const dialog = page.getByRole('dialog', { name: 'Edit commitment' });
  await expect(dialog).toBeVisible();
  await dialog.locator('#commitment-edit-date').fill('2026-03-03');
  await dialog.getByRole('button', { name: 'Save commitment' }).click();
  await expect.poll(() => patchedBody).not.toBeNull();
  expect(patchedBody).toMatchObject({ plannedDate: '2026-03-03', startTime: null });
  await expect(page.locator('.today-period-board__commitment-entry').filter({ hasText: 'Call Priya' })).toHaveCount(0);
  await expect(page.locator('.today-period-board__commitment-entry').filter({ hasText: 'Call the dentist' }).first()).toBeVisible();
});
