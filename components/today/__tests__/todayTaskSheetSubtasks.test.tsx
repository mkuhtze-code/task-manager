// @vitest-environment happy-dom
import { createRef } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { TodayTaskRowModel } from '@/components/today/TodayFigureMarks';
import { TodayPeriodBoard } from '@/components/today/TodayPeriodBoard';
import type { Subtask, Task } from '@/lib/taskTypes';

afterEach(() => cleanup());

function makeTask(overrides: Partial<Task> = {}): Task {
  return {
    id: 'task-1',
    text: 'Fit the new lock',
    status: 'pending',
    source: 'planned',
    estimate_mins: 0,
    logged_mins: 0,
    started_at: null,
    due_today: false,
    due_date: null,
    surface_date: null,
    intended_time: '10:00',
    order_index: 0,
    job_id: null,
    location_text: null,
    lat: null,
    lng: null,
    info: '',
    time_role: null,
    trigger_condition: null,
    depends_on_task_id: null,
    created_at: '2026-11-04T00:00:00.000Z',
    ...overrides,
  } as Task;
}

function makeSubtask(overrides: Partial<Subtask> = {}): Subtask {
  return {
    id: 'sub-1',
    task_id: 'task-1',
    text: 'Measure the door',
    mins: 15,
    done: false,
    ...overrides,
  };
}

function makeRow(task: Task, subs: Subtask[]): TodayTaskRowModel {
  return {
    task,
    index: 0,
    remainingForThis: task.estimate_mins,
    liveLogged: 0,
    overCap: false,
    sequentialFit: 'in',
    dueLabel: null,
    fitLabel: 'Fits',
    fitReason: null,
    anyActive: false,
    subs,
    learnedHint: null,
    learnedPlanMins: null,
    jobLabel: null,
    expanded: false,
    isLocated: false,
    locatedIdx: -1,
  };
}

function renderBoard(task: Task, subs: Subtask[]) {
  const rowElsRef = createRef<Record<string, HTMLDivElement | null>>() as unknown as React.MutableRefObject<Record<string, HTMLDivElement | null>>;
  rowElsRef.current = {};
  const onToggleSubtaskDone = vi.fn();
  const makeProps = (nextSubs: Subtask[]) => ({
    taskLoadError: null,
    isDesktop: false,
    rowProps: {
      rows: [makeRow(task, nextSubs)],
      onToggleExpand: vi.fn(),
      sortMode: 'manual',
      orderedIds: [task.id],
      rowElsRef,
      dragRowStyle: () => ({}),
      handleDragHandlePointerDown: vi.fn(),
      handleDragHandlePointerMove: vi.fn(),
      handleDragHandlePointerUp: vi.fn(),
      driveFromBaseMins: 0,
      baseDriveKnown: false,
      verifiedRouteLegIds: [],
      onComplete: vi.fn(),
      onStart: vi.fn(),
      onStop: vi.fn(),
      onOpenDetails: vi.fn(),
      geoAware: false,
      originLabel: 'Base',
      returnLabel: null,
      locatedInOrder: [task],
      onToggleSubtaskDone,
      onSaveInfo: vi.fn(),
    },
    onCarry: vi.fn(),
    onDismissMetadata: vi.fn(),
  });
  const view = render(<TodayPeriodBoard {...makeProps(subs)} />);
  return { view, onToggleSubtaskDone, makeProps };
}

describe('Today task card subtasks', () => {
  it('lists the real subtasks on the first task card layer and ticks them in place', () => {
    const task = makeTask();
    const subs = [
      makeSubtask(),
      makeSubtask({ id: 'sub-2', text: 'Fit the strike plate', mins: 10, done: true }),
    ];
    const { onToggleSubtaskDone } = renderBoard(task, subs);

    fireEvent.click(screen.getByRole('button', { name: /Open task actions: Fit the new lock/ }));
    const sheet = screen.getByTestId('today-task-action-sheet');
    const list = within(sheet).getByRole('region', { name: 'Sub-tasks' });
    expect(within(list).getByText('1/2')).toBeTruthy();
    expect(within(list).getByText('Measure the door')).toBeTruthy();
    expect(within(list).getByText('Fit the strike plate')).toBeTruthy();

    fireEvent.click(within(list).getByRole('button', { name: 'Complete "Measure the door"' }));
    expect(onToggleSubtaskDone).toHaveBeenCalledWith('sub-1', 'task-1', false);
    expect(screen.getByTestId('today-task-action-sheet')).toBeTruthy();

    fireEvent.click(within(list).getByRole('button', { name: 'Mark "Fit the strike plate" incomplete' }));
    expect(onToggleSubtaskDone).toHaveBeenCalledWith('sub-2', 'task-1', true);
  });

  it('does not show a subtask placeholder when the task has no subtasks', () => {
    renderBoard(makeTask(), []);

    fireEvent.click(screen.getByRole('button', { name: /Open task actions: Fit the new lock/ }));
    const sheet = screen.getByTestId('today-task-action-sheet');
    expect(within(sheet).queryByRole('region', { name: 'Sub-tasks' })).toBeNull();
    expect(within(sheet).queryByText(/sub-task/i)).toBeNull();
  });

  it('updates live from the data when subtasks are added, renamed or ticked', () => {
    const task = makeTask();
    const { view, makeProps } = renderBoard(task, [makeSubtask()]);

    fireEvent.click(screen.getByRole('button', { name: /Open task actions: Fit the new lock/ }));
    expect(screen.getByText('Measure the door')).toBeTruthy();

    view.rerender(
      <TodayPeriodBoard
        {...makeProps([
          makeSubtask({ text: 'Measure the door frame', done: true }),
          makeSubtask({ id: 'sub-3', text: 'Order the hinges', mins: 5 }),
        ])}
      />
    );

    const list = screen.getByRole('region', { name: 'Sub-tasks' });
    expect(within(list).queryByText('Measure the door')).toBeNull();
    expect(within(list).getByText('Measure the door frame')).toBeTruthy();
    expect(within(list).getByText('Order the hinges')).toBeTruthy();
    expect(within(list).getByText('1/2')).toBeTruthy();
  });
});
