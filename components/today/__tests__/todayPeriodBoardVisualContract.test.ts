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
  const todayCss = read('app/today.css');
  const capture = read('components/CaptureSheet.tsx');
  const globalStyles = read('app/components.css');

  it('renders all four periods in one chronological day ledger', () => {
    for (const period of ['morning', 'midday', 'afternoon', 'evening']) {
      expect(daySegments).toContain(`id: '${period}'`);
    }
    expect(board).toContain('DAY_SEGMENTS');
    expect(board).toContain(".filter((segment) => segment.id !== 'overnight')");
    expect(board).toContain('today-period-board__ledger');
    expect(board).toContain('today-period-board__period');
    expect(board).toContain('entries.map(entry');
    expect(board).toContain('commitmentMinute');
    expect(board).toContain('data-empty={count === 0}');
    expect(board).toContain('today-period-board__task-row');
    expect(board).toContain('onClick={() => openTask(row.task.id)}');
    expect(board).toContain('taskTimeLabel(row)');
    expect(board).toContain("'≈ ' + fmtClock(new Date(projectedStart).toTimeString().slice(0, 5))");
    expect(board).not.toContain('today-period-board__selector');
    expect(board).not.toContain('today-period-board__rest');
    expect(board).toContain('Open capacity');
    expect(board).toContain('data-day-state=');
    expect(board).toContain('data-capacity-state={overloaded ?');
    expect(board).toContain('data-work-state={outsideWorkHours ?');
    expect(dayObject).toContain('overloaded={overloaded}');
    expect(dayObject).toContain('outsideWorkHours={outsideWorkHours}');
    expect(page).toContain('overloaded={overloaded}');
    expect(page).toContain('outsideWorkHours={!isWorkDay}');
    expect(board).toContain('data-density=');
    expect(board).toContain('data-load={periodLoadLabel(period).toLowerCase()}');
    expect(board).toContain('today-period-board__ledger-skeleton');
    expect(board).not.toContain('today-period-board__period-card');
  });

  it('keeps the empty day to one open-day message and quiet open periods', () => {
    expect(board).toContain('today-period-board__open-day');
    expect(board).not.toContain('The whole day is clear for what comes up.');
    expect(board).not.toContain('Your day is clear. Keep this period open for what comes up.');
    expect(board).not.toContain('today-period-board__empty-period');
    expect(board).not.toContain('today-period-board__help-link');
    expect(board).not.toContain('See how Dokkit works');
    expect(board).toContain("{count ? <PopNumber className=\"today-period-board__period-count\"");
    expect(todayCss).not.toContain('.today-period-board__empty-period');
    expect(todayCss).not.toContain('.today-period-board__help-link');
  });

  it('keeps long untimed event commitments visible in the dedicated all-day work lane', () => {
    expect(daySegments).toContain('export function isDayAnchorWorkRow');
    expect(daySegments).toContain("row.task.time_role === 'event'");
    expect(board).toContain('allDayWorkRows');
    expect(board).toContain('today-period-board__all-day-work');
    expect(board).toContain("const label = (row.task.estimate_mins ?? 0) >= 420 ? 'All-day' : 'Long-block';");
    expect(board).toContain('aria-label={`${label} work: ${row.task.text}. On desktop, drag to a period or press Alt+1 through Alt+4 to move it.`}');
    expect(board).toContain('dayRows');
    expect(board).not.toContain('All-day work is listed above.');
    expect(surfaces).toContain('.today-period-board__all-day-work-item');
  });

  it('replaces the Outside today drawer with first-class, actionable placement homes', () => {
    expect(board).not.toContain('today-period-board__outside');
    expect(board).not.toContain('Outside today');
    expect(board).toContain('today-placement-review');
    expect(board).toContain('data-placement="exceptions"');
    expect((board.match(/className="today-placement-review"/g) ?? [])).toHaveLength(1);
    expect(board).toContain('data-reason={segment.id}');
    expect(board).toContain('Work Dokkit couldn’t place');
    expect(board).toContain('Only work blocked by a real constraint, dependency or missing information stays here.');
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
    // Capture now opens from the one shell-level control, so the page resets
    // the origin rather than handing sheet placement to the board.
    expect(page).toContain('setCaptureOrigin(null)');
    expect(surfaces).toContain('.today-period-board__capture-float');
    expect(surfaces).toContain('position: fixed;');
    expect(globalStyles).toContain('.sheet-backdrop');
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

  it('uses Next Link for internal day-object destinations under the app basePath', () => {
    const allDay = read('components/today/TodayDayAllDayCommitments.tsx');
    const segment = read('components/today/TodayDaySegment.tsx');
    const liveShell = read('components/today/TodayLiveShell.tsx');
    for (const source of [board, allDay, segment, liveShell]) {
      expect(source).toContain("import Link from 'next/link'");
      expect(source).not.toMatch(/<a(?:\s|>)/);
    }
  });

  it('keeps desktop period dragging free of pointer-driven board rerenders and target layout shifts', () => {
    expect(board).not.toContain('dragPointer');
    expect(board).not.toContain('trackTaskDrag');
    expect(board).not.toContain('onDrag={');
    expect(board).not.toContain('today-task-drag-layer');
    expect(board).not.toContain('onDragLeave=');
    expect(board).toContain('setDragPeriodId((current) => current === periodId ? current : periodId)');
    expect(board).toContain('dropStartedRef.current = true');
    expect(surfaces).toContain('outline-offset: 2px;');
    const dropTargetRule = surfaces.match(/\.today-period-board__period\[data-drop-active="true"\]\s*\{([^}]*)\}/)?.[1] ?? '';
    expect(dropTargetRule).toContain('outline-offset: 2px;');
    expect(dropTargetRule).not.toContain('min-height');
    expect(dropTargetRule).not.toContain('transform');
  });

  it('keeps Dokkit commitments directly editable from Today through the canonical revision path', () => {
    expect(board).toContain('onEditCommitment?: (meetingId: string) => void');
    expect(board).toContain('today-period-board__commitment-edit');
    expect(board).toContain('onEditCommitment(item.recordId!)');
    expect(page).toContain("import MeetingEditSheet, { type MeetingRevision }");
    expect(page).toContain("authedPatch(`/api/meetings/${editingCommitment.id}`");
    expect(page).toContain('expectedUpdatedAt: editingCommitment.updated_at');
    expect(page).toContain('setMeetings((current) => current.map');
    expect(page).toContain('refreshDayModel()');
    expect(page).toContain('updated_at');
    expect(dayObject).toContain('onEditCommitment={onEditCommitment}');
    expect(globalStyles).toContain('.today-period-board__commitment-edit');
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
    // The header now shows capacity in the shared readout slot (same box on
    // every main page); the Day dial itself still uses the ring component.
    expect(header).toContain('formatTodayCapacity');
    expect(header).toContain('page-header__readout');
    expect(surfaces).toContain('.page-header__readout');
    expect(surfaces).toContain('.page-header__signal');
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
    expect(surfaces).toContain('.today-period-board__period');
    expect(surfaces).toContain('background: var(--steel);');
    expect(surfaces).toContain('.today-period-board__capture-float > button');
    expect(surfaces).toContain('padding: 8px 140px 8px 10px;');
    expect(surfaces).toContain('@media (prefers-reduced-motion: reduce)');
    expect(surfaces).toContain('ins-today-instrument__actions');
    expect(surfaces).toContain('ins-today-instrument__tools');
  });
});
