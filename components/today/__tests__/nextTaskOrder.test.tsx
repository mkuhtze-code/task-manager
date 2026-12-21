// @vitest-environment happy-dom
import { createRef } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { TodayTaskRowModel } from '@/components/today/TodayFigureMarks';
import { TodayPeriodBoard } from '@/components/today/TodayPeriodBoard';
import type { NextWorkProjection } from '@/lib/nextTaskRules';
import type { Task } from '@/lib/taskTypes';

afterEach(() => cleanup());

function makeTask(id: string, text: string, overrides: Partial<Task> = {}): Task {
  return {
    id,
    text,
    status: 'pending',
    source: 'planned',
    estimate_mins: 30,
    logged_mins: 0,
    started_at: null,
    due_today: false,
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
    ...overrides,
  } as Task;
}

function makeRow(task: Task, nextEvidence: TodayTaskRowModel['nextEvidence']): TodayTaskRowModel {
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
    nextEvidence,
  };
}

function makeNextWork(): NextWorkProjection {
  const firstEvidence = {
    rank: 1,
    tier: 'fits_window' as const,
    why: ['Stored estimate 30m', 'Carried work', 'Fits in the day'],
    windowLabel: '10:45–11:15',
    windowStartMs: 0,
    windowEndMs: 1,
    unknownEstimate: false,
    unknownTravel: false,
  };
  const secondEvidence = {
    ...firstEvidence,
    rank: 2,
    windowLabel: '11:15–11:45',
    why: ['Due today', 'Stored estimate 30m'],
  };
  return {
    orderedIds: ['a', 'b'],
    rankById: { a: 1, b: 2 },
    evidenceById: { a: firstEvidence, b: secondEvidence },
    nextTaskId: 'a',
    nextAfterTaskIdById: { a: 'b', b: null },
  };
}

function renderBoard(overrides: {
  onNotThisOne?: ReturnType<typeof vi.fn>;
  onMoveTaskRank?: ReturnType<typeof vi.fn>;
} = {}) {
  const taskA = makeTask('a', 'Check quote at Bramble Close');
  const taskB = makeTask('b', 'Call supplier about paint', { order_index: 1 });
  const nextWork = makeNextWork();
  const onNotThisOne = overrides.onNotThisOne ?? vi.fn().mockResolvedValue({ saved: true, message: 'Moved “Call supplier about paint” before this task.' });
  const onMoveTaskRank = overrides.onMoveTaskRank ?? vi.fn().mockResolvedValue({ saved: true, message: 'Moved earlier.' });
  const rowElsRef = createRef<Record<string, HTMLDivElement | null>>() as unknown as React.MutableRefObject<Record<string, HTMLDivElement | null>>;
  rowElsRef.current = {};
  const props = {
    taskLoadError: null,
    isDesktop: false,
    nextWork,
    onNotThisOne,
    onMoveTaskRank,
    rowProps: {
      rows: [
        makeRow(taskA, {
          ...nextWork.evidenceById.a,
          isNext: true,
          nextAfterLabel: taskB.text,
        }),
        makeRow(taskB, {
          ...nextWork.evidenceById.b,
          isNext: false,
          nextAfterLabel: null,
        }),
      ],
      onToggleExpand: vi.fn(),
      sortMode: 'capacity_first',
      orderedIds: ['a', 'b'],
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
      locatedInOrder: [taskA, taskB],
      onToggleSubtaskDone: vi.fn(),
      onSaveInfo: vi.fn(),
    },
    onCarry: vi.fn(),
    onDismissMetadata: vi.fn(),
  };
  const view = render(<TodayPeriodBoard {...props} />);
  return { view, onNotThisOne, onMoveTaskRank, taskA, taskB };
}

describe('Today next-work order', () => {
  it('marks the top task NEXT and puts the next task in the card line', () => {
    const { view } = renderBoard();

    expect(screen.getByText('NEXT')).toBeTruthy();
    const firstLine = view.container.querySelector('[data-task-id="a"]');
    expect(firstLine?.getAttribute('data-next-task')).toBe('true');
    expect(firstLine?.textContent).toContain('Next: Call supplier about paint');
    expect(firstLine?.textContent).toContain('10:45–11:15');
    expect(firstLine?.textContent).toContain('Fits in the day');
    const lead = firstLine?.querySelector('.today-period-board__next-lead');
    expect(lead?.textContent).toContain('10:45–11:15');
    expect(lead?.textContent).toContain('Fits in the day');
    const chips = Array.from(firstLine?.querySelectorAll('.today-period-board__next-chip') ?? []).map((chip) => chip.textContent);
    expect(chips).not.toContain('Stored estimate 30m');
    expect(chips).toContain('Carried work');
    expect(firstLine?.textContent?.match(/30m/g) ?? []).toHaveLength(1);
    expect(firstLine?.querySelector('.today-period-board__next-chip.is-carry')?.textContent).toBe('Carried work');
    expect(firstLine?.querySelector('.today-period-board__next-after')?.textContent).toContain('Next: Call supplier about paint');
  });

  it('offers Not this one and move controls with evidence in the task action sheet', async () => {
    const { onNotThisOne, onMoveTaskRank } = renderBoard();

    fireEvent.click(screen.getByRole('button', { name: /Open task actions: Check quote at Bramble Close/ }));
    expect(screen.getByTestId('today-task-action-sheet').textContent).toContain('NEXT');
    expect(screen.getByTestId('today-task-next-evidence').textContent).toContain('Next: Call supplier about paint');

    fireEvent.click(screen.getByTestId('task-sheet-not-this-one'));
    await waitFor(() => expect(onNotThisOne).toHaveBeenCalledWith('a'));

    fireEvent.click(screen.getByRole('button', { name: /Open task actions: Check quote at Bramble Close/ }));
    fireEvent.click(screen.getByTestId('task-sheet-move-later'));
    await waitFor(() => expect(onMoveTaskRank).toHaveBeenCalledWith('a', 'later'));
  });

  it('shows a conflict message instead of pretending the order changed', async () => {
    const onNotThisOne = vi.fn().mockResolvedValue({
      saved: false,
      message: 'That conflicts with another order rule. The earlier rule was kept.',
    });
    renderBoard({ onNotThisOne });

    fireEvent.click(screen.getByRole('button', { name: /Open task actions: Check quote at Bramble Close/ }));
    fireEvent.click(screen.getByTestId('task-sheet-not-this-one'));

    await waitFor(() =>
      expect(screen.getByTestId('today-task-action-sheet').textContent).toContain(
        'That conflicts with another order rule. The earlier rule was kept.'
      )
    );
    expect(screen.queryByRole('dialog', { name: /Call supplier about paint/ })).toBeNull();
    expect(screen.getByTestId('today-task-action-sheet')).toBeTruthy();
  });
});
