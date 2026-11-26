import { describe, expect, it } from 'vitest';
import { commitCaptureProposals, type CaptureCommitOverrides } from '@/lib/capture/commit';
import type { CaptureProposalItem } from '@/lib/capture/proposal';
import { deriveDayObjectSegments } from '@/lib/today/dayObject';

describe('Capture to Today placement handoff', () => {
  it('preserves reviewed day, clock, job and place through commit into a real period', async () => {
    const proposal: CaptureProposalItem = {
      proposalId: 'supplier-call',
      operation: 'create',
      summary: 'Call the supplier',
      surfaceDate: '2026-11-26',
      dueDate: null,
      intendedTime: '10:30',
      timeRole: 'act',
      estimateMins: 35,
      jobId: 'job-1',
      locationText: 'Mellons Bay',
      selected: true,
      status: 'pending',
    };
    let written: CaptureCommitOverrides | null = null;
    const result = await commitCaptureProposals({
      rawText: 'Call the supplier at 10:30 at Mellons Bay',
      proposals: [proposal],
      write: async (overrides) => {
        written = overrides;
        return 'task-1';
      },
    });

    expect(result.completed).toBe(true);
    expect(written).toMatchObject({
      surfaceDate: '2026-11-26',
      intendedTime: '10:30',
      jobId: 'job-1',
      locationText: 'Mellons Bay',
    });
    const saved = written as CaptureCommitOverrides;
    const segments = deriveDayObjectSegments([{
      task: {
        id: 'task-1',
        text: saved.text,
        intended_time: saved.intendedTime,
        surface_date: saved.surfaceDate,
        job_id: saved.jobId,
        location_text: saved.locationText,
        time_role: saved.timeRole,
        estimate_mins: saved.estimateMins,
      },
      remainingForThis: saved.estimateMins,
    }], [], 0, undefined, '2026-11-26');

    expect(segments.find((segment) => segment.id === 'morning')?.rows.map((row) => row.task.id)).toEqual(['task-1']);
    expect(segments.some((segment) => segment.id === 'unplaced')).toBe(false);
  });

  it('keeps a reviewed future-date proposal off the current Today board after commit', async () => {
    const proposal: CaptureProposalItem = {
      proposalId: 'future-task',
      operation: 'create',
      summary: 'Prepare the quote',
      surfaceDate: '2026-11-27',
      intendedTime: null,
      timeRole: 'act',
      estimateMins: 30,
      selected: true,
      status: 'pending',
    };
    let written: CaptureCommitOverrides | null = null;
    await commitCaptureProposals({
      rawText: 'Prepare the quote tomorrow',
      proposals: [proposal],
      write: async (overrides) => {
        written = overrides;
        return 'future-task-id';
      },
    });
    const saved = written as CaptureCommitOverrides;
    const segments = deriveDayObjectSegments([{
      task: { id: 'future-task-id', text: saved.text, intended_time: saved.intendedTime, surface_date: saved.surfaceDate },
      remainingForThis: saved.estimateMins,
    }], [], 0, undefined, '2026-11-26');
    expect(segments.flatMap((segment) => segment.rows)).toEqual([]);
  });
});
