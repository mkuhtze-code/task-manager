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

  it('derives visible load language and keeps the task sheet and capture dock', () => {
    expect(board).toContain('periodLoadLabel');
    expect(board).toContain("return 'Light'");
    expect(board).toContain("return 'Steady'");
    expect(board).toContain("return 'Busy'");
    expect(board).toContain("'Flexible'");
    expect(css).toContain('.today-period-board__focus-stage');
    expect(css).toContain('.today-period-board__selector-item[data-active="true"]');
    expect(css).toContain('@keyframes today-focus-enter');
    expect(css).toContain('@media (prefers-reduced-motion: reduce)');
    expect(css).toContain('.today-period-board__rest-item');
    expect(css).toContain('background: var(--steel);');
    expect(css).toContain('z-index: var(--z-sticky, 40);');
    expect(css).toContain('z-index: var(--z-sheet, 1000);');
    expect(css).not.toContain('radial-gradient');
    expect(css).not.toContain('repeating-linear-gradient');
    expect(css).not.toContain('.today-period-board__open-orbit');
    expect(css).not.toContain('border: 1px dashed');
    expect(css).toContain('.today-period-board__sheet-actions button.is-primary');
    expect(css).toContain('min-height: 56px;');
    expect(css).toContain('box-shadow: 0 5px 0');
    expect(board).toContain('data-testid="today-capture-primary"');
    expect(board).toContain('aria-busy={captureOpen}');
  });

  it('keeps time-honest capacity and More-only mobile utility chrome', () => {
    const capacity = read('lib/todayCapacityPresentation.ts');
    const gauge = read('components/today/TodayCapacityGauge.tsx');
    expect(gauge).toContain("? 'Outside hours'");
    expect(gauge).toContain("? 'Clear'");
    expect(gauge).toContain('capacity.primary.replace(/^About\\\\s+/');
    expect(gauge).not.toContain('%');
    expect(capacity).toContain('About ${fmtMins');
    expect(capacity).toContain("primary: 'Outside work hours'");
    expect(instrument).toContain('.ins-today-instrument__capacity-readout[data-capacity-state="outside"]');
    expect(instrument).toContain('Pass 2 — make capacity read as a designed object');
    expect(instrument).toContain('.today-capacity-gauge__track');
    expect(instrument).toContain('.today-capacity-gauge[data-capacity-state="over"] .today-capacity-gauge__track');
    expect(instrument).toContain('grid-template-columns: minmax(0, 1fr) 64px');
    expect(instrument).not.toContain('% available');
    expect(header).toContain("{toolsOpen ? (");
    expect(header).toContain('<TodayCapacityGauge capacity={capacityPresentation} hidden={selectedDateView}');
    expect(header).toContain('today-tools-panel');
    expect(header).toContain('today-tool-card');
    expect(header).toContain('aria-label="Open map and route"');
    const mobileHeader = header.slice(header.indexOf('if (!isDesktop)'), header.indexOf('if (compactDayObject)'));
    expect(mobileHeader).toContain('<GearMenu userId={userId} />');
    expect(mobileHeader).toContain('<span>Settings</span>');
    expect(mobileHeader).not.toContain('Day context</span>');
  });

  it('preserves the compact instrument, date portal and overlay stack', () => {
    expect(page).toContain('compactDayObject');
    expect(page).toContain('<TodayLiveShell');
    expect(header).toContain('today-day-object-header');
    expect(css).toContain('z-index: var(--z-sticky, 40);');
    expect(css).toContain('z-index: var(--z-sheet, 1000);');
  });
});
