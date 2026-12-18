// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ComponentProps } from 'react';
import type { Task } from '@/lib/taskTypes';
import { TodayPeriodBoard } from '@/components/today/TodayPeriodBoard';

afterEach(() => cleanup());

function makeTask(overrides: Partial<Task> = {}): Task {
  return {
    id: 'task-1',
    text: 'Email follow-up',
    status: 'pending',
    source: 'planned',
    estimate_mins: 30,
    logged_mins: 0,
    started_at: null,
    due_today: false,
    order_index: 0,
    created_at: '2026-11-04T00:00:00.000Z',
    due_date: null,
    surface_date: '2026-03-02',
    intended_time: '10:00',
    location_text: 'Office',
    lat: null,
    lng: null,
    requires_visit: null,
    drive_mins_to_next: 0,
    route_polyline: null,
    info: '',
    job_id: 'job-1',
    original_input: null,
    time_role: 'act',
    ...overrides,
  } as Task;
}

function renderBoard(task = makeTask()) {
  const onComplete = vi.fn();
  const onStart = vi.fn();
  const onStop = vi.fn();
  const onOpenDetails = vi.fn();
  const onCarry = vi.fn();
  const rows = [{
    task,
    index: 0,
    remainingForThis: task.estimate_mins,
    liveLogged: 0,
    overCap: false,
    sequentialFit: 'in' as const,
    dueLabel: null,
    fitLabel: null,
    fitReason: null,
    anyActive: false,
    subs: [],
    learnedHint: null,
    learnedPlanMins: null,
    jobLabel: 'Project',
    expanded: false,
    isLocated: false,
    locatedIdx: -1,
  }];
  const rowProps = {
    rows,
    orderedIds: [task.id],
    sortMode: 'capacity_first',
    rowElsRef: { current: {} },
    dragRowStyle: () => ({}),
    handleDragHandlePointerDown: vi.fn(),
    handleDragHandlePointerMove: vi.fn(),
    handleDragHandlePointerUp: vi.fn(),
    onToggleExpand: vi.fn(),
    onOpenDetails,
    onComplete,
    onStart,
    onStop,
    onToggleSubtaskDone: vi.fn(),
    onSaveInfo: vi.fn(),
    driveFromBaseMins: 0,
    geoAware: false,
    originLabel: 'Home',
    returnLabel: null,
    locatedInOrder: [],
  } as unknown as ComponentProps<typeof TodayPeriodBoard>['rowProps'];

  render(
    <TodayPeriodBoard
      taskLoadError={null}
      isDesktop
      rowProps={rowProps}
      onCarry={onCarry}
      onDismissMetadata={vi.fn()}
    />
  );
  return { onComplete, onStart, onStop, onOpenDetails, onCarry };
}

describe('desktop one-click task actions', () => {
  it('completes a task directly from the row without opening the sheet', () => {
    const actions = renderBoard();
    fireEvent.click(screen.getByRole('button', { name: 'Complete task: Email follow-up' }));
    expect(actions.onComplete).toHaveBeenCalledWith('task-1');
    expect(screen.queryByTestId('today-task-action-sheet')).toBeNull();
  });

  it('starts and stops a task directly from the row', () => {
    const pending = renderBoard();
    fireEvent.click(screen.getByRole('button', { name: 'Start task: Email follow-up' }));
    expect(pending.onStart).toHaveBeenCalledWith('task-1');
    cleanup();

    const active = renderBoard(makeTask({ status: 'active' }));
    fireEvent.click(screen.getByRole('button', { name: 'Stop timer: Email follow-up' }));
    expect(active.onStop).toHaveBeenCalledWith('task-1');
  });

  it('opens a compact desktop action menu from the row and from right-click', () => {
    const actions = renderBoard();
    fireEvent.click(screen.getByRole('button', { name: 'More actions: Email follow-up' }));
    const sheet = screen.getByTestId('today-task-action-sheet');
    expect(sheet.className).toContain('today-period-board__sheet--compact');
    fireEvent.keyDown(document, { key: 'Escape' });
    cleanup();

    const context = renderBoard();
    const taskRow = document.querySelector('.today-period-board__task-row') as HTMLElement;
    fireEvent.contextMenu(taskRow);
    const menu = screen.getByRole('menu', { name: 'Task actions for Email follow-up' });
    expect(menu).toBeTruthy();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Complete task' }));
    expect(context.onComplete).toHaveBeenCalledWith('task-1');
    expect(actions.onOpenDetails).toBeDefined();
  });
});
