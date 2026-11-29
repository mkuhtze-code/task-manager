import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8');

describe('C0 foundation ownership', () => {
  const shell = read('app/shell.css');
  const components = read('app/components.css');
  const surfaces = read('app/surfaces.css');
  const tokens = read('app/tokens.css');

  it('keeps the root cascade to the five foundation files', () => {
    const layout = read('app/layout.tsx');
    const imports = [...layout.matchAll(/import\s+['"]([^'"]+\.css)['"]/g)].map((match) => match[1]);
    expect(imports).toEqual([
      './tokens.css',
      './reset/base.css',
      './shell.css',
      './components.css',
      './surfaces.css',
    ]);
    for (const retired of [
      'globals.css',
      'surface-system.css',
      'instrument-today.css',
      'today-header.css',
      'experience-navigation.css',
      'desktop-legacy.css',
      'phase-d-motion.css',
    ]) {
      expect(layout).not.toContain(retired);
    }
  });

  it('assigns mobile and desktop chrome to one shell stylesheet', () => {
    expect(shell).toContain('.experience-mobile-frame {');
    expect(shell).toContain('.instrument-shell {');
    expect(shell).toContain('.ins-system-dock {');
    expect(shell).toContain('.desk-shell {');
    expect(shell).toContain('.desk-sidebar {');
    expect(shell).toContain('.desk-product-nav,');
    expect(shell).toContain('.experience-primary-nav {');
    expect(shell).toContain('display: none;');
    expect(shell).not.toContain('!important');
  });

  it('keeps sheets, forms, buttons and lists structurally usable', () => {
    expect(components).toContain('.sheet-overlay,');
    expect(components).toContain('.sheet-backdrop');
    expect(components).toContain('.capture-sheet');
    expect(components).toContain('.task-detail-sheet');
    expect(components).toContain('input,');
    expect(components).toContain('textarea');
    expect(components).toContain('.task-list,');
    expect(components).toContain('.job-list,');
  });

  it('gives Today, Jobs, Meetings and Travel a shared minimal surface structure', () => {
    expect(surfaces).toContain('.ins-today-instrument');
    expect(surfaces).toContain('.ins-jm-instrument');
    expect(surfaces).toContain('.ins-travel-instrument');
    expect(surfaces).toContain('.today-day-object');
    expect(surfaces).toContain('.experience-filter-bar');
    expect(surfaces).toContain('.experience-filter-bar .segmented-btn');
  });

  it('keeps Jobs, Meetings and Travel on the Today C1 instrument grammar at every width', () => {
    const jobs = read('app/jobs/page.tsx');
    const meetings = read('app/meetings/page.tsx');
    const travel = read('app/travel/page.tsx');
    for (const [page, instrument] of [[jobs, '<JobsInstrument'], [meetings, '<MeetingsInstrument'], [travel, '<TravelInstrument']] as const) {
      expect(page).toContain(instrument);
      expect(page).not.toMatch(/Desktop(?:Jobs|Meetings|Travel)Header/);
    }
    for (const page of [jobs, meetings, travel]) {
      expect(page).toContain('className="surface-search"');
      expect(page).toContain('<ExperienceFilterBar');
    }
    expect(surfaces).toContain('.ins-surface-instrument');
    expect(surfaces).toContain('.ins-object-row__identity');
    expect(surfaces).toContain('.surface-controls');
  });

  it('uses one canonical token set without the retired parallel namespaces', () => {
    for (const token of [
      '--paper', '--ink', '--ink-muted', '--line', '--steel',
      '--space-1', '--space-2', '--space-3', '--space-4', '--space-5', '--space-6',
      '--radius-sm', '--radius-md', '--z-sheet', '--z-nav', '--z-player',
      '--font-sans', '--text-sm', '--text-md', '--text-lg', '--text-title',
    ]) {
      expect(tokens).toContain(`${token}:`);
    }
    expect(tokens).not.toMatch(/--(?:ins|ux|brand)-[a-z0-9-]+:/);
  });

  it('keeps SurfaceNav behaviour behind SystemDock presentation', () => {
    const frame = read('components/AppChrome.tsx');
    const nav = read('components/SurfaceNav.tsx');
    const dock = read('components/instrument/SystemDock.tsx');
    expect(frame).toContain('<AppShell');
    expect(frame).toContain('<SystemDock');
    expect(dock).toContain('useSurfaceNavController(lens as NavSurface)');
    expect(dock).toContain('className="ins-system-dock"');
    expect(nav).toContain('experience-primary-nav__tabs');
    expect(nav).toContain('recordSurfaceVisitQuiet(active)');
    expect(nav).toContain('if (pro && !isPro)');
    expect(shell).toContain('.experience-primary-nav {');
  });

  it('preserves semantic state on task, job, meeting and travel objects', () => {
    const task = read('components/TaskCard.tsx');
    const jobs = read('app/jobs/page.tsx');
    const meetings = read('components/MeetingObjectLink.tsx');
    const travel = read('components/TripObjectLink.tsx');
    expect(task).toContain("data-object-state={running ? 'active' : t.status}");
    expect(jobs).toContain("data-state={done ? 'complete' : tasks.length === 0 ? 'unstarted' : 'active'}");
    expect(jobs).toContain("aria-label={job.name + ', ' + status + ', ' + openTasks.length + ' open tasks'}");
    expect(meetings).toContain('objectType="meeting"');
    expect(meetings).toContain('state={stateLabel}');
    expect(travel).toContain('objectType="trip"');
    expect(travel).toContain('state={stateLabel}');
  });

  it('keeps Today as a period board over the canonical day model', () => {
    const wrapper = read('components/today/TodayDayObject.tsx');
    const board = read('components/today/TodayPeriodBoard.tsx');
    expect(wrapper).toContain('<TodayPeriodBoard');
    expect(board).toContain('deriveDayObjectSegments(dayRows, commitments, rowProps.driveFromBaseMins, liveDayPlan, viewedDate)');
    expect(board).toContain('allDayWorkRows');
    expect(board).toContain('today-period-board__all-day-work');
    expect(board).toContain("type PeriodId = 'morning' | 'midday' | 'afternoon' | 'evening'");
    expect(board).toContain('today-period-board__selector');
    expect(board).toContain('today-period-board__focus-stage');
    expect(board).toContain('today-period-board__rest');
    expect(board).toContain('aria-pressed={active}');
    expect(board).toContain('setFocusedPeriodId(period.id)');
    expect(board).toContain('today-period-board__task-row');
    expect(board).toContain('today-period-board__rest-item');
    expect(board).not.toContain('today-period-board.css');
    expect(existsSync(join(process.cwd(), 'components/today/today-period-board.css'))).toBe(false);
    expect(surfaces).toContain('.today-period-board__selector');
    expect(surfaces).toContain('.today-period-board__focus-stage');
    expect(surfaces).toContain('.today-period-board__rest-list');
    expect(surfaces).not.toMatch(/--tp-(?:ink|paper|steel)(?:-wash)?:/);
  });

  it('uses shared filter controls across the mobile lenses', () => {
    const filter = read('components/ExperienceFilterBar.tsx');
    const jobs = read('app/jobs/page.tsx');
    const meetings = read('app/meetings/page.tsx');
    const travel = read('app/travel/page.tsx');
    expect(filter).toContain('role="tablist"');
    expect(filter).toContain("className={value === option.key ? 'segmented-btn active' : 'segmented-btn'}");
    expect(filter).toContain('aria-selected={value === option.key}');
    for (const page of [jobs, meetings, travel]) {
      expect(page).toContain('<ExperienceFilterBar');
      expect(page).not.toContain('className="surface-filters" role="tablist"');
    }
    expect(surfaces).toContain('.experience-filter-bar .segmented-btn');
  });
});
