import { test, expect, type Page } from '@playwright/test';
import { preparePage, TEST_USER_ID } from './support/session';
import { stubBackend, gotoSurface, settle, REST_FIXTURES, type RestFixtureOverrides } from './support/app';
import { JOB_ASHWORTH, JOB_HOLLOWAY, JOB_TURNER } from './fixtures/data';

const JOB_EMPTY = 'a1000000-0000-4000-8000-000000000099';

const JOB_FOLDERS = [
  { id: 'f1', user_id: TEST_USER_ID, job_id: JOB_HOLLOWAY, name: 'Plans', created_at: '2026-03-01T09:00:00.000Z' },
  { id: 'f2', user_id: TEST_USER_ID, job_id: JOB_HOLLOWAY, name: 'Orders', created_at: '2026-03-01T09:05:00.000Z' },
];

const JOB_MEDIA = [
  {
    id: 'jm1', user_id: TEST_USER_ID, job_id: JOB_HOLLOWAY, folder_id: 'f1', media_type: 'file',
    local_uri: '', storage_path: null, mime_type: 'application/pdf', size_bytes: 204800,
    original_name: 'extension-plan.pdf', caption: null, sync_status: 'synced', captured_at: '2026-03-01T10:00:00.000Z',
  },
  {
    id: 'jm2', user_id: TEST_USER_ID, job_id: JOB_HOLLOWAY, folder_id: null, media_type: 'file',
    local_uri: '', storage_path: null, mime_type: 'application/pdf', size_bytes: 51200,
    original_name: 'quote-2041.pdf', caption: null, sync_status: 'local_only', captured_at: '2026-03-01T11:00:00.000Z',
  },
];

const OBSERVATIONS = [
  { id: 'o1', user_id: TEST_USER_ID, meeting_id: 'm1000000-0000-4000-8000-000000000002', text: 'Oak worktop allowance agreed at 2.4 metres.', captured_at: '2026-03-02T14:10:00.000Z' },
  { id: 'o2', user_id: TEST_USER_ID, meeting_id: 'm1000000-0000-4000-8000-000000000002', text: null, captured_at: '2026-03-02T14:15:00.000Z' },
];
const OBS_MEDIA = [
  { id: 'om1', user_id: TEST_USER_ID, observation_id: 'o2', media_type: 'photo', local_uri: '', storage_path: null, captured_at: '2026-03-02T14:15:00.000Z' },
];

const SUBTASKS = [
  { id: 's1', user_id: TEST_USER_ID, task_id: 't1000000-0000-4000-8000-000000000004', text: 'Find the plumber number', mins: 5, done: false, order_index: 0, created_at: '2026-03-01T09:00:00.000Z' },
];

const DRIVE_LINK = {
  id: 'dl1', connection_id: 'conn1', root_id: 'root1', template_id: null,
  drive_folder_id: 'folder1', drive_id: null, folder_name: 'Holloway extension',
  link_mode: 'existing', applied_template_version: null, last_verified_at: '2026-03-01T10:00:00.000Z',
};
const DRIVE_CONNECTION = { id: 'conn1', connected_email: 'visual@dokkit.test', connection_status: 'connected' };
const DRIVE_PREVIEW = {
  route: { ruleId: 'rule1', rootId: 'root1', templateId: 'tpl1' },
  root: { id: 'root1', name: 'Dokkit Jobs', location_kind: 'my_drive' },
  template: { id: 'tpl1', name: 'Extension', version: 2 },
  jobFolderName: 'Holloway extension',
  folders: [
    { key: 'plans', name: 'Plans', path: [] },
    { key: 'orders', name: 'Orders', path: [] },
  ],
  validation: { valid: true, errors: [] },
  roots: [{ id: 'root1', name: 'Dokkit Jobs', location_kind: 'my_drive' }],
  templates: [{ id: 'tpl1', name: 'Extension', version: 2, folder_count: 2 }],
};
const DRIVE_ITEMS = [
  { id: 'sub1', name: 'Plans', mimeType: 'application/vnd.google-apps.folder', modifiedTime: '2026-03-01T10:00:00.000Z', size: null, webViewLink: null },
  { id: 'file1', name: 'quote-2041.pdf', mimeType: 'application/pdf', modifiedTime: '2026-03-01T11:00:00.000Z', size: '204800', webViewLink: 'https://drive.google.com/file/d/file1/view' },
];

