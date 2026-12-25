// @vitest-environment happy-dom
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const TRANSCRIPTION_EVIDENCE = {
  path: 'web_speech' as const,
  provider: 'browser-web-speech',
  providerVersion: null,
  language: 'en-NZ',
  confidence: 0.88,
  confidenceBand: 'high' as const,
  durationMs: 2100,
  capturedAt: '2026-12-10T00:00:00.000Z',
};

const mocks = vi.hoisted(() => ({
  runCaptureDock: vi.fn(),
  executeCpuDecision: vi.fn(),
  addTaskWithOverrides: vi.fn(),
  createMeeting: vi.fn(),
  addTask: vi.fn(),
  setTaskText: vi.fn(),
  onClose: vi.fn(),
  detectCaptureCollection: vi.fn(() => null),
  detectListIntent: vi.fn(() => null),
  applyListIntent: vi.fn(),
  processCaptureSpeech: vi.fn((input?: { text?: string }) => ({ outcome: 'CREATE_TASK' as string, proposals: [] as unknown[], rawText: input?.text ?? '', collection: null })),
  supabaseFrom: vi.fn(),
  supabaseQuery: { select: vi.fn(), eq: vi.fn(), order: vi.fn(), insert: vi.fn(), single: vi.fn(), upsert: vi.fn() },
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
vi.mock('@/lib/uxFlags', () => ({
  shouldShowEstimateHint: () => false,
  markEstimateHintSeen: vi.fn(),
}));
vi.mock('@/lib/engine', () => ({
  hydrateEngineStateRemote: vi.fn(async () => ({ activeRequest: null })),
  loadActiveRequestLocal: vi.fn(() => null),
  loadWorkingMemoryLocal: vi.fn(() => ({})),
  saveActiveRequestLocal: vi.fn(),
  pushEngineStateRemote: vi.fn(async () => ({ stateSaved: true, evidenceSaved: true })),
}));
vi.mock('@/lib/engine/captureDock', () => ({
  runCaptureDock: mocks.runCaptureDock,
  loadPriorForDock: vi.fn(() => null),
}));
vi.mock('@/lib/cpu', () => ({
  executeCpuDecision: mocks.executeCpuDecision,
}));
vi.mock('@/lib/speech', () => ({
  captureIsCollectionMutation: () => false,
  detectCaptureCollection: mocks.detectCaptureCollection,
  processCaptureSpeech: mocks.processCaptureSpeech,
}));
// interpretCapture imports the deterministic adapter directly so its internal
// interpreter remains mockable independently of the speech barrel.
vi.mock('@/lib/speech/captureAdapter', () => ({
  processCaptureSpeech: mocks.processCaptureSpeech,
}));
vi.mock('@/lib/speech/taskListBridge', () => ({
  applyListIntent: mocks.applyListIntent,
  detectListIntent: mocks.detectListIntent,
  loadActiveListState: () => ({ taskId: null, title: null, lastInteractionAt: null }),
  canUseActiveList: () => false,
}));
vi.mock('@/lib/unifiedInput/oneShot', () => ({
  oneShotGate: () => ({ ready: true }),
}));
vi.mock('@/components/LocationAutocomplete', () => ({ default: () => null }));
vi.mock('@/components/MicButton', () => ({
  default: (props: {
    onStart?: () => void;
    onTranscript?: (text: string) => void;
    onResult: (text: string, evidence?: typeof TRANSCRIPTION_EVIDENCE) => void;
    onStateChange?: (state: 'idle' | 'listening' | 'processing' | 'error' | 'denied' | 'unsupported') => void;
    onModeChange?: (mode: 'live' | 'after-stop') => void;
  }) => (
    <div>
      <button type="button" onClick={() => { props.onStart?.(); props.onModeChange?.('live'); props.onStateChange?.('listening'); }}>Start test dictation</button>
      <button type="button" onClick={() => { props.onStart?.(); props.onModeChange?.('after-stop'); props.onStateChange?.('listening'); }}>Start after-stop test dictation</button>
      <button type="button" onClick={() => props.onStateChange?.('processing')}>Transcribing after-stop test</button>
      <button type="button" onClick={() => props.onTranscript?.('Call Ben before lunch and then email Sarah Friday')}>Inject partial transcript</button>
      <button type="button" onClick={() => props.onTranscript?.('Meet Hobzun Street')}>Inject correction transcript</button>
      <button type="button" onClick={() => props.onStateChange?.('denied')}>Deny test mic</button>
      <button type="button" onClick={() => { props.onStateChange?.('processing'); props.onResult('Call Ben before lunch and then email Sarah Friday'); props.onStateChange?.('idle'); }}>Stop test dictation</button>
      <button type="button" onClick={() => { props.onStateChange?.('processing'); props.onResult('Call Ben before lunch', TRANSCRIPTION_EVIDENCE); props.onStateChange?.('idle'); }}>Stop evidenced dictation</button>
      <button type="button" onClick={() => { props.onStateChange?.('processing'); props.onResult('Meet Hobzun Street'); props.onStateChange?.('idle'); }}>Stop correction test dictation</button>
      <button type="button" onClick={() => { props.onStateChange?.('processing'); props.onResult('Add milk to the shopping list'); props.onStateChange?.('idle'); }}>Stop list test dictation</button>
    </div>
  ),
}));
vi.mock('@/components/icons', () => ({ MapPinIcon: () => null }));

import { CaptureSheet } from '@/components/CaptureSheet';

function renderCaptureSheet(initialOverrides: Partial<Parameters<typeof CaptureSheet>[0]> = {}) {
  const props: Parameters<typeof CaptureSheet>[0] = {
    taskText: "Call the client tomorrow",
    setTaskText: mocks.setTaskText,
    entityMemory: { aliases: [], activeEntityIds: new Set<string>() },
    taskTime: "",
    setTaskTime: vi.fn(),
    captureSuggestion: null,
    captureLocationSuggestion: null,
    captureLocationMemorySuggestion: null,
    captureJobSuggestion: null,
    captureContext: null,
    locationFieldVisible: false,
    captureLocation: "",
    setCaptureLocation: vi.fn(),
    captureLocationCoords: null,
    setCaptureLocationCoords: vi.fn(),
    manualLocationToggle: false,
    setManualLocationToggle: vi.fn(),
    showReminderField: false,
    setShowReminderField: vi.fn(),
    captureSurfaceDate: "",
    setCaptureSurfaceDate: vi.fn(),
    jobs: [],
    captureJobId: null,
    setCaptureJobId: vi.fn(),
    thought: null,
    intendedTime: "",
    locationResolution: null,
    declinedResolution: false,
    onConfirmResolution: vi.fn(),
    onDeclineResolution: vi.fn(),
    error: "",
    onClose: mocks.onClose,
    userId: "user-1",
    listOps: null,
    listTasks: [],
    addTaskWithOverrides: mocks.addTaskWithOverrides,
    createMeeting: mocks.createMeeting,
  };
  Object.assign(props, initialOverrides);
  const view = render(<CaptureSheet {...props} />);
  return Object.assign(view, {
    rerenderWithProps: (overrides: Partial<typeof props>) =>
      view.rerender(<CaptureSheet {...props} {...overrides} />),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  if (typeof window !== 'undefined') window.sessionStorage.clear();
  mocks.addTaskWithOverrides.mockReset();
  mocks.addTaskWithOverrides.mockResolvedValue('task-1');
  mocks.createMeeting.mockReset();
  mocks.createMeeting.mockResolvedValue('meeting-1');
  mocks.detectCaptureCollection.mockReturnValue(null);
  mocks.detectListIntent.mockReturnValue(null);
  mocks.processCaptureSpeech.mockImplementation(({ text }: { text: string }) => ({
    outcome: 'CREATE_TASK',
    uiMode: 'confirm_proposals',
    rawText: text,
    surfaceSummary: text,
    collection: null,
    proposals: [{
      actId: 'act-default',
      kind: 'action',
      summary: text,
      blocked: false,
      reason: 'positive_action',
    }],
  }));
  mocks.supabaseQuery.select.mockImplementation(() => mocks.supabaseQuery);
  mocks.supabaseQuery.eq.mockImplementation(() => mocks.supabaseQuery);
  mocks.supabaseQuery.order.mockResolvedValue({ data: [], error: null });
  mocks.supabaseQuery.insert.mockImplementation(() => mocks.supabaseQuery);
  mocks.supabaseQuery.single.mockResolvedValue({ data: { id: 'place-1', user_id: 'user-1', name: 'Church', keywords: ['Sunday'], note: null, created_at: '2026-10-25T00:00:00Z', updated_at: '2026-10-25T00:00:00Z' }, error: null });
  mocks.supabaseQuery.upsert.mockResolvedValue({ error: null });
  mocks.supabaseFrom.mockReturnValue(mocks.supabaseQuery);
  mocks.runCaptureDock.mockReturnValue({ kind: 'answer', message: 'No task proposal.', request: {} });




});

describe('Capture Dock UI authorization boundary', () => {
  it('makes the MediaRecorder fallback honest about final-only transcription', async () => {
    const view = renderCaptureSheet();
    view.rerenderWithProps({ taskText: '' });
    expect(screen.getByTestId('capture-speech-state').textContent).toContain('Ready');
    fireEvent.click(screen.getByRole('button', { name: 'Start after-stop test dictation' }));
    expect(screen.getByTestId('capture-speech-state').textContent).toContain('full text appears when you stop');
    fireEvent.click(screen.getByRole('button', { name: 'Transcribing after-stop test' }));
    expect(screen.getByTestId('capture-speech-state').textContent).toContain('full text will appear here when ready');
    fireEvent.click(screen.getByRole('button', { name: 'Stop test dictation' }));
    expect(screen.getByTestId('capture-speech-state').textContent).toContain('Ready');
    expect(mocks.setTaskText).toHaveBeenLastCalledWith('Call Ben before lunch and then email Sarah Friday.');
    await waitFor(() => expect(screen.getByRole('group', { name: 'Review actions to create or update' })).toBeTruthy());
  });

  it('never applies a list-only mutation during automatic speech review', async () => {
    mocks.processCaptureSpeech.mockReturnValueOnce({
      outcome: 'NONE',
      rawText: 'Add milk to the shopping list',
      collection: null,
      proposals: [],
    } as never);
    mocks.detectCaptureCollection.mockReturnValue({
      intent: { type: 'create_collection', title: 'Groceries' },
      previewItems: ['milk'],
    } as never);
    const view = renderCaptureSheet();
    view.rerenderWithProps({ taskText: '' });
    fireEvent.click(screen.getByRole('button', { name: 'Start test dictation' }));
    fireEvent.click(screen.getByRole('button', { name: 'Stop list test dictation' }));
    await waitFor(() => expect(screen.getByText(/has not been applied/i)).toBeTruthy());
    expect(mocks.applyListIntent).not.toHaveBeenCalled();
    expect(mocks.addTaskWithOverrides).not.toHaveBeenCalled();
  });

  it('streams speech into the editable dump and reviews the settled text through the shared compiler', async () => {
    mocks.processCaptureSpeech.mockImplementationOnce((input?: { text?: string }) => ({
      outcome: 'CREATE_MULTIPLE_TASKS',
      rawText: input?.text ?? '',
      collection: null,
      proposals: [
        { actId: 'voice-ben', kind: 'action', summary: 'Call Ben before lunch', blocked: false, reason: 'positive_action', actionConfidence: 'high' },
        { actId: 'voice-sarah', kind: 'action', summary: 'Email Sarah Friday', blocked: false, reason: 'positive_action', actionConfidence: 'high' },
      ],
    }));
    const view = renderCaptureSheet();
    view.rerenderWithProps({ taskText: '' });
    fireEvent.click(screen.getByRole('button', { name: 'Start test dictation' }));
    expect(screen.getByTestId('capture-speech-state').textContent).toContain('Listening');
    fireEvent.click(screen.getByRole('button', { name: 'Inject partial transcript' }));
    expect(mocks.setTaskText).toHaveBeenCalledWith('Call Ben before lunch and then email Sarah Friday');
    fireEvent.click(screen.getByRole('button', { name: 'Stop test dictation' }));
    expect(mocks.setTaskText).toHaveBeenLastCalledWith('Call Ben before lunch and then email Sarah Friday.');
    await waitFor(() => expect(screen.getByRole('group', { name: 'Review actions to create or update' })).toBeTruthy());
    await waitFor(() => {
      expect(mocks.processCaptureSpeech).toHaveBeenCalledWith(expect.objectContaining({
        text: 'Call Ben before lunch and then email Sarah Friday.',
      }));
    });
    expect(await screen.findByRole('group', { name: 'Review actions to create or update' })).toBeTruthy();
    expect(screen.getByRole('textbox', { name: 'Edit action: Call Ben before lunch' })).toBeTruthy();
    // The canonical review model keeps the date in its Day facet, not in the title.
    expect(screen.getByRole('textbox', { name: 'Edit action: Email Sarah' })).toBeTruthy();
    expect(screen.getByLabelText('Day for Email Sarah')).toBeTruthy();
    expect(mocks.addTaskWithOverrides).not.toHaveBeenCalled();
  });

  it('reinterprets the edited speech transcript without restarting Capture', async () => {
    const view = renderCaptureSheet();
    view.rerenderWithProps({ taskText: '' });
    fireEvent.click(screen.getByRole('button', { name: 'Start test dictation' }));
    fireEvent.click(screen.getByRole('button', { name: 'Inject partial transcript' }));
    fireEvent.click(screen.getByRole('button', { name: 'Stop test dictation' }));
    // Wait for speech's automatic review to settle before editing. Otherwise
    // the test races the post-stop compiler and can observe a transient batch.
    expect(await screen.findByRole('group', { name: 'Review actions to create or update' })).toBeTruthy();
    const input = screen.getByPlaceholderText('Dump the whole day — calls, jobs, places, timings, loose ends…');
    fireEvent.change(input, { target: { value: 'Email Sarah Friday' } });
    expect(screen.getByRole('group', { name: 'Review actions to create or update' }).getAttribute('data-stale')).toBe('true');
    await waitFor(() => expect((screen.getByRole('button', { name: 'Re-interpret day' }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: 'Re-interpret day' }));
    await waitFor(() => {
      expect(mocks.processCaptureSpeech).toHaveBeenCalledWith(expect.objectContaining({
        text: 'Email Sarah Friday',
      }));
    });
    await waitFor(() => expect(screen.getByRole('group', { name: 'Review actions to create or update' }).getAttribute('data-stale')).toBe(null));
    expect(mocks.addTaskWithOverrides).not.toHaveBeenCalled();
  });

  it('keeps transcript evidence in the reviewed batch and the dock interpretation', async () => {
    renderCaptureSheet({ taskText: '' });
    fireEvent.click(screen.getByRole('button', { name: 'Start test dictation' }));
    fireEvent.click(screen.getByRole('button', { name: 'Stop evidenced dictation' }));

    expect(await screen.findByRole('group', { name: 'Review actions to create or update' })).toBeTruthy();

    // The dock interpretation receives the provider and score, not a default.
    await waitFor(() => {
      const withEvidence = mocks.processCaptureSpeech.mock.calls.filter(
        ([input]) => (input as { transcription?: unknown } | undefined)?.transcription,
      );
      expect(withEvidence.length).toBeGreaterThan(0);
      expect((withEvidence[withEvidence.length - 1][0] as { transcription?: unknown }).transcription)
        .toMatchObject({
          provider: 'browser-web-speech',
          confidence: 0.88,
          confidenceBand: 'high',
        });
    });

    // The reviewed batch persists the same evidence for a reloaded review.
    const batches = Object.keys(window.sessionStorage)
      .map((key) => window.sessionStorage.getItem(key))
      .filter((value): value is string => typeof value === 'string' && value.length > 0)
      .flatMap((value) => {
        try {
          return [JSON.parse(value) as { rawText?: string; transcription?: unknown }];
        } catch {
          return [];
        }
      });
    const batch = batches.find((value) => value.rawText?.includes('Call Ben before lunch'));
    expect(batch?.transcription).toMatchObject({
      provider: 'browser-web-speech',
      confidence: 0.88,
    });

    fireEvent.click(screen.getByRole('button', { name: 'Add selected to Today (1)' }));
    await waitFor(() => expect(mocks.addTaskWithOverrides).toHaveBeenCalledTimes(1));
  });

  it('promotes a corrected workspace name only after the matching proposal is accepted', async () => {
    renderCaptureSheet({ taskText: '', jobs: [{ id: 'job-hobson', name: 'Hobson Street' } as never] });
    fireEvent.click(screen.getByRole('button', { name: 'Start test dictation' }));
    fireEvent.click(screen.getByRole('button', { name: 'Inject correction transcript' }));
    fireEvent.click(screen.getByRole('button', { name: 'Stop correction test dictation' }));
    // The final transcript is cleaned before review; wait for that review
    // before simulating the user's manual spelling correction.
    expect(await screen.findByRole('group', { name: 'Review actions to create or update' })).toBeTruthy();
    const input = screen.getByPlaceholderText('Dump the whole day — calls, jobs, places, timings, loose ends…');
    fireEvent.change(input, { target: { value: 'Meet Hobson Street' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Re-interpret day' }));
    expect(mocks.supabaseQuery.upsert).not.toHaveBeenCalled();
    // Re-interpretation is asynchronous. Wait for the edited proposal batch,
    // not the stale review button from the preceding speech transcript.
    await waitFor(() => {
      expect(screen.getByRole('group', { name: 'Review actions to create or update' }).getAttribute('data-stale')).toBe(null);
      expect((screen.getByRole('button', { name: 'Add selected to Today (1)' }) as HTMLButtonElement).disabled).toBe(false);
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add selected to Today (1)' }));
    await waitFor(() => expect(mocks.supabaseQuery.upsert).toHaveBeenCalledWith(
      [expect.objectContaining({ user_id: 'user-1', source_token: 'hobzun', target_token: 'Hobson' })],
      expect.objectContaining({ onConflict: 'user_id,source_token,target_token', ignoreDuplicates: true }),
    ));
  });

  it('keeps microphone permission failures recoverable without removing the text editor', () => {
    const view = renderCaptureSheet();
    view.rerenderWithProps({ taskText: '' });
    // The component-level status is driven by the same callback exposed to the
    // real mic control; a denied device never disables the textarea.
    fireEvent.click(screen.getByRole('button', { name: 'Deny test mic' }));
    expect(screen.getByTestId('capture-speech-state').textContent).toContain('denied');
    expect(screen.getByPlaceholderText('Dump the whole day — calls, jobs, places, timings, loose ends…')).toBeTruthy();
  });

  it('does not execute or persist anything just because the capture sheet rendered', () => {
    renderCaptureSheet();

    expect(mocks.runCaptureDock).not.toHaveBeenCalled();
    expect(mocks.executeCpuDecision).not.toHaveBeenCalled();
    expect(mocks.addTaskWithOverrides).not.toHaveBeenCalled();
    expect(mocks.addTask).not.toHaveBeenCalled();
  });

  it('keeps typing local and publishes the draft at a commit boundary', () => {
    vi.useFakeTimers();
    try {
      renderCaptureSheet();
      const input = screen.getByPlaceholderText('Dump the whole day — calls, jobs, places, timings, loose ends…') as HTMLInputElement;

      fireEvent.change(input, { target: { value: 'Call the client at 2pm' } });

      expect(input.value).toBe('Call the client at 2pm');
      expect(mocks.setTaskText).not.toHaveBeenCalled();

      vi.advanceTimersByTime(1000);
      expect(mocks.setTaskText).not.toHaveBeenCalled();

      fireEvent.blur(input);
      expect(mocks.setTaskText).toHaveBeenCalledWith('Call the client at 2pm');
    } finally {
      vi.useRealTimers();
    }
  });

  it('uses the latest local draft without flushing parent state before Dock executes', async () => {
    // Hold execution open so this assertion observes the pre-commit boundary;
    // successful creates now close the sheet and clear the parent draft.
    mocks.executeCpuDecision.mockImplementationOnce(() => new Promise(() => {}));
    renderCaptureSheet();
    const input = screen.getByPlaceholderText('Dump the whole day — calls, jobs, places, timings, loose ends…');

    await waitFor(() => {
      expect((screen.getByRole('button', { name: 'Review day dump' }) as HTMLButtonElement).disabled).toBe(false);
    });

    fireEvent.change(input, { target: { value: 'Invoice the client for the extra materials' } });
    expect(mocks.setTaskText).not.toHaveBeenCalled();

    await waitFor(() => {
      expect((screen.getByRole('button', { name: 'Review day dump' }) as HTMLButtonElement).disabled).toBe(false);
    });
    fireEvent.click(screen.getByRole('button', { name: 'Review day dump' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Add selected to Today (1)' }));

    await waitFor(() => {
      expect(mocks.addTaskWithOverrides).toHaveBeenCalledWith(
        expect.objectContaining({ originalInput: 'Invoice the client for the extra materials' }),
      );
    });
    // The parent receives the clear only after the shared executor confirms success.
    expect(mocks.setTaskText).toHaveBeenCalledWith('');
  });

  it('does not rerun live list classification for unrelated sheet state changes', async () => {
    const view = renderCaptureSheet();
    await waitFor(() => {
      expect((screen.getByRole('button', { name: 'Review day dump' }) as HTMLButtonElement).disabled).toBe(false);
    });
    const primaryCalls = mocks.detectCaptureCollection.mock.calls.length;
    const fallbackCalls = mocks.detectListIntent.mock.calls.length;

    view.rerenderWithProps({ error: 'Unrelated validation message' });

    expect(mocks.detectCaptureCollection).toHaveBeenCalledTimes(primaryCalls);
    expect(mocks.detectListIntent).toHaveBeenCalledTimes(fallbackCalls);
  });

  it('skips fallback list detection when the primary classifier already found an intent', async () => {
    renderCaptureSheet();
    const input = screen.getByPlaceholderText('Dump the whole day — calls, jobs, places, timings, loose ends…');
    await waitFor(() => {
      expect((screen.getByRole('button', { name: 'Review day dump' }) as HTMLButtonElement).disabled).toBe(false);
    });
    fireEvent.change(input, { target: { value: 'Create a grocery list' } });
    mocks.detectCaptureCollection.mockReturnValue({
      intent: { type: 'create_collection', title: 'Groceries' },
    } as never);
    const fallbackCallsBeforeDock = mocks.detectListIntent.mock.calls.length;
    fireEvent.click(screen.getByRole('button', { name: 'Review day dump' }));

    await waitFor(() => expect(screen.getByText('Sign in to use lists.')).toBeTruthy());
    expect(mocks.detectCaptureCollection.mock.calls.some(([value]) => value === 'Create a grocery list')).toBe(true);
    // Once the primary classifier returns an intent, neither the live preview
    // nor Dock should evaluate the fallback detector.
    expect(mocks.detectListIntent.mock.calls.length).toBe(fallbackCallsBeforeDock);
    expect(mocks.runCaptureDock).not.toHaveBeenCalled();
    expect(mocks.addTaskWithOverrides).not.toHaveBeenCalled();
  });

  it('shows Docking before deterministic interpretation begins', async () => {
    mocks.processCaptureSpeech.mockImplementationOnce(({ text }: { text: string }) => {
      expect(screen.getByRole('button', { name: 'Interpreting…' })).toBeTruthy();
      return {
        outcome: 'CREATE_TASK',
        rawText: text,
        proposals: [{
          actId: 'act-dock',
          kind: 'action',
          summary: text,
          blocked: false,
          reason: 'positive_action',
        }],
      };
    });

    renderCaptureSheet();
    await waitFor(() => {
      expect((screen.getByRole('button', { name: 'Review day dump' }) as HTMLButtonElement).disabled).toBe(false);
    });
    fireEvent.click(screen.getByRole('button', { name: 'Review day dump' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Add selected to Today (1)' }));
    await waitFor(() => expect(mocks.addTaskWithOverrides).toHaveBeenCalledTimes(1));
  });


  it('maps the canonical proposal to a structured writer payload', async () => {
    // Keep the persistence promise pending so this test checks the payload
    // before the successful-save dismissal clears the draft.
    mocks.addTaskWithOverrides.mockImplementationOnce(() => new Promise(() => {}));

    renderCaptureSheet();
    const input = screen.getByPlaceholderText('Dump the whole day — calls, jobs, places, timings, loose ends…');
    await waitFor(() => {
      expect((screen.getByRole('button', { name: 'Review day dump' }) as HTMLButtonElement).disabled).toBe(false);
    });
    fireEvent.change(input, { target: { value: 'Schedule the client for tomorrow' } });
    fireEvent.click(screen.getByRole('button', { name: 'Review day dump' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Add selected to Today (1)' }));

    await waitFor(() => expect(mocks.addTaskWithOverrides).toHaveBeenCalledTimes(1));
    expect(mocks.addTaskWithOverrides).toHaveBeenCalledWith(
      expect.objectContaining({
        originalInput: 'Schedule the client for tomorrow',
        intendedTime: null,
      }),
    );
    expect(mocks.setTaskText).not.toHaveBeenCalled();
  });

  it('commits the reviewed canonical proposal only after explicit Dock', async () => {
    renderCaptureSheet();

    await waitFor(() => {
      expect((screen.getByRole('button', { name: 'Review day dump' }) as HTMLButtonElement).disabled).toBe(false);
    });
    fireEvent.click(screen.getByRole('button', { name: 'Review day dump' }));
    expect(mocks.addTaskWithOverrides).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole('button', { name: 'Add selected to Today (1)' }));

    await waitFor(() => expect(mocks.addTaskWithOverrides).toHaveBeenCalledTimes(1));
    expect(mocks.runCaptureDock).not.toHaveBeenCalled();
    expect(mocks.executeCpuDecision).not.toHaveBeenCalled();
    expect(mocks.addTask).not.toHaveBeenCalled();
    expect(mocks.addTaskWithOverrides).toHaveBeenCalledWith(
      expect.objectContaining({
        text: 'Call the client',
        originalInput: 'Call the client tomorrow',
        dueDate: expect.any(String),
        surfaceDate: null,
        preserveCaptureState: true,
        idempotencyTaskId: expect.any(String),
      }),
    );
    expect(await screen.findByText(/1 item added/i)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Back to Today' }));
    expect(mocks.onClose).toHaveBeenCalled();
  });


  it('leaves the Time field blank when capture found only a day word', async () => {
    mocks.processCaptureSpeech.mockReturnValueOnce({
      outcome: 'CREATE_TASK',
      uiMode: 'confirm_proposals',
      rawText: 'Call the client tomorrow',
      surfaceSummary: 'Call the client tomorrow',
      collection: null,
      proposals: [{
        actId: 'act-day-only',
        kind: 'action',
        summary: 'Call the client tomorrow',
        temporalRaw: 'tomorrow',
        temporalResolvedDate: '2026-10-28',
        temporalRelation: 'on',
        blocked: false,
        reason: 'positive_action',
      }],
    } as never);

    renderCaptureSheet();
    await waitFor(() => expect((screen.getByRole('button', { name: 'Review day dump' }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: 'Review day dump' }));
    const time = await screen.findByLabelText(/^Time for /) as HTMLInputElement;
    expect(time.value).toBe('');
  });

  it('locks rapid repeated batch commits to one in-flight proposal write', async () => {
    let finishCreate!: (value: string) => void;
    mocks.addTaskWithOverrides.mockImplementationOnce(() => new Promise((resolve) => {
      finishCreate = resolve as (value: string) => void;
    }));

    renderCaptureSheet();
    await waitFor(() => expect((screen.getByRole('button', { name: 'Review day dump' }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: 'Review day dump' }));
    const add = await screen.findByRole('button', { name: 'Add selected to Today (1)' });
    fireEvent.click(add);
    fireEvent.click(add);
    fireEvent.click(add);

    expect((screen.getByRole('button', { name: 'Saving…' }) as HTMLButtonElement).disabled).toBe(true);
    await waitFor(() => expect(mocks.addTaskWithOverrides).toHaveBeenCalledTimes(1));
    finishCreate('task-1');
    await waitFor(() => expect(screen.getByText(/1 item added/i)).toBeTruthy());
    expect(mocks.addTaskWithOverrides).toHaveBeenCalledTimes(1);
  });


  it('confirms successful batch creation before returning to Today', async () => {
    renderCaptureSheet();
    const input = screen.getByPlaceholderText('Dump the whole day — calls, jobs, places, timings, loose ends…');
    const review = () => screen.getByRole('button', { name: 'Review day dump' });

    await waitFor(() => expect((review() as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(review());
    expect(input).toBeTruthy();
    fireEvent.click(await screen.findByRole('button', { name: 'Add selected to Today (1)' }));
    await waitFor(() => expect(mocks.addTaskWithOverrides).toHaveBeenCalledTimes(1));
    expect(await screen.findByText(/1 item added/i)).toBeTruthy();
    expect(mocks.onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Back to Today' }));
    expect(mocks.onClose).toHaveBeenCalled();
  });

  it('keeps the draft retryable when persistence cannot confirm a task ID', async () => {
    mocks.addTaskWithOverrides
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce('task-2');

    renderCaptureSheet();
    const input = screen.getByPlaceholderText('Dump the whole day — calls, jobs, places, timings, loose ends…') as HTMLInputElement;
    const dock = () => screen.getByRole('button', { name: 'Review day dump' });
    const retry = () => screen.getByRole('button', { name: 'Add selected to Today (1)' });

    await waitFor(() => expect((dock() as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(dock());
    await waitFor(() => expect((retry() as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(retry());

    await waitFor(() => expect(screen.getByText(/need retry/i)).toBeTruthy());
    expect(input.value).toBe('Call the client tomorrow');
    expect((retry() as HTMLButtonElement).disabled).toBe(false);

    fireEvent.click(retry());
    await waitFor(() => expect(mocks.addTaskWithOverrides).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.getByText(/1 item added/i)).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'Back to Today' }));
    expect(mocks.onClose).toHaveBeenCalled();
    expect(mocks.addTaskWithOverrides).toHaveBeenCalledTimes(2);
  });

  it('clears the busy lock after a failed proposal commit so the user can retry', async () => {
    mocks.addTaskWithOverrides
      .mockRejectedValueOnce(new Error('temporary failure'))
      .mockResolvedValueOnce('task-2');

    renderCaptureSheet();
    await waitFor(() => {
      expect((screen.getByRole('button', { name: 'Review day dump' }) as HTMLButtonElement).disabled).toBe(false);
    });
    fireEvent.click(screen.getByRole('button', { name: 'Review day dump' }));
    await waitFor(() => expect((screen.getByRole('button', { name: 'Add selected to Today (1)' }) as HTMLButtonElement).disabled).toBe(false));

    fireEvent.click(screen.getByRole('button', { name: 'Add selected to Today (1)' }));
    await waitFor(() => expect(screen.getByText(/temporary failure/i)).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'Add selected to Today (1)' }));
    await waitFor(() => expect(mocks.addTaskWithOverrides).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.getByText(/1 item added/i)).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'Back to Today' }));
    expect(mocks.onClose).toHaveBeenCalled();
  });



  it('reviews multiple typed actions before creating any task and keeps each resolved date', async () => {
    mocks.processCaptureSpeech.mockReturnValueOnce({
      outcome: 'CREATE_MULTIPLE_TASKS',
      rawText: 'Call John tomorrow and email Sarah Friday',
      collection: null,
      proposals: [
        {
          actId: 'act-john',
          kind: 'action',
          summary: 'Call John tomorrow',
          objectText: 'John',
          temporalRaw: 'tomorrow',
          temporalResolvedDate: '2026-10-28',
          temporalRelation: 'on',
          entityLinks: [],
          polarity: 'positive',
          actionConfidence: 'medium',
          blocked: false,
          reason: 'positive_action',
        },
        {
          actId: 'act-sarah',
          kind: 'action',
          summary: 'Email Sarah Friday',
          objectText: 'Sarah',
          temporalRaw: 'Friday',
          temporalResolvedDate: '2026-10-30',
          temporalRelation: 'on',
          entityLinks: [],
          polarity: 'positive',
          actionConfidence: 'medium',
          blocked: false,
          reason: 'positive_action',
        },
      ],
    } as never);

    const view = renderCaptureSheet();
    view.rerenderWithProps({ captureSurfaceDate: '2026-10-27' });
    await waitFor(() => expect((screen.getByRole('button', { name: 'Review day dump' }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: 'Review day dump' }));

    expect(await screen.findByRole('group', { name: 'Review actions to create or update' })).toBeTruthy();
    expect(screen.getAllByText(/Role: Action/).length).toBeGreaterThan(0);
    expect(mocks.addTaskWithOverrides).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Add selected to Today (2)' }));
    await waitFor(() => expect(mocks.createMeeting).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(mocks.addTaskWithOverrides).toHaveBeenCalledTimes(1));
    expect(mocks.runCaptureDock).not.toHaveBeenCalled();
    expect(mocks.executeCpuDecision).not.toHaveBeenCalled();
    expect(mocks.addTask).not.toHaveBeenCalled();
    expect(mocks.createMeeting).toHaveBeenCalledWith(expect.objectContaining({
      text: 'Call John',
      kind: 'call',
      person: 'John',
      date: '2026-10-28',
      time: null,
      originalInput: 'Call the client tomorrow',
    }));
    expect(mocks.addTaskWithOverrides).toHaveBeenCalledWith(expect.objectContaining({
      text: 'Email Sarah',
      dueDate: '2026-10-30',
      surfaceDate: '2026-10-30',
      originalInput: 'Call the client tomorrow',
    }));
  });


  it('uses the edited proposal text when committing a reviewed batch', async () => {
    mocks.processCaptureSpeech.mockReturnValueOnce({
      outcome: 'CREATE_MULTIPLE_TASKS',
      rawText: 'Call John and email Sarah',
      collection: null,
      proposals: [
        {
          actId: 'act-john',
          kind: 'action',
          summary: 'Call John',
          objectText: 'John',
          temporalRaw: undefined,
          temporalResolvedDate: null,
          temporalRelation: undefined,
          entityLinks: [],
          polarity: 'positive',
          actionConfidence: 'medium',
          blocked: false,
          reason: 'positive_action',
        },
        {
          actId: 'act-sarah',
          kind: 'action',
          summary: 'Email Sarah',
          objectText: 'Sarah',
          temporalRaw: undefined,
          temporalResolvedDate: null,
          temporalRelation: undefined,
          entityLinks: [],
          polarity: 'positive',
          actionConfidence: 'medium',
          blocked: false,
          reason: 'positive_action',
        },
      ],
    } as never);

    renderCaptureSheet();
    await waitFor(() => expect((screen.getByRole('button', { name: 'Review day dump' }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: 'Review day dump' }));

    const editAction = await screen.findByRole('textbox', { name: 'Edit action: Call John' });
    fireEvent.change(editAction, { target: { value: 'Call John about the revised quote' } });

    fireEvent.click(screen.getByRole('button', { name: 'Add selected to Today (2)' }));
    await waitFor(() => expect(mocks.createMeeting).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(mocks.addTaskWithOverrides).toHaveBeenCalledTimes(1));
    expect(mocks.createMeeting).toHaveBeenCalledWith(expect.objectContaining({
      text: 'Call John about the revised quote',
    }));
    expect(mocks.addTaskWithOverrides).toHaveBeenCalledWith(expect.objectContaining({
      text: 'Email Sarah',
    }));
  });


  it('retries only failed batch items and never resubmits a created item in the same review', async () => {
    mocks.processCaptureSpeech.mockReturnValueOnce({
      outcome: 'CREATE_MULTIPLE_TASKS',
      rawText: 'Call John and email Sarah',
      collection: null,
      proposals: [
        {
          actId: 'act-john',
          kind: 'action',
          summary: 'Call John',
          objectText: 'John',
          temporalRaw: undefined,
          temporalResolvedDate: null,
          temporalRelation: undefined,
          entityLinks: [],
          polarity: 'positive',
          actionConfidence: 'medium',
          blocked: false,
          reason: 'positive_action',
        },
        {
          actId: 'act-sarah',
          kind: 'action',
          summary: 'Email Sarah',
          objectText: 'Sarah',
          temporalRaw: undefined,
          temporalResolvedDate: null,
          temporalRelation: undefined,
          entityLinks: [],
          polarity: 'positive',
          actionConfidence: 'medium',
          blocked: false,
          reason: 'positive_action',
        },
      ],
    } as never);
    mocks.createMeeting.mockResolvedValueOnce(null);

    renderCaptureSheet();
    await waitFor(() => expect((screen.getByRole('button', { name: 'Review day dump' }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: 'Review day dump' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Add selected to Today (2)' }));

    await waitFor(() => expect(mocks.addTaskWithOverrides).toHaveBeenCalledTimes(1));
    expect(await screen.findByText(/Created 1; 1 need retry/i)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Add selected to Today (1)' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Add selected to Today (1)' }));
    await waitFor(() => expect(mocks.createMeeting).toHaveBeenCalledTimes(2));
    expect(mocks.addTaskWithOverrides).toHaveBeenCalledTimes(1);
    expect(mocks.createMeeting).toHaveBeenLastCalledWith(expect.objectContaining({ text: 'Call John' }));
    expect(mocks.addTaskWithOverrides).toHaveBeenCalledWith(expect.objectContaining({ text: 'Email Sarah' }));
  });


  it('saves a Friday reminder with a clean title and the next Friday due date', async () => {
    // Wednesday 23 Dec 2026, midday: "Friday" is deterministically 25 Dec 2026
    // and the test does not change behavior when the suite runs on a Friday.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 23, 12, 0, 0));
    try {
      const today = new Date();
      const daysUntilFriday = (5 - today.getDay() + 7) % 7 || 7;
      const nextFriday = new Date(today.getFullYear(), today.getMonth(), today.getDate() + daysUntilFriday);
      const expectedFridayDate = [
        nextFriday.getFullYear(),
        String(nextFriday.getMonth() + 1).padStart(2, '0'),
        String(nextFriday.getDate()).padStart(2, '0'),
      ].join('-');

      renderCaptureSheet();
      const input = screen.getByPlaceholderText('Dump the whole day — calls, jobs, places, timings, loose ends…') as HTMLInputElement;
      fireEvent.change(input, { target: { value: 'Remind me to call Ben on Friday' } });

      await waitFor(() => expect((screen.getByRole('button', { name: 'Review day dump' }) as HTMLButtonElement).disabled).toBe(false));
      fireEvent.click(screen.getByRole('button', { name: 'Review day dump' }));
      fireEvent.click(await screen.findByRole('button', { name: 'Add selected to Today (1)' }));
      await waitFor(() => expect(mocks.createMeeting).toHaveBeenCalledTimes(1));
      expect(mocks.addTaskWithOverrides).not.toHaveBeenCalled();
      expect(mocks.createMeeting).toHaveBeenCalledWith(expect.objectContaining({
        text: 'Call Ben',
        kind: 'call',
        person: 'Ben',
        date: expectedFridayDate,
        time: null,
        originalInput: 'Remind me to call Ben on Friday',
      }));
      expect(screen.getByText(/1 item added/i)).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });


  it('keeps an explicitly selected capture day on the saved task', async () => {
    const view = renderCaptureSheet();
    const input = screen.getByPlaceholderText('Dump the whole day — calls, jobs, places, timings, loose ends…') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'Call Ben' } });
    // Use Capture's existing Details → Day control; the removed mobile-only
    // Schedule day field duplicated this scheduling path.
    fireEvent.click(screen.getByRole('button', { name: 'Time, place, job…' }));
    fireEvent.click(screen.getByRole('button', { name: '+ Day' }));
    // The field visibility and selected date are controlled by parent props
    // in this test, so rerender to model the parent state updates explicitly.
    view.rerenderWithProps({ showReminderField: true });
    fireEvent.change(screen.getByLabelText('Surface date'), { target: { value: '2026-10-30' } });
    view.rerenderWithProps({ captureSurfaceDate: '2026-10-30', showReminderField: true });

    await waitFor(() => expect((screen.getByRole('button', { name: 'Review day dump' }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: 'Review day dump' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Add selected to Today (1)' }));
    await waitFor(() => expect(mocks.createMeeting).toHaveBeenCalledTimes(1));
    expect(mocks.addTaskWithOverrides).not.toHaveBeenCalled();
    expect(mocks.createMeeting).toHaveBeenCalledWith(expect.objectContaining({
      text: 'Call Ben',
      date: '2026-10-30',
      time: null,
      originalInput: 'Call Ben',
    }));
  });

});

describe('Capture durable speech dictionary loading', () => {
  it('queries the account dictionary on each Capture mount', async () => {
    const first = renderCaptureSheet();
    await waitFor(() => expect(mocks.supabaseFrom).toHaveBeenCalledWith('capture_speech_dictionary'));
    expect(mocks.supabaseQuery.select).toHaveBeenCalledWith('source_token,target_token');
    first.unmount();

    vi.clearAllMocks();
    const second = renderCaptureSheet();
    await waitFor(() => expect(mocks.supabaseFrom).toHaveBeenCalledWith('capture_speech_dictionary'));
    expect(mocks.supabaseQuery.select).toHaveBeenCalledWith('source_token,target_token');
    second.unmount();
  });
});

describe('Capture saved places confirmation', () => {
  it('does not write a place when the prompt is dismissed', async () => {
    const view = renderCaptureSheet();
    view.rerenderWithProps({ manualLocationToggle: true, locationFieldVisible: true, captureLocation: 'Church' });
    fireEvent.click(screen.getByRole('button', { name: 'Save as a place?' }));
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
    expect(mocks.supabaseQuery.insert).not.toHaveBeenCalled();
  });

  it('writes the place only after explicit Save place confirmation', async () => {
    const view = renderCaptureSheet();
    view.rerenderWithProps({ manualLocationToggle: true, locationFieldVisible: true, captureLocation: 'Church' });
    fireEvent.click(screen.getByRole('button', { name: 'Save as a place?' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save place' }));
    await waitFor(() => expect(mocks.supabaseFrom).toHaveBeenCalledWith('saved_places'));
    expect(mocks.supabaseQuery.insert).toHaveBeenCalledWith(expect.objectContaining({ user_id: 'user-1', name: 'Church' }));
  });
});
