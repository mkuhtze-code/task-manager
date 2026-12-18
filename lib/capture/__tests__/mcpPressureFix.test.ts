import { describe, expect, it, vi } from 'vitest';
import { interpretServerCapture } from '@/lib/capture/serverCapture';
import { commitCaptureProposals } from '@/lib/capture/commit';

const graph = {
  tasks: [{ id: 'list-1', text: 'MCP Test materials list', status: 'pending' }],
  jobs: [{ id: 'job-1', name: 'MCP Test', aliases: [] }],
  places: [],
};
const ctx = { graph, acceptedCorrections: [], learnedEvidence: [] };

describe('MCP capture pressure fixes', () => {
  it('keeps a call item as a meeting proposal with one job link', () => {
    const result = interpretServerCapture({
      text: 'MCP Test - remind me to call Sam tomorrow about the fence',
      userId: 'u', todayIso: '2026-12-19', context: ctx,
    });
    expect(result.proposals).toHaveLength(1);
    expect(result.proposals[0]).toMatchObject({
      summary: 'Call Sam', dueDate: '2026-12-20', jobId: 'job-1', meetingKind: 'call',
    });
  });

  it('falls back to a normal task when the surface cannot create meetings', async () => {
    const proposals = interpretServerCapture({
      text: 'MCP Test - remind me to call Sam tomorrow about the fence',
      userId: 'u', todayIso: '2026-12-19', context: ctx,
    }).proposals;
    const written: any[] = [];
    const result = await commitCaptureProposals({
      rawText: 'x', proposals,
      write: (overrides) => { written.push(overrides); return 'task-1'; },
    });
    expect(result.completed).toBe(true);
    expect(written).toHaveLength(1);
    expect(written[0]).toMatchObject({ text: 'Call Sam', jobId: 'job-1', dueDate: '2026-12-20' });
  });

  it('does not carry a 2pm time or date across and to the pickup item', () => {
    const result = interpretServerCapture({
      text: 'MCP Test - email the engineer the PS3 producer statement at 2pm tomorrow and pick up 6 tubes of Sikaflex 11FC from Bunnings Albany',
      userId: 'u', todayIso: '2026-12-19', context: ctx,
    });
    expect(result.proposals).toHaveLength(2);
    expect(result.proposals[0]).toMatchObject({ intendedTime: '14:00', dueDate: '2026-12-20', jobId: 'job-1' });
    expect(result.proposals[1].intendedTime).toBeNull();
    expect(result.proposals[1].dueDate).toBeNull();
    expect(result.proposals[1].surfaceDate).toBeNull();
    expect(result.proposals[1].jobId).toBe('job-1');
  });

  it('appends add-to-list wording as a subtask to a matching list', () => {
    const result = interpretServerCapture({
      text: 'add 3 boxes of 65mm galv clouts to the MCP Test materials list',
      userId: 'u', todayIso: '2026-12-19', context: ctx,
    });
    expect(result.proposals).toHaveLength(1);
    expect(result.proposals[0]).toMatchObject({
      summary: '3 boxes of 65mm galv clouts',
      subtaskParentTaskId: 'list-1',
    });
  });

  it('recovers measure and variation claim clauses from a rambling note without filler', () => {
    const result = interpretServerCapture({
      text: 'Heading north for the holidays. Service sometime and the tyres need doing. Check tags are due again soon. Measure up the Kingspan KS1000 RW panels, about 45 mins. MCPT-448 variation claim by end of week. Final thing, just to be clear: MCP Test long note.',
      userId: 'u', todayIso: '2026-12-19', context: ctx,
    });
    const summaries = result.proposals.map((proposal) => proposal.summary.toLowerCase());
    expect(summaries.some((text) => text.includes('kingspan'))).toBe(true);
    expect(summaries.some((text) => text.includes('variation'))).toBe(true);
    expect(summaries.some((text) => text.includes('heading north'))).toBe(false);
    expect(summaries.some((text) => text.includes('final thing'))).toBe(false);
  });

  it('drops filler and narrative heading items from a rambling note', () => {
    const result = interpretServerCapture({
      text: 'Heading north for the holidays. Service sometime and the tyres. Check tags are due again soon. Final thing, just to be clear: MCP Test long note.',
      userId: 'u', todayIso: '2026-12-19', context: ctx,
    });
    expect(result.proposals).toHaveLength(0);
  });
});