const EMPTY_JOB = {
  id: JOB_EMPTY,
  user_id: TEST_USER_ID,
  name: 'Empty job',
  client: '',
  location_text: '',
  lat: null,
  lng: null,
  created_at: '2026-03-01T09:00:00.000Z',
  scheduled_date: null,
};

async function installJobFixtures(page: Page, overrides: RestFixtureOverrides = {}) {
  await stubBackend(page, {
    subtasks: SUBTASKS,
    job_folders: JOB_FOLDERS,
    job_media: JOB_MEDIA,
    meeting_observations: OBSERVATIONS,
    meeting_media: OBS_MEDIA,
    drive_roots: [{ id: 'root1', name: 'Dokkit Jobs', connection_id: 'conn1', location_kind: 'my_drive', is_active: true, created_at: '2026-03-01T09:00:00.000Z' }],
    job_drive_links: [{ id: 'dl1', job_id: JOB_HOLLOWAY, drive_folder_id: 'folder1', folder_name: 'Holloway extension' }],
    ...overrides,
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
  await page.route('**/api/auth/google-drive/status', async (route) => {
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ connections: [DRIVE_CONNECTION] }) });
  });
  await page.route('**/api/drive/browse', async (route) => {
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ items: DRIVE_ITEMS }) });
  });
  await page.route('**/api/jobs/*/drive-link', async (route) => {
    if (route.request().method() === 'GET') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ links: [DRIVE_LINK], connections: [DRIVE_CONNECTION] }) });
    }
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true }) });
  });
  await page.route('**/api/jobs/*/drive-provision', async (route) => {
    if (route.request().method() === 'GET') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(DRIVE_PREVIEW) });
    }
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ createdFolders: [], reusedFolders: [] }) });
  });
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
        if (el.matches('.job-mobile-tab, .job-switcher-trigger, .job-group-label, .job-observations-panel > .ins-detail-section__header, .job-files-panel .ins-detail-section__header > button, .desk-job-inspector__tabs button, .desk-job-navigator__sections button, .job-drive-panel__crumb, .job-drive-panel__item-open, .jobs-drive__root-button, .jobs-drive__action, .job-drive-panel__action, .job-head-edit, .job-switcher-item, .job-switcher-all, .desk-jobs-register__filters button, .desk-jobs-register__date > button, .subtask-check, .task-info-placeholder, .btn-text')) return false;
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

async function closeDialogs(page: Page) {
  for (let i = 0; i < 5; i += 1) {
    const dialog = page.locator('[role="dialog"]:visible').first();
    if (!(await dialog.isVisible().catch(() => false))) break;
    const dismiss = dialog.locator('.ins-nav-dismiss, .sheet-dismiss, button[aria-label="Close"]').first();
    if (await dismiss.isVisible().catch(() => false)) {
      await dismiss.click({ force: true, timeout: 2000 }).catch(() => {});
    } else {
      await page.keyboard.press('Escape');
    }
    await page.waitForTimeout(250);
  }
}

async function openJobsList(page: Page, width: number) {
  await gotoSurface(page, '/app/jobs');
  if (width < 900) await page.locator('a.ins-object-row').first().waitFor({ timeout: 20000 });
  else await page.locator('.desk-jobs-register__item').first().waitFor({ timeout: 20000 });
}

async function openJobDetail(page: Page, jobId: string) {
  await gotoSurface(page, `/app/jobs/${jobId}`);
  await page.locator('.job-head').waitFor({ timeout: 20000 });
}

async function openEvidence(page: Page, width: number) {
  if (width < 900) await page.getByRole('tab', { name: 'Evidence' }).click();
  else await page.getByRole('tab', { name: 'Evidence' }).click();
  await page.locator('.job-files-panel').waitFor({ timeout: 10000 });
}

async function openDrive(page: Page, width: number) {
  if (width < 900) await page.getByRole('tab', { name: 'Drive' }).click();
  else await page.getByRole('tab', { name: 'Drive' }).click();
  await page.locator('.job-drive-panel').waitFor({ timeout: 10000 });
}

async function openMore(page: Page, width: number) {
  if (width < 900) await page.getByRole('tab', { name: /More/ }).click();
  else await page.getByRole('tab', { name: 'Connections' }).click();
  await page.waitForTimeout(250);
}

