import type { CaptureInterpretation, CaptureProposalItem } from './proposal';
import { resolveCaptureProposals, type CaptureGraphContext } from './resolve';

/**
 * External planners submit the same canonical proposal item shape as Capture.
 * This adapter only stages a review batch; it never calls a task writer.
 */
export type AgentProposalBatch = {
  batchId: string;
  source: 'agent';
  rawText: string;
  proposals: CaptureProposalItem[];
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function optionalString(value: unknown): boolean {
  return value === undefined || value === null || typeof value === 'string';
}

function isProposal(value: unknown): value is CaptureProposalItem {
  if (!isRecord(value)) return false;
  if (
    typeof value.proposalId !== 'string' ||
    !value.proposalId.trim() || value.proposalId.length > 128 ||
    typeof value.summary !== 'string' ||
    !value.summary.trim() || value.summary.length > 1000 ||
    !['create', 'update', 'link'].includes(String(value.operation))
  ) return false;

  const stringFields = [
    'actId', 'sourceText', 'surfaceDate', 'dueDate', 'intendedTime',
    'triggerCondition', 'existingTaskId', 'jobId', 'locationText',
    'blockReason', 'error', 'idempotencyTaskId', 'createdTaskId', 'reason',
  ];
  if (!stringFields.every((field) => optionalString(value[field]))) return false;
  if (
    value.estimateMins !== undefined &&
    value.estimateMins !== null &&
    (typeof value.estimateMins !== 'number' || !Number.isFinite(value.estimateMins) || value.estimateMins < 0)
  ) return false;
  if (
    value.timeRole !== undefined &&
    !['act', 'event', 'deadline', 'arrival', 'conditional', 'unknown'].includes(String(value.timeRole))
  ) return false;
  if (value.blocked !== undefined && typeof value.blocked !== 'boolean') return false;
  if (value.selected !== undefined && typeof value.selected !== 'boolean') return false;
  if (value.bookingAsAct !== undefined && typeof value.bookingAsAct !== 'boolean') return false;
  if (value.confidence !== undefined && value.confidence !== null && (typeof value.confidence !== 'number' || !Number.isFinite(value.confidence))) return false;
  if (value.status !== undefined && !['pending', 'created', 'failed', 'excluded'].includes(String(value.status))) return false;
  if (value.legacyFields !== undefined && !isRecord(value.legacyFields)) return false;
  return true;
}

/** Convert untrusted agent output into the existing editable Capture review shape. */
export function createAgentCaptureInterpretation(
  input: unknown,
  context: CaptureGraphContext = { tasks: [], jobs: [], places: [] },
): CaptureInterpretation | null {
  if (!isRecord(input) || input.source !== 'agent') return null;
  if (
    typeof input.batchId !== 'string' ||
    !input.batchId.trim() ||
    typeof input.rawText !== 'string' ||
    input.rawText.length > 20_000 ||
    !Array.isArray(input.proposals) ||
    input.proposals.length === 0 || input.proposals.length > 100 ||
    !input.proposals.every(isProposal)
  ) return null;

  const proposals = input.proposals as CaptureProposalItem[];
  const ids = new Set(proposals.map((proposal) => proposal.proposalId));
  if (ids.size !== proposals.length) return null;

  const openTaskIds = new Set(context.tasks
    .filter((task) => !['done', 'completed', 'closed'].includes(task.status))
    .map((task) => task.id));
  // An agent cannot target an arbitrary or closed task. Existing-task writes
  // must point to a task already present in the caller's authorised graph.
  if (proposals.some((proposal) =>
    (proposal.operation === 'update' && !proposal.existingTaskId) ||
    (proposal.existingTaskId != null && !openTaskIds.has(proposal.existingTaskId))
  )) return null;

  // Agent-provided IDs for jobs/places are hints, not grounding. Clear them
  // and run the same deterministic resolver as Capture against authorised
  // graph context before any proposal reaches the review surface.
  const ungrounded = proposals.map((proposal) => {
    const clean = { ...proposal };
    delete clean.idempotencyTaskId;
    return {
      ...clean,
      jobId: null,
      locationText: null,
      blocked: proposal.blocked === true || proposal.operation === 'link',
      blockReason: proposal.operation === 'link'
        ? 'Link proposals are not supported by the shared commit path yet.'
        : proposal.blockReason ?? null,
      createdTaskId: null,
    };
  });
  const resolved = resolveCaptureProposals({
    rawText: input.rawText,
    proposals: ungrounded,
    context,
  });

  // Agent selection/status flags are not authority. Every item enters review
  // as pending and selected; the person decides what is actually committed.
  const staged = resolved.map((proposal) => {
    const clean = { ...proposal };
    delete clean.idempotencyTaskId;
    return {
      ...clean,
      selected: true,
      status: 'pending' as const,
      error: null,
      createdTaskId: null,
    };
  });
  const actionable = staged.filter((proposal) => !proposal.blocked).length;
  return {
    rawText: input.rawText,
    outcome: actionable > 1 ? 'multiple' : actionable === 1 ? 'single' : 'blocked',
    proposals: staged,
    message: 'Agent suggestions are ready for review. Nothing has been saved.',
  };
}
