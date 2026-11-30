import type { CaptureProposalItem } from './proposal';
import { captureSchedulingFields } from './captureSemantics';

export type CaptureCommitOverrides = {
  text: string;
  originalInput: string;
  preserveCaptureState: true;
  idempotencyTaskId: string;
  timeRole: 'act' | 'event' | 'deadline' | 'arrival' | 'conditional' | 'unknown';
  triggerCondition: string | null;
  intendedTime: string | null;
  locationText: string | null;
  jobId: string | null;
  surfaceDate: string | null;
  dueDate: string | null;
  estimateMins: number;
  origin?: 'ui' | 'email' | 'claude' | 'agent';
  updateTaskId?: string;
};

export type CaptureCommitResult = {
  proposalId: string;
  status: 'created' | 'failed' | 'skipped';
  taskId?: string | null;
  idempotencyTaskId?: string;
  error?: string | null;
};

export type CaptureCommitInput = {
  rawText: string;
  proposals: CaptureProposalItem[];
  write: (overrides: CaptureCommitOverrides) => string | null | void | Promise<string | null | void>;
  context?: {
    surfaceDate?: string | null;
    jobId?: string | null;
    locationText?: string | null;
    supportsUpdates?: boolean;
    defaultEstimateMins?: number;
    origin?: 'ui' | 'email' | 'claude' | 'agent';
  };
  createId?: () => string;
};

export type CaptureCommitOutput = {
  results: CaptureCommitResult[];
  proposals: CaptureProposalItem[];
  completed: boolean;
};

function createTaskId(): string {
  const cryptoApi = globalThis.crypto;
  if (cryptoApi?.randomUUID) return cryptoApi.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = Math.floor(Math.random() * 16);
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

function overridesFor(
  rawText: string,
  proposal: CaptureProposalItem,
  idempotencyTaskId: string,
  context: CaptureCommitInput['context'] = {},
): CaptureCommitOverrides {
  const conditional = proposal.timeRole === 'conditional';
  const contextSchedule = captureSchedulingFields({
    timeRole: proposal.timeRole ?? 'unknown',
    date: context.surfaceDate ?? null,
    bookingAsAct: proposal.bookingAsAct,
  });
  return {
    // The reviewed title and all scheduling facets are canonical proposal data.
    // No text interpretation or temporal parsing happens in the commit path.
    text: proposal.summary.trim(),
    originalInput: rawText,
    preserveCaptureState: true,
    idempotencyTaskId,
    timeRole: proposal.timeRole ?? 'unknown',
    triggerCondition: conditional ? proposal.triggerCondition ?? null : null,
    intendedTime: conditional ? null : proposal.intendedTime ?? null,
    locationText: proposal.locationText ?? context.locationText ?? null,
    jobId: proposal.jobId ?? context.jobId ?? null,
    surfaceDate: conditional ? null : proposal.surfaceDate ?? contextSchedule.surfaceDate,
    dueDate: conditional ? null : proposal.dueDate ?? contextSchedule.dueDate,
    estimateMins: proposal.estimateMins ?? context.defaultEstimateMins ?? 0,
    ...(context.origin ? { origin: context.origin } : {}),
    ...(proposal.operation === 'update' && proposal.existingTaskId
      ? { updateTaskId: proposal.existingTaskId }
      : {}),
  };
}

/**
 * The only task-proposal persistence path for Capture. It accepts reviewed
 * canonical proposals and never interprets the source text a second time.
 */
export async function commitCaptureProposals(
  input: CaptureCommitInput,
): Promise<CaptureCommitOutput> {
  const proposals = input.proposals.map((proposal) => ({ ...proposal }));
  const results: CaptureCommitResult[] = [];
  const createId = input.createId ?? createTaskId;

  for (const proposal of proposals) {
    if (proposal.status === 'created') {
      results.push({
        proposalId: proposal.proposalId,
        status: 'created',
        taskId: proposal.createdTaskId ?? null,
        idempotencyTaskId: proposal.idempotencyTaskId,
      });
      continue;
    }
    if (proposal.selected === false || proposal.status === 'excluded') continue;
    if (proposal.blocked) {
      const error = proposal.blockReason || 'This proposal is blocked and cannot be committed.';
      proposal.status = 'failed';
      proposal.error = error;
      results.push({ proposalId: proposal.proposalId, status: 'skipped', error });
      continue;
    }
    if (!proposal.summary.trim()) {
      const error = 'This proposal needs a task title before it can be saved.';
      proposal.status = 'failed';
      proposal.error = error;
      results.push({ proposalId: proposal.proposalId, status: 'skipped', error });
      continue;
    }
    if (proposal.operation === 'link') {
      const error = 'Link proposals are not persisted by Capture C3.';
      proposal.status = 'failed';
      proposal.error = error;
      results.push({ proposalId: proposal.proposalId, status: 'skipped', error });
      continue;
    }
    // Without a resolved existingTaskId, an update-shaped interpretation is
    // a create proposal. C4 may later resolve and promote its target explicitly.
    if (proposal.operation === 'update' && !proposal.existingTaskId) {
      proposal.operation = 'create';
    }
    if (proposal.operation === 'update' && input.context?.supportsUpdates !== true) {
      const error = 'This capture surface does not support task updates yet. Nothing was changed.';
      proposal.status = 'failed';
      proposal.error = error;
      results.push({ proposalId: proposal.proposalId, status: 'skipped', error });
      continue;
    }

    const idempotencyTaskId = proposal.idempotencyTaskId ?? createId();
    proposal.idempotencyTaskId = idempotencyTaskId;
    try {
      const taskId = await input.write(
        overridesFor(input.rawText, proposal, idempotencyTaskId, input.context),
      );
      if (!taskId) {
        throw new Error('The task write was not confirmed. This proposal remains available to retry.');
      }
      proposal.status = 'created';
      proposal.createdTaskId = taskId;
      proposal.selected = false;
      proposal.error = null;
      results.push({
        proposalId: proposal.proposalId,
        status: 'created',
        taskId,
        idempotencyTaskId,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not save this proposal.';
      proposal.status = 'failed';
      proposal.error = message;
      results.push({
        proposalId: proposal.proposalId,
        status: 'failed',
        idempotencyTaskId,
        error: message,
      });
    }
  }

  const selectedNonExcluded = proposals.filter(
    (proposal) => proposal.selected !== false && proposal.status !== 'excluded',
  );
  const completed = selectedNonExcluded.every((proposal) => proposal.status === 'created');

  return { results, proposals, completed };
}
