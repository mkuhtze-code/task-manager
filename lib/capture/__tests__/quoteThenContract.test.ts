import { describe, expect, it } from 'vitest';
import {
  QUOTE_THEN_CONTRACT_DUMP,
  interpretQuoteThenContract,
} from './quoteThenContract.fixture';
import { commitCaptureProposals, type CaptureCommitOverrides } from '../commit';

/**
 * Before the link slice, this dump produced two proposals and lost content:
 * the "issue a contract" act was dropped, the condition became a bare
 * "ask_user" step, and neither follow-up carried its trigger. These tests
 * pin the corrected shape and the task link that commit writes.
 */
describe('quote-then-contract dump', () => {
  it('recovers the check-in and both gated follow-ups', () => {
    const result = interpretQuoteThenContract();

    expect(result.outcome).toBe('multiple');
    expect(result.proposals).toHaveLength(3);

    const [checkIn, contract, materials] = result.proposals;
    expect(checkIn.summary).toMatch(/^Check in with the client/);
    expect(checkIn.triggerCondition ?? null).toBeNull();

    for (const followUp of [contract, materials]) {
      expect(followUp).toMatchObject({
        timeRole: 'conditional',
        triggerCondition: "If they're happy to proceed",
      });
      // A gated act has no date of its own until it is activated.
      expect(followUp.surfaceDate ?? null).toBeNull();
      expect(followUp.dueDate ?? null).toBeNull();
      expect(followUp.intendedTime ?? null).toBeNull();
    }
    expect(contract.summary).toBe('Issue a contract.');
    expect(materials.summary).toBe('Order materials.');
  });

  it('links each follow-up to the check-in it names', () => {
    const result = interpretQuoteThenContract();
    const [checkIn, contract, materials] = result.proposals;

    expect(checkIn.dependsOnProposalId ?? null).toBeNull();
    expect(contract.dependsOnProposalId).toBe(checkIn.proposalId);
    expect(materials.dependsOnProposalId).toBe(checkIn.proposalId);
  });

  it('commits the link as the id the check-in task produced', async () => {
    const result = interpretQuoteThenContract();
    const writes: CaptureCommitOverrides[] = [];
    const taskIds = ['task-check-in', 'task-contract', 'task-materials'];

    const committed = await commitCaptureProposals({
      rawText: QUOTE_THEN_CONTRACT_DUMP,
      proposals: result.proposals.map((proposal) => ({ ...proposal, selected: true })),
      write: (overrides) => {
        writes.push(overrides);
        return taskIds[writes.length - 1];
      },
    });

    expect(committed.completed).toBe(true);
    expect(writes.map((write) => write.dependsOnTaskId ?? null)).toEqual([
      null,
      'task-check-in',
      'task-check-in',
    ]);
    expect(writes.map((write) => write.timeRole)).toEqual([
      'arrival',
      'conditional',
      'conditional',
    ]);
  });

  it('leaves a condition that names no earlier act unlinked', () => {
    const result = interpretQuoteThenContract(
      'Check in with the client about the quote. Order materials if the supplier confirms.',
    );

    expect(result.proposals).toHaveLength(2);
    const materials = result.proposals[1];
    expect(materials).toMatchObject({
      timeRole: 'conditional',
      triggerCondition: 'if the supplier confirms',
    });
    expect(materials.dependsOnProposalId ?? null).toBeNull();
  });
});
