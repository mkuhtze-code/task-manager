import { test, expect, type Page } from '@playwright/test';
import { preparePage, TEST_USER_ID } from './support/session';
import { stubBackend, gotoSurface } from './support/app';
import { ANALYTICS_FIXTURES, JOB_ASHWORTH, JOB_HOLLOWAY } from './fixtures/data';

/**
 * Part eight visual fit pass.
 *
 * Each check asks one question: does the screen fit its own frame?
 * The same audit runs across screens, widths and themes so a fix lands in a
 * shared rule instead of one page.
 */

const WIDTHS = [360, 390, 430, 768, 1440] as const;
const THEMES = ['light', 'dark'] as const;
const TRIP_ID = 'p1000000-0000-4000-8000-000000000001';
const MEETINGS = [
  'm1000000-0000-4000-8000-000000000001',
  'm1000000-0000-4000-8000-000000000002',
  'm1000000-0000-4000-8000-000000000003',
];

async function openAt(page: Page, path: string, width: number, theme: 'light' | 'dark', overrides: Record<string, unknown[]> = {}) {
  await page.setViewportSize({ width, height: width >= 1000 ? 900 : width >= 700 ? 900 : 800 });
  await stubBackend(page, overrides);
  await preparePage(page, theme);
  await gotoSurface(page, path);
  await page.waitForTimeout(160);
}

async function openTodayState(page: Page, width: number, theme: 'light' | 'dark') {
  await openAt(page, '/app', width, theme);
  await expect(page.locator('[data-testid="today-instrument"]')).toBeVisible();
}

test.describe('fit pass: day ring label', () => {
  const states: Array<[string, string]> = [
    ['clear', 'Day clear'],
    ['available', '2h 15m left'],
    ['full', 'Day full'],
    ['over', '40m short'],
    ['outside', 'Outside'],
    ['ended', 'Ended'],
  ];

  for (const theme of THEMES) {
    test(`day ring keeps every state label inside the ring (${theme})`, async ({ page }) => {
      await openTodayState(page, 360, theme);
      for (const width of WIDTHS) {
        await page.setViewportSize({ width, height: width >= 1000 ? 900 : width >= 700 ? 900 : 800 });
        await page.waitForTimeout(60);
        for (const [state, label] of states) {
          const result = await page.evaluate(({ state, label }) => {
            const gauge = document.querySelector<HTMLElement>('.today-capacity-gauge:not([hidden])');
            if (!gauge) return { ok: false, reason: 'no gauge' };
            gauge.setAttribute('data-capacity-state', state);
            const strong = gauge.querySelector<HTMLElement>('.today-capacity-gauge__copy strong');
            if (!strong) return { ok: false, reason: 'no label' };
            const previous = strong.textContent;
            strong.textContent = label;
            const g = gauge.getBoundingClientRect();
            const t = strong.getBoundingClientRect();
            // The SVG ring uses an 88 viewBox with r=37 and stroke 5.5.
            const scale = g.width / 88;
            const innerRadius = (37 - 2.75) * scale;
            const cx = g.left + g.width / 2;
            const cy = g.top + g.height / 2;
            const corners = [
              [t.left, t.top], [t.right, t.top], [t.left, t.bottom], [t.right, t.bottom],
            ];
            const maxDistance = Math.max(...corners.map(([x, y]) => Math.hypot(x - cx, y - cy)));
            // Text must also stay inside the copy box, not clip.
            const clipped = strong.scrollWidth > strong.clientWidth + 1;
            const fit = maxDistance <= innerRadius + 0.5 && !clipped;
            strong.textContent = previous;
            return {
              ok: fit,
              state, label, width: Math.round(g.width), innerRadius: +innerRadius.toFixed(1),
              maxDistance: +maxDistance.toFixed(1), clipped, textWidth: strong.scrollWidth, clientWidth: strong.clientWidth,
              strongW: +t.width.toFixed(1), strongH: +t.height.toFixed(1), strongCx: +(t.left + t.width / 2 - cx).toFixed(1), strongCy: +(t.top + t.height / 2 - cy).toFixed(1),
            };
          }, { state, label });
          expect(result.ok, JSON.stringify(result)).toBe(true);
        }
      }
    });
  }
});

