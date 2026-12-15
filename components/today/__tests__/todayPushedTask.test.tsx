// @vitest-environment happy-dom
import { createRef } from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { TodayTaskRowModel } from '@/components/today/TodayFigureMarks';
import { TodayPeriodBoard } from '@/components/today/TodayPeriodBoard';
import type { Task } from '@/lib/taskTypes';

afterEach(() => cleanup());

function makeTask(overrides: Partial<Task> = {}): Task {
  return {
    id: 'pushed-1',
    text: 'Fit the new lock at Bramble Close',
    status: 'pending',
    source: 'came_up',
    estimate_mins: 20,
    logged_mins: 0,
    started_at: null,
    due_today: true,
    due_date: null,
    surface_date: null,
    intended_time: '10:45',
    order_index: 0,
    job_id: null,
    location_text: null,
    lat: null,
    lng: null,
    info: '',
    time_role: null,
    trigger_condition: null,
    depends_on_task_id: null,
    team_offer_id: 'offer-1',
    team_offer_acknowledged_at: null,
    ...overrides,
  } as Task;
}

function makeRow(task: Task): TodayTaskRowModel {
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
    subs: [],
    learnedHint: null,
    learnedPlanMins: null,
    jobLabel: null,
    expanded: false,
    isLocated: false,
    locatedIdx: -1,
  };
}

function renderBoard(task: Task, onAcceptPushed = vi.fn()) {
  const rowElsRef = createRef<Record<string, HTMLDivElement | null>>() as unknown as React.MutableRefObject<Record<string, HTMLDivElement | null>>;
  rowElsRef.current = {};
  const props = {
    taskLoadError: null,
    isDesktop: false,
    rowProps: {
      rows: [makeRow(task)],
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
      onToggleSubtaskDone: vi.fn(),
      onSaveInfo: vi.fn(),
      onAcceptPushed,
    },
    onCarry: vi.fn(),
    onDismissMetadata: vi.fn(),
  };
  const view = render(<TodayPeriodBoard {...props} />);
  return { view, onAcceptPushed, props };
}

describe('Today pushed task delivery', () => {
  it('marks a pushed task as new and waiting and accepts it in one tap on the row', async () => {
    const task = makeTask();
    const onAcceptPushed = vi.fn().mockResolvedValue(undefined);
    renderBoard(task, onAcceptPushed);

    expect(screen.getByText('NEW')).toBeTruthy();
    expect(screen.getByText('Waiting for accept')).toBeTruthy();
    const accept = screen.getByRole('button', {
      name: 'Accept task: Fit the new lock at Bramble Close',
    });
    fireEvent.click(accept);
    await waitFor(() => expect(onAcceptPushed).toHaveBeenCalledWith('pushed-1'));
  });

  it('adds Accept to existing quick actions without hiding Done or Tomorrow', async () => {
    const task = makeTask();
    const onAcceptPushed = vi.fn().mockResolvedValue(undefined);
    renderBoard(task, onAcceptPushed);

    const rowButton = screen.getByRole('button', { name: /Open task actions: Fit the new lock/ });
    fireEvent.pointerDown(rowButton, {
      button: 0,
      pointerId: 1,
      clientX: 10,
      clientY: 10,
    });
    const menu = await screen.findByTestId('quick-actions-menu');
    expect(within(menu).getByTestId('quick-action-accept')).toBeTruthy();
    expect(within(menu).getByTestId('quick-action-done')).toBeTruthy();
    expect(within(menu).getByTestId('quick-action-tomorrow')).toBeTruthy();

    fireEvent.click(within(menu).getByTestId('quick-action-accept'));
    await waitFor(() => expect(onAcceptPushed).toHaveBeenCalledWith('pushed-1'));
    fireEvent.pointerUp(rowButton, { pointerId: 1, clientX: 10, clientY: 10 });
  });

  it('shows the waiting state and Accept in the task sheet too', async () => {
    const task = makeTask();
    const onAcceptPushed = vi.fn().mockResolvedValue(undefined);
    renderBoard(task, onAcceptPushed);

    fireEvent.click(screen.getByRole('button', { name: /Open task actions: Fit the new lock/ }));
    const sheet = screen.getByTestId('today-task-action-sheet');
    expect(within(sheet).getByText(/NEW · WAITING FOR ACCEPT/)).toBeTruthy();
    fireEvent.click(within(sheet).getByTestId('task-sheet-accept'));
    await waitFor(() => expect(onAcceptPushed).toHaveBeenCalledWith('pushed-1'));
  });

  it('drops the new mark and Accept once the pushed task is acknowledged', () => {
    const task = makeTask({ team_offer_acknowledged_at: '2026-03-02T09:05:00.000Z' });
    renderBoard(task);

    expect(screen.queryByText('NEW')).toBeNull();
    expect(screen.queryByText('Waiting for accept')).toBeNull();
    expect(screen.queryByTestId('today-accept-pushed-task')).toBeNull();
  });
});
