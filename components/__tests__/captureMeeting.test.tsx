// @vitest-environment happy-dom
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  supabaseFrom: vi.fn(),
  supabaseQuery: { select: vi.fn(), eq: vi.fn(), order: vi.fn(), insert: vi.fn(), single: vi.fn(), upsert: vi.fn(), maybeSingle: vi.fn() },
  addTaskWithOverrides: vi.fn(),
  createMeeting: vi.fn(),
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

function renderSheet(taskText: string) {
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
      captureSurfaceDate="2026-12-17"
      setCaptureSurfaceDate={vi.fn()}
      jobs={[{ id: 'job-fence', name: 'Fence job' } as never]}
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
      listOps={null}
      listTasks={[]}
      addTaskWithOverrides={mocks.addTaskWithOverrides}
      createMeeting={mocks.createMeeting}
    />,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  window.sessionStorage.clear();
  mocks.addTaskWithOverrides.mockResolvedValue('task-new');
  mocks.createMeeting.mockResolvedValue('meeting-new');
  mocks.supabaseQuery.select.mockImplementation(() => mocks.supabaseQuery);
  mocks.supabaseQuery.eq.mockImplementation(() => mocks.supabaseQuery);
  mocks.supabaseQuery.order.mockResolvedValue({ data: [], error: null });
  mocks.supabaseQuery.maybeSingle.mockResolvedValue({ data: null, error: null });
  mocks.supabaseQuery.upsert.mockResolvedValue({ error: null });
  mocks.supabaseFrom.mockReturnValue(mocks.supabaseQuery);
});

describe('capture review card for a meeting', () => {
  it('shows kind, title, person, about and day, then saves through createMeeting only', async () => {
    const view = renderSheet('remind me to call Sam tomorrow about the fence');
    fireEvent.click(view.container.querySelector('.capture-dock-btn') as HTMLElement);
    await waitFor(() => expect(screen.getByRole('group', { name: 'Review actions to create or update' })).toBeTruthy(), { timeout: 4000 });

    expect((screen.getByLabelText(/^Kind for/) as HTMLSelectElement).value).toBe('call');
    expect((screen.getByLabelText(/^Meeting title for/) as HTMLInputElement).value).toBe('Call Sam');
    expect((screen.getByLabelText(/^Person for/) as HTMLInputElement).value).toBe('Sam');
    expect((screen.getByLabelText(/^About for/) as HTMLInputElement).value).toBe('the fence');
    expect((screen.getByLabelText(/^Day for/) as HTMLInputElement).value).toBe('2026-12-18');
    expect((screen.getByLabelText(/^Time for/) as HTMLInputElement).value).toBe('');
    expect(screen.getByText('No fixed time')).toBeTruthy();

    fireEvent.change(screen.getByLabelText(/^Person for/), { target: { value: 'Samuel' } });
    fireEvent.change(screen.getByLabelText(/^Job for/), { target: { value: 'job-fence' } });
    fireEvent.click(view.container.querySelector('.capture-dock-btn') as HTMLElement);
    await waitFor(() => expect(mocks.createMeeting).toHaveBeenCalledWith(expect.objectContaining({
      text: 'Call Sam', kind: 'call', person: 'Samuel', about: 'the fence', date: '2026-12-18', time: null, jobId: 'job-fence',
    })), { timeout: 4000 });
    expect(mocks.addTaskWithOverrides).not.toHaveBeenCalled();
  });

  it('keeps a list sentence as a normal task with no meeting fields', async () => {
    const view = renderSheet('add milk to the shopping list');
    fireEvent.click(view.container.querySelector('.capture-dock-btn') as HTMLElement);
    await waitFor(() => expect(view.container.querySelector('.capture-batch-review') || view.container.textContent).toBeTruthy(), { timeout: 4000 });
    expect(screen.queryByLabelText(/^Kind for/)).toBeNull();
    expect(mocks.createMeeting).not.toHaveBeenCalled();
  });
});
