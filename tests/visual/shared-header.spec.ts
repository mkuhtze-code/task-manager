import { test, expect, type Page } from '@playwright/test';
import { preparePage } from './support/session';
import { stubBackend, gotoSurface } from './support/app';

/**
 * Shared header geometry, wave and fit contract.
 *
 * Today, Jobs, Meetings and Travel render one header frame: same card height,
 * same slots in the same places, same readout box, same stats row and the same
 * action row. The full-width blue wave is one shared accent whose phase changes
 * per page and whose track flows continuously; moving between pages starts a
 * real browser view transition so the header morphs in place.
 *
 * Real values must fit at 360 px, 320 px and with the phone font one step
 * larger: no ellipsis, no overlap, no text cut by a slot edge.
 */

const PAGES = [
  ['today', '/app'],
  ['jobs', '/app/jobs'],
  ['meetings', '/app/meetings'],
  ['travel', '/app/travel'],
] as const;

const FONT_STEP_CSS = `
  .page-header.page-header--unified[data-header-surface] .page-header__eyebrow { font-size: 12px; }
  .page-header.page-header--unified[data-header-surface] .page-header__title { font-size: 33.6px; }
  .page-header.page-header--unified[data-header-surface] .page-header__supporting { font-size: 15px; }
  .page-header.page-header--unified[data-header-surface] .page-header__readout-label { font-size: 10.2px; }
  .page-header.page-header--unified[data-header-surface] .page-header__signal,
  .page-header.page-header--unified[data-header-surface='today'] .page-header__readout.today-capacity-gauge .page-header__signal { font-size: 21.6px; }
  .page-header.page-header--unified[data-header-surface] .page-header__meta { font-size: 10.2px; }
  .page-header.page-header--unified[data-header-surface] .page-header__stat > span { font-size: 9.6px; }
  .page-header.page-header--unified[data-header-surface] .page-header__stat strong { font-size: 15.6px; }
  .page-header.page-header--unified[data-header-surface] .page-header__command-context { font-size: 10.2px; }
  .page-header.page-header--unified[data-header-surface] .page-header__actions :is(.btn, button, a) { font-size: 15.6px; }
`;

type HeaderSnapshot = Awaited<ReturnType<typeof readHeader>>;

async function openHeader(page: Page, path: string, surface: string) {
  await gotoSurface(page, path);
  await expect(page.locator(`[data-page-header][data-header-surface="${surface}"]`)).toBeVisible({ timeout: 20_000 });
  await page.waitForLoadState('networkidle').catch(() => {});
  await page.waitForTimeout(250);
}

async function applyFontStep(page: Page) {
  await page.addStyleTag({ content: FONT_STEP_CSS });
  await page.evaluate(() => window.dispatchEvent(new Event('resize')));
  await page.waitForTimeout(180);
}

async function applyOwnerValues(page: Page) {
  await page.evaluate(() => {
    const h = document.querySelector('[data-page-header]') as HTMLElement;
    const signal = h.querySelector('.page-header__signal');
    const meta = h.querySelector('.page-header__meta');
    if (signal) signal.textContent = '8h 55m left';
    if (meta) meta.textContent = '8a–4:45p workday';
    const values = ['8h 55m', '10m', '10m', '8h 45m'];
    h.querySelectorAll('.page-header__stat strong').forEach((el, index) => {
      if (values[index]) el.textContent = values[index];
    });
  });
  await page.waitForTimeout(220);
}

