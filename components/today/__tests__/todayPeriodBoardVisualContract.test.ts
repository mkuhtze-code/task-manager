import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8');

describe('Today period board structure contract', () => {
  const board = read('components/today/TodayPeriodBoard.tsx');
  const dayObject = read('components/today/TodayDayObject.tsx');
  const daySegments = read('lib/today/dayObject.ts');
  const page = read('components/today/TodayPage.tsx');
  const header = read('components/TodayHeader.tsx');
  const surfaces = read('app/surfaces.css');
  const capture = read('components/CaptureSheet.tsx');
  const globalStyles = read('app/components.css');

  it('keeps four periods in a selector, one focus stage, and a switchable rest-of-day list', () => {
    for (const period of ['morning', 'midday', 'afternoon', 'evening']) {
      expect(board).toContain(`id: '${period}'`);
    }
    expect(board).toContain('aria-label="Choose a period"');
    expect(board).toContain('aria-pressed={active}');
    expect(board).toContain('setFocusedPeriodId(period.id)');
    expect(board).toContain('key={focusedPeriod.id}');
    expect(board).toContain('today-period-board__focus-stage');
    expect(board).toContain('today-period-board__task-row');
    expect(board).toContain('onClick={() => openTask(row.task.id)}');
    expect(board).toContain('today-period-board__rest');
    expect(board).toContain('data-empty={itemCount(focusedPeriod) === 0}');
    expect(board).toContain('No other items');
    expect(board).toContain('periodLoadLabel(period, allDayWorkRows.length > 0)}</span>');
    expect(board).toContain("hasDayAnchor ? 'Day anchor'");
    expect(board).toContain('onClick={() => setFocusedPeriodId(period.id)}');
    expect(board).toContain('data-day-state=');
    expect(board).toContain('data-capacity-state={overloaded ?');
    expect(board).toContain('data-work-state={outsideWorkHours ?');
    expect(dayObject).toContain('overloaded={overloaded}');
    expect(dayObject).toContain('outsideWorkHours={outsideWorkHours}');
    expect(page).toContain('overloaded={overloaded}');
    expect(page).toContain('outsideWorkHours={!isWorkDay}');
    expect(board).toContain('data-density=');
    expect(board).toContain('data-load={periodLoadLabel(period).toLowerCase()}');
    expect(board).toContain('today-period-board__focus-loading');
    expect(board).not.toContain('today-period-board__period-card');
  });

  it('keeps long untimed event commitments visible in the dedicated all-day work lane', () => {
    expect(daySegments).toContain('export function isDayAnchorWorkRow');
    expect(daySegments).toContain("row.task.time_role === 'event'");
    expect(board).toContain('allDayWorkRows');
    expect(board).toContain('today-period-board__all-day-work');
    expect(board).toContain("const label = (row.task.estimate_mins ?? 0) >= 420 ? 'All-day' : 'Long-block';");
    expect(board).toContain('aria-label={`${label} work: ${row.task.text}`}');
    expect(board).toContain('dayRows');
    expect(board).toContain('All-day work is listed above.');
    expect(surfaces).toContain('.today-period-board__all-day-work-item');
  });

  it('replaces the Outside today drawer with first-class, actionable placement homes', () => {
    expect(board).not.toContain('today-period-board__outside');
    expect(board).not.toContain('Outside today');
    expect(board).toContain('today-placement-review');
    expect(board).toContain('data-placement={segment.id}');
    expect(board).toContain("segment.id === 'unplaced'");
    expect(board).toContain('Open an item to set its time or period.');
    expect(board).toContain('onClick={() => openTask(row.task.id)}');
    expect(daySegments).toContain('inferredDayPartMinute');
    expect(daySegments).toContain('surface_date');
    expect(daySegments).toContain('job_id');
    expect(surfaces).toContain('.today-placement-review');
    expect(surfaces).not.toContain('.today-period-board__outside');
  });

  it('keeps Capture wired to the existing primary CTA and origin handoff', () => {
    expect(board).toContain('today-period-board__capture-float');
    expect(board).toContain('data-testid="today-capture-primary"');
    expect(board).toContain('aria-busy={captureOpen}');
    expect(board).toContain('captureLockRef.current');
    expect(board).toContain('getBoundingClientRect()');
    expect(board).toContain('onCapture({ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 })');
    expect(capture).toContain("data-capture-origin={captureOrigin ? 'board' : 'other'}");
    expect(page).toContain('setCaptureOrigin(origin)');
    expect(surfaces).toContain('.today-period-board__capture-float');
    expect(surfaces).toContain('position: fixed;');
    expect(globalStyles).toContain('.sheet-backdrop');
  });

  it('makes desktop period placement a persistent, accessible drag action', () => {
    expect(board).toContain('draggable={isDesktop && !!onMoveTaskToPeriod');
    expect(board).toContain('application/x-dokkit-task');
    expect(board).toContain('onDrop={(event) => void dropOnPeriod(event, period.id)}');
    expect(board).toContain('today-period-board__drag-layer');
    expect(board).toContain('today-period-board__drop-slot');
    expect(board).toContain('Move task to period');
    expect(board).toContain('aria-label="Move task to period"');
    expect(page).toContain('periodPlacementPatch');
    expect(page).toContain('onMoveTaskToPeriod={moveTaskToPeriod}');
    expect(daySegments).toContain('row.task.day_period === segment.id');
    expect(surfaces).toContain('.today-period-board__drag-layer');
    expect(surfaces).toContain('prefers-reduced-motion: reduce');
  });

  it('routes dropped email into the Capture review instead of direct task creation', () => {
    expect(dayObject).toContain('parseDroppedEmailTransfer');
    expect(dayObject).toContain("'Files'");
    expect(page).toContain('setCaptureSource(\'email\')');
    expect(page).toContain('setTaskText(email.captureText)');
    expect(page).not.toContain('addTask({ text: email.title');
    expect(capture).toContain("origin: captureSource");
    expect(capture).toContain('Review email work');
  });

  it('keeps task actions in an accessible shared sheet and preserves single-fire handlers', () => {
    expect(board).toContain('createPortal(');
    expect(board).toContain('useDialogA11y');
    expect(board).toContain('SheetDismiss');
    expect(board).not.toContain('priorFocusRef');
    expect(board).not.toContain('document.addEventListener');
    expect(board).toContain('role="dialog"');
    expect(board).toContain('aria-modal="true"');
    expect(board).toContain('aria-label={`Actions for ${actions.text}`}');
    expect(board).toContain('sheet-backdrop');
    expect(board).toContain('sheet-panel');
    expect(board).toContain('actionLockRef.current');
    expect(board).toContain('rowProps.onComplete(actions.id)');
    expect(board).toContain('rowProps.onStart(actions.id)');
    expect(board).toContain('onCarry(actions.id)');
    expect(board).toContain('today-task-sheet__facets');
    expect(board).toContain('today-task-sheet__primary');
    expect(board).toContain('data-testid="today-task-action-sheet"');
    expect(board).toContain('rowProps.onOpenDetails(actions.id)');
  });

  it('keeps capacity presentation on the shared Today surface foundation', () => {
    const capacity = read('lib/todayCapacityPresentation.ts');
    const gauge = read('components/today/TodayCapacityGauge.tsx');
    expect(capacity).toContain('input.committedMins ?? (plannedTaskMins ?? 0) + (fixedMins ?? 0) + (travelMins ?? 0)');
    expect(capacity).toContain('Math.min(committedMins / usableMins, 1)');
    expect(gauge).toContain('strokeDashoffset');
    expect(gauge).toContain('validProgress != null');
    expect(gauge).not.toContain('%');
    expect(surfaces).toContain('.today-capacity-gauge__progress');
    expect(surfaces).toContain('.today-capacity-gauge__copy');
    expect(surfaces).toContain('stroke: var(--warning);');
    expect(header).toContain('deriveTodayCapacityProgress');
    expect(header).toContain('progress01={capacityProgress?.progress01 ?? null}');
  });

  it('preserves selected-day routing and the date / sheet overlay structure', () => {
    expect(page).toContain('compactDayObject');
    expect(page).toContain('<TodayLiveShell');
    expect(header).toContain('today-day-object-header');
    expect(globalStyles).toContain('z-index: var(--z-sheet);');
  });

  it('removes the private Today stylesheet and its parallel theme namespace', () => {
    expect(existsSync(join(process.cwd(), 'components/today/today-period-board.css'))).toBe(false);
    expect(board).not.toContain('today-period-board.css');
    expect(surfaces).not.toMatch(/--tp-(?:ink|paper|steel)(?:-wash)?:/);
    expect(surfaces).toContain('.today-period-board__focus-stage');
    expect(surfaces).toContain('background: var(--steel);');
    expect(surfaces).toContain('.today-period-board__capture-float > button');
    expect(surfaces).toContain('padding: 8px 140px 8px 10px;');
    expect(surfaces).toContain('@media (prefers-reduced-motion: reduce)');
    expect(surfaces).toContain('ins-today-instrument__actions');
    expect(surfaces).toContain('ins-today-instrument__tools');
  });
});
