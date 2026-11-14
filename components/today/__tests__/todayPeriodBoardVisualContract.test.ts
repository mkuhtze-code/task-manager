import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8');

describe('Today quiet period board contract', () => {
  const css = read('components/today/today-period-board.css');
  const board = read('components/today/TodayPeriodBoard.tsx');
  const page = read('components/today/TodayPage.tsx');
  const header = read('components/TodayHeader.tsx');
  const tokens = read('app/ux-design-tokens.css');
  const instrument = read('app/instrument-today.css');

  it('keeps the four-period day map and expandable task surface', () => {
    for (const period of ['morning', 'midday', 'afternoon', 'evening']) {
      expect(board).toContain(`id: '${period}'`);
    }
    expect(board).toContain('aria-expanded={expanded}');
    expect(board).toContain('today-period-board__task-row');
    expect(board).toContain('today-period-board__commitment');
    expect(board).toContain('today-period-board__empty-period');
  });

  it('uses a single restrained card surface with a quiet period accent', () => {
    expect(css).toContain('border-top-width: 3px;');
    expect(css).toContain('box-shadow: var(--today-shadow-card);');
    expect(tokens).toContain('--today-shadow-card:');
    expect(tokens).toContain('--today-shadow-dock:');
    expect(css).toContain('background: var(--paper-raised');
    expect(css).toContain('data-density="empty"');
    expect(css).toContain('data-density="light"');
    expect(css).toContain('data-density="full"');
    expect(css).not.toContain('radial-gradient');
    expect(css).not.toContain('repeating-linear-gradient');
    expect(css).not.toContain('box-shadow: 0 5px');
  });

  it('keeps task titles ink-first and removes decorative empty/signal theatre', () => {
    expect(css).toContain('.today-period-board__task-copy strong');
    expect(css).toContain('color: var(--tp-ink)');
    expect(css).toContain('.today-period-board__signal { display: none; }');
    expect(css).not.toContain('.today-period-board__open-orbit');
    expect(css).not.toContain('.today-period-board__empty-period::before');
    expect(css).not.toContain('border: 1px dashed');
  });

  it('keeps the live compact instrument and capture dock below the sheet layer', () => {
    expect(page).toContain('compactDayObject');
    expect(page).toContain('<TodayLiveShell');
    expect(header).toContain('today-day-object-header');
    expect(css).toContain('z-index: var(--z-sticky, 40);');
    expect(css).toContain('z-index: var(--z-sheet, 1000);');
    expect(css).toContain('background: var(--steel);');
    expect(css).toContain('color: #fff;');
    expect(instrument).toContain('background: var(--steel);');
    expect(instrument).toContain('border-color: var(--steel);');
  });
});
