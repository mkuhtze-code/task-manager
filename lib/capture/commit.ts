import type { CaptureProposalItem } from './proposal';
import { captureSchedulingFields } from './captureSemantics';
import type { TranscriptionEvidence } from '@/lib/speech/transcriptionEvidence';

export type CaptureCommitOverrides = {
  text: string;
  originalInput: string;
  preserveCaptureState: true;
  idempotencyTaskId: string;
  timeRole: 'act' | 'event' | 'deadline' | 'arrival' | 'conditional' | 'unknown';
  triggerCondition: string | null;
  intendedTime: string | null;
  locationText: string | null;
  requiresVisit?: boolean | null;
  travelRequirement?: import('./travelRequirement').CaptureTravelRequirement | null;
  jobId: string | null;
  surfaceDate: string | null;
  dueDate: string | null;
  estimateMins: number;
  /** Explicit Info value from a reviewed capture; omitted for ordinary captures. */
  info?: string;
  /** Explicit task priority from a confirmed revision. */
  priority?: number | null;
  /** Task this conditional act waits on, resolved from this same dump. */
  dependsOnTaskId?: string | null;
  updateTaskId?: string;
  /** Optimistic-concurrency guard for explicit machine task revisions. */
  expectedUpdatedAt?: string;
  /** Capture merges must never empty an existing task field. */
  preserveExistingFields?: boolean;
};

export type CaptureMeetingCreate = {
  proposalId: string;
  text: string;
  kind: import('@/lib/meetingTypes').CommitmentKind;
  person: string | null;
  about: string | null;
  date: string | null;
  time: string | null;
  jobId: string | null;
  locationText: string | null;
  estimateMins?: number | null;
  originalInput: string;
  idempotencyTaskId?: string;
  expectedUpdatedAt?: string;
  info?: string | null;
};

export type CaptureTripStopCreate = {
  proposalId: string;
  text: string;
  origin: string | null;
  destination: string | null;
  date: string | null;
  locationText: string | null;
  jobId: string | null;
  estimateMins: number | null;
  note: string | null;
  forMeetingId: string | null;
  originalInput: string;
  idempotencyTaskId?: string;
};

export type CaptureListCreate = {
  proposalId: string;
  title: string;
  items: string[];
  jobId: string | null;
  locationText: string | null;
  originalInput: string;
  idempotencyTaskId?: string;
};

export type CaptureWaitCreate = {
  proposalId: string;
  title: string;
  kind: import('@/lib/intelligence/waitingOn').WaitKind;
  waitingOn: string;
  sourceType: 'task' | 'job' | null;
  sourceId: string | null;
  sinceDate: string | null;
  followUpOn: string | null;
  followUpDefault: 'task' | 'email' | 'message' | null;
  note: string | null;
};

export type CaptureCommitResult = {
  proposalId: string;
  status: 'created' | 'failed' | 'skipped';
  taskId?: string | null;
  meetingId?: string | null;
  waitId?: string | null;
  idempotencyTaskId?: string;
  error?: string | null;
};

export type CaptureCommitInput = {
  rawText: string;
  proposals: CaptureProposalItem[];
  write: (overrides: CaptureCommitOverrides) => string | null | void | Promise<string | null | void>;
  /** Meeting proposals use the same meeting record API as the Meetings surface. */
  createMeeting?: (meeting: CaptureMeetingCreate) => Promise<string | null | void>;
  /** A correction updates the saved meeting instead of creating a copy. */
  updateMeeting?: (meeting: CaptureMeetingCreate & { meetingId: string }) => Promise<string | null | void>;
  /** Trip stops use the existing itinerary activities writer. */
  createTripStop?: (stop: CaptureTripStopCreate) => Promise<string | null | void>;
  /** Captured lists create a marked list task and its item subtasks. */
  createList?: (list: CaptureListCreate) => Promise<string | null | void>;
  /** Outstanding-information waits use the same waiting_items API as Waiting. */
  createWait?: (wait: CaptureWaitCreate) => Promise<string | null | void>;
  context?: {
    surfaceDate?: string | null;
    jobId?: string | null;
    locationText?: string | null;
    supportsUpdates?: boolean;
    defaultEstimateMins?: number;
  };
  createId?: () => string;
  /** Append a subtask to an existing task for a matched list append. */
  appendSubtask?: (
    parentTaskId: string,
    text: string,
  ) => Promise<boolean | number | void> | boolean | number | void;
  /** Provenance of the transcript behind this review. Carried, never required. */
  transcription?: TranscriptionEvidence | null;
};