test.describe('fit pass: floating capture clears content', () => {
  for (const theme of THEMES) {
    test(`Today content scrolls clear of Capture and the dock (${theme})`, async ({ page }) => {
      await openTodayState(page, 360, theme);
      for (const width of WIDTHS) {
        await page.setViewportSize({ width, height: width >= 1000 ? 900 : width >= 700 ? 900 : 800 });
        await page.waitForTimeout(80);
        const result = await page.evaluate(() => {
          const board = document.querySelector<HTMLElement>('.today-period-board');
          let scrollEl = board?.parentElement ?? null;
          while (scrollEl) {
            if (scrollEl.scrollHeight > scrollEl.clientHeight + 1) scrollEl.scrollTop = scrollEl.scrollHeight;
            scrollEl = scrollEl.parentElement;
          }
          window.scrollTo(0, document.documentElement.scrollHeight);
          const periods = Array.from(document.querySelectorAll<HTMLElement>('.today-period-board__period'));
          const last = periods[periods.length - 1];
          const capture = document.querySelector<HTMLElement>(
            '.today-period-board__capture-float > button, [data-testid="surface-capture-primary"], .surface-capture-fab'
          );
          if (!board || !last || !capture) {
            return {
              ok: false, reason: 'missing element', hasBoard: !!board, hasLast: !!last, hasCapture: !!capture,
              body: document.body.innerText.slice(0, 180), width: window.innerWidth,
            };
          }
          const rect = last.getBoundingClientRect();
          const cap = capture.getBoundingClientRect();
          const dockEl = document.querySelector<HTMLElement>('[data-instrument-dock]');
          const dock = dockEl && getComputedStyle(dockEl).position === 'fixed' && dockEl.getBoundingClientRect().top > 40
            ? dockEl.getBoundingClientRect() : null;
          const bottomOfLastContent = Math.max(
            rect.bottom,
            ...Array.from(last.querySelectorAll<HTMLElement>('.today-period-board__task-line, .today-period-board__commitment-entry'))
              .map((el) => el.getBoundingClientRect().bottom)
          );
          return {
            ok: bottomOfLastContent <= cap.top - 8 && (!dock || bottomOfLastContent <= dock.top - 4),
            bottomOfLastContent, capTop: cap.top, dockTop: dock?.top ?? null, width: window.innerWidth,
          };
        });
        expect(result.ok, JSON.stringify(result)).toBe(true);
      }
    });
  }

  test('Calendar content scrolls clear of the shared Capture button', async ({ page }) => {
    await openAt(page, '/app/calendar', 360, 'light');
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: width >= 1000 ? 900 : width >= 700 ? 900 : 800 });
      await page.waitForTimeout(80);
      const result = await page.evaluate(() => {
        const main = document.querySelector<HTMLElement>('.calendar-shell');
        let scrollEl = main?.parentElement ?? null;
        while (scrollEl) {
          if (scrollEl.scrollHeight > scrollEl.clientHeight + 1) scrollEl.scrollTop = scrollEl.scrollHeight;
          scrollEl = scrollEl.parentElement;
        }
        window.scrollTo(0, document.documentElement.scrollHeight);
        const fab = document.querySelector<HTMLElement>('.surface-capture-fab');
        if (!main || !fab) return { ok: true, noFab: true };
        const leaves = Array.from(main.querySelectorAll<HTMLElement>('button, a, p, h1, h2, h3, li, span'))
          .filter((el) => el.children.length === 0 && el.textContent?.trim() && el.getClientRects().length);
        const contentBottom = Math.max(...leaves.map((el) => el.getBoundingClientRect().bottom));
        const fabRect = fab.getBoundingClientRect();
        const visibleFab = getComputedStyle(fab).visibility !== 'hidden' && getComputedStyle(fab).display !== 'none';
        return { ok: !visibleFab || contentBottom <= fabRect.top - 4, contentBottom, fabTop: fabRect.top, width: window.innerWidth };
      });
      expect(result.ok, JSON.stringify(result)).toBe(true);
    }
  });
});

