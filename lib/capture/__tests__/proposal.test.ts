import { describe, expect, it } from 'vitest';
import {
  captureProposalToReviewed,
  createCaptureInterpretation,
  reviewedProposalsToCaptureInterpretation,
  speechResultToCaptureInterpretation,
  type CaptureProposalItem,
} from '../proposal';

describe('capture proposal contract', () => {
  it('maps a single speech action to one single proposal', () => {
    const result = speechResultToCaptureInterpretation({
      rawText: 'Call Ben Friday',
      outcome: 'CREATE_TASK',
      uiMode: 'confirm_proposals',
      surfaceSummary: 'Call Ben Friday',
      proposals: [{
        actId: 'act-1', kind: 'task', summary: 'Call Ben Friday',
        temporalResolvedDate: '2026-11-13', blocked: false, reason: 'positive_action',
      }],
      decision: { actDecisions: [{ actId: 'act-1', action: 'create_task' }] },
      pipeline: { interpretation: { semantic: { acts: [{ id: 'act-1', rawSpan: 'Call Ben Friday' }] } } },
    }, '2026-11-11');
    expect(result.outcome).toBe('single');
    expect(result.proposals).toHaveLength(1);
    expect(result.proposals[0]).toMatchObject({
      actId: 'act-1', operation: 'create', summary: 'Call Ben',
      sourceText: 'Call Ben Friday', surfaceDate: null, dueDate: '2026-11-13', timeRole: 'act',
    });
  });

  it('projects estimate, clock time, and due date into the proposal before commit', () => {
    const result = speechResultToCaptureInterpretation({
      rawText: 'Call Ben tomorrow at 2pm about 20 minutes',
      outcome: 'CREATE_TASK',
      proposals: [{
        actId: 'act-time',
        summary: 'Call Ben tomorrow at 2pm about 20 minutes',
        temporalRaw: 'tomorrow at 2pm',
        blocked: false,
        reason: 'positive_action',
      }],
      pipeline: {
        interpretation: {
          semantic: {
            acts: [{
              id: 'act-time',
              rawSpan: 'Call Ben tomorrow at 2pm about 20 minutes',
            }],
          },
        },
      },
    }, '2026-11-11');

    expect(result.proposals[0]).toMatchObject({
      summary: 'Call Ben',
      dueDate: '2026-11-12',
      intendedTime: '14:00',
      estimateMins: 20,
      timeRole: 'act',
    });
  });

  it('recovers an estimate from the matching original line when the semantic span omits it', () => {
    const result = speechResultToCaptureInterpretation({
      rawText: 'Call Jane about 10 minutes\nCall Sam about gutter measurements for Munstead Place next Monday for 30 minutes',
      outcome: 'CREATE_TASK',
      proposals: [{
        actId: 'act-sam',
        kind: 'task',
        summary: 'Call Sam about gutter measurements for Munstead Place next Monday',
        temporalRaw: 'next Monday',
        blocked: false,
        reason: 'positive_action',
      }],
      pipeline: {
        interpretation: {
          semantic: {
            acts: [{
              id: 'act-sam',
              rawSpan: 'Call Sam about gutter measurements for Munstead Place next Monday',
            }],
          },
        },
      },
    }, '2026-11-26');

    expect(result.proposals[0].estimateMins).toBe(30);
  });

  it('recovers a duration when the semantic proposal retains only the action and person', () => {
    const result = speechResultToCaptureInterpretation({
      rawText: 'Call Sam about the gutter measurements for Munstead Place next Monday for 30 minutes',
      outcome: 'CREATE_TASK',
      proposals: [{
        actId: 'act-sam-short',
        kind: 'task',
        summary: 'Call Sam',
        actionVerb: 'call',
        objectText: 'Sam',
        blocked: false,
        reason: 'positive_action',
      }],
      pipeline: {
        interpretation: {
          semantic: {
            acts: [{ id: 'act-sam-short', rawSpan: 'Call Sam' }],
          },
        },
      },
    }, '2026-11-26');

    expect(result.proposals[0].estimateMins).toBe(30);
  });

  it('maps multi-act speech in source order to multiple proposals', () => {
    const result = speechResultToCaptureInterpretation({
      rawText: 'Call Ben, then email Jo',
      outcome: 'CREATE_MULTIPLE_TASKS',
      uiMode: 'confirm_proposals',
      surfaceSummary: 'Two actions',
      proposals: [
        { actId: 'act-1', kind: 'task', summary: 'Call Ben', blocked: false, reason: 'positive_action' },
        { actId: 'act-2', kind: 'task', summary: 'Email Jo', blocked: false, reason: 'positive_action' },
      ],
      decision: { actDecisions: [
        { actId: 'act-1', action: 'create_task' },
        { actId: 'act-2', action: 'create_task' },
      ] },
    });
    expect(result.outcome).toBe('multiple');
    expect(result.proposals.map((proposal) => proposal.summary)).toEqual(['Call Ben', 'Email Jo']);
  });

  it('extracts a supplier location from an explicit pickup action', () => {
    const result = speechResultToCaptureInterpretation({
      rawText: 'Pick up sample flashing from Bunnings Albany at 2pm',
      outcome: 'CREATE_TASK',
      proposals: [{
        actId: 'act-pickup',
        kind: 'task',
        summary: 'Pick up sample flashing from Bunnings Albany',
        actionVerb: 'pick',
        blocked: false,
        reason: 'positive_action',
      }],
      pipeline: {
        interpretation: {
          semantic: {
            acts: [{
              id: 'act-pickup',
              rawSpan: 'Pick up sample flashing from Bunnings Albany at 2pm',
            }],
          },
        },
      },
    }, '2026-12-02');
    expect(result.proposals[0].locationText).toBe('Bunnings Albany');
  });

  it('retains a blocked proposal and its reason', () => {
    const result = speechResultToCaptureInterpretation({
      rawText: 'Maybe call Ben',
      outcome: 'CREATE_TASK',
      uiMode: 'confirm_proposals',
      proposals: [{
        actId: 'act-blocked', summary: 'Call Ben', blocked: true, reason: 'requires_confirmation',
      }],
    });
    expect(result.outcome).toBe('blocked');
    expect(result.proposals[0]).toMatchObject({
      blocked: true, blockReason: 'requires_confirmation', reason: 'requires_confirmation',
    });
  });

  it('round-trips reviewed fields and keeps proposal identity stable', () => {
    const reviewed = [{
      actId: 'act-9', kind: 'task', summary: 'Prepare report',
      actionVerb: 'Prepare', objectText: 'report', temporalRaw: 'tomorrow',
      temporalResolvedDate: '2026-11-12', temporalRelation: 'relative_day',
      entityLinks: [{ entityId: 'job-1', label: 'Project', kind: 'job' }],
      polarity: 'positive', actionConfidence: 'high', blocked: false,
      reason: 'positive_action', idempotencyTaskId: 'task-id-1',
      selected: true, status: 'failed' as const, error: 'network',
    }];
    const interpretation = reviewedProposalsToCaptureInterpretation('Prepare report tomorrow', reviewed, null, '2026-11-11');
    const restored = captureProposalToReviewed(interpretation.proposals[0]);
    expect(interpretation.proposals[0].proposalId).toBe(
      reviewedProposalsToCaptureInterpretation('Prepare report tomorrow', reviewed, null, '2026-11-11').proposals[0].proposalId
    );
    expect(restored).toMatchObject({
      actId: 'act-9', summary: 'Prepare report', actionVerb: 'Prepare',
      objectText: 'report', temporalRaw: 'tomorrow', temporalResolvedDate: '2026-11-12',
      temporalRelation: 'relative_day', entityLinks: reviewed[0].entityLinks,
      idempotencyTaskId: 'task-id-1', selected: true, status: 'failed', error: 'network',
    });
  });

  it('uses one contract shape for a single item and a day dump', () => {
    const item: CaptureProposalItem = {
      proposalId: 'p1', operation: 'create', summary: 'Call Ben',
    };
    expect(createCaptureInterpretation('Call Ben', [item]).outcome).toBe('single');
    expect(createCaptureInterpretation('Call Ben and email Jo', [item, {
      ...item, proposalId: 'p2', summary: 'Email Jo',
    }]).outcome).toBe('multiple');
  });

  it('promotes update operation and linked job/place evidence into canonical fields', () => {
    const result = speechResultToCaptureInterpretation({
      rawText: 'Update the Riverside job and meet at North Gate',
      outcome: 'UPDATE_EXISTING_CONTEXT',
      proposals: [{
        actId: 'act-update',
        summary: 'Update Riverside job',
        blocked: false,
        reason: 'targets_existing_context',
        entityLinks: [
          { entityId: 'job-1', label: 'Riverside', kind: 'job' },
          { entityId: 'place-1', label: 'North Gate', kind: 'place' },
        ],
      }],
      decision: {
        actDecisions: [{ actId: 'act-update', action: 'update_task' }],
      },
      pipeline: {
        interpretation: {
          semantic: {
            acts: [{ id: 'act-update', rawSpan: 'Update the Riverside job and meet at North Gate' }],
          },
        },
      },
    });
    expect(result.outcome).toBe('single');
    expect(result.proposals[0]).toMatchObject({
      operation: 'update',
      jobId: 'job-1',
      locationText: 'North Gate',
      sourceText: 'Update the Riverside job and meet at North Gate',
    });
  });
});
