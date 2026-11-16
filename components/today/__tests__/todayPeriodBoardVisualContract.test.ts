import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8');

describe('Today quiet period board contract', () => {
  const css = read('components/today/today-period-board.css');
  const board = read('components/today/TodayPeriodBoard.tsx');
  const page = read('components/today/TodayPage.tsx');
  const header = read('components/TodayHeader.tsx');
  const instrument = read('app/instrument-today.css');
  const capture = read('components/CaptureSheet.tsx');
  const globalStyles = read('app/globals.css');

  it('keeps four periods in a compact selector and one focused stage', () => {
    for (const period of ['morning', 'midday', 'afternoon', 'evening']) {
      expect(board).toContain(`id: '${period}'`);
    }
    expect(board).toContain('today-period-board__selector');
    expect(board).toContain('aria-pressed={active}');
    expect(board).toContain('data-active={active}');
    expect(board).toContain('key={focusedPeriod.id}');
    expect(board).toContain('today-period-board__focus-stage');
    expect(board).toContain('today-period-board__rest');
    expect(board).toContain('today-period-board__task-row');
    expect(board).not.toContain('today-period-board__period-card');
    expect(board).toContain('today-period-board__focus-loading');
  });

  it('uses one floating Capture CTA above the tab bar, not a sticky footer dock', () => {
    expect(board).toContain('today-period-board__capture-float');
    expect(board).toContain('data-testid="today-capture-primary"');
    expect(board).toContain('aria-busy={captureOpen}');
    expect(board).toContain('getBoundingClientRect()');
    expect(board).not.toContain('today-period-board__capture-dock');
    expect(css).toContain('.today-period-board__capture-float');
    expect(css).toContain('position: fixed;');
    expect(css).toContain('z-index: var(--z-sticky, 40);');
    expect(css).toContain('var(--nav-height, 56px)');
    expect(css).toContain('z-index: var(--z-sheet, 1000);');
    expect(css).toContain('@media (prefers-reduced-motion: reduce)');
    expect(capture).toContain("data-capture-origin={captureOrigin ? 'board' : 'other'}");
    expect(globalStyles).toContain('today-capture-return');
    expect(page).toContain('setCaptureOrigin(origin)');
  });

  it('draws only a data-backed capacity arc and keeps time as the primary readout', () => {
    const capacity = read('lib/todayCapacityPresentation.ts');
    const gauge = read('components/today/TodayCapacityGauge.tsx');
    expect(capacity).toContain('plannedTaskMins + fixedMins + travelMins');
    expect(capacity).toContain('Math.min(committedMins / usableMins, 1)');
    expect(gauge).toContain('strokeDashoffset');
    expect(gauge).toContain('validProgress != null');
    expect(gauge).not.toContain('%');
    expect(instrument).toContain('.today-capacity-gauge__progress');
    expect(instrument).toContain('stroke-linecap: round');
    expect(instrument).toContain('transition: stroke-dashoffset 220ms');
    expect(instrument).toContain('prefers-reduced-motion: reduce');
    expect(header).toContain('deriveTodayCapacityProgress');
    expect(header).toContain('progress01={capacityProgress?.progress01 ?? null}');
    expect(header).toContain("'Today'");
    expect(instrument).toContain('background: var(--paper);');
  });

  it('preserves selected-day hiding and the date portal / sheet overlay ladder', () => {
    expect(page).toContain('compactDayObject');
    expect(page).toContain('<TodayLiveShell');
    expect(header).toContain('today-day-object-header');
    expect(instrument).toContain('grid-template-columns: minmax(0, 1fr) 78px');
    expect(instrument).toContain('z-index: var(--z-sheet, 1000);');
  });
});