export type CaptureCommitOutput = {
  results: CaptureCommitResult[];
  proposals: CaptureProposalItem[];
  completed: boolean;
  /** Same evidence that entered the commit, so a retry can keep it. */
  transcription: TranscriptionEvidence | null;
};

function createTaskId(): string {
  const cryptoApi = globalThis.crypto;
  if (cryptoApi?.randomUUID) return cryptoApi.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = Math.floor(Math.random() * 16);
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

function addDays(date: string, days: number): string {
  const value = new Date(`${date}T00:00:00.000Z`);
  if (Number.isNaN(value.getTime())) return date;
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

function rebaseRelativeTemporal(raw: string | null, surfaceDate: string | null): string | null {
  if (!raw || !surfaceDate) return null;
  const value = raw.trim().toLowerCase().replace(/[.,;]+$/g, '');
  if (value === 'today') return surfaceDate;
  if (value === 'tomorrow') return addDays(surfaceDate, 1);
  if (value === 'yesterday') return addDays(surfaceDate, -1);

  const weekdays = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
  const isNext = value.startsWith('next ');
  const day = value.replace(/^next\s+/, '');
  const target = weekdays.indexOf(day);
  if (target < 0) return null;
  const base = new Date(`${surfaceDate}T00:00:00.000Z`);
  if (Number.isNaN(base.getTime())) return null;
  let delta = (target - base.getUTCDay() + 7) % 7;
  if (isNext) delta = delta === 0 ? 7 : delta + 7;
  return addDays(surfaceDate, delta);
}

function overridesFor(
  rawText: string,
  proposal: CaptureProposalItem,
  idempotencyTaskId: string,
  context: CaptureCommitInput['context'] = {},
  dependsOnTaskId: string | null = null,
): CaptureCommitOverrides {
  const taskRevision = proposal.legacyFields?.taskRevision === true;
  const hasDependency = Boolean(dependsOnTaskId);
  const conditional = !taskRevision && (proposal.timeRole === 'conditional' || hasDependency);
  const temporalRaw = !taskRevision && typeof proposal.legacyFields?.temporalRaw === 'string'
    ? proposal.legacyFields.temporalRaw
    : null;
  const rebasedDate = rebaseRelativeTemporal(temporalRaw, context.surfaceDate ?? null);
  const scheduleDate = rebasedDate ?? proposal.surfaceDate ?? proposal.dueDate ?? context.surfaceDate ?? null;
  const contextSchedule = captureSchedulingFields({
    timeRole: proposal.timeRole ?? 'unknown',
    date: scheduleDate,
    bookingAsAct: proposal.bookingAsAct,
  });
  return {
    // Explicit revisions are already canonical field-level edits. Do not apply
    // Capture's creation-time conditional scheduling semantics to an edit.
    text: proposal.summary.trim(),
    originalInput: rawText,
    preserveCaptureState: true,
    idempotencyTaskId,
    timeRole: conditional ? 'conditional' : proposal.timeRole ?? 'unknown',
    triggerCondition: taskRevision ? proposal.triggerCondition ?? null : conditional ? proposal.triggerCondition ?? null : null,
    intendedTime: taskRevision ? proposal.intendedTime ?? null : conditional ? null : proposal.intendedTime ?? null,
    locationText: proposal.locationText ?? context.locationText ?? null,
    requiresVisit: proposal.requiresVisit ?? proposal.travelRequirement?.requiresVisit ?? null,
    travelRequirement: proposal.travelRequirement ?? null,
    jobId: proposal.jobId ?? context.jobId ?? null,
    surfaceDate: taskRevision ? proposal.surfaceDate ?? null : conditional ? null : rebasedDate ?? proposal.surfaceDate ?? contextSchedule.surfaceDate,
    dueDate: taskRevision ? proposal.dueDate ?? null : conditional ? null : rebasedDate ?? proposal.dueDate ?? contextSchedule.dueDate,
    estimateMins: proposal.estimateMins ?? context.defaultEstimateMins ?? 0,
    ...(typeof proposal.info === 'string' ? { info: proposal.info } : {}),
    ...(proposal.priority !== undefined ? { priority: proposal.priority ?? 0 } : {}),
    dependsOnTaskId: hasDependency ? dependsOnTaskId : null,
    ...(proposal.operation === 'update' && proposal.existingTaskId
      ? { updateTaskId: proposal.existingTaskId }
      : {}),
    ...(typeof proposal.legacyFields?.expectedUpdatedAt === 'string'
      ? { expectedUpdatedAt: proposal.legacyFields.expectedUpdatedAt }
      : {}),
    ...(proposal.operation === 'update' && proposal.existingTaskId && !taskRevision
      ? { preserveExistingFields: true }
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
  // Proposal identity is stable within one review; a conditional act links to
  // the task its named predecessor produced in this same commit.
  const createdTaskIdByProposalId = new Map<string, string>();

  for (let proposalIndex = 0; proposalIndex < proposals.length; proposalIndex += 1) {
    let proposal = proposals[proposalIndex];
    if (proposal.status === 'created') {
      if (proposal.createdTaskId) {
        createdTaskIdByProposalId.set(proposal.proposalId, proposal.createdTaskId);
      }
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
    if (Array.isArray(proposal.listItems)) {
      const idempotencyTaskId = proposal.idempotencyTaskId ?? createId();
      proposal.idempotencyTaskId = idempotencyTaskId;
      try {
        if (!input.createList) throw new Error('This surface cannot save a list yet. Nothing was saved.');
        const listId = await input.createList({
          proposalId: proposal.proposalId,
          title: proposal.summary.trim(),
          items: proposal.listItems.map((item) => item.trim()).filter(Boolean),
          jobId: proposal.jobId ?? null,
          locationText: proposal.locationText ?? null,
          originalInput: input.rawText,
          idempotencyTaskId,
        });
        if (!listId) throw new Error('The list save was not confirmed. This proposal remains available to retry.');
        proposal.status = 'created';
        proposal.createdTaskId = String(listId);
        proposal.selected = false;
        proposal.error = null;
        results.push({ proposalId: proposal.proposalId, status: 'created', taskId: String(listId), idempotencyTaskId });
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Could not save this list.';
        proposal.status = 'failed';
        proposal.error = message;
        results.push({ proposalId: proposal.proposalId, status: 'failed', idempotencyTaskId, error: message });
      }
      continue;
    }
    // Without a resolved existingTaskId, an update-shaped interpretation is
    // a create proposal. C4 may later resolve and promote its target explicitly.
    if (proposal.waiting && !input.createWait) {
      // Surface has no wait writer. Keep the promised-information wait as an
      // ordinary task instead of losing it; the quote task remains too.
      const { waiting: _waiting, ...taskProposal } = proposal;
      proposal = taskProposal;
    }
    if (proposal.waiting) {
      const wait = proposal.waiting;
      const blocksTaskId = wait.blocksProposalId
        ? createdTaskIdByProposalId.get(wait.blocksProposalId) ?? proposals.find((item) => item.proposalId === wait.blocksProposalId)?.existingTaskId ?? null
        : null;
      try {
        const waitId = await input.createWait!({
          proposalId: proposal.proposalId,
          title: wait.title,
          kind: wait.kind,
          waitingOn: wait.waitingOn,
          sourceType: blocksTaskId ? 'task' : null,
          sourceId: blocksTaskId,
          sinceDate: wait.sinceDate ?? null,
          followUpOn: wait.followUpOn ?? null,
          followUpDefault: wait.followUpDefault ?? null,
          note: wait.forInformation ? `Waiting for ${wait.forInformation}` : null,
        });
        if (!waitId) throw new Error('The wait was not confirmed. This proposal remains available to retry.');
        proposal.status = 'created';
        proposal.createdTaskId = null;
        proposal.error = null;
        proposal.legacyFields = {
          ...(proposal.legacyFields ?? {}),
          waitResult: { waitId: String(waitId), blocksTaskId },
        };
        results.push({ proposalId: proposal.proposalId, status: 'created', taskId: null, waitId: String(waitId) });
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Could not save this wait.';
        proposal.status = 'failed';
        proposal.error = message;
        results.push({ proposalId: proposal.proposalId, status: 'failed', error: message });
      }
      continue;
    }
    if (proposal.meetingKind && !input.createMeeting) {
      // Surface has no meeting writer. Fall back to a normal task so a
      // captured call/remind item is never lost. Main app gates are unchanged.
      const { meetingKind: _kind, meetingPerson: _person, meetingAbout: _about, ...taskProposal } = proposal;
      const fallbackDate = proposal.dueDate ?? proposal.surfaceDate ?? input.context?.surfaceDate ?? null;
      proposal = { ...taskProposal, surfaceDate: fallbackDate, dueDate: fallbackDate, timeRole: proposal.intendedTime ? 'act' : proposal.timeRole ?? 'act' };
      proposals[proposalIndex] = proposal;
    }
    if (proposal.meetingKind) {
      const idempotencyTaskId = proposal.idempotencyTaskId ?? createId();
      proposal.idempotencyTaskId = idempotencyTaskId;
      try {
        const meetingPayload: CaptureMeetingCreate = {
          proposalId: proposal.proposalId,
          text: proposal.summary.trim(),
          kind: proposal.meetingKind,
          person: proposal.meetingPerson?.trim() || null,
          about: proposal.meetingAbout?.trim() || null,
          date: proposal.surfaceDate ?? proposal.dueDate ?? input.context?.surfaceDate ?? null,
          time: proposal.intendedTime?.trim() || null,
          jobId: proposal.jobId ?? input.context?.jobId ?? null,
          locationText: proposal.locationText ?? input.context?.locationText ?? null,
          estimateMins: proposal.estimateMins ?? null,
          originalInput: input.rawText,
          idempotencyTaskId,
          info: proposal.info ?? null,
        };
        if (proposal.existingMeetingId) {
          if (!input.updateMeeting) throw new Error('This surface cannot update the saved meeting yet. Nothing was duplicated.');
          const updatedId = await input.updateMeeting({ ...meetingPayload, meetingId: proposal.existingMeetingId });
          if (!updatedId) throw new Error('The meeting update was not confirmed. This proposal remains available to retry.');
          proposal.status = 'created';
          proposal.createdTaskId = null;
          proposal.error = null;
          results.push({ proposalId: proposal.proposalId, status: 'created', taskId: null, meetingId: String(updatedId), idempotencyTaskId });
          continue;
        }
        const meetingId = await input.createMeeting!(meetingPayload);
        if (!meetingId) throw new Error('The meeting save was not confirmed. This proposal remains available to retry.');
        proposal.status = 'created';
        proposal.createdTaskId = null;
        proposal.error = null;
        results.push({ proposalId: proposal.proposalId, status: 'created', taskId: null, meetingId: String(meetingId), idempotencyTaskId });
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Could not save this meeting.';
        proposal.status = 'failed';
        proposal.error = message;
        results.push({ proposalId: proposal.proposalId, status: 'failed', idempotencyTaskId, error: message });
      }
      continue;
    }
    if (proposal.operation === 'update' && !proposal.existingTaskId) {
      proposal.operation = 'create';
    }
    if (proposal.actKind === 'trip_stop' && input.createTripStop) {
      const idempotencyTaskId = proposal.idempotencyTaskId ?? createId();
      proposal.idempotencyTaskId = idempotencyTaskId;
      try {
        const stopId = await input.createTripStop({
          proposalId: proposal.proposalId,
          text: proposal.summary.trim(),
          origin: proposal.travelRequirement?.origin ?? null,
          destination: proposal.travelRequirement?.destination ?? proposal.locationText ?? null,
          date: proposal.surfaceDate ?? proposal.dueDate ?? null,
          locationText: proposal.locationText ?? proposal.travelRequirement?.origin ?? null,
          jobId: proposal.jobId ?? null,
          estimateMins: proposal.estimateMins ?? proposal.travelRequirement?.durationMins ?? null,
          note: proposal.info ?? null,
          forMeetingId: proposal.existingMeetingId ?? null,
          originalInput: input.rawText,
          idempotencyTaskId,
        });
        if (!stopId) throw new Error('The trip stop save was not confirmed. This proposal remains available to retry.');
        proposal.status = 'created';
        proposal.createdTaskId = null;
        proposal.error = null;
        results.push({ proposalId: proposal.proposalId, status: 'created', taskId: null, idempotencyTaskId });
        continue;
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Could not save this trip stop.';
        proposal.status = 'failed';
        proposal.error = message;
        results.push({ proposalId: proposal.proposalId, status: 'failed', idempotencyTaskId, error: message });
        continue;
      }
    }
    // A matched "add X to Y list" attaches the item as a subtask of task Y.
    if (proposal.subtaskParentTaskId) {
      const parentTaskId = proposal.subtaskParentTaskId;
      const parentName = proposal.subtaskParentName || 'the list';
      const idempotencyTaskId = proposal.idempotencyTaskId ?? createId();
      proposal.idempotencyTaskId = idempotencyTaskId;
      const strippedSubtaskTitle = proposal.summary.trim().replace(/^(?:add|put|include|stick|throw)\s+/i, '').trim() || proposal.summary.trim();
      const subtaskTitle = strippedSubtaskTitle.charAt(0).toLocaleUpperCase() + strippedSubtaskTitle.slice(1);
      proposal.summary = subtaskTitle;
      try {
        if (!input.appendSubtask) {
          throw new Error(`Cannot add a subtask to ${parentName} on this surface.`);
        }
        const appended = await input.appendSubtask(parentTaskId, subtaskTitle);
        if (appended === false || appended === 0) {
          throw new Error(`Could not add "${subtaskTitle}" to ${parentName}.`);
        }
        proposal.status = 'created';
        proposal.createdTaskId = parentTaskId;
        proposal.selected = false;
        proposal.error = null;
        results.push({
          proposalId: proposal.proposalId,
          status: 'created',
          taskId: parentTaskId,
          idempotencyTaskId,
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Could not add this subtask.';
        proposal.status = 'failed';
        proposal.error = message;
        results.push({
          proposalId: proposal.proposalId,
          status: 'failed',
          idempotencyTaskId,
          error: message,
        });
      }
      continue;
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
      const dependsOnProposalId = proposal.dependsOnProposalId ?? null;
      const dependsOnTaskId = proposal.dependsOnTaskId ?? (dependsOnProposalId
        ? createdTaskIdByProposalId.get(dependsOnProposalId) ?? null
        : null);
      const taskId = await input.write(
        overridesFor(
          input.rawText,
          proposal,
          idempotencyTaskId,
          input.context,
          dependsOnTaskId,
        ),
      );
      if (!taskId) {
        throw new Error('The task write was not confirmed. This proposal remains available to retry.');
      }
      proposal.status = 'created';
      proposal.createdTaskId = taskId;
      createdTaskIdByProposalId.set(proposal.proposalId, taskId);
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

  return { results, proposals, completed, transcription: input.transcription ?? null };
}
