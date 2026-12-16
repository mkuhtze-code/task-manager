// @vitest-environment happy-dom
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { TaskListOps } from '@/lib/speech/taskListBridge';

const mocks = vi.hoisted(() => ({
  supabaseFrom: vi.fn(),
  supabaseQuery: { select: vi.fn(), eq: vi.fn(), order: vi.fn(), insert: vi.fn(), single: vi.fn(), upsert: vi.fn(), maybeSingle: vi.fn() },
  addTaskWithOverrides: vi.fn(),
  appendSubtasks: vi.fn(),
}));

vi.mock('@/lib/supabaseClient', () => ({ supabase: { from: mocks.supabaseFrom } }));
vi.mock('@/hooks/useCaptureSpeech', () => ({
  useCaptureSpeech: () => ({
    speechStatus: null,
    processSpokenText: vi.fn(),
    clearSpeechStatus: vi.fn(),
    confirmSpeechLearning: vi.fn(),
  }),
  textForCaptureField: (value: string) => value,
}));
vi.mock('@/hooks/useDialogA11y', () => ({ useDialogA11y: () => null }));
vi.mock('@/lib/uxFlags', () => ({ shouldShowEstimateHint: () => false, markEstimateHintSeen: vi.fn() }));
vi.mock('@/lib/engine', () => ({
  hydrateEngineStateRemote: vi.fn(async () => ({ activeRequest: null })),
  loadActiveRequestLocal: vi.fn(() => null),
  loadWorkingMemoryLocal: vi.fn(() => ({})),
  saveActiveRequestLocal: vi.fn(),
  pushEngineStateRemote: vi.fn(async () => ({ stateSaved: true, evidenceSaved: true })),
}));
vi.mock('@/lib/engine/captureDock', () => ({
  runCaptureDock: vi.fn(() => ({ kind: 'answer', message: 'No task proposal.', request: {} })),
  loadPriorForDock: vi.fn(() => null),
}));
vi.mock('@/lib/cpu', () => ({ executeCpuDecision: vi.fn() }));
vi.mock('@/lib/speech/taskListBridge', () => ({
  applyListIntent: vi.fn(),
  detectListIntent: vi.fn(() => null),
  loadActiveListState: () => ({ taskId: null, title: null, lastInteractionAt: null }),
  canUseActiveList: () => false,
}));
vi.mock('@/components/LocationAutocomplete', () => ({ default: () => null }));
vi.mock('@/components/MicButton', () => ({ default: () => null }));
vi.mock('@/components/icons', () => ({ MapPinIcon: () => null }));

import { CaptureSheet } from '@/components/CaptureSheet';

function listOpsStub(): TaskListOps {
  return {
    createListTask: vi.fn(async () => null),
    appendSubtasks: mocks.appendSubtasks,
    completeSubtasks: vi.fn(async () => 0),
    removeSubtasks: vi.fn(async () => 0),
    openTask: vi.fn(),
    getSubtaskTexts: vi.fn(async () => []),
    listTasks: () => [{ id: 'task-archtech', text: 'Archtech' }],
  };
}

function renderSheet(taskText: string, listTasks = [{ id: 'task-archtech', text: 'Archtech', info: null }]) {
  return render(
    <CaptureSheet
      taskText={taskText}
      setTaskText={vi.fn()}
      entityMemory={{ aliases: [], activeEntityIds: new Set<string>() }}
      taskTime=""
      setTaskTime={vi.fn()}
      captureSuggestion={null}
      captureLocationSuggestion={null}
      captureLocationMemorySuggestion={null}
      captureJobSuggestion={null}
      captureContext={null}
      locationFieldVisible={false}
      captureLocation=""
      setCaptureLocation={vi.fn()}
      captureLocationCoords={null}
      setCaptureLocationCoords={vi.fn()}
      manualLocationToggle={false}
      setManualLocationToggle={vi.fn()}
      showReminderField={false}
      setShowReminderField={vi.fn()}
      captureSurfaceDate="2026-12-16"
      setCaptureSurfaceDate={vi.fn()}
      jobs={[]}
      captureJobId={null}
      setCaptureJobId={vi.fn()}
      thought={null}
      intendedTime=""
      locationResolution={null}
      declinedResolution={false}
      onConfirmResolution={vi.fn()}
      onDeclineResolution={vi.fn()}
      error=""
      onClose={vi.fn()}
      userId={null}
      listOps={listOpsStub()}
      listTasks={listTasks}
      addTaskWithOverrides={mocks.addTaskWithOverrides}
    />,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  window.sessionStorage.clear();
  mocks.addTaskWithOverrides.mockResolvedValue('task-new');
  mocks.appendSubtasks.mockResolvedValue(1);
  mocks.supabaseQuery.select.mockImplementation(() => mocks.supabaseQuery);
  mocks.supabaseQuery.eq.mockImplementation(() => mocks.supabaseQuery);
  mocks.supabaseQuery.order.mockResolvedValue({ data: [], error: null });
  mocks.supabaseQuery.maybeSingle.mockResolvedValue({ data: null, error: null });
  mocks.supabaseQuery.upsert.mockResolvedValue({ error: null });
  mocks.supabaseFrom.mockReturnValue(mocks.supabaseQuery);
});

describe('capture "add X to Y list"', () => {
  it('shows the subtask and its parent, then appends it to Archtech on Add', async () => {
    const view = renderSheet('Add Ryobi drill to Archtech list');
    const dock = view.container.querySelector('.capture-dock-btn') as HTMLElement;
    fireEvent.click(dock);
    await waitFor(
      () => expect(screen.getByRole('group', { name: 'Review actions to create or update' })).toBeTruthy(),
      { timeout: 4000 },
    );
    const titles = Array.from(view.container.querySelectorAll('.capture-batch-review-edit'))
      .map((node) => (node as HTMLTextAreaElement).value);
    expect(titles).toEqual(['Ryobi drill']);
    expect(screen.getByTestId('capture-subtask-parent').textContent).toContain('Archtech');
    expect(view.container.textContent).toContain('Subtask of: Archtech');

    fireEvent.click(view.container.querySelector('.capture-dock-btn') as HTMLElement);
    await waitFor(() => expect(mocks.appendSubtasks).toHaveBeenCalledWith('task-archtech', ['Ryobi drill']), { timeout: 4000 });
    expect(mocks.addTaskWithOverrides).not.toHaveBeenCalled();
  });

  it('keeps a normal task when no task or list matches', async () => {
    const view = renderSheet('Add Ryobi drill to Bunnings list');
    const dock = view.container.querySelector('.capture-dock-btn') as HTMLElement;
    fireEvent.click(dock);

    await waitFor(
      () => expect(screen.getByRole('group', { name: 'Review actions to create or update' })).toBeTruthy(),
      { timeout: 4000 },
    );
    expect(screen.queryByTestId('capture-subtask-parent')).toBeNull();
    fireEvent.click(view.container.querySelector('.capture-dock-btn') as HTMLElement);
    await waitFor(() => expect(mocks.addTaskWithOverrides).toHaveBeenCalled(), { timeout: 4000 });
    expect(mocks.appendSubtasks).not.toHaveBeenCalled();
  });
});
