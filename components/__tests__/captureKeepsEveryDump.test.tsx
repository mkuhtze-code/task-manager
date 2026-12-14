// @vitest-environment happy-dom
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  supabaseFrom: vi.fn(),
  supabaseQuery: { select: vi.fn(), eq: vi.fn(), order: vi.fn(), insert: vi.fn(), single: vi.fn(), upsert: vi.fn(), maybeSingle: vi.fn() },
  addTaskWithOverrides: vi.fn(),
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

const DUMP = "Right so the day is a mess. I need to call Ben about the warranty on the Riverside job, then email Sarah the revised quote for Henderson 2451. Also I have to pick up the flashing from Bunnings before smoko. The Mellons Bay client wants the invoice by Friday. And I still need to book the scaffold inspection. Oh and remind me to order the cable ties and markers for the Hobson Street job.";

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
      captureSurfaceDate="2026-12-14"
      setCaptureSurfaceDate={vi.fn()}
      jobs={[
        { id: 'job-henderson', name: 'Henderson 2451', client: 'Morgan', location_text: 'Henderson', lat: null, lng: null, created_at: '' },
        { id: 'job-riverside', name: 'Riverside Apartments', client: 'Priya', location_text: 'Riverside', lat: null, lng: null, created_at: '' },
      ]}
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
    />,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  window.sessionStorage.clear();
  mocks.addTaskWithOverrides.mockResolvedValue('task-1');
  mocks.supabaseQuery.select.mockImplementation(() => mocks.supabaseQuery);
  mocks.supabaseQuery.eq.mockImplementation(() => mocks.supabaseQuery);
  mocks.supabaseQuery.order.mockResolvedValue({ data: [], error: null });
  mocks.supabaseQuery.maybeSingle.mockResolvedValue({ data: null, error: null });
  mocks.supabaseQuery.upsert.mockResolvedValue({ error: null });
  mocks.supabaseFrom.mockReturnValue(mocks.supabaseQuery);
});

describe('real Capture sheet keeps a rambling dump', () => {
  it('opens review with the separate items he said', async () => {
    const view = renderSheet(DUMP);
    const dock = view.container.querySelector('.capture-dock-btn') as HTMLElement;
    expect(dock).toBeTruthy();
    fireEvent.click(dock);

    await waitFor(
      () => expect(screen.getByRole('group', { name: 'Review actions to create or update' })).toBeTruthy(),
      { timeout: 5000 },
    );
    const titles = Array.from(view.container.querySelectorAll('.capture-batch-review-edit'))
      .map((node) => (node as HTMLTextAreaElement).value);
    expect(titles.length).toBeGreaterThanOrEqual(5);
    expect(titles.join(' | ')).toMatch(/Ben/i);
    expect(titles.join(' | ')).toMatch(/Sarah/i);
  });

  it('keeps a dump with no ready action as one draft card', async () => {
    const view = renderSheet('hmm');
    const dock = view.container.querySelector('.capture-dock-btn') as HTMLElement;
    fireEvent.click(dock);

    await waitFor(
      () => expect(screen.getByRole('group', { name: 'Review actions to create or update' })).toBeTruthy(),
      { timeout: 5000 },
    );
    const titles = Array.from(view.container.querySelectorAll('.capture-batch-review-edit'))
      .map((node) => (node as HTMLTextAreaElement).value);
    expect(titles).toEqual(['hmm']);
  });
});
