import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8');

describe('Today loading and interaction contract', () => {
  const board = read('components/today/TodayPeriodBoard.tsx');
  const dayObject = read('components/today/TodayDayObject.tsx');
  const page = read('components/today/TodayPage.tsx');
  const datePicker = read('components/SurfaceDatePicker.tsx');
  const base = read('app/reset/base.css');
  const tokens = read('app/tokens.css');
  const surfaces = read('app/surfaces.css');
  const components = read('app/components.css');

  it('renders every day period in one ledger and keeps task actions separate', () => {
    expect(board).toContain('today-period-board__ledger');
    expect(board).toContain('today-period-board__period');
    expect(board).not.toContain('setFocusedPeriodId');
    expect(board).not.toContain('today-period-board__rest-item');
    expect(board).toContain('onClick={() => openTask(row.task.id)}');
    expect(board).toContain('PLACE IN THE DAY');
    expect(board).toContain('moveSelectedTask(period.id)');
  });

  it('shows structural loading placeholders until the task request resolves', () => {
    expect(page).toContain('setTaskDataReady(false)');
    expect(page).toContain('setTaskDataReady(true)');
    expect(page).toContain('isLoading={!taskDataReady && tasks.length === 0 && !taskLoadError}');
    expect(dayObject).toContain('isLoading={isLoading}');
    expect(board).toContain('today-period-board__ledger-skeleton');
    expect(board).toContain('today-period-board__period-skeleton');
  });

  it('keeps Capture and task actions guarded against repeat activation', () => {
    expect(board).toContain('captureLockRef.current');
    expect(board).toContain('disabled={captureOpen}');
    expect(board).toContain('actionLockRef.current');
    expect(board).toContain('createPortal(');
    expect(board).toContain('document.body');
  });

  it('uses the shared sheet structure and retains the date picker portal', () => {
    expect(board).toContain('sheet-backdrop');
    expect(board).toContain('sheet-panel');
    expect(components).toContain('.sheet-backdrop');
    expect(components).toContain('.sheet-panel');
    expect(datePicker).toContain('createPortal(');
    expect(datePicker).toContain('document.body');
    expect(datePicker).toContain('today-date-fade');
    expect(datePicker).toContain('today-date-rise');
  });

  it('inherits focus visibility and reduced motion from the C0 base', () => {
    expect(base).toContain(':where(button, input, select, textarea, a, [tabindex]):focus-visible');
    expect(base).toContain('@media (prefers-reduced-motion: reduce)');
    expect(base).toContain('transition-duration: 0.01ms !important;');
    expect(tokens).toContain('--z-nav: 120;');
    expect(tokens).toContain('--z-sheet: 300;');
    expect(surfaces).toContain('.today-period-board__capture-float');
    expect(surfaces).toContain('z-index: var(--z-nav);');
  });
});
