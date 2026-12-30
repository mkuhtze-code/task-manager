import { test, expect, type Page } from '@playwright/test';
import { preparePage } from './support/session';
import { stubBackend, gotoSurface } from './support/app';

/**
 * Shared header geometry and morph contract.
 *
 * Today, Jobs, Meetings and Travel must render one header frame: same card
 * height, same slots in the same places, same readout box, same stats row and
 * the same action row. The blue line sits in the same place on every page and
 * one smooth wave travels to that page's fixed point. Moving between pages
 * starts a real browser view transition so the header morphs in place.
 */

const PAGES = [
  ['today', '/app'],
  ['jobs', '/app/jobs'],
  ['meetings', '/app/meetings'],
  ['travel', '/app/travel'],
] as const;

type HeaderSnapshot = Awaited<ReturnType<typeof readHeader>>;

async function openHeader(page: Page, path: string, surface: string) {
  await gotoSurface(page, path);
  await expect(page.locator(`[data-page-header][data-header-surface="${surface}"]`)).toBeVisible({ timeout: 20_000 });
  await page.waitForLoadState('networkidle').catch(() => {});
  await page.waitForTimeout(250);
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
        color: cs.color, overflow: cs.overflow,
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
    const wavePath = h.querySelector('.page-header__wave path')?.getAttribute('d') ?? '';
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
      readout: q('.page-header__readout'),
      readoutLabel: q('.page-header__readout-label'),
      readoutLabelText: h.querySelector('.page-header__readout-label')?.textContent?.trim(),
      signal: q('.page-header__signal'),
      signalText: h.querySelector('.page-header__signal')?.textContent?.trim(),
      meta: q('.page-header__meta'),
      metaText: h.querySelector('.page-header__meta')?.textContent?.trim(),
      line: q('.page-header__line'),
      wave: q('.page-header__wave'),
      wavePath,
      stats: q('.page-header__stats'),
      statSpans,
      statStrongs,
      effectiveStatsOpacity,
      command: q('.page-header__command'),
      action: box(action),
      cardScrollHeight: h.scrollHeight,
      cardClientHeight: h.clientHeight,
    };
  });
}

function expectClose(actual: number, expected: number, label: string, tolerance = 1) {
  expect(Math.abs(actual - expected), `${label}: ${actual} vs ${expected}`).toBeLessThanOrEqual(tolerance);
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
      expect(snap!.signal!.fontSize, `${snap!.surface} readout value size`).toBe('18px');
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

      // Same line, same wave height; wave stays inside the line.
      expect(snap!.line!.height, `${snap!.surface} line height`).toBeCloseTo(14, 0);
      expect(snap!.wave!.height, `${snap!.surface} wave height`).toBeCloseTo(14, 0);
      expect(snap!.wave!.left, `${snap!.surface} wave starts inside the line`).toBeGreaterThanOrEqual(snap!.line!.left - 0.5);
      expect(snap!.wave!.right, `${snap!.surface} wave ends inside the line`).toBeLessThanOrEqual(snap!.line!.right + 0.5);

      // Stats: light, readable values, never clipped, never faded by an ancestor.
      expect(snap!.effectiveStatsOpacity, `${snap!.surface} stats are not faded`).toBeGreaterThanOrEqual(0.99);
      expect(snap!.statSpans).toHaveLength(4);
      expect(snap!.statStrongs).toHaveLength(4);
      for (const strong of snap!.statStrongs) {
        expect(strong!.color, `${snap!.surface} stat value is light ink`).toBe('rgb(244, 247, 248)');
        expect(strong!.bottom, `${snap!.surface} stat value stays inside the card`).toBeLessThanOrEqual(snap!.card!.bottom - 12);
        expect(strong!.scrollWidth, `${snap!.surface} stat value is not clipped`).toBeLessThanOrEqual(strong!.clientWidth + 1);
      }

      // Command row: one 44px action in the same place.
      expect(snap!.action, `${snap!.surface} has one action button`).not.toBeNull();
      expect(snap!.action!.height, `${snap!.surface} action height`).toBeCloseTo(44, 0);
      expect(snap!.action!.bottom, `${snap!.surface} action stays inside the card`).toBeLessThanOrEqual(snap!.card!.bottom - 10);
    }

    // Cross-page parity: everything except the wave point and the words matches.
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

    // The wave really sits at a different fixed point and changes shape.
    const points = snapshots.map((s) => s!.wave!.left);
    expect(new Set(points.map((p) => Math.round(p))).size, 'each page has its own wave point').toBe(4);
    expect(points[0]).toBeLessThan(points[1]);
    expect(points[1]).toBeLessThan(points[2]);
    expect(points[2]).toBeLessThan(points[3]);
    expect(new Set(snapshots.map((s) => s!.wavePath)).size, 'wave shapes change between pages').toBe(4);
  });
}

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
        supportingOverflow: getComputedStyle(supporting).overflow,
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

