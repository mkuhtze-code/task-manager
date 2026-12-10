import { beforeEach, describe, expect, it, vi } from 'vitest';
import { commitCaptureProposals, type CaptureCommitOverrides } from '../commit';
import type { CaptureProposalItem } from '../proposal';

function proposal(overrides: Partial<CaptureProposalItem> = {}): CaptureProposalItem {
  return {
    proposalId: 'proposal-1',
    operation: 'create',
    summary: 'Call Ben tomorrow',
    selected: true,
    status: 'pending',
    ...overrides,
  };
}

describe('commitCaptureProposals — one proposal write path', () => {
  let write: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    write = vi.fn(async (_overrides: CaptureCommitOverrides) => 'task-created');
  });

  it('commits one proposal through one writer', async () => {
    const result = await commitCaptureProposals({
      rawText: 'Call Ben tomorrow',
      proposals: [proposal()],
      write,
      createId: () => 'stable-task-id',
      context: { todayIso: '2026-11-11' },
    });

    expect(write).toHaveBeenCalledTimes(1);
    expect(write).toHaveBeenCalledWith(expect.objectContaining({
      text: expect.stringMatching(/call ben/i),
      originalInput: 'Call Ben tomorrow',
      idempotencyTaskId: 'stable-task-id',
      preserveCaptureState: true,
    }));
    expect(result.results).toMatchObject([{ proposalId: 'proposal-1', status: 'created', taskId: 'task-created' }]);
    expect(result.completed).toBe(true);
    expect(result.proposals[0].status).toBe('created');
  });

  it('keeps transcription evidence through the commit', async () => {
    const transcription = {
      path: 'web_speech' as const,
      provider: 'browser-web-speech',
      providerVersion: null,
      language: 'en-NZ',
      confidence: 0.88,
      confidenceBand: 'high' as const,
      durationMs: 2100,
      capturedAt: '2026-12-10T00:00:00.000Z',
    };

    const result = await commitCaptureProposals({
      rawText: 'Call Ben before lunch',
      proposals: [proposal()],
      write,
      transcription,
    });

    expect(result.transcription).toEqual(transcription);
    expect(result.completed).toBe(true);
  });

  it('reports no transcription evidence when the review came from typed text', async () => {
    const result = await commitCaptureProposals({
      rawText: 'Call Ben before lunch',
      proposals: [proposal()],
      write,
    });

    expect(result.transcription).toBeNull();
  });

  it('uses the dock estimate as the fallback for proposals without their own estimate', async () => {
    await commitCaptureProposals({
      rawText: 'Call Ben',
      proposals: [proposal()],
      write,
      context: { defaultEstimateMins: 35 },
    });

    expect(write).toHaveBeenCalledWith(expect.objectContaining({ estimateMins: 35 }));
  });

  it('keeps an edited empty title failed instead of falling back to the raw dump', async () => {
    const result = await commitCaptureProposals({
      rawText: 'Call Ben and email Sarah',
      proposals: [proposal({ summary: '   ' })],
      write,
    });

    expect(write).not.toHaveBeenCalled();
    expect(result.proposals[0].status).toBe('failed');
    expect(result.results[0].status).toBe('skipped');
    expect(result.completed).toBe(false);
  });

  it('maps the selected capture day using the proposal time role, without parsing text', async () => {
    await commitCaptureProposals({
      rawText: 'Call Ben',
      proposals: [proposal({
        summary: 'Call Ben',
        timeRole: 'act',
        surfaceDate: null,
        dueDate: null,
      })],
      write,
      context: { surfaceDate: '2026-10-30' },
    });

    expect(write).toHaveBeenCalledWith(expect.objectContaining({
      surfaceDate: null,
      dueDate: '2026-10-30',
    }));
  });

  it('does not apply the selected capture day to booking actions', async () => {
    await commitCaptureProposals({
      rawText: 'Book a table for Friday at 7pm',
      proposals: [proposal({
        summary: 'Book a table',
        timeRole: 'act',
        bookingAsAct: true,
        surfaceDate: null,
        dueDate: null,
      })],
      write,
      context: { surfaceDate: '2026-10-30' },
    });

    expect(write).toHaveBeenCalledWith(expect.objectContaining({
      surfaceDate: null,
      dueDate: null,
    }));
  });

  it('writes the reviewed title and canonical scheduling fields without reinterpreting text', async () => {
    await commitCaptureProposals({
      rawText: 'Original full day dump',
      proposals: [proposal({
        summary: 'Edited and reviewed title',
        sourceText: 'Call Ben tomorrow at 2pm',
        surfaceDate: '2026-11-12',
        dueDate: null,
        intendedTime: '14:00',
        timeRole: 'event',
        estimateMins: 45,
      })],
      write,
    });

    expect(write).toHaveBeenCalledWith(expect.objectContaining({
      text: 'Edited and reviewed title',
      originalInput: 'Original full day dump',
      surfaceDate: '2026-11-12',
      dueDate: null,
      intendedTime: '14:00',
      timeRole: 'event',
      estimateMins: 45,
    }));
  });

  it('commits multiple proposals sequentially in source order', async () => {
    write.mockImplementation(async (overrides: CaptureCommitOverrides) => overrides.text);
    const result = await commitCaptureProposals({
      rawText: 'Call Ben.\\nEmail Sarah.\\nPrepare report.',
      proposals: [
        proposal({ proposalId: 'p1', summary: 'Call Ben' }),
        proposal({ proposalId: 'p2', summary: 'Email Sarah' }),
        proposal({ proposalId: 'p3', summary: 'Prepare report' }),
      ],
      write,
      createId: (() => { let n = 0; return () => `id-${++n}`; })(),
    });

    expect(write.mock.calls.map(([value]) => value.text)).toEqual([
      'Call Ben', 'Email Sarah', 'Prepare report',
    ]);
    expect(result.results.map((item) => item.status)).toEqual(['created', 'created', 'created']);
    expect(result.completed).toBe(true);
  });

  it('preserves successful items and retries only failed items with the same idempotency ID', async () => {
    write
      .mockResolvedValueOnce('task-1')
      .mockRejectedValueOnce(new Error('temporary network failure'))
      .mockResolvedValueOnce('task-2');
    const first = await commitCaptureProposals({
      rawText: 'Call Ben.\\nEmail Sarah.',
      proposals: [
        proposal({ proposalId: 'p1', summary: 'Call Ben', idempotencyTaskId: 'id-1' }),
        proposal({ proposalId: 'p2', summary: 'Email Sarah', idempotencyTaskId: 'id-2' }),
      ],
      write,
    });

    expect(first.completed).toBe(false);
    expect(first.proposals.map((item) => item.status)).toEqual(['created', 'failed']);
    const retry = await commitCaptureProposals({
      rawText: 'Call Ben.\\nEmail Sarah.',
      proposals: first.proposals,
      write,
    });

    expect(write).toHaveBeenCalledTimes(3);
    expect(write.mock.calls[2][0].idempotencyTaskId).toBe('id-2');
    expect(retry.proposals.map((item) => item.status)).toEqual(['created', 'created']);
    expect(retry.completed).toBe(true);
  });

  it('does not duplicate successes on a repeated or double commit', async () => {
    const first = await commitCaptureProposals({
      rawText: 'Call Ben',
      proposals: [proposal({ idempotencyTaskId: 'stable-id' })],
      write,
    });
    const second = await commitCaptureProposals({
      rawText: 'Call Ben',
      proposals: first.proposals,
      write,
    });

    expect(write).toHaveBeenCalledTimes(1);
    expect(second.results[0]).toMatchObject({ status: 'created', taskId: 'task-created' });
  });

  it('preserves the Incoming approval fingerprint when a selected proposal is committed', async () => {
    const result = await commitCaptureProposals({
      rawText: 'Call Ben',
      proposals: [proposal({ approvalSelected: true })],
      write,
    });

    expect(result.proposals[0]).toMatchObject({
      status: 'created',
      selected: false,
      approvalSelected: true,
    });
  });

  it('assigns and returns an idempotency ID before the write attempt', async () => {
    write.mockRejectedValueOnce(new Error('offline'));
    const result = await commitCaptureProposals({
      rawText: 'Call Ben',
      proposals: [proposal()],
      write,
      createId: () => 'persist-this-id',
    });

    expect(result.proposals[0].idempotencyTaskId).toBe('persist-this-id');
    expect(result.results[0].idempotencyTaskId).toBe('persist-this-id');
    expect(result.proposals[0].status).toBe('failed');
  });

  it('does not turn collection/list input without proposals into task writes', async () => {
    const result = await commitCaptureProposals({
      rawText: 'Add milk and eggs to my shopping list',
      proposals: [],
      write,
    });

    expect(write).not.toHaveBeenCalled();
    expect(result.results).toEqual([]);
    expect(result.completed).toBe(true);
  });

  it('skips a resolved update explicitly when the capture surface has no update writer', async () => {
    const result = await commitCaptureProposals({
      rawText: 'Update the supplier task',
      proposals: [proposal({ operation: 'update', existingTaskId: 'task-existing' })],
      write,
      context: { supportsUpdates: false },
    });

    expect(write).not.toHaveBeenCalled();
    expect(result.results[0]).toMatchObject({
      status: 'skipped',
      error: 'This capture surface does not support task updates yet. Nothing was changed.',
    });
    expect(result.completed).toBe(false);
  });

  it('updates only a resolved target; unresolved updates become creates and links skip', async () => {
    const result = await commitCaptureProposals({
      rawText: 'Update the supplier task',
      proposals: [
        proposal({ proposalId: 'update', operation: 'update', existingTaskId: 'task-existing' }),
        proposal({ proposalId: 'unresolved-update', operation: 'update', existingTaskId: null }),
        proposal({ proposalId: 'link', operation: 'link' }),
      ],
      write,
      context: { supportsUpdates: true },
    });

    expect(write).toHaveBeenCalledTimes(2);
    expect(write).toHaveBeenNthCalledWith(1, expect.objectContaining({ updateTaskId: 'task-existing' }));
    expect(write).toHaveBeenNthCalledWith(2, expect.not.objectContaining({ updateTaskId: expect.anything() }));
    expect(result.proposals[1].operation).toBe('create');
    expect(result.results.map((item) => item.status)).toEqual(['created', 'created', 'skipped']);
    expect(result.completed).toBe(false);
  });

  it('preserves exact scheduling fields for explicit task revisions, including conditional tasks', async () => {
    await commitCaptureProposals({
      rawText: 'Explicit task revision',
      proposals: [proposal({
        operation: 'update',
        existingTaskId: 'task-existing',
        summary: 'Change the task title',
        surfaceDate: '2026-12-04',
        dueDate: '2026-12-05',
        intendedTime: '14:30',
        timeRole: 'conditional',
        triggerCondition: 'when the supplier confirms',
        legacyFields: { taskRevision: true, expectedUpdatedAt: '2026-12-02T10:00:00.000Z' },
      })],
      write,
      context: { supportsUpdates: true },
    });

    expect(write).toHaveBeenCalledWith(expect.objectContaining({
      surfaceDate: '2026-12-04',
      dueDate: '2026-12-05',
      intendedTime: '14:30',
      timeRole: 'conditional',
      triggerCondition: 'when the supplier confirms',
      updateTaskId: 'task-existing',
      expectedUpdatedAt: '2026-12-02T10:00:00.000Z',
    }));
  });

  it('continues applying conditional scheduling rules to ordinary Capture proposals', async () => {
    await commitCaptureProposals({
      rawText: 'Call supplier when confirmed',
      proposals: [proposal({
        summary: 'Call supplier',
        surfaceDate: '2026-12-04',
        dueDate: '2026-12-05',
        intendedTime: '14:30',
        timeRole: 'conditional',
        triggerCondition: 'when the supplier confirms',
      })],
      write,
    });

    expect(write).toHaveBeenCalledWith(expect.objectContaining({
      surfaceDate: null,
      dueDate: null,
      intendedTime: null,
      timeRole: 'conditional',
      triggerCondition: 'when the supplier confirms',
    }));
  });

});
