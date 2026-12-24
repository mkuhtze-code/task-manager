// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Task } from '@/lib/taskTypes';

const mocks = vi.hoisted(() => ({
  tasks: new Map<string, Task>(),
  localPatchTask: vi.fn(),
  flushSyncQueue: vi.fn(),
  supabaseError: null as null | { message: string },
}));

vi.mock('@/lib/offline', () => ({
  localPatchTask: mocks.localPatchTask,
  flushSyncQueue: mocks.flushSyncQueue,
}));

vi.mock('@/lib/supabaseClient', () => ({
  supabase: {
    from: vi.fn(() => ({
      update: vi.fn(() => ({
        eq: vi.fn(() => ({
          eq: vi.fn(async () => ({ error: mocks.supabaseError })),
        })),
      })),
    })),
  },
}));

import TaskMoveUndoToast from '@/components/TaskMoveUndoToast';
import { taskPeriodPatch } from '@/lib/today/dayPeriodPlacement';
import {
  TASK_MOVE_UNDO_WINDOW_MS,
  buildOrderInversePatches,
  commitTaskMove,
  dismissTaskMoveUndo,
  getTaskMoveUndoSnapshot,
  offerSavedTaskMoveUndo,
  undoTaskMove,
} from '@/lib/today/taskMoveUndo';

function makeTask(overrides: Partial<Task> = {}): Task {
  return {
    id: 'task-1',
    text: 'Quote follow-up for Ashworth kitchen',
    status: 'pending',
    source: 'planned',
    estimate_mins: 20,
    logged_mins: 0,
    started_at: null,
    due_today: true,
    order_index: 2,
    created_at: '2026-12-20T09:00:00.000Z',
    due_date: null,
    surface_date: '2026-12-23',
    intended_time: '10:00',
    location_text: null,
    lat: null,
    lng: null,
    requires_visit: null,
    drive_mins_to_next: 0,
    route_polyline: null,
    info: '',
    job_id: null,
    original_input: null,
    time_role: 'conditional',
    trigger_condition: 'after the survey',
    team_offer_id: null,
    team_offer_acknowledged_at: null,
    ...overrides,
  };
}

beforeEach(() => {
  mocks.tasks.clear();
  mocks.supabaseError = null;
  mocks.localPatchTask.mockReset();
  mocks.localPatchTask.mockImplementation((_userId: string, taskId: string, patch: Partial<Task>) => {
    const current = mocks.tasks.get(taskId);
    if (!current) return null;
    const next = { ...current, ...patch };
    mocks.tasks.set(taskId, next);
    return next;
  });
  mocks.flushSyncQueue.mockReset();
  mocks.flushSyncQueue.mockResolvedValue(undefined);
});

afterEach(() => {
  cleanup();
  dismissTaskMoveUndo();
  vi.useRealTimers();
});

