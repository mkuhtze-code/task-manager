import { describe, expect, it } from 'vitest';
import { createAgentCaptureInterpretation } from '@/lib/capture/agentProposalBatch';

const proposal = {
  proposalId: 'agent-1',
  operation: 'create' as const,
  summary: 'Call Jordan about warranty',
  selected: false,
  status: 'created' as const,
  createdTaskId: 'should-not-survive',
};

describe('agent proposal review adapter', () => {
  it('stages the shared Capture proposal shape as pending human review', () => {
    const result = createAgentCaptureInterpretation({
      batchId: 'batch-1',
      source: 'agent',
      rawText: 'Call Jordan about warranty',
      proposals: [proposal],
    });
    expect(result).toMatchObject({
      outcome: 'single',
      message: 'Agent suggestions are ready for review. Nothing has been saved.',
      proposals: [{
        proposalId: 'agent-1',
        operation: 'create',
        summary: 'Call Jordan about warranty',
        selected: true,
        status: 'pending',
        createdTaskId: null,
      }],
    });
  });

  it('rejects malformed and duplicate proposal identities', () => {
    expect(createAgentCaptureInterpretation({ source: 'agent', batchId: 'x', rawText: 'x', proposals: [{}] })).toBeNull();
    expect(createAgentCaptureInterpretation({
      source: 'agent', batchId: 'x', rawText: 'x', proposals: [proposal, proposal],
    })).toBeNull();
  });

  it('preserves deterministic blocks rather than allowing the agent to clear them', () => {
    const result = createAgentCaptureInterpretation({
      source: 'agent',
      batchId: 'batch-2',
      rawText: 'Create a restricted action',
      proposals: [{ ...proposal, blocked: true, blockReason: 'Needs human clarification' }],
    });
    expect(result?.proposals[0]).toMatchObject({ blocked: true, selected: true, status: 'pending' });
    expect(result?.outcome).toBe('blocked');
  });
});