async function readHeader(page: Page) {
  return page.evaluate(() => {
    const h = document.querySelector('[data-page-header]') as HTMLElement | null;
    if (!h) return null;
    const box = (el: Element | null) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      return {
        left: r.left, top: r.top, right: r.right, bottom: r.bottom,
        width: r.width, height: r.height,
        fontSize: cs.fontSize, lineHeight: parseFloat(cs.lineHeight) || 0,
        color: cs.color, overflow: cs.overflow, textOverflow: cs.textOverflow,
        scrollWidth: (el as HTMLElement).scrollWidth,
        clientWidth: (el as HTMLElement).clientWidth,
        scrollHeight: (el as HTMLElement).scrollHeight,
        clientHeight: (el as HTMLElement).clientHeight,
      };
    };
    const q = (sel: string) => box(h.querySelector(sel));
    const hcs = getComputedStyle(h);
    const stats = h.querySelector('.page-header__stats') as HTMLElement | null;
    let effectiveStatsOpacity = 1;
    let node: HTMLElement | null = stats;
    while (node) {
      effectiveStatsOpacity *= parseFloat(getComputedStyle(node).opacity);
      if (node === h) break;
      node = node.parentElement;
    }
    const statSpans = Array.from(h.querySelectorAll('.page-header__stat > span')).map((el) => box(el));
    const statStrongs = Array.from(h.querySelectorAll('.page-header__stat strong')).map((el) => box(el));
    const action = h.querySelector('.page-header__actions :is(button, a)');
    const line = h.querySelector('.page-header__line') as HTMLElement | null;
    const track = h.querySelector('.page-header__wave-track') as HTMLElement | null;
    const waves = Array.from(h.querySelectorAll('.page-header__wave'));
    const waveStroke = h.querySelector('.page-header__wave-stroke');
    const waveGlow = h.querySelector('.page-header__wave-glow');
    const supportingSpan = h.querySelector('.page-header__supporting span');
    return {
      surface: h.dataset.headerSurface,
      card: box(h),
      padding: [hcs.paddingTop, hcs.paddingRight, hcs.paddingBottom, hcs.paddingLeft],
      eyebrow: q('.page-header__eyebrow'),
      eyebrowText: h.querySelector('.page-header__eyebrow')?.textContent?.trim(),
      title: q('.page-header__title'),
      titleText: h.querySelector('.page-header__title')?.textContent?.trim(),
      titleWhiteSpace: getComputedStyle(h.querySelector('.page-header__title') as Element).whiteSpace,
      supporting: q('.page-header__supporting'),
      supportingSpan: box(supportingSpan),
      supportingSpanOverflow: supportingSpan ? getComputedStyle(supportingSpan).overflow : 'none',
      readout: q('.page-header__readout'),
      readoutLabel: q('.page-header__readout-label'),
      readoutLabelText: h.querySelector('.page-header__readout-label')?.textContent?.trim(),
      signal: q('.page-header__signal'),
      signalText: h.querySelector('.page-header__signal')?.textContent?.trim(),
      meta: q('.page-header__meta'),
      metaText: h.querySelector('.page-header__meta')?.textContent?.trim(),
      line: q('.page-header__line'),
      wave: box(waves[0] ?? null),
      waveTrack: box(track),
      waveCopies: waves.length,
      wavePath: waveStroke?.getAttribute('d') ?? '',
      waveGlowPath: waveGlow?.getAttribute('d') ?? '',
      wavePoint: line?.getAttribute('data-squiggle-point') ?? '',
      waveIndex: line?.getAttribute('data-wave-index') ?? '',
      waveAnimations: track ? track.getAnimations().map((a) => ({ name: (a as CSSAnimation).animationName ?? '', state: a.playState })) : [],
      waveTransform: track ? getComputedStyle(track).transform : '',
      stats: q('.page-header__stats'),
      statSpans,
      statStrongs,
      statSpansText: Array.from(h.querySelectorAll('.page-header__stat > span')).map((el) => el.textContent?.trim() ?? ''),
      statStrongsText: Array.from(h.querySelectorAll('.page-header__stat strong')).map((el) => el.textContent?.trim() ?? ''),
      effectiveStatsOpacity,
      command: q('.page-header__command'),
      commandContext: q('.page-header__command-context'),
      action: box(action),
      actionText: action?.textContent?.trim() ?? '',
      cardScrollHeight: h.scrollHeight,
      cardClientHeight: h.clientHeight,
    };
  });
}

function expectClose(actual: number, expected: number, label: string, tolerance = 1) {
  expect(Math.abs(actual - expected), `${label}: ${actual} vs ${expected}`).toBeLessThanOrEqual(tolerance);
}

async function auditHeader(page: Page) {
  return page.evaluate(() => {
    const h = document.querySelector('[data-page-header]') as HTMLElement;
    const card = h.getBoundingClientRect();
    const readout = h.querySelector('.page-header__readout') as HTMLElement;
    const rBox = readout.getBoundingClientRect();
    const slots: Array<{ name: string; el: Element }> = [];
    const add = (name: string, el: Element | null) => { if (el) slots.push({ name, el }); };
    add('title', h.querySelector('.page-header__title'));
    add('eyebrow', h.querySelector('.page-header__eyebrow'));
    add('supporting', h.querySelector('.page-header__supporting span'));
    add('readout-label', h.querySelector('.page-header__readout-label'));
    add('signal', h.querySelector('.page-header__signal'));
    add('meta', h.querySelector('.page-header__meta'));
    h.querySelectorAll('.page-header__stat > span').forEach((el, i) => add(`stat-label-${i}`, el));
    h.querySelectorAll('.page-header__stat strong').forEach((el, i) => add(`stat-value-${i}`, el));
    add('command-context', h.querySelector('.page-header__command-context'));
    add('action', h.querySelector('.page-header__actions :is(button, a)'));
    const violations: string[] = [];
    for (const { name, el } of slots) {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      if ((el as HTMLElement).scrollWidth > (el as HTMLElement).clientWidth + 1) {
        violations.push(`${name} overflows horizontally (${(el as HTMLElement).scrollWidth}/${(el as HTMLElement).clientWidth})`);
      }
      const verticalRelevant = ['supporting', 'readout-label', 'meta', 'command-context'].includes(name)
        || /(hidden|clip|auto|scroll)/.test(cs.overflowY);
      if (verticalRelevant && (el as HTMLElement).scrollHeight > (el as HTMLElement).clientHeight + 1.5) {
        violations.push(`${name} overflows vertically (${(el as HTMLElement).scrollHeight}/${(el as HTMLElement).clientHeight})`);
      }
      if (['signal', 'meta', 'stat-value-0', 'stat-value-1', 'stat-value-2', 'stat-value-3'].includes(name) && cs.textOverflow === 'ellipsis') {
        violations.push(`${name} uses an ellipsis`);
      }
      if (r.left < card.left - 0.5 || r.right > card.right + 0.5 || r.top < card.top - 0.5 || r.bottom > card.bottom + 0.5) {
        violations.push(`${name} leaves the card`);
      }
    }
    const label = h.querySelector('.page-header__readout-label')?.getBoundingClientRect();
    const signal = h.querySelector('.page-header__signal')?.getBoundingClientRect();
    const meta = h.querySelector('.page-header__meta')?.getBoundingClientRect();
    for (const [name, el] of [['label', label], ['signal', signal], ['meta', meta]] as const) {
      if (!el) continue;
      if (el.left < rBox.left - 0.5 || el.right > rBox.right + 0.5) violations.push(`readout ${name} leaves readout box horizontally`);
      if (el.bottom > rBox.bottom - 4) violations.push(`readout ${name} touches readout bottom`);
    }
    if (label && signal && label.bottom > signal.top + 0.5) violations.push('readout label overlaps the signal');
    if (signal && meta && signal.bottom > meta.top + 0.5) violations.push('readout signal overlaps the meta');
    h.querySelectorAll('.page-header__stat').forEach((stat, i) => {
      const l = stat.querySelector('span')?.getBoundingClientRect();
      const v = stat.querySelector('strong')?.getBoundingClientRect();
      if (l && v && l.bottom > v.top + 0.5) violations.push(`stat label ${i} overlaps its value`);
      const s = stat.getBoundingClientRect();
      if (v && (v.left < s.left - 0.5 || v.right > s.right + 0.5 || v.bottom > s.bottom + 1)) violations.push(`stat value ${i} leaves its column`);
    });
    const context = h.querySelector('.page-header__command-context')?.getBoundingClientRect();
    const action = h.querySelector('.page-header__actions :is(button, a)')?.getBoundingClientRect();
    if (context && action && context.right > action.left + 0.5) violations.push('command context overlaps the action');
    if (h.scrollHeight > h.clientHeight + 1) violations.push(`card scrolls (${h.scrollHeight}/${h.clientHeight})`);
    return { violations };
  });
}

