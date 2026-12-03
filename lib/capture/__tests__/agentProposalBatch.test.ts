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

  it('rejects ungrounded agent-supplied Job IDs instead of trying to infer a replacement', () => {
    const result = createAgentCaptureInterpretation({
      source: 'agent',
      batchId: 'batch-grounded',
      rawText: 'Call Jordan at Mellons Bay job',
      proposals: [{
        ...proposal,
        sourceText: 'Call Jordan at Mellons Bay job',
        jobId: 'untrusted-job',
        locationText: 'Unverified remote site',
      }],
    }, {
      tasks: [],
      jobs: [{ id: 'job-1', name: 'Mellons Bay renovation' }],
      places: [{ id: 'place-1', name: 'Mellons Bay' }],
    });
    expect(result).toBeNull();
  });

  it('preserves an agent-supplied Job and location only after the Job ID is grounded in the owner graph', () => {
    const result = createAgentCaptureInterpretation({
      source: 'agent',
      batchId: 'batch-structured-links',
      rawText: 'Call Jordan about warranty',
      proposals: [{
        ...proposal,
        jobId: '22222222-2222-4222-8222-222222222222',
        locationText: '12 Munstead Road',
      }],
    }, {
      tasks: [],
      jobs: [{ id: '22222222-2222-4222-8222-222222222222', name: '12 Munstead Flashing' }],
      places: [],
    });
    expect(result?.proposals[0]).toMatchObject({
      jobId: '22222222-2222-4222-8222-222222222222',
      locationText: '12 Munstead Road',
    });
  });

  it('accepts updates only for open tasks in the authorised graph', () => {
    const update = {
      ...proposal,
      operation: 'update' as const,
      existingTaskId: '33333333-3333-4333-8333-333333333333',
      expectedUpdatedAt: '2026-12-03T07:00:00.000Z',
    };
    const context = {
      tasks: [{ id: '33333333-3333-4333-8333-333333333333', text: 'Call Jordan about warranty', status: 'pending' }],
      jobs: [],
      places: [],
    };
    const result = createAgentCaptureInterpretation({
      source: 'agent', batchId: 'batch-update', rawText: 'Call Jordan about warranty', proposals: [update],
    }, context);
    expect(result?.proposals[0]).toMatchObject({ operation: 'update', existingTaskId: '33333333-3333-4333-8333-333333333333' });
    expect(createAgentCaptureInterpretation({
      source: 'agent', batchId: 'batch-update-no-version', rawText: 'Call Jordan about warranty',
      proposals: [{ ...update, expectedUpdatedAt: undefined }],
    }, context)).toBeNull();
    expect(createAgentCaptureInterpretation({
      source: 'agent', batchId: 'batch-update-invalid', rawText: 'Call Jordan about warranty',
      proposals: [{ ...update, existingTaskId: '44444444-4444-4444-8444-444444444444' }],
    }, context)).toBeNull();
  });

  it('stages unsupported link proposals as blocked, never as a write', () => {
    const result = createAgentCaptureInterpretation({
      source: 'agent',
      batchId: 'batch-link',
      rawText: 'Link this task',
      proposals: [{ ...proposal, operation: 'link' }],
    });
    expect(result?.proposals[0]).toMatchObject({
      operation: 'link',
      blocked: true,
      selected: true,
      status: 'pending',
    });
    expect(result?.outcome).toBe('blocked');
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