describe('Today task move undo', () => {
  it('move then undo restores date, time, order and every field the move changed', async () => {
    const original = makeTask({
      id: 'task-1',
      surface_date: '2026-12-23',
      intended_time: '10:00',
      order_index: 4,
      time_role: 'conditional',
      trigger_condition: 'after the survey',
    });
    mocks.tasks.set(original.id, original);
    const patch = taskPeriodPatch(original, 'afternoon', '2026-12-24');
    expect(patch).not.toBeNull();

    const saved = await commitTaskMove({
      userId: 'user-1',
      title: original.text,
      destination: 'Afternoon',
      before: original,
      nextPatch: patch!,
      write: () => {
        const current = mocks.tasks.get(original.id)!;
        mocks.tasks.set(original.id, { ...current, ...patch! });
        return true;
      },
    });

    expect(saved).toBe(true);
    expect(mocks.tasks.get(original.id)).toMatchObject({
      surface_date: '2026-12-24',
      intended_time: '15:00',
      time_role: 'act',
      trigger_condition: null,
    });
    expect(getTaskMoveUndoSnapshot().entry?.destination).toBe('Afternoon');

    expect(await undoTaskMove()).toBe(true);
    expect(mocks.tasks.get(original.id)).toMatchObject({
      surface_date: '2026-12-23',
      intended_time: '10:00',
      order_index: 4,
      time_role: 'conditional',
      trigger_condition: 'after the survey',
    });
    expect(getTaskMoveUndoSnapshot().entry).toBeNull();
  });

  it('drag reorder then undo restores the exact previous order indexes', async () => {
    const previousOrder = [
      { taskId: 'task-1', order_index: 10 },
      { taskId: 'task-2', order_index: 20 },
      { taskId: 'task-3', order_index: 30 },
    ];
    for (const item of previousOrder) {
      mocks.tasks.set(item.taskId, makeTask({ id: item.taskId, order_index: item.order_index }));
    }
    const newOrderIds = ['task-2', 'task-1', 'task-3'];
    newOrderIds.forEach((taskId, index) => {
      const current = mocks.tasks.get(taskId)!;
      mocks.tasks.set(taskId, { ...current, order_index: index });
    });

    const patches = buildOrderInversePatches(previousOrder, newOrderIds);
    expect(offerSavedTaskMoveUndo({
      userId: 'user-1',
      title: 'Second task',
      destination: 'position 1',
      patches,
    })).toBe(true);

    expect(await undoTaskMove()).toBe(true);
    expect(mocks.tasks.get('task-1')?.order_index).toBe(10);
    expect(mocks.tasks.get('task-2')?.order_index).toBe(20);
    expect(mocks.tasks.get('task-3')?.order_index).toBe(30);
  });

  it('undo after a second move undoes only the latest move', async () => {
    const first = makeTask({
      id: 'task-1',
      text: 'First task',
      surface_date: '2026-12-24',
      intended_time: '09:00',
      time_role: 'act',
      trigger_condition: null,
      order_index: 0,
    });
    const second = makeTask({
      id: 'task-2',
      text: 'Second task',
      surface_date: '2026-12-24',
      intended_time: '13:30',
      time_role: 'act',
      trigger_condition: null,
      order_index: 1,
    });
    mocks.tasks.set(first.id, first);
    mocks.tasks.set(second.id, second);

    const firstPatch = { surface_date: '2026-12-27', intended_time: null };
    await commitTaskMove({
      userId: 'user-1',
      title: first.text,
      destination: '27 Dec',
      before: first,
      nextPatch: firstPatch,
      write: () => {
        mocks.tasks.set(first.id, { ...mocks.tasks.get(first.id)!, ...firstPatch });
        return true;
      },
    });

    const secondPatch = taskPeriodPatch(second, 'evening', '2026-12-24')!;
    await commitTaskMove({
      userId: 'user-1',
      title: second.text,
      destination: 'Evening',
      before: second,
      nextPatch: secondPatch,
      write: () => {
        mocks.tasks.set(second.id, { ...mocks.tasks.get(second.id)!, ...secondPatch });
        return true;
      },
    });

    expect(getTaskMoveUndoSnapshot().entry?.title).toBe(second.text);
    expect(getTaskMoveUndoSnapshot().entry?.destination).toBe('Evening');

    render(<TaskMoveUndoToast />);
    fireEvent.click(screen.getByRole('button', { name: `Undo moving ${second.text} to Evening` }));
    await waitFor(() => expect(getTaskMoveUndoSnapshot().entry).toBeNull());

    expect(mocks.tasks.get(first.id)).toMatchObject({
      surface_date: '2026-12-27',
      intended_time: null,
    });
    expect(mocks.tasks.get(second.id)).toMatchObject({
      surface_date: '2026-12-24',
      intended_time: '13:30',
      time_role: 'act',
    });
  });

  it('hides the toast when no move has happened', () => {
    const { container } = render(<TaskMoveUndoToast />);
    expect(container.firstChild).toBeNull();
    expect(screen.queryByTestId('task-move-undo')).toBeNull();
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('offers no undo when the move save fails', async () => {
    const original = makeTask({ id: 'task-1' });
    mocks.tasks.set(original.id, original);

    const saved = await commitTaskMove({
      userId: 'user-1',
      title: original.text,
      destination: 'Afternoon',
      before: original,
      nextPatch: { intended_time: '15:00' },
      write: () => false,
    });

    expect(saved).toBe(false);
    expect(getTaskMoveUndoSnapshot().entry).toBeNull();
    render(<TaskMoveUndoToast />);
    expect(screen.queryByTestId('task-move-undo')).toBeNull();
  });

  it('exposes a screen-reader status and a labelled Undo action', async () => {
    const original = makeTask({ id: 'task-1', text: 'Call plumber about the leak' });
    mocks.tasks.set(original.id, original);
    await commitTaskMove({
      userId: 'user-1',
      title: original.text,
      destination: 'Afternoon',
      before: original,
      nextPatch: { intended_time: '15:00' },
      write: () => {
        mocks.tasks.set(original.id, { ...original, intended_time: '15:00' });
        return true;
      },
    });

    render(<TaskMoveUndoToast />);
    const status = screen.getByRole('status');
    expect(status.getAttribute('aria-live')).toBe('polite');
    expect(status.textContent).toContain(original.text);
    expect(status.textContent).toContain('Afternoon');
    expect(screen.getByRole('button', {
      name: `Undo moving ${original.text} to Afternoon`,
    })).toBeTruthy();
  });

  it('keeps the Undo window open for about ten seconds', () => {
    vi.useFakeTimers();
    expect(offerSavedTaskMoveUndo({
      userId: 'user-1',
      title: 'Quote follow-up',
      destination: 'Afternoon',
      patches: [{ taskId: 'task-1', patch: { intended_time: '15:00' } }],
    })).toBe(true);
    render(<TaskMoveUndoToast />);
    expect(screen.getByTestId('task-move-undo')).toBeTruthy();

    act(() => {
      vi.advanceTimersByTime(TASK_MOVE_UNDO_WINDOW_MS - 1);
    });
    expect(screen.getByTestId('task-move-undo')).toBeTruthy();

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(screen.queryByTestId('task-move-undo')).toBeNull();
  });
});
