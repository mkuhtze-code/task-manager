import { describe, expect, it, vi } from 'vitest';
import { interpretCapture } from '../interpret';
import { commitCaptureProposals, type CaptureCommitOverrides } from '../commit';

const TODAY = '2026-03-02';

function firstProposal(text: string) {
  const result = interpretCapture({ text, source: 'text', todayIso: TODAY });
  return result.proposals.find((proposal) => !proposal.blocked);
}

describe('Capture keeps a spoken clock time', () => {
  it('keeps 9am from "tomorrow at 9" and commits intended_time', async () => {
    const text = 'Call the plumber about the Kilmore leak tomorrow at 9 for 20 minutes';
    const proposal = firstProposal(text);
    expect(proposal).toMatchObject({
      dueDate: '2026-03-03',
      intendedTime: '09:00',
      estimateMins: 20,
    });
    expect(proposal?.summary).not.toMatch(/\b(?:tomorrow|at 9)\b/i);

    const write = vi.fn(async (_overrides: CaptureCommitOverrides) => 'task-created');
    await commitCaptureProposals({
      rawText: text,
      proposals: proposal ? [proposal] : [],
      write,
      context: { surfaceDate: TODAY },
    });
    expect(write).toHaveBeenCalledWith(expect.objectContaining({
      intendedTime: '09:00',
      dueDate: '2026-03-03',
    }));
  });

  it.each([
    ['Call the plumber at 9:30', '09:30'],
    ['Call the plumber tomorrow at 9am', '09:00'],
    ['Call the plumber before 9', '09:00'],
    ['Call the plumber after lunch', '12:00'],
  ])('keeps a clock for %s', (text, expectedTime) => {
    const proposal = firstProposal(text);
    expect(proposal?.intendedTime).toBe(expectedTime);
  });
});
