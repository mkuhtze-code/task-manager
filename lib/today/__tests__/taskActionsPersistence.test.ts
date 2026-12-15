import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Task } from '@/lib/taskTypes';
import { createTodayTaskActions } from '@/lib/today/taskActions';

describe('Today task detail persistence result', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('returns false and does not update local task state when fallback persistence fails', async () => {
    const task = {
      id: 'task-1',
      text: 'Original task',
      estimate_mins: 30,
      surface_date: null,
      location_text: null,
      lat: null,
      lng: null,
      requires_visit: null,
      status: 'pending',
      due_today: false,
      job_id: null,
    } as unknown as Task;
    const setTasks = vi.fn();
    const onDayModelChanged = vi.fn();
    const update = vi.fn(() => ({
      eq: vi.fn().mockResolvedValue({
        error: { message: 'network unavailable' },
      }),
    }));
    const supabase = {
      from: vi.fn(() => ({ update })),
    };
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    const actions = createTodayTaskActions({
      supabase,
      session: null,
      tasks: [task],
      tasksRef: { current: [task] },
      setTasks,
      onDayModelChanged,
      sortMode: 'manual',
      recalcRoute: vi.fn(async () => {}),
      queueTaskPatch: vi.fn(() => false),
      queueTaskDelete: vi.fn(() => false),
      history: [],
      setHistory: vi.fn(),
      clusters: [] as never,
      subtasksByTask: {},
      postStopPrompt: null,
      setPostStopPrompt: vi.fn(),
      setPostStopBusy: vi.fn(),
      subDraftText: {},
      setSubDraftText: vi.fn(),
      subDraftTime: {},
      setSubDraftTime: vi.fn(),
      setSubtasksByTask: vi.fn(),
    } as unknown as Parameters<typeof createTodayTaskActions>[0]);

    const saved = await actions.updateTask(
      'task-1',
      'Updated task',
      45,
      null,
      null,
      null,
      null,
      null,
    );

    expect(saved).toBe(false);
    expect(update).toHaveBeenCalledTimes(1);
    expect(setTasks).not.toHaveBeenCalled();
    expect(onDayModelChanged).not.toHaveBeenCalled();
    expect(consoleError).toHaveBeenCalled();
  });

  it('records a reported completion time as measured evidence', async () => {
    // The common case: no timer, so the user is asked once how long it took.
    // That answer is the only measurement the learner gets from this task.
    const task = {
      id: 'task-2',
      text: 'Order materials',
      estimate_mins: 20,
      logged_mins: 0,
      status: 'pending',
      started_at: null,
      job_id: null,
      due_today: true,
      intended_time: null,
      created_at: new Date().toISOString(),
      surface_date: null,
      source: 'came_up',
      lat: null,
    } as unknown as Task;
    const setTasks = vi.fn();
    const setHistory = vi.fn();
    const queueTaskPatch = vi.fn(() => true);
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    const actions = createTodayTaskActions({
      supabase: { from: vi.fn() },
      session: null,
      tasks: [task],
      tasksRef: { current: [task] },
      setTasks,
      sortMode: 'manual',
      recalcRoute: vi.fn(async () => {}),
      queueTaskPatch,
      queueTaskDelete: vi.fn(() => false),
      history: [],
      setHistory,
      clusters: [] as never,
      subtasksByTask: {},
      postStopPrompt: null,
      setPostStopPrompt: vi.fn(),
      setPostStopBusy: vi.fn(),
      subDraftText: {},
      setSubDraftText: vi.fn(),
      subDraftTime: {},
      setSubDraftTime: vi.fn(),
      setSubtasksByTask: vi.fn(),
    } as unknown as Parameters<typeof createTodayTaskActions>[0]);

    const completed = await actions.completeTask('task-2', 35);

    expect(completed).toBe(true);
    expect(queueTaskPatch).toHaveBeenCalledWith(
      'task-2',
      expect.objectContaining({ status: 'done', actual_mins: 35, actual_source: 'measured' }),
    );
    // The timer's own log is untouched: no timer ran here.
    expect(queueTaskPatch).toHaveBeenCalledWith(
      'task-2',
      expect.objectContaining({ logged_mins: 0 }),
    );
    expect(setHistory).toHaveBeenCalledTimes(1);
    const updater = setHistory.mock.calls[0][0] as (previous: unknown[]) => Array<{ actual_mins: number; actual_source: string }>;
    expect(updater([])[0]).toMatchObject({ actual_mins: 35, actual_source: 'measured' });
    expect(consoleError).not.toHaveBeenCalled();
  });
});