test.describe('fit pass: timeline hour labels', () => {
  for (const theme of THEMES) {
    test(`Today period labels use one clear range format and never collide (${theme})`, async ({ page }) => {
      await openTodayState(page, 360, theme);
      for (const width of WIDTHS) {
        await page.setViewportSize({ width, height: width >= 1000 ? 900 : width >= 700 ? 900 : 800 });
        await page.waitForTimeout(60);
        const result = await page.evaluate(() => {
          const issues: string[] = [];
          const headings = Array.from(document.querySelectorAll<HTMLElement>('.today-period-board__period-heading p'));
          if (!headings.length) issues.push('no period headings');
          for (const p of headings) {
            const range = p.querySelector<HTMLElement>('.today-period-board__period-range');
            if (!range) { issues.push('missing range span'); continue; }
            if (!/^\d{1,2}(:\d{2})? (AM|PM) – \d{1,2}(:\d{2})? (AM|PM)$/.test(range.textContent?.trim() ?? '')) {
              issues.push(`format: ${range.textContent}`);
            }
            const spans = Array.from(p.children).filter((el) => el.getClientRects().length);
            for (let i = 0; i < spans.length; i += 1) {
              for (let j = i + 1; j < spans.length; j += 1) {
                const a = spans[i].getBoundingClientRect();
                const b = spans[j].getBoundingClientRect();
                if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) {
                  issues.push(`overlap: ${spans[i].textContent} / ${spans[j].textContent}`);
                }
              }
            }
            const heading = p.closest('.today-period-board__period-heading');
            if (heading && p.getBoundingClientRect().right > heading.getBoundingClientRect().right + 1) {
              issues.push('range overflows heading');
            }
            if (parseFloat(getComputedStyle(p).fontSize) < 12) issues.push('range under 12px');
          }
          return { ok: issues.length === 0, issues: issues.slice(0, 6), width: window.innerWidth };
        });
        expect(result.ok, JSON.stringify(result)).toBe(true);
      }
    });
  }

  test('Calendar gutter hour labels use the shared format and never overlap', async ({ page }) => {
    await openAt(page, '/app/calendar', 360, 'light');
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: width >= 1000 ? 900 : width >= 700 ? 900 : 800 });
      await page.waitForTimeout(80);
      const result = await page.evaluate(() => {
        const issues: string[] = [];
        const gutters = Array.from(document.querySelectorAll<HTMLElement>('.calendar-gutter'));
        if (!gutters.length) issues.push('no gutter');
        for (const gutter of gutters) {
          if (!gutter.getClientRects().length) continue;
          const labels = Array.from(gutter.querySelectorAll<HTMLElement>('.calendar-gutter__label'));
          const canvas = gutter.parentElement?.querySelector<HTMLElement>('.calendar-timeline__canvas, .calendar-week__column');
          const g = gutter.getBoundingClientRect();
          for (const label of labels) {
            const text = label.textContent?.trim() ?? '';
            if (!/^\d{1,2} (AM|PM)$/.test(text)) issues.push(`format: ${text}`);
            const r = label.getBoundingClientRect();
            if (r.left < g.left - 1 || (canvas && r.right > canvas.getBoundingClientRect().left + 1)) {
              issues.push(`outside gutter: ${text}`);
            }
            if (parseFloat(getComputedStyle(label).fontSize) < 12) issues.push('label under 12px');
          }
          for (let i = 0; i < labels.length; i += 1) {
            for (let j = i + 1; j < labels.length; j += 1) {
              const a = labels[i].getBoundingClientRect();
              const b = labels[j].getBoundingClientRect();
              if (a.top < b.bottom - 1 && b.top < a.bottom - 1 && a.left < b.right - 1 && b.left < a.right - 1) {
                issues.push(`overlap: ${labels[i].textContent}/${labels[j].textContent}`);
              }
            }
          }
        }
        return { ok: issues.length === 0, issues: issues.slice(0, 8), width: window.innerWidth };
      });
      expect(result.ok, JSON.stringify(result)).toBe(true);
    }
  });
});

const ROUTES: Array<{ name: string; path: string; rest?: Record<string, unknown[]> }> = [
  { name: 'welcome', path: '/app/welcome' },
  { name: 'today', path: '/app' },
  { name: 'jobs', path: '/app/jobs' },
  { name: 'job-detail', path: `/app/jobs/${JOB_ASHWORTH}` },
  { name: 'job-work-plan', path: `/app/jobs/${JOB_HOLLOWAY}` },
  { name: 'meetings', path: '/app/meetings' },
  ...MEETINGS.map((id, index) => ({ name: `meeting-detail-${index + 1}`, path: `/app/meetings/${id}` })),
  { name: 'travel', path: '/app/travel' },
  { name: 'trip-detail', path: `/app/travel/${TRIP_ID}` },
  { name: 'calendar', path: '/app/calendar' },
  { name: 'incoming', path: '/app/incoming' },
  { name: 'analytics', path: '/app/analytics', rest: ANALYTICS_FIXTURES },
  { name: 'teams', path: '/app/teams' },
  { name: 'connections', path: '/app/connections' },
  { name: 'preferences', path: '/app/preferences' },
  { name: 'account', path: '/app/account' },
  { name: 'billing', path: '/app/account/billing' },
];

