import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8');

describe('R2 Today composition contract', () => {
  const instrument = read('components/today/TodayInstrument.tsx');
  const todayHeader = read('components/TodayHeader.tsx');
  const page = read('components/today/TodayPage.tsx');
  const chrome = read('components/AppChrome.tsx');
  const list = read('components/today/TodayDayObject.tsx');
  const jobs = read('app/jobs/page.tsx');
  const meetings = read('app/meetings/page.tsx');
  const travel = read('app/travel/page.tsx');
  const shellCss = read('app/instrument-shell.css');
  const menu = read('components/GearMenu.tsx');

  it('exposes identity, existing capacity values and one Capture primary', () => {
    expect(instrument).toContain('data-testid="today-instrument"');
    expect(instrument).toContain('data-testid="today-capture-primary"');
    expect(instrument).toContain('minutesLeftToday');
    expect(instrument).toContain("fmtMins(minutesLeftToday) + ' left'");
    expect(instrument).toContain('remainingWorkMins');
    expect(chrome).toContain('<TodayInstrument');
    expect(chrome).toContain('compactDayObject');
    expect(chrome).toContain("compactDayObject={pathname === '/'}");
    expect(chrome).toContain('className="instrument-shell__global-tools"');
    expect(chrome).toContain('<GearMenu');
    expect(chrome).toContain('<GearMenu context="work" userId={session.user.id} />');
    expect(instrument).toContain('data-testid="today-instrument"');
    expect(page).toContain('onDockIt={() => setCaptureOpen(true)}');
    expect(list).not.toContain('className="btn btn-steel" onClick={onAdd}');
  });


  it('keeps live Today on the compact instrument and excludes the competing period grid', () => {
    expect(chrome).toContain("compactDayObject={pathname === '/'}");
    expect(page).toContain('compactDayObject');
    expect(todayHeader).toContain('compactDayObject = true');
    expect(instrument).toContain('compactDayObject = true');
    expect(todayHeader).toContain('if (compactDayObject) {');
    const compactBranch = instrument.indexOf('if (compactDayObject) {');
    const compactReturn = instrument.indexOf('return (', compactBranch);
    const fullPeriodGrid = instrument.indexOf('const dayPeriods =', compactReturn);
    expect(compactBranch).toBeGreaterThanOrEqual(0);
    expect(compactReturn).toBeGreaterThan(compactBranch);
    expect(fullPeriodGrid).toBeGreaterThan(compactReturn);
    expect(instrument.slice(compactBranch, fullPeriodGrid)).not.toContain('today-day-segments');
    expect(instrument.slice(compactBranch, fullPeriodGrid)).not.toContain('today-capture-primary');
    expect(list).toContain('data-testid="today-capture-primary"');
    expect(page).toContain('onCapture={() => setCaptureOpen(true)}');
    expect(chrome).toContain('<TodayHeader');
    expect(chrome).toContain('<TodayInstrument');
  });

  it('uses one shared mobile menu and keeps the workspace within the viewport', () => {
    expect(chrome).toContain('className="instrument-shell__global-tools"');
    expect(jobs).not.toContain('<GearMenu');
    expect(meetings).not.toContain('<GearMenu');
    expect(travel).not.toContain('<GearMenu');
    expect(chrome).toContain('<TravelAwarenessBanner userId={session.user.id} />');
    expect(shellCss).toContain('height: 100dvh;');
    expect(shellCss).toContain('overflow-y: auto;');
    expect(shellCss).toContain('padding-bottom: var(--instrument-shell-dock-clearance);');
    expect(menu).toContain('maxHeight: menuPos.maxHeight');
    expect(menu).toContain('overflowY: \'auto\'');
  });

  it('renders regime only when supplied and links to the trip', () => {
    expect(instrument).toContain('{regimeLabel && regimeHref ?');
    expect(instrument).toContain('href={regimeHref}');
    expect(page).toContain('travelTodayContext && travelRegimeLabel');
    expect(page).toContain('/travel/${travelTodayContext.tripId}');
  });

  it('renders only the day-object composition and no continuation list', () => {
    expect(page).toContain('<TodayDayObject');
    for (const residual of ['TodayTaskList', 'TodayStatusCards', 'scheduled-link-row', 'ScheduledSheet']) {
      expect(page).not.toContain(residual);
    }
    expect(list).not.toContain('scheduled-link-row');
  });

  it('mounts one live day figure after the compact instrument and has no list-era segment surface', () => {
    expect((page.match(/<TodayDayObject/g) ?? [])).toHaveLength(1);
    expect(page).toContain('selectedDateView ? (');
    expect(page).toContain('<SelectedDayView');
    expect(list).toContain('today-day-object__timeline');
    expect(list).toContain('today-day-object__overflow');
    expect(list).not.toContain('today-day-object__segment-head');
    expect(list).not.toContain('today-day-object__load-track');
    expect(list).not.toContain('today-day-work-field');
    expect(list).not.toContain('today-task-list');
  });

  it('preserves task landmarks and mutation callbacks', () => {
    expect(chrome).toContain("pathname === '/'");
    expect(page).toContain('<TodayDayObject');
    expect(page).toContain('onComplete: completeTask');
    expect(page).toContain('onStart: startTask');
    expect(page).toContain('onStop: stopTask');
    expect(page).toContain('onToggleSubtaskDone: toggleSubtaskDone');
    expect(page).toContain('onSaveInfo: saveTaskInfo');
  });

  it('does not move capacity formulas into the presentation component', () => {
    expect(instrument).not.toContain('deriveTodayCapacity');
    expect(instrument).not.toContain('composeTravelCapacity');
    expect(instrument).not.toContain('computeTravelPresenceImpact');
  });
});