for (const viewport of [{ width: 360, height: 800 }, { width: 390, height: 844 }]) {
  test(`shared header geometry is identical on all four pages at ${viewport.width}x${viewport.height}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await stubBackend(page);
    await preparePage(page, 'light');

    const snapshots: HeaderSnapshot[] = [];
    for (const [surface, path] of PAGES) {
      await openHeader(page, path, surface);
      const snap = await readHeader(page);
      expect(snap, `${surface} header rendered`).not.toBeNull();
      snapshots.push(snap!);
    }

    const [today, jobs, meetings, travel] = snapshots;
    for (const snap of snapshots) {
      expect(snap!.titleText, 'page title identifies the surface').toMatch(/^(Today|Jobs|Meetings|Travel)$/);
      expect(snap!.titleWhiteSpace, `${snap!.surface} title never wraps`).toBe('nowrap');
      expect(snap!.title!.height, `${snap!.surface} title is one line`).toBeLessThanOrEqual(snap!.title!.lineHeight * 1.35);
      expect(snap!.title!.scrollWidth, `${snap!.surface} title is not clipped`).toBeLessThanOrEqual(snap!.title!.clientWidth + 1);
      expect(snap!.eyebrow!.height, `${snap!.surface} eyebrow is one line`).toBeLessThanOrEqual(15.5);
      expect(snap!.eyebrow!.scrollWidth, `${snap!.surface} eyebrow is not clipped`).toBeLessThanOrEqual(snap!.eyebrow!.clientWidth + 1);
      expect(snap!.supporting!.height, `${snap!.surface} supporting slot is two lines tall`).toBeGreaterThanOrEqual(33);
      expect(snap!.supporting!.height, `${snap!.surface} supporting slot is fixed`).toBeLessThanOrEqual(35);
      expect(snap!.cardScrollHeight, `${snap!.surface} card content fits inside the frame`).toBeLessThanOrEqual(snap!.cardClientHeight + 1);

      // Readout: one box, one type scale, text inside it.
      expect(snap!.readout!.width, `${snap!.surface} readout width`).toBeCloseTo(110, 0);
      expect(snap!.readout!.height, `${snap!.surface} readout height`).toBeCloseTo(88, 0);
      expect(parseFloat(snap!.signal!.fontSize), `${snap!.surface} readout value size`).toBeLessThanOrEqual(18.05);
      expect(parseFloat(snap!.signal!.fontSize), `${snap!.surface} readout value size is readable`).toBeGreaterThanOrEqual(16.5);
      for (const [name, slot] of [
        ['label', snap!.readoutLabel],
        ['value', snap!.signal],
        ['meta', snap!.meta],
      ] as const) {
        if (!slot) continue;
        expect(slot.left, `${snap!.surface} readout ${name} starts inside the box`).toBeGreaterThanOrEqual(snap!.readout!.left - 0.5);
        expect(slot.right, `${snap!.surface} readout ${name} stays inside the box`).toBeLessThanOrEqual(snap!.readout!.right + 0.5);
        expect(slot.bottom, `${snap!.surface} readout ${name} stays inside the box`).toBeLessThanOrEqual(snap!.readout!.bottom - 5);
        expect(slot.scrollWidth, `${snap!.surface} readout ${name} is not clipped horizontally`).toBeLessThanOrEqual(slot.clientWidth + 1);
        expect(slot.scrollHeight, `${snap!.surface} readout ${name} is not clipped vertically`).toBeLessThanOrEqual(slot.clientHeight + 2);
      }

      // One full-width wave: two seamless copies on a flowing track.
      expect(snap!.line!.height, `${snap!.surface} line height`).toBeCloseTo(18, 0);
      expect(snap!.wave!.height, `${snap!.surface} wave height`).toBeCloseTo(snap!.line!.height, 0);
      expect(snap!.wave!.width, `${snap!.surface} wave spans the full line width`).toBeCloseTo(snap!.line!.width, 0);
      expect(snap!.waveTrack!.width, `${snap!.surface} wave track holds two seamless full-width copies`).toBeCloseTo(snap!.line!.width * 2, 0);
      expect(snap!.waveCopies, `${snap!.surface} has two seamless wave copies`).toBe(2);
      expect(snap!.wavePath, `${snap!.surface} wave path exists`).toContain('L300.0');
      expect(snap!.wavePath.split('L').length, `${snap!.surface} wave is a real curve`).toBeGreaterThan(40);
      expect(snap!.waveGlowPath, `${snap!.surface} glow follows the same curve`).toBe(snap!.wavePath);
      expect(snap!.waveAnimations.some((a) => a.state === 'running'), `${snap!.surface} wave track is flowing`).toBe(true);

      // Stats: light, readable values, never clipped, never faded by an ancestor.
      expect(snap!.effectiveStatsOpacity, `${snap!.surface} stats are not faded`).toBeGreaterThanOrEqual(0.99);
      expect(snap!.statSpans).toHaveLength(4);
      expect(snap!.statStrongs).toHaveLength(4);
      for (const label of snap!.statSpans) {
        expect(label!.scrollWidth, `${snap!.surface} stat label is not clipped`).toBeLessThanOrEqual(label!.clientWidth + 1);
        expect(label!.textOverflow, `${snap!.surface} stat label has no ellipsis`).not.toBe('ellipsis');
      }
      for (const [index, strong] of snap!.statStrongs.entries()) {
        expect(strong!.color, `${snap!.surface} stat value is light ink`).toBe('rgb(244, 247, 248)');
        expect(strong!.bottom, `${snap!.surface} stat value stays inside the card`).toBeLessThanOrEqual(snap!.card!.bottom - 12);
        expect(strong!.scrollWidth, `${snap!.surface} stat value is not clipped`).toBeLessThanOrEqual(strong!.clientWidth + 1);
        expect(strong!.textOverflow, `${snap!.surface} stat value has no ellipsis`).not.toBe('ellipsis');
        const label = snap!.statSpans[index]!;
        expect(strong!.top, `${snap!.surface} stat value clears its label`).toBeGreaterThanOrEqual(label.bottom - 0.5);
      }

      // Command row: one 44px action in the same place.
      expect(snap!.action, `${snap!.surface} has one action button`).not.toBeNull();
      expect(snap!.action!.height, `${snap!.surface} action height`).toBeCloseTo(44, 0);
      expect(snap!.action!.bottom, `${snap!.surface} action stays inside the card`).toBeLessThanOrEqual(snap!.card!.bottom - 10);
    }

    // Cross-page parity: everything except the wave phase and the words matches.
    for (const other of [jobs, meetings, travel]) {
      expectClose(other!.card!.top, today!.card!.top, 'card top');
      expectClose(other!.card!.height, today!.card!.height, 'card height');
      expectClose(other!.card!.width, today!.card!.width, 'card width');
      expectClose(other!.card!.left, today!.card!.left, 'card left');
      expectClose(other!.eyebrow!.top, today!.eyebrow!.top, 'eyebrow top');
      expectClose(other!.eyebrow!.height, today!.eyebrow!.height, 'eyebrow height');
      expectClose(other!.title!.top, today!.title!.top, 'title top');
      expectClose(parseFloat(other!.title!.fontSize), parseFloat(today!.title!.fontSize), 'title size');
      expectClose(other!.supporting!.top, today!.supporting!.top, 'supporting top');
      expectClose(other!.supporting!.height, today!.supporting!.height, 'supporting height');
      expectClose(other!.line!.top, today!.line!.top, 'line top');
      expectClose(other!.line!.left, today!.line!.left, 'line left');
      expectClose(other!.line!.width, today!.line!.width, 'line width');
      expectClose(other!.wave!.top, today!.wave!.top, 'wave top');
      expectClose(other!.wave!.width, today!.wave!.width, 'wave width');
      expectClose(other!.readout!.top, today!.readout!.top, 'readout top');
      expectClose(other!.readout!.left, today!.readout!.left, 'readout left');
      expectClose(other!.readout!.width, today!.readout!.width, 'readout width');
      expectClose(other!.readout!.height, today!.readout!.height, 'readout height');
      expectClose(other!.signal!.top, today!.signal!.top, 'readout value top');
      expectClose(other!.stats!.top, today!.stats!.top, 'stats top');
      expectClose(other!.stats!.height, today!.stats!.height, 'stats height');
      expectClose(other!.command!.top, today!.command!.top, 'command top');
      expectClose(other!.command!.height, today!.command!.height, 'command height');
      expectClose(other!.action!.top, today!.action!.top, 'action top');
      expectClose(other!.action!.height, today!.action!.height, 'action height');
      expectClose(other!.action!.right, today!.action!.right, 'action right');
    }

    // Each page has its own phase of the same full-width wave family.
    const points = snapshots.map((s) => s!.wavePoint);
    expect(new Set(points).size, 'each page has its own wave point').toBe(4);
    expect(parseFloat(points[0]!)).toBeLessThan(parseFloat(points[1]!));
    expect(parseFloat(points[1]!)).toBeLessThan(parseFloat(points[2]!));
    expect(parseFloat(points[2]!)).toBeLessThan(parseFloat(points[3]!));
    expect(new Set(snapshots.map((s) => s!.wavePath)).size, 'wave shapes change between pages').toBe(4);

    // The travelling motion is real, not a static stroke.
    await applyFontStep(page);
    const beforeMove = await readHeader(page);
    await page.waitForTimeout(700);
    const afterMove = await readHeader(page);
    expect(afterMove!.waveTransform, 'wave track moves along the line over time').not.toBe(beforeMove!.waveTransform);
  });
}

test('phone header fits every surface at 360 and 320 px, including owner values and larger font', async ({ page }) => {
  test.setTimeout(120_000);
  await stubBackend(page);

  for (const width of [360, 320]) {
    await page.setViewportSize({ width, height: 800 });
    for (const fontStep of [false, true]) {
      await preparePage(page, 'dark');
      const audits: Array<Awaited<ReturnType<typeof auditHeader>>> = [];
      const snapshots: HeaderSnapshot[] = [];
      for (const [surface, path] of PAGES) {
        await openHeader(page, path, surface);
        if (fontStep) await applyFontStep(page);
        if (surface === 'today') await applyOwnerValues(page);
        const snap = await readHeader(page);
        expect(snap, `${surface} header at ${width}px fontStep=${fontStep}`).not.toBeNull();
        snapshots.push(snap!);
        const audit = await auditHeader(page);
        expect(audit.violations, `${surface} @${width}px fontStep=${fontStep}: ${audit.violations.join('; ')}`).toEqual([]);
        audits.push(audit);
        if (width === 320 && surface === 'today') {
          const clippedDockLabels = await page.evaluate(() => {
            const labels = Array.from(document.querySelectorAll('.ins-system-dock__label')) as HTMLElement[];
            return labels.filter((el) => el.scrollWidth > el.clientWidth + 1).map((el) => el.textContent?.trim() ?? '');
          });
          expect(clippedDockLabels, `dock labels fit at 320px fontStep=${fontStep}`).toEqual([]);
        }
      }
      const [today, jobs, meetings, travel] = snapshots;
      expect(today!.card!.height, `card height is shared @${width}px fontStep=${fontStep}`).toBeGreaterThanOrEqual(304);
      expect(today!.card!.height, `card height does not balloon @${width}px fontStep=${fontStep}`).toBeLessThanOrEqual(310);
      for (const other of [jobs, meetings, travel]) {
        expectClose(other!.card!.height, today!.card!.height, `card height parity @${width}px fontStep=${fontStep}`);
        expectClose(other!.readout!.height, today!.readout!.height, `readout height parity @${width}px fontStep=${fontStep}`);
        expectClose(other!.supporting!.top, today!.supporting!.top, `supporting top parity @${width}px fontStep=${fontStep}`);
        expectClose(other!.stats!.top, today!.stats!.top, `stats top parity @${width}px fontStep=${fontStep}`);
        expectClose(other!.command!.top, today!.command!.top, `command top parity @${width}px fontStep=${fontStep}`);
      }

      // Owner's reported Today values must be complete, not ellipsized or clipped.
      expect(today!.signalText).toBe('8h 55m left');
      expect(today!.signal!.scrollWidth, `TIME LEFT value fits @${width}px fontStep=${fontStep}`).toBeLessThanOrEqual(today!.signal!.clientWidth + 1);
      expect(today!.signal!.textOverflow).not.toBe('ellipsis');
      expect(today!.metaText).toBe('8a–4:45p workday');
      expect(today!.meta!.scrollWidth, `workday meta fits width @${width}px fontStep=${fontStep}`).toBeLessThanOrEqual(today!.meta!.clientWidth + 1);
      expect(today!.meta!.scrollHeight, `workday meta fits height @${width}px fontStep=${fontStep}`).toBeLessThanOrEqual(today!.meta!.clientHeight + 1);
      expect(today!.statStrongsText).toEqual(['8h 55m', '10m', '10m', '8h 45m']);
      for (const [index, strong] of today!.statStrongs.entries()) {
        expect(strong!.scrollWidth, `stat ${index} value fits @${width}px fontStep=${fontStep}`).toBeLessThanOrEqual(strong!.clientWidth + 1);
        expect(today!.statSpans[index]!.scrollWidth, `stat ${index} label fits @${width}px fontStep=${fontStep}`).toBeLessThanOrEqual(today!.statSpans[index]!.clientWidth + 1);
        expect(today!.statStrongs[index]!.top, `stat ${index} value clears label @${width}px fontStep=${fontStep}`).toBeGreaterThanOrEqual(today!.statSpans[index]!.bottom - 0.5);
      }
      expect(audits.length).toBe(4);
    }
  }
});

test('long subtitles and long readout copy stay inside the same header frame', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await stubBackend(page);
  await preparePage(page, 'light');

  for (const [surface, path] of PAGES) {
    await openHeader(page, path, surface);
    const result = await page.evaluate(() => {
      const h = document.querySelector('[data-page-header]') as HTMLElement;
      const before = h.getBoundingClientRect();
      const supporting = h.querySelector('.page-header__supporting') as HTMLElement;
      const label = h.querySelector('.page-header__readout-label') as HTMLElement;
      const meta = h.querySelector('.page-header__meta') as HTMLElement | null;
      const longSubtitle = 'Every record that belongs to this page, with its people, places, dates, follow-through and history, all in the same fixed two-line subtitle slot. '.repeat(4);
      supporting.innerHTML = `<span>${longSubtitle}</span>`;
      label.textContent = 'ON THE HORIZON';
      if (meta) meta.textContent = 'A long supporting detail that has to stay inside the same two-line readout slot without growing the card or spilling out of the box. '.repeat(2);
      const card = h.getBoundingClientRect();
      const sr = supporting.getBoundingClientRect();
      const supportingSpan = supporting.querySelector('span') as HTMLElement;
      const lr = label.getBoundingClientRect();
      const mr = meta?.getBoundingClientRect() ?? null;
      const readout = h.querySelector('.page-header__readout')!.getBoundingClientRect();
      const statStrongs = Array.from(h.querySelectorAll('.page-header__stat strong')).map((el) => el.getBoundingClientRect());
      return {
        surface: h.dataset.headerSurface,
        cardHeightBefore: before.height,
        cardHeightAfter: card.height,
        cardScroll: h.scrollHeight,
        cardClient: h.clientHeight,
        supportingHeight: sr.height,
        supportingOverflow: getComputedStyle(supportingSpan).overflow,
        supportingBottom: sr.bottom,
        cardBottom: card.bottom,
        labelBottom: lr.bottom,
        readoutBottom: readout.bottom,
        labelOverflow: getComputedStyle(label).overflow,
        labelHeight: lr.height,
        labelScrollH: label.scrollHeight,
        labelClientH: label.clientHeight,
        metaBottom: mr?.bottom ?? 0,
        metaHeight: mr?.height ?? 0,
        metaOverflow: meta ? getComputedStyle(meta).overflow : 'none',
        statBottom: Math.max(...statStrongs.map((r) => r.bottom)),
      };
    });
    expect(result.cardHeightAfter, `${surface} card height stays fixed`).toBeCloseTo(result.cardHeightBefore, 0);
    expect(result.cardHeightAfter, `${surface} card height is shared`).toBeCloseTo(304, 0);
    expect(result.supportingHeight, `${surface} subtitle slot stays two lines tall`).toBeCloseTo(34, 0);
    expect(result.supportingOverflow, `${surface} subtitle is clipped to its slot`).toBe('hidden');
    expect(result.supportingBottom, `${surface} subtitle stays above the line`).toBeLessThanOrEqual(result.cardBottom - 80);
    expect(result.labelHeight, `${surface} readout label stays in two lines`).toBeLessThanOrEqual(20.5);
    expect(result.labelBottom, `${surface} readout label stays inside the readout`).toBeLessThanOrEqual(result.readoutBottom - 30);
    expect(result.labelOverflow, `${surface} readout label is clipped to its slot`).toBe('hidden');
    expect(result.metaHeight, `${surface} readout meta stays in two lines`).toBeLessThanOrEqual(21.5);
    expect(result.metaOverflow, `${surface} readout meta is clipped to its slot`).toBe('hidden');
    expect(result.metaBottom, `${surface} readout meta stays inside the readout`).toBeLessThanOrEqual(result.readoutBottom - 5);
    expect(result.statBottom, `${surface} stats stay inside the card`).toBeLessThanOrEqual(result.cardBottom - 12);
    expect(result.cardScroll, `${surface} card does not scroll`).toBeLessThanOrEqual(result.cardClient + 1);
  }
});

test('phone bottom dock hugs the icons and labels, with and without a safe-area inset', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await stubBackend(page);
  await preparePage(page, 'dark');
  await openHeader(page, '/app', 'today');
  await page.waitForTimeout(300);

  const readDock = () => page.evaluate(() => {
    const dock = document.querySelector('.ins-system-dock') as HTMLElement | null;
    if (!dock) return null;
    const dr = dock.getBoundingClientRect();
    const tabs = Array.from(dock.querySelectorAll('.ins-system-dock__tab')).map((el) => {
      const r = el.getBoundingClientRect();
      const icon = el.querySelector('svg')?.getBoundingClientRect() ?? null;
      const label = el.querySelector('.ins-system-dock__label')?.getBoundingClientRect() ?? null;
      return {
        top: r.top, bottom: r.bottom, height: r.height,
        iconTop: icon?.top ?? 0, iconBottom: icon?.bottom ?? 0,
        labelTop: label?.top ?? 0, labelBottom: label?.bottom ?? 0, labelHeight: label?.height ?? 0,
        active: el.classList.contains('is-active'),
      };
    });
    const indicator = dock.querySelector('.ins-system-dock__indicator') as HTMLElement | null;
    const ir = indicator?.getBoundingClientRect() ?? null;
    const fab = document.querySelector('.surface-capture-fab')?.getBoundingClientRect() ?? null;
    const cs = getComputedStyle(dock);
    return {
      dock: { top: dr.top, bottom: dr.bottom, left: dr.left, right: dr.right, width: dr.width, height: dr.height },
      paddingTop: cs.paddingTop, paddingBottom: cs.paddingBottom,
      tabs,
      desktopTabs: dock.querySelectorAll('.ins-system-dock__tab').length,
      indicator: indicator ? { opacity: parseFloat(getComputedStyle(indicator).opacity), top: ir!.top, bottom: ir!.bottom, width: ir!.width, height: ir!.height } : null,
      fab: fab ? { top: fab.top, bottom: fab.bottom, left: fab.left, right: fab.right } : null,
    };
  });

  const base = await readDock();
  expect(base, 'phone dock rendered').not.toBeNull();
  expect(base!.tabs.length, 'four surface tabs in the phone dock').toBe(4);
  expect(base!.tabs.filter((t) => t.active).length, 'one active tab with pill').toBe(1);
  expect(base!.indicator, 'active pill indicator exists').not.toBeNull();
  expect(base!.indicator!.opacity, 'active pill indicator is visible').toBeGreaterThan(0.5);
  expect(base!.indicator!.width, 'active pill has width').toBeGreaterThan(30);
  expect(base!.indicator!.height, 'active pill has height').toBeGreaterThan(30);
  expect(base!.desktopTabs).toBe(4);
  expect(base!.dock.height, 'dock hugs tabs instead of leaving a tall bar').toBeLessThanOrEqual(60);
  expect(base!.dock.height, 'dock keeps a comfortable touch target').toBeGreaterThanOrEqual(54);
  expect(parseFloat(base!.paddingBottom), 'base bottom padding is minimal').toBeLessThanOrEqual(5);
  expectClose(base!.dock.bottom, 800, 'dock sits at viewport bottom', 0.5);
  for (const tab of base!.tabs) {
    expect(tab.height, 'tab touch target').toBeGreaterThanOrEqual(44);
    expect(tab.height, 'tab height stays hugging').toBeLessThanOrEqual(50);
    expect(tab.iconTop, 'icon starts near the dock top').toBeGreaterThanOrEqual(base!.dock.top + 4);
    expect(tab.iconTop, 'icon does not float low in the bar').toBeLessThanOrEqual(base!.dock.top + 16);
    expect(tab.labelBottom, 'label sits near the dock bottom').toBeGreaterThanOrEqual(base!.dock.bottom - 14);
    expect(tab.labelBottom, 'label stays inside the dock').toBeLessThanOrEqual(base!.dock.bottom - 4);
    expect(tab.iconTop, 'icon sits above the label').toBeLessThan(tab.labelTop);
    expect(tab.labelHeight, 'label is readable').toBeGreaterThanOrEqual(9);
  }
  if (base!.fab) {
    expect(base!.fab.bottom, 'capture button clears the dock').toBeLessThanOrEqual(base!.dock.top - 6);
  }

  // Simulate a 24px Android gesture-bar safe area: the dock grows only by that
  // inset and content sits directly above it; the capture button and workspace
  // follow the same safe-area formula.
  const SAFE = 24;
  await page.addStyleTag({
    content: `
      .ins-system-dock { padding-bottom: ${SAFE}px !important; }
      .surface-capture-fab { bottom: calc(71px + ${SAFE}px) !important; }
      .experience-mobile-frame__workspace { padding-bottom: calc(72px + ${SAFE}px) !important; }
    `,
  });
  await page.waitForTimeout(150);
  const safe = await readDock();
  expect(safe, 'phone dock rendered with safe-area inset').not.toBeNull();
  expectClose(safe!.dock.height, base!.dock.height + SAFE - 4, 'dock grows only by the safe-area inset', 1.5);
  expect(safe!.dock.height, 'dock with inset still compact').toBeLessThanOrEqual(82);
  expect(parseFloat(safe!.paddingBottom), 'safe-area padding is reserved').toBeGreaterThanOrEqual(SAFE);
  for (const tab of safe!.tabs) {
    expect(tab.labelBottom, 'label sits above the gesture area').toBeLessThanOrEqual(safe!.dock.bottom - SAFE - 4);
    expect(tab.labelBottom, 'label hugs the safe-area edge').toBeGreaterThanOrEqual(safe!.dock.bottom - SAFE - 10);
    expect(tab.labelBottom, 'label stays inside the dock').toBeGreaterThanOrEqual(safe!.dock.top + 4);
  }
  expectClose(safe!.dock.bottom, 800, 'dock stays anchored to viewport bottom', 0.5);
  if (safe!.fab && base!.fab) {
    expect(safe!.fab.bottom, 'capture button also clears the gesture area').toBeLessThanOrEqual(safe!.dock.top - 6);
    expectClose(base!.fab.bottom - safe!.fab.bottom, SAFE, 'capture button moves up by the safe-area inset', 1.5);
  }
});

type VtRecord = {
  ready: string;
  finished: string;
  pseudos: string[];
  t0: number;
};

async function installViewTransitionSpy(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as { __vtLog: VtRecord[] };
    w.__vtLog = [];
    const orig = document.startViewTransition?.bind(document);
    if (!orig) return;
    document.startViewTransition = ((...args: Parameters<typeof orig>) => {
      const rec: VtRecord = { ready: 'pending', finished: 'pending', pseudos: [], t0: performance.now() };
      w.__vtLog.push(rec);
      const t = orig(...args);
      t.ready.then(() => { rec.ready = 'ok'; }, (e) => { rec.ready = String(e); });
      t.finished.then(() => { rec.finished = 'ok'; }, (e) => { rec.finished = String(e); });
      const collect = () => {
        for (const a of document.getAnimations()) {
          const pseudo = (a.effect as KeyframeEffect | null)?.pseudoElement ?? '';
          if (pseudo.includes('view-transition') && !rec.pseudos.includes(pseudo)) rec.pseudos.push(pseudo);
        }
        if (performance.now() - rec.t0 < 420) requestAnimationFrame(collect);
      };
      requestAnimationFrame(collect);
      return t;
    }) as typeof document.startViewTransition;
  });
}

async function vtLog(page: Page) {
  await page.waitForTimeout(500);
  return page.evaluate(() => (window as unknown as { __vtLog: VtRecord[] }).__vtLog);
}

function expectMorph(log: VtRecord[], label: string) {
  expect(log.length, `${label} started a view transition`).toBeGreaterThanOrEqual(1);
  // A history traversal can briefly start a second transition while the route
  // commits; the last completed transition is the one that paints the morph.
  const okLogs = log.filter((r) => r.ready === 'ok' && r.finished === 'ok');
  expect(okLogs.length, `${label} completed a view transition`).toBeGreaterThanOrEqual(1);
  const rec = okLogs[okLogs.length - 1];
  for (const name of ['dokkit-page-header', 'dokkit-header-identity', 'dokkit-header-readout', 'dokkit-header-wave', 'dokkit-header-stats', 'dokkit-header-command']) {
    expect(rec.pseudos.some((p) => p.includes(name)), `${label} animates ${name}`).toBe(true);
  }
  return rec;
}

test('phone: bottom tabs and back morph the header in place, with the wave reshaping per page', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await stubBackend(page);
  await preparePage(page, 'light');
  await openHeader(page, '/app', 'today');
  await installViewTransitionSpy(page);

  const initial = await readHeader(page);
  expect(initial).not.toBeNull();
  const tops: number[] = [initial!.card!.top];
  const heights: number[] = [initial!.card!.height];
  const wavePoints: string[] = [initial!.wavePoint];
  const wavePaths: string[] = [initial!.wavePath];
  const titles: string[] = [initial!.titleText!];

  for (const [surface, tab] of [['jobs', 'Jobs'], ['meetings', 'Meetings'], ['travel', 'Travel']] as const) {
    await page.locator('.ins-system-dock__tab').filter({ hasText: tab }).click();
    await expect(page.locator(`[data-page-header][data-header-surface="${surface}"]`)).toBeVisible({ timeout: 20_000 });
    const log = await vtLog(page);
    expectMorph(log, `tab ${tab}`);
    const snap = await readHeader(page);
    expect(snap!.titleText).toBe(tab);
    tops.push(snap!.card!.top);
    heights.push(snap!.card!.height);
    wavePoints.push(snap!.wavePoint);
    wavePaths.push(snap!.wavePath);
    titles.push(snap!.titleText!);
  }
  for (const top of tops) expectClose(top, tops[0], 'header top stays put through tabs');
  for (const height of heights) expectClose(height, heights[0], 'header height stays put through tabs');
  expect(new Set(wavePoints).size, 'wave phase changes with each tab').toBe(4);
  expect(new Set(wavePaths).size, 'wave shape changes with each tab').toBe(4);
  expect(titles).toEqual(['Today', 'Jobs', 'Meetings', 'Travel']);

  // Back button / history navigation is a different path than the tabs.
  await page.evaluate(() => { (window as unknown as { __vtLog: VtRecord[] }).__vtLog = []; });
  await page.goBack();
  await expect(page.locator('[data-page-header][data-header-surface="meetings"]')).toBeVisible({ timeout: 20_000 });
  const backLog = await vtLog(page);
  expectMorph(backLog, 'history back');
  const backSnap = await readHeader(page);
  expect(backSnap!.titleText).toBe('Meetings');
  expectClose(backSnap!.card!.top, tops[0], 'header top stays put on back');
  expect(backSnap!.wavePoint, 'wave phase returns to the Meetings phase on back').toBe(wavePoints[2]);
  expect(backSnap!.wavePath, 'wave shape returns to the Meetings shape on back').toBe(wavePaths[2]);
});

test('desktop: sidebar navigation morphs the same header in place', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await stubBackend(page);
  await preparePage(page, 'light');
  await openHeader(page, '/app', 'today');
  await installViewTransitionSpy(page);
  const before = await readHeader(page);
  expect(before).not.toBeNull();

  await page.locator('a[href$="/jobs"]').filter({ hasText: 'Jobs' }).first().click();
  await expect(page.locator('[data-page-header][data-header-surface="jobs"]')).toBeVisible({ timeout: 20_000 });
  expectMorph(await vtLog(page), 'desktop Jobs link');
  const after = await readHeader(page);
  expect(after!.titleText).toBe('Jobs');
  expectClose(after!.card!.top, before!.card!.top, 'desktop header top stays put');
  expectClose(after!.card!.height, before!.card!.height, 'desktop header height stays put');
  expectClose(after!.line!.top, before!.line!.top, 'desktop blue line stays put');
  expect(after!.wavePoint, 'desktop wave phase changes').not.toBe(before!.wavePoint);
  expect(after!.wavePath, 'desktop wave shape changes').not.toBe(before!.wavePath);

  await page.evaluate(() => { (window as unknown as { __vtLog: VtRecord[] }).__vtLog = []; });
  await page.locator('a[href$="/travel"]').filter({ hasText: 'Travel' }).first().click();
  await expect(page.locator('[data-page-header][data-header-surface="travel"]')).toBeVisible({ timeout: 20_000 });
  expectMorph(await vtLog(page), 'desktop Travel link');
  const travel = await readHeader(page);
  expect(travel!.titleText).toBe('Travel');
  expectClose(travel!.card!.top, before!.card!.top, 'desktop header top stays put to Travel');
  expectClose(travel!.card!.height, before!.card!.height, 'desktop header height stays put to Travel');
});
