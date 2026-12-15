import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8');

describe('R2 Today composition contract', () => {
  const instrument = read('components/today/TodayInstrument.tsx');
  const capacityPresentation = read('lib/todayCapacityPresentation.ts');
  const todayHeader = read('components/TodayHeader.tsx');
  const proof = read('components/today/TodayWorldClassProof.tsx');
  const surfaces = read('app/surfaces.css');
  const page = read('components/today/TodayPage.tsx');
  const chrome = read('components/AppChrome.tsx');
  const liveShell = read('components/today/TodayLiveShell.tsx');
  const dayObject = read('components/today/TodayDayObject.tsx');
  const periodBoard = read('components/today/TodayPeriodBoard.tsx');
  const jobs = read('app/jobs/page.tsx');
  const meetings = read('app/meetings/page.tsx');
  const travel = read('app/travel/page.tsx');
  const shellCss = read('app/shell.css');
  const menu = read('components/GearMenu.tsx');

  it('exposes compact identity and existing capacity values', () => {
    expect(instrument).toContain('data-testid="today-instrument"');
    expect(instrument).toContain('minutesLeftToday');
    expect(instrument).toContain('formatTodayCapacity');
    expect(instrument).toContain('minutesLeftToday');
    expect(capacityPresentation).toContain('About ${fmtMins(shortMins)} short');
    expect(capacityPresentation).toContain("secondary: 'Over capacity'");
    expect(capacityPresentation).not.toContain('% available');
    expect(instrument).toContain('remainingWorkMins');
    expect(chrome).toContain('<TodayHeader {...headerProps} />');
    expect(todayHeader).toContain('<TodayInstrument');
    expect(chrome).toContain('<SystemDock');
    expect(chrome).toContain('<GearMenu');
    expect(chrome).toContain('<SurfaceCapture');
    expect(todayHeader).not.toContain('GearMenu');
    expect(instrument).toContain('data-testid="today-instrument"');
    expect(dayObject).not.toContain('className="btn btn-steel" onClick={onAdd}');
  });

  it('makes the compact instrument the only instrument renderer', () => {
    expect(instrument).toContain('ins-today-instrument--compact');
    expect(instrument).not.toContain('compactDayObject');
    expect(instrument).not.toContain('today-day-segments');
    expect(instrument).not.toContain('How the day unfolds');
    expect(instrument).not.toContain('today-capture-primary');
    const mobileHeaderCall = chrome.indexOf('<TodayHeader {...headerProps} />');
    expect(mobileHeaderCall).toBeGreaterThanOrEqual(0);
    const mobileHeaderBlock = chrome.slice(mobileHeaderCall - 140, mobileHeaderCall + 100);
    expect(mobileHeaderBlock).toContain('today-unified-scroll__header');
    expect(chrome).not.toContain("import { TodayInstrument } from '@/components/today/TodayInstrument'");
    expect(chrome).toContain('<TodayHeader');
    expect(todayHeader).toContain('compactDayObject = true');
    expect(page).toContain('compactDayObject');
    expect(periodBoard).toContain('data-testid="today-capture-primary"');
  });

  it('uses one shared mobile menu and keeps the workspace within the viewport', () => {
    expect(chrome).toContain('<GearMenu');
    expect(chrome).toContain('<SurfaceCapture');
    expect(jobs).not.toContain('<GearMenu');
    expect(meetings).not.toContain('<GearMenu');
    expect(travel).not.toContain('<GearMenu');
    expect(chrome).toContain('<TravelAwarenessBanner userId={session.user.id} />');
    expect(shellCss).toContain('min-height: 100dvh;');
    expect(shellCss).toContain('overflow-y: auto;');
    expect(shellCss).toContain('calc(92px + env(safe-area-inset-bottom, 0px))');
    expect(menu).toContain('maxHeight: menuPos.maxHeight');
    expect(menu).toContain("overflowY: 'auto'");
  });

  it('passes travel regime context into the live Today shell', () => {
    expect(page).toContain('travelRegimeLabel={travelRegimeLabel}');
    expect(page).toContain('travelTripId={travelTodayContext?.tripId ?? null}');
    expect(page).toContain('travelTripName={travelTodayContext?.tripName ?? null}');
    expect(page).toContain('<TodayLiveShell');
    expect(liveShell).toContain('travelRegimeLabel && travelTripId && travelTripName');
    expect(liveShell).toContain('href={`/travel/${travelTripId}`}');
  });

  it('renders the live period-board composition without a continuation list', () => {
    expect(page).toContain('<TodayLiveShell');
    expect(liveShell).toContain('<TodayDayObject {...dayObjectProps} />');
    expect(dayObject).toContain('<TodayPeriodBoard');
    expect(periodBoard).toContain('today-period-board__ledger');
    expect(periodBoard).toContain('today-period-board__period');
    expect(periodBoard).not.toContain('today-period-board__selector');
    expect(periodBoard).not.toContain('today-period-board__rest');
    for (const residual of ['TodayTaskList', 'TodayStatusCards', 'scheduled-link-row', 'ScheduledSheet']) {
      expect(page).not.toContain(residual);
    }
    expect(dayObject).not.toContain('scheduled-link-row');
  });

  it('mounts one live period board and has no list-era segment surface', () => {
    expect((page.match(/<TodayLiveShell/g) ?? [])).toHaveLength(1);
    expect(page).toContain('selectedDateView ? (');
    expect(page).toContain('<SelectedDayView');
    expect(liveShell).toContain('<TodayDayObject {...dayObjectProps} />');
    expect(dayObject).toContain('<TodayPeriodBoard');
    expect(periodBoard).toContain('today-period-board__period');
    expect(periodBoard).toContain('today-period-board__ledger');
    for (const obsoleteSurface of [
      'today-day-object__timeline',
      'today-day-object__overflow',
      'today-day-object__segment-head',
      'today-day-object__load-track',
      'today-day-work-field',
      'today-task-list',
    ]) {
      expect(periodBoard).not.toContain(obsoleteSurface);
    }
  });

  it('keeps the visual proof on the same mobile header and day-object composition as production', () => {
    expect(chrome).toContain('<TodayHeader {...headerProps} />');
    expect(proof).toContain('<TodayHeader');
    expect(proof).toContain('<TodayLiveShell');
    expect(proof).not.toContain('<TodayPeriodBoard');
    expect(proof).toContain('isDesktop={isDesktop}');
    expect(surfaces).toContain('.today-redesign-mobile .ins-today-instrument__reference-header');
    expect(surfaces).toContain('.today-period-board__period');
    expect(surfaces).toContain('padding-right: 148px;');
  });

  it('preserves task landmarks and mutation callbacks', () => {
    expect(chrome).toContain("pathname === '/'");
    expect(page).toContain('<TodayLiveShell');
    // Rows complete through the page's wrapper, which asks once for the time
    // when no timer ran, then hands off to the shared completion action.
    expect(page).toContain('onComplete: requestComplete');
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
