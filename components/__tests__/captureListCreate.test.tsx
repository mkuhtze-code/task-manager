// @vitest-environment happy-dom
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { TaskListOps } from '@/lib/speech/taskListBridge';

const mocks = vi.hoisted(() => ({
  supabaseFrom: vi.fn(),
  supabaseQuery: { select: vi.fn(), eq: vi.fn(), order: vi.fn(), insert: vi.fn(), single: vi.fn(), upsert: vi.fn(), maybeSingle: vi.fn() },
  addTaskWithOverrides: vi.fn(),
  setTaskText: vi.fn(),
  createListTask: vi.fn(),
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

const SHOPPING_DUMP = 'Shopping list: Wet, forget, Wood stain, phone, pans, togs, sandals, sheets';
const SHOPPING_ITEMS = ['Wet', 'forget', 'Wood stain', 'phone', 'pans', 'togs', 'sandals', 'sheets'];

function listOpsStub(): TaskListOps {
  return {
    createListTask: mocks.createListTask,
    appendSubtasks: vi.fn(async () => 0),
    completeSubtasks: vi.fn(async () => 0),
    removeSubtasks: vi.fn(async () => 0),
    openTask: vi.fn(),
    getSubtaskTexts: vi.fn(async () => []),
    listTasks: () => [],
  };
}

function renderSheet(taskText: string) {
  return render(
    <CaptureSheet
      taskText={taskText}
      setTaskText={mocks.setTaskText}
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
      captureSurfaceDate="2026-12-25"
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
      userId="user-1"
      listOps={listOpsStub()}
      listTasks={[]}
      addTaskWithOverrides={mocks.addTaskWithOverrides}
    />,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  window.sessionStorage.clear();
  mocks.addTaskWithOverrides.mockResolvedValue('task-new');
  mocks.createListTask.mockResolvedValue({ taskId: 'task-list', title: 'Shopping' });
  mocks.supabaseQuery.select.mockImplementation(() => mocks.supabaseQuery);
  mocks.supabaseQuery.eq.mockImplementation(() => mocks.supabaseQuery);
  mocks.supabaseQuery.order.mockResolvedValue({ data: [], error: null });
  mocks.supabaseQuery.maybeSingle.mockResolvedValue({ data: null, error: null });
  mocks.supabaseQuery.upsert.mockResolvedValue({ error: null });
  mocks.supabaseFrom.mockReturnValue(mocks.supabaseQuery);
});

describe('day dump list capture review', () => {
  it('builds an editable list card from a day dump and writes nothing until Add', async () => {
    const view = renderSheet(SHOPPING_DUMP);
    await waitFor(() => expect((view.container.querySelector('.capture-dock-btn') as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(view.container.querySelector('.capture-dock-btn') as HTMLElement);

    await waitFor(
      () => expect(screen.getByRole('group', { name: 'Review actions to create or update' })).toBeTruthy(),
      { timeout: 4000 },
    );
    expect((screen.getByRole('textbox', { name: 'Edit action: Shopping' }) as HTMLTextAreaElement).value).toBe('Shopping');
    const items = Array.from(view.container.querySelectorAll<HTMLInputElement>('.capture-list-items__row input'))
      .map((input) => input.value);
    expect(items).toEqual(SHOPPING_ITEMS);
    expect(mocks.createListTask).not.toHaveBeenCalled();
    expect(mocks.addTaskWithOverrides).not.toHaveBeenCalled();

    // Items stay editable and removable before the save.
    fireEvent.change(screen.getByLabelText('List item 2 for Shopping'), { target: { value: 'forget' } });
    fireEvent.click(screen.getByRole('button', { name: 'Remove sheets from Shopping' }));
    expect(Array.from(view.container.querySelectorAll<HTMLInputElement>('.capture-list-items__row input'))
      .map((input) => input.value)).toEqual(SHOPPING_ITEMS.slice(0, 7));

    fireEvent.click(view.container.querySelector('.capture-dock-btn') as HTMLElement);
    await waitFor(() => expect(mocks.createListTask).toHaveBeenCalledTimes(1), { timeout: 4000 });
    expect(mocks.createListTask).toHaveBeenCalledWith(
      'Shopping',
      SHOPPING_ITEMS.slice(0, 7),
      expect.objectContaining({ idempotencyTaskId: expect.any(String), originalInput: SHOPPING_DUMP }),
    );
    expect(mocks.addTaskWithOverrides).not.toHaveBeenCalled();
    expect(await screen.findByText(/1 item added/i)).toBeTruthy();
  });

  it('keeps the draft text when the list save fails', async () => {
    mocks.createListTask.mockResolvedValueOnce(null);
    const view = renderSheet(SHOPPING_DUMP);
    await waitFor(() => expect((view.container.querySelector('.capture-dock-btn') as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(view.container.querySelector('.capture-dock-btn') as HTMLElement);
    await waitFor(
      () => expect(screen.getByRole('group', { name: 'Review actions to create or update' })).toBeTruthy(),
      { timeout: 4000 },
    );
    fireEvent.click(view.container.querySelector('.capture-dock-btn') as HTMLElement);
    await waitFor(() => expect(screen.getByText(/need retry/i)).toBeTruthy(), { timeout: 4000 });
    expect(mocks.setTaskText).not.toHaveBeenCalledWith('');
  });
});
