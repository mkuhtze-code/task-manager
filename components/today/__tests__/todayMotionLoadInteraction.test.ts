import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8');

describe('Today motion, loading and interaction contract', () => {
  const board = read('components/today/TodayPeriodBoard.tsx');
  const boardCss = read('components/today/today-period-board.css');
  const dayObject = read('components/today/TodayDayObject.tsx');
  const page = read('components/today/TodayPage.tsx');
  const datePicker = read('components/SurfaceDatePicker.tsx');
  const tokens = read('app/tokens.css');
  const instrumentCss = read('app/surfaces.css');

  it('keeps four period toggles distinct from task-row actions', () => {
    expect(board).toContain('aria-expanded={expanded}');
    expect(board).toContain('setExpandedId(expanded ? null : period.id)');
    expect(board).toContain('onClick={() => openTask(row.task.id)}');
    expect(board).toContain('today-period-board__reveal');
    expect(board).toContain('aria-hidden={!expanded}');
    expect(boardCss).toContain('visibility: hidden');
    expect(boardCss).toContain('grid-template-rows: 1fr');
  });

  it('uses a structural four-period loading state until the task request resolves', () => {
    expect(page).toContain('setTaskDataReady(false)');
    expect(page).toContain('setTaskDataReady(true)');
    expect(page).toContain('isLoading={!taskDataReady && tasks.length === 0 && !taskLoadError}');
    expect(dayObject).toContain('isLoading={isLoading}');
    expect(board).toContain('today-period-board__skeleton-card');
    expect(boardCss).toContain('.today-period-board__skeleton-card');
    expect(boardCss).toContain('min-height: 80px');
    expect(boardCss).not.toContain('shimmer');
  });

  it('keeps capture and sheet actions single-fire while overlays are opening', () => {
    expect(board).toContain('captureLockRef.current');
    expect(board).toContain('disabled={captureOpen}');
    expect(board).toContain('actionLockRef.current');
    expect(board).toContain('createPortal(');
    expect(board).toContain('document.body');
  });

  it('keeps date navigation portaled and uses the shared sheet motion language', () => {
    expect(datePicker).toContain('createPortal(');
    expect(datePicker).toContain('document.body');
    expect(datePicker).toContain('today-date-fade');
    expect(datePicker).toContain('today-date-rise');
    expect(datePicker).toContain('min-height: 44px');
    expect(boardCss).toContain('today-sheet-fade');
    expect(boardCss).toContain('today-sheet-rise');
  });

  it('keeps sticky capture below sheets and honors brand steel and reduced motion', () => {
    expect(boardCss).toContain('z-index: var(--z-nav, 40)');
    expect(boardCss).toContain('z-index: var(--z-sheet, 1000)');
    expect(boardCss).toContain('--tp-steel: var(--steel, #2451d4)');
    expect(tokens).toContain('--z-nav: 120;');
    expect(tokens).toContain('--z-sheet: 300;');
    expect(tokens).toContain('@media (prefers-reduced-motion: reduce)');
    expect(boardCss).toContain('@media (prefers-reduced-motion: reduce)');
    expect(instrumentCss).toContain('.ins-today-instrument,');
    expect(instrumentCss).toContain('.today-capacity-gauge__progress');
  });
});