async function openEditSheet(page: Page) {
  await page.locator('.job-head-edit').click();
  await page.locator('.job-detail-sheet').waitFor({ timeout: 5000 });
}

async function closeSheet(page: Page) {
  await page.locator('.ins-nav-dismiss').last().click({ force: true });
  await page.waitForTimeout(250);
}

for (const theme of ['light', 'dark'] as const) {
  test.describe(`jobs audit (${theme})`, () => {
    for (const viewport of [
      { name: '360x800', width: 360, height: 800 },
      { name: '360x640', width: 360, height: 640 },
      { name: '1440x900', width: 1440, height: 900 },
    ]) {
      test(`audit states ${viewport.name}`, async ({ page }) => {
        test.setTimeout(240_000);
        await installJobFixtures(page);
        await preparePage(page, theme);
        await page.setViewportSize({ width: viewport.width, height: viewport.height });
        const tag = `${theme} ${viewport.name}`;

        await openJobsList(page, viewport.width);
        await expectAuditRules(page, `${tag} jobs list open`);

        if (viewport.width < 900) {
          await page.getByRole('tab', { name: /Done/ }).click();
          await settle(page);
          await expectAuditRules(page, `${tag} jobs list done`);
          await page.getByRole('tab', { name: /All/ }).click();
          await settle(page);
          await expectAuditRules(page, `${tag} jobs list all`);
        } else {
          await page.locator('.desk-jobs-register__filters button', { hasText: 'Done' }).click();
          await settle(page);
          await expectAuditRules(page, `${tag} jobs list done`);
          await page.locator('.desk-jobs-register__filters button', { hasText: 'All' }).click();
          await settle(page);
          await expectAuditRules(page, `${tag} jobs list all`);
        }

        await page.getByTestId('jobs-create-primary').click();
        await page.locator('.new-job-sheet').waitFor({ timeout: 5000 });
        await expectAuditRules(page, `${tag} new job sheet`);
        await page.locator('.new-job-sheet .btn-steel').click();
        await expect(page.locator('.new-job-sheet [role="alert"]')).toBeVisible();
        await expectAuditRules(page, `${tag} new job validation`);
        await closeSheet(page);

        await openJobDetail(page, JOB_HOLLOWAY);
        await expectAuditRules(page, `${tag} job detail tasks`);

        const firstTaskExpand = page.getByRole('button', { name: /\. expand/ }).first();
        if (await firstTaskExpand.count()) {
          await firstTaskExpand.click();
          await settle(page);
          if (viewport.width < 900) {
            await page.getByRole('button', { name: 'Details', exact: true }).click();
          }
          const taskDialog = page.locator('[role="dialog"], [aria-label="Task detail"]').first();
          await taskDialog.waitFor({ timeout: 5000 });
          await expectAuditRules(page, `${tag} job task detail`);
          await taskDialog.getByRole('button', { name: 'Close' }).first().click();
          await settle(page);
        }

        if (viewport.width < 900) {
          await page.locator('.job-switcher-trigger').click();
          await page.locator('.job-switcher-menu').waitFor({ timeout: 5000 });
          await expectAuditRules(page, `${tag} job switcher open`);
          const menuBox = await page.locator('.job-switcher-menu').boundingBox();
          expect(menuBox, `${tag} job switcher box`).not.toBeNull();
          expect(menuBox!.x, `${tag} job switcher left`).toBeGreaterThanOrEqual(0);
          expect(menuBox!.x + menuBox!.width, `${tag} job switcher right`).toBeLessThanOrEqual(viewport.width + 0.5);
          await page.keyboard.press('Escape');
          await expect(page.locator('.job-switcher-menu')).toHaveCount(0);
        }

        const travel = page.locator('.pill-reveal').filter({ hasText: 'Travel' }).first();
        if (await travel.count()) {
          await travel.getByRole('button', { name: /Travel/ }).click();
          const popover = page.locator('.pill-reveal-panel').first();
          await popover.waitFor({ timeout: 5000 });
          await expectAuditRules(page, `${tag} job travel popover`);
          const link = popover.locator('a').first();
          const box = await link.boundingBox();
          expect(box, `${tag} travel popover link`).not.toBeNull();
          expect(box!.height, `${tag} travel popover link height`).toBeGreaterThanOrEqual(43.5);
          await page.keyboard.press('Escape');
          await expect(popover).toHaveCount(0);
        }

        await openEvidence(page, viewport.width);
        await expectAuditRules(page, `${tag} job evidence`);

        await openDrive(page, viewport.width);
        await expectAuditRules(page, `${tag} job drive`);

        await openMore(page, viewport.width);
        await expectAuditRules(page, `${tag} job more`);

        await openJobDetail(page, JOB_ASHWORTH);
        await expectAuditRules(page, `${tag} ashworth tasks`);
        const doneToggle = page.locator('.job-group-toggle').filter({ hasText: 'Done' }).first();
        if (await doneToggle.count()) {
          await doneToggle.click();
          await settle(page);
          await expectAuditRules(page, `${tag} ashworth done open`);
        }
        await openEvidence(page, viewport.width);
        await expectAuditRules(page, `${tag} ashworth evidence`);
        await openMore(page, viewport.width);
        await expectAuditRules(page, `${tag} ashworth more`);
        await expect(page.locator('.job-site-day-link').first(), `${tag} site day link`).toBeVisible({ timeout: 10000 });

        await openEditSheet(page);
        await expectAuditRules(page, `${tag} job edit sheet`);
        await closeSheet(page);
      });
    }

    test('focus, disabled, danger and confirmations pass', async ({ page }) => {
      test.setTimeout(240_000);
      await installJobFixtures(page);
      await preparePage(page, theme);
      let danger = '';

      for (const vp of [{ name: '360', width: 360, height: 800 }, { name: '1440', width: 1440, height: 900 }]) {
        await page.setViewportSize({ width: vp.width, height: vp.height });
        await openJobsList(page, vp.width);
        if (!danger) danger = await dangerColor(page);
        await focusAudit(page, `${theme} ${vp.name} jobs list`);

        await openJobDetail(page, JOB_HOLLOWAY);
        await focusAudit(page, `${theme} ${vp.name} job detail`);

        // New job validation and focus inside the sheet.
        await openJobsList(page, vp.width);
        await page.getByTestId('jobs-create-primary').click();
        await page.locator('.new-job-sheet').waitFor({ timeout: 5000 });
        await focusAudit(page, `${theme} ${vp.name} new job sheet`);
        await page.locator('.new-job-sheet .btn-steel').click();
        await expect(page.locator('.new-job-sheet [role="alert"]')).toBeVisible();
        await closeSheet(page);

        // Job edit validation, danger delete and confirmation.
        await openJobDetail(page, JOB_HOLLOWAY);
        await openEditSheet(page);
        await focusAudit(page, `${theme} ${vp.name} job edit sheet`);
        if (!(await page.locator('.job-detail-sheet').isVisible().catch(() => false))) {
          await openEditSheet(page);
        }
        const deleteJob = page.locator('.job-detail-sheet .btn-danger');
        expect(await deleteJob.evaluate((el) => getComputedStyle(el).color), `${theme} ${vp.name} delete job danger`).toBe(danger);
        await deleteJob.click();
        const deleteSheet = page.locator('.confirm-sheet');
        await expect(deleteSheet).toBeVisible();
        const deleteMessage = (await deleteSheet.locator('.confirm-sheet__message').textContent()) ?? '';
        await deleteSheet.locator('.confirm-sheet__cancel').click();
        expect(deleteMessage.toLowerCase(), `${theme} ${vp.name} delete job confirmation`).toContain('delete');
        await expect(page.locator('.job-detail-sheet')).toBeVisible();
        const nameInput = page.locator('#edit-job-name');
        const originalName = await nameInput.inputValue();
        const saveJob = page.locator('.job-detail-sheet .btn-steel');
        await expect(saveJob, `${theme} ${vp.name} save job ready`).toBeEnabled({ timeout: 10_000 });
        await nameInput.fill('');
        await expect(saveJob, `${theme} ${vp.name} save job ready after edit`).toBeEnabled({ timeout: 10_000 });
        await saveJob.click();
        await expect(page.locator('.job-detail-sheet [role="alert"]')).toBeVisible();
        await nameInput.fill(originalName);
        if (await page.locator('.job-detail-sheet').isVisible().catch(() => false)) await closeSheet(page);

        // Evidence: disabled Create, danger Remove and Delete folder with confirmations.
        await openEvidence(page, vp.width);
        await page.getByRole('button', { name: 'New folder' }).click();
        await expectDisabledControl(page, '.job-files-panel .meeting-pill--primary', `${theme} ${vp.name} create folder`);
        await page.getByRole('button', { name: 'Cancel' }).click();
        const removeFile = page.locator('.job-file-row__actions button', { hasText: 'Remove' }).first();
        expect(await removeFile.evaluate((el) => getComputedStyle(el).color), `${theme} ${vp.name} remove file danger`).toBe(danger);
        await removeFile.click();
        const removeSheet = page.locator('.confirm-sheet');
        await expect(removeSheet).toBeVisible();
        const removeMessage = (await removeSheet.locator('.confirm-sheet__message').textContent()) ?? '';
        await removeSheet.locator('.confirm-sheet__cancel').click();
        expect(removeMessage.toLowerCase(), `${theme} ${vp.name} remove file confirmation`).toContain('remove');
        await expect(page.locator('.job-file-row').first()).toBeVisible();
        const deleteFolder = page.getByRole('button', { name: 'Delete folder Plans' });
        expect(await deleteFolder.evaluate((el) => getComputedStyle(el).color), `${theme} ${vp.name} delete folder danger`).toBe(danger);
        await deleteFolder.click();
        const folderSheet = page.locator('.confirm-sheet');
        await expect(folderSheet).toBeVisible();
        const folderMessage = (await folderSheet.locator('.confirm-sheet__message').textContent()) ?? '';
        await folderSheet.locator('.confirm-sheet__cancel').click();
        expect(folderMessage.toLowerCase(), `${theme} ${vp.name} delete folder confirmation`).toContain('delete');
        await expect(page.getByRole('button', { name: 'Delete folder Plans' })).toBeVisible();

        // Drive: danger Unlink with confirmation (inside Folder options).
        await openDrive(page, vp.width);
        await page.locator('.job-drive-panel__options summary').first().click();
        const unlink = page.locator('.job-drive-panel__action--danger').first();
        expect(await unlink.evaluate((el) => getComputedStyle(el).color), `${theme} ${vp.name} unlink danger`).toBe(danger);
        await unlink.click();
        const unlinkSheet = page.locator('.confirm-sheet');
        await expect(unlinkSheet).toBeVisible();
        const unlinkMessage = (await unlinkSheet.locator('.confirm-sheet__message').textContent()) ?? '';
        await unlinkSheet.locator('.confirm-sheet__cancel').click();
        expect(unlinkMessage.toLowerCase(), `${theme} ${vp.name} unlink confirmation`).toContain('remove');
        await expect(page.locator('.job-drive-panel__action--danger').first()).toBeVisible();
      }
    });

    test('empty and error states', async ({ page }) => {
      test.setTimeout(180_000);
      await preparePage(page, theme);
      for (const vp of [{ name: '360', width: 360, height: 800 }, { name: '1440', width: 1440, height: 900 }]) {
        await page.setViewportSize({ width: vp.width, height: vp.height });

        // Empty Jobs register.
        await installJobFixtures(page, { jobs: [] });
        await gotoSurface(page, '/app/jobs');
        await expect(page.getByText('No jobs yet.')).toBeVisible({ timeout: 20000 });
        await expectAuditRules(page, `${theme} ${vp.name} jobs empty`);

        // Filtered to nothing.
        await page.unroute('**/rest/v1/**');
        await page.unroute('**/api/**');
        await installJobFixtures(page);
        await openJobsList(page, vp.width);
        await page.getByLabel('Search jobs, tasks and evidence').fill('zzzz-no-match');
        await settle(page);
        await expect(page.getByText('Nothing in this list.')).toBeVisible({ timeout: 5000 });
        await expectAuditRules(page, `${theme} ${vp.name} jobs filtered empty`);

        // Jobs load error.
        await page.unroute('**/rest/v1/**');
        await page.unroute('**/api/**');
        await installJobFixtures(page);
        await page.route('**/rest/v1/jobs**', async (route) => {
          await route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ message: 'boom' }) });
        });
        await gotoSurface(page, '/app/jobs');
        await expect(page.locator('.recalc-error')).toBeVisible({ timeout: 20000 });
        await expectAuditRules(page, `${theme} ${vp.name} jobs error`);

        // Empty job detail.
        await page.unroute('**/rest/v1/**');
        await page.unroute('**/api/**');
        await installJobFixtures(page, {
          jobs: [...((REST_FIXTURES.jobs as Array<Record<string, unknown>>) ?? []), EMPTY_JOB],
        });
        await openJobDetail(page, JOB_EMPTY);
        await expect(page.getByText('No tasks on this job yet.')).toBeVisible({ timeout: 10000 });
        await expectAuditRules(page, `${theme} ${vp.name} job detail empty`);

        // Missing job error.
        await page.unroute('**/rest/v1/**');
        await page.unroute('**/api/**');
        await installJobFixtures(page);
        await gotoSurface(page, '/app/jobs/00000000-0000-4000-8000-000000000099');
        await expect(page.locator('.recalc-error')).toBeVisible({ timeout: 20000 });
        await expectAuditRules(page, `${theme} ${vp.name} job detail error`);
      }
    });

    test('visual baselines', async ({ page }) => {
      test.setTimeout(300_000);
      await installJobFixtures(page);
      await preparePage(page, theme);
      for (const viewport of [
        { name: '360', width: 360, height: 800 },
        { name: '1440', width: 1440, height: 900 },
      ]) {
        await page.setViewportSize({ width: viewport.width, height: viewport.height });
        await page.unroute('**/rest/v1/**');
        await page.unroute('**/api/**');
        await installJobFixtures(page);

        await openJobsList(page, viewport.width);
        await settle(page);
        await expect(page).toHaveScreenshot(`jobs-list-${theme}-${viewport.name}.png`);

        await page.getByTestId('jobs-create-primary').click();
        await page.locator('.new-job-sheet').waitFor({ timeout: 5000 });
        await page.locator('.new-job-sheet .btn-steel').click();
        await expect(page.locator('.new-job-sheet [role="alert"]')).toBeVisible();
        await settle(page);
        await expect(page).toHaveScreenshot(`new-job-${theme}-${viewport.name}.png`);
        await closeSheet(page);

        await openJobDetail(page, JOB_HOLLOWAY);
        await settle(page);
        await expect(page).toHaveScreenshot(`job-detail-tasks-${theme}-${viewport.name}.png`);

        if (viewport.width < 900) {
          await page.locator('.job-switcher-trigger').click();
          await page.locator('.job-switcher-menu').waitFor({ timeout: 5000 });
          await settle(page);
          await expect(page).toHaveScreenshot(`job-switcher-${theme}-${viewport.name}.png`);
          await page.keyboard.press('Escape');
        }

        await openEvidence(page, viewport.width);
        if (viewport.width < 900) await page.locator('.job-files-panel').scrollIntoViewIfNeeded();
        await settle(page);
        await expect(page).toHaveScreenshot(`job-evidence-${theme}-${viewport.name}.png`);

        await openDrive(page, viewport.width);
        await settle(page);
        await expect(page).toHaveScreenshot(`job-drive-${theme}-${viewport.name}.png`);

        await openJobDetail(page, JOB_ASHWORTH);
        await settle(page);
        await expect(page).toHaveScreenshot(`job-done-${theme}-${viewport.name}.png`);
        await openMore(page, viewport.width);
        await settle(page);
        await expect(page).toHaveScreenshot(`job-more-${theme}-${viewport.name}.png`);

        await openEditSheet(page);
        await settle(page);
        await expect(page).toHaveScreenshot(`job-edit-${theme}-${viewport.name}.png`);
        await closeSheet(page);
      }
    });

    test('visual baselines empty job', async ({ page }) => {
      test.setTimeout(120_000);
      await installJobFixtures(page, {
        jobs: [...((REST_FIXTURES.jobs as Array<Record<string, unknown>>) ?? []), EMPTY_JOB],
      });
      await preparePage(page, theme);
      for (const viewport of [
        { name: '360', width: 360, height: 800 },
        { name: '1440', width: 1440, height: 900 },
      ]) {
        await page.setViewportSize({ width: viewport.width, height: viewport.height });
        await openJobDetail(page, JOB_EMPTY);
        await settle(page);
        await expect(page).toHaveScreenshot(`job-empty-${theme}-${viewport.name}.png`);
      }
    });
  });
}