async function auditFit(page: Page, label: string) {
  const report = await page.evaluate(() => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const visible = (el: Element) => {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      return r.width > 2 && r.height > 2 && cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) > 0.01;
    };
    const hitSize = (el: Element) => {
      const r = el.getBoundingClientRect();
      let w = r.width;
      let h = r.height;
      const before = getComputedStyle(el, '::before');
      const after = getComputedStyle(el, '::after');
      for (const pseudo of [before, after]) {
        if (pseudo.content && pseudo.content !== 'none') {
          w = Math.max(w, parseFloat(pseudo.minWidth) || 0, parseFloat(pseudo.width) || 0);
          h = Math.max(h, parseFloat(pseudo.minHeight) || 0, parseFloat(pseudo.height) || 0);
        }
      }
      return { w, h };
    };
    const desc = (el: Element) => {
      const cls = typeof (el as HTMLElement).className === 'string' ? (el as HTMLElement).className.split(/\s+/).slice(0, 2).join('.') : '';
      return `${el.tagName.toLowerCase()}${cls ? '.' + cls : ''} "${(el.textContent ?? '').trim().slice(0, 32)}"`;
    };
    const docOverflow = document.documentElement.scrollWidth > vw + 1 || document.body.scrollWidth > vw + 1;

    const clipped: string[] = [];
    const outside: string[] = [];
    const smallTargets: string[] = [];
    const all = Array.from(document.querySelectorAll<HTMLElement>('body *'));
    for (const el of all) {
      if (!visible(el)) continue;
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      if (el.closest('[aria-hidden="true"]')) continue;
      // Text clipped inside a fixed box with no ellipsis loses meaning.
      const hasOwnText = Array.from(el.childNodes).some((n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim());
      if (hasOwnText && (cs.overflowX === 'hidden' || cs.overflowX === 'clip') && cs.textOverflow !== 'ellipsis' && el.scrollWidth > el.clientWidth + 1) {
        clipped.push(desc(el));
      }
      if (hasOwnText && (cs.overflowY === 'hidden' || cs.overflowY === 'clip') && el.scrollHeight > el.clientHeight + 2 && !el.closest('.line-clamp, [data-clamp]')) {
        clipped.push('Y:' + desc(el));
      }
      if (r.right > vw + 1.5 || r.left < -1.5) {
        // Ignore content inside an intentional horizontal scroller.
        let scrollParent: Element | null = el.parentElement;
        let inScroller = false;
        while (scrollParent) {
          const s = getComputedStyle(scrollParent);
          if (['auto', 'scroll'].includes(s.overflowX) && scrollParent.scrollWidth > scrollParent.clientWidth + 1) { inScroller = true; break; }
          scrollParent = scrollParent.parentElement;
        }
        if (!inScroller && cs.position !== 'fixed') outside.push(`${desc(el)} [${Math.round(r.left)}..${Math.round(r.right)}]`);
      }
      if ((el.tagName === 'BUTTON' || el.tagName === 'A' || el.getAttribute('role') === 'button' || el.getAttribute('role') === 'tab')
        && !el.closest('p')) {
        const hit = hitSize(el);
        if (hit.w < 44 - 0.5 || hit.h < 44 - 0.5) {
          smallTargets.push(`${desc(el)} ${Math.round(hit.w)}x${Math.round(hit.h)}`);
        }
      }
    }
    return {
      docOverflow,
      scrollWidth: document.documentElement.scrollWidth,
      vw,
      clipped: clipped.slice(0, 8),
      clippedCount: clipped.length,
      outside: outside.slice(0, 8),
      outsideCount: outside.length,
      smallTargets: smallTargets.slice(0, 12),
      smallCount: smallTargets.length,
    };
  });
  const problems: string[] = [];
  if (report.docOverflow) problems.push(`document overflow ${report.scrollWidth} > ${report.vw}`);
  if (report.clippedCount) problems.push(`clipped(${report.clippedCount}): ${report.clipped.join(' | ')}`);
  if (report.outsideCount) problems.push(`outside(${report.outsideCount}): ${report.outside.join(' | ')}`);
  if (report.smallCount) problems.push(`small targets(${report.smallCount}): ${report.smallTargets.join(' | ')}`);
  return { label, problems };
}

test.describe('fit pass: screen sweep', () => {
  test.setTimeout(240_000);
  for (const theme of THEMES) {
    for (const width of WIDTHS) {
      test(`${width}px ${theme}: every screen fits its frame`, async ({ page }) => {
        const problems: string[] = [];
        for (const route of ROUTES) {
          await openAt(page, route.path, width, theme, route.rest);
          const result = await auditFit(page, `${route.name}@${width}/${theme}`);
          if (result.problems.length) problems.push(`${route.name}: ${result.problems.join(' ; ')}`);
        }
        expect(problems, problems.join('\n')).toEqual([]);
      });
    }
  }
});