type VtRecord = {
  ready: string;
  finished: string;
  pseudos: string[];
  waveTransforms: string[];
  t0: number;
};

async function installViewTransitionSpy(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as { __vtLog: VtRecord[] };
    w.__vtLog = [];
    const orig = document.startViewTransition?.bind(document);
    if (!orig) return;
    document.startViewTransition = ((...args: Parameters<typeof orig>) => {
      const rec: VtRecord = { ready: 'pending', finished: 'pending', pseudos: [], waveTransforms: [], t0: performance.now() };
      w.__vtLog.push(rec);
      const t = orig(...args);
      t.ready.then(() => { rec.ready = 'ok'; }, (e) => { rec.ready = String(e); });
      t.finished.then(() => { rec.finished = 'ok'; }, (e) => { rec.finished = String(e); });
      const collect = () => {
        for (const a of document.getAnimations()) {
          const pseudo = (a.effect as KeyframeEffect | null)?.pseudoElement ?? '';
          if (pseudo.includes('view-transition') && !rec.pseudos.includes(pseudo)) rec.pseudos.push(pseudo);
          if (pseudo === '::view-transition-group(dokkit-header-wave)') {
            const keyframes = (a.effect as KeyframeEffect | null)?.getKeyframes?.() ?? [];
            for (const k of keyframes) {
              const key = String((k as Keyframe).transform ?? '');
              if (key && !rec.waveTransforms.includes(key)) rec.waveTransforms.push(key);
            }
          }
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

test('phone: bottom tabs and back morph the header in place, with the wave sliding along the line', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await stubBackend(page);
  await preparePage(page, 'light');
  await openHeader(page, '/app', 'today');
  await installViewTransitionSpy(page);

  const initial = await readHeader(page);
  expect(initial).not.toBeNull();
  const tops: number[] = [initial!.card!.top];
  const heights: number[] = [initial!.card!.height];
  const waveLefts: number[] = [initial!.wave!.left];
  const titles: string[] = [initial!.titleText!];

  for (const [surface, tab] of [['jobs', 'Jobs'], ['meetings', 'Meetings'], ['travel', 'Travel']] as const) {
    await page.locator('.ins-system-dock__tab').filter({ hasText: tab }).click();
    await expect(page.locator(`[data-page-header][data-header-surface="${surface}"]`)).toBeVisible({ timeout: 20_000 });
    const log = await vtLog(page);
    const tabRec = expectMorph(log, `tab ${tab}`);
    expect(tabRec.waveTransforms.length, `tab ${tab} slides the wave`).toBeGreaterThanOrEqual(2);
    const snap = await readHeader(page);
    expect(snap!.titleText).toBe(tab);
    tops.push(snap!.card!.top);
    heights.push(snap!.card!.height);
    waveLefts.push(snap!.wave!.left);
    titles.push(snap!.titleText!);
  }
  for (const top of tops) expectClose(top, tops[0], 'header top stays put through tabs');
  for (const height of heights) expectClose(height, heights[0], 'header height stays put through tabs');
  expect(new Set(waveLefts.map((v) => Math.round(v))).size, 'wave travels to each tab point').toBe(4);
  expect(titles).toEqual(['Today', 'Jobs', 'Meetings', 'Travel']);

  // Back button / history navigation is a different path than the tabs.
  await page.evaluate(() => { (window as unknown as { __vtLog: VtRecord[] }).__vtLog = []; });
  await page.goBack();
  await expect(page.locator('[data-page-header][data-header-surface="meetings"]')).toBeVisible({ timeout: 20_000 });
  const backLog = await vtLog(page);
  const backRec = expectMorph(backLog, 'history back');
  expect(backRec.waveTransforms.length, 'back morph moves the wave from the Travel point back to the Meetings point').toBeGreaterThanOrEqual(2);
  const backSnap = await readHeader(page);
  expect(backSnap!.titleText).toBe('Meetings');
  expectClose(backSnap!.card!.top, tops[0], 'header top stays put on back');
  expectClose(backSnap!.wave!.left, waveLefts[2], 'wave returns to the Meetings point on back');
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
  expect(after!.wave!.left).not.toBeCloseTo(before!.wave!.left, 0);

  await page.evaluate(() => { (window as unknown as { __vtLog: VtRecord[] }).__vtLog = []; });
  await page.locator('a[href$="/travel"]').filter({ hasText: 'Travel' }).first().click();
  await expect(page.locator('[data-page-header][data-header-surface="travel"]')).toBeVisible({ timeout: 20_000 });
  expectMorph(await vtLog(page), 'desktop Travel link');
  const travel = await readHeader(page);
  expect(travel!.titleText).toBe('Travel');
  expectClose(travel!.card!.top, before!.card!.top, 'desktop header top stays put to Travel');
  expectClose(travel!.card!.height, before!.card!.height, 'desktop header height stays put to Travel');
});
